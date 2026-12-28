import { describe, it, expect, beforeAll } from 'vitest'
import { readFileSync } from 'node:fs'
import { PdfService } from '../../src/workers/pdfService.js'
import { PdfDocument, emptyEditDocument } from '@margin/pdf-core'
import { generateFixtures, fixturePath } from '../../../../packages/pdf-core/test/fixtures/index.js'

beforeAll(async () => { await generateFixtures() }, 60_000)

const bytes = (n: Parameters<typeof fixturePath>[0]) => new Uint8Array(readFileSync(fixturePath(n)))

describe('PdfService.open', () => {
  it('returns page count and geometry for every page', () => {
    const s = new PdfService()
    const info = s.open(bytes('multi-page'))
    expect(info.pageCount).toBe(12)
    expect(info.geometries).toHaveLength(12)
    expect(info.geometries[0]).toEqual({ cropBox: [0, 0, 612, 792], rotate: 0 })
    expect(info.needsPassword).toBe(false)
    s.close()
  })

  it('reports rotation per page', () => {
    const s = new PdfService()
    const info = s.open(bytes('rotated'))
    expect(info.geometries.map((g) => g.rotate)).toEqual([0, 90, 180, 270])
    s.close()
  })

  it('rejects a non-PDF', () => {
    const s = new PdfService()
    expect(() => s.open(new Uint8Array([0, 1, 2, 3]))).toThrow()
    s.close()
  })

  it('closes a previously open document when opening another', () => {
    const s = new PdfService()
    s.open(bytes('simple-text'))
    const info = s.open(bytes('multi-page'))
    expect(info.pageCount).toBe(12)
    s.close()
  })
})

describe('PdfService.render', () => {
  it('renders a requested page', () => {
    const s = new PdfService()
    s.open(bytes('simple-text'))
    const r = s.render({ id: 1, page: 0, scale: 1 })
    expect(r).not.toBeNull()
    expect(r!.width).toBe(612)
    expect(r!.rgba.length).toBe(612 * 792 * 4)
    s.close()
  })

  it('echoes back the page and scale that produced the bitmap', () => {
    // Amendment A2: a virtualised viewer receiving a bitmap from a worker
    // otherwise cannot tell which zoom level produced it.
    const s = new PdfService()
    s.open(bytes('multi-page'))
    const r = s.render({ id: 1, page: 3, scale: 1.5 })
    expect(r).not.toBeNull()
    expect(r!.page).toBe(3)
    expect(r!.scale).toBe(1.5)
    s.close()
  })

  it('throws when no document is open', () => {
    const s = new PdfService()
    expect(() => s.render({ id: 1, page: 0, scale: 1 })).toThrow(/no document/i)
  })
})

describe('PdfService password handling', () => {
  // No encrypted fixture exists yet — Task 5 decides whether we can create
  // one. There is no real password-handling coverage here: this only
  // asserts that `authenticate` exists as a function, which proves nothing
  // about needsPassword or actual authentication. Explicitly skipped so it
  // reads as "not covered yet" everywhere (test runner output, CI, coverage
  // reports) instead of appearing as a passing password test.
  it.skip('surfaces needsPassword and accepts authentication (blocked on an encrypted fixture)', () => {
    expect(typeof new PdfService().authenticate).toBe('function')
  })
})

describe('PdfService.save', () => {
  it('returns the exact source bytes for an unedited document', () => {
    const svc = new PdfService()
    const src = bytes('simple-text')
    svc.open(src.slice())
    expect(Array.from(svc.save())).toEqual(Array.from(src))
  })

  // Guards against a future transfer handler neutering the worker's own
  // copy on the way out. If save() ever hands back the retained buffer as a
  // Transferable, the SECOND call throws or returns an empty array.
  it('can be called twice', () => {
    const svc = new PdfService()
    svc.open(bytes('simple-text'))
    const a = svc.save()
    const b = svc.save()
    expect(a.byteLength).toBeGreaterThan(0)
    expect(Array.from(b)).toEqual(Array.from(a))
  })

  it('throws when no document is open', () => {
    expect(() => new PdfService().save()).toThrow('no document open')
  })

  it('drops the retained bytes on close', () => {
    const svc = new PdfService()
    svc.open(bytes('simple-text'))
    svc.close()
    expect(() => svc.save()).toThrow('no document open')
  })

  // Task 24 routed save() through replay(). The no-objects path must stay a
  // pass-through of the original file: e2e/download.spec.ts asserts the
  // downloaded bytes are identical to the opened fixture, and a MuPDF
  // re-serialisation would break that even though it renders the same.
  it('still returns the original bytes when the edit document is empty', () => {
    const svc = new PdfService()
    const src = bytes('simple-text')
    svc.open(src.slice())
    const empty = {
      ...emptyEditDocument(),
      sources: { 'src-0': { hash: '', name: 'a.pdf' } }, pageOrder: ['p0'],
      pages: { p0: { sourceIndex: 0, sourceId: 'src-0', rotation: 0, cropBox: null } },
    }
    expect(Array.from(svc.save(empty))).toEqual(Array.from(src))
  })

  // The other side of that branch: once there IS an object, save() must go
  // through replay -- and replay refuses a kind it has no writer for rather
  // than silently exporting a document missing the user's edit.
  //
  // The kind here is deliberately NOT a real ObjectKind. It was 'rect' until
  // Task 29 gave rect a writer, then 'signature' until Task 35 gave it one,
  // at which point the test silently stopped exercising the branch it names
  // and started exercising a writer against a stub object. A kind that will
  // never be registered keeps this test about the guard itself, permanently.
  it('routes through replay once the edit document has objects', () => {
    const svc = new PdfService()
    svc.open(bytes('simple-text'))
    const edits = {
      ...emptyEditDocument(),
      sources: { 'src-0': { hash: '', name: 'a.pdf' } }, pageOrder: ['p0'],
      pages: { p0: { sourceIndex: 0, sourceId: 'src-0', rotation: 0, cropBox: null } },
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      objects: { a1: { id: 'a1', pageId: 'p0', kind: 'not-a-real-kind', z: 1 } as any },
      nextZ: 2,
    }
    expect(() => svc.save(edits)).toThrow(/no writer registered/)
  })

  // The registered path, end to end through the worker service: a real rect
  // exports without throwing and produces a document that is no longer the
  // input bytes.
  it('exports a drawn shape through the worker save path', () => {
    const svc = new PdfService()
    const src = bytes('simple-text')
    svc.open(src.slice())
    const edits = {
      ...emptyEditDocument(),
      sources: { 'src-0': { hash: '', name: 'a.pdf' } }, pageOrder: ['p0'],
      pages: { p0: { sourceIndex: 0, sourceId: 'src-0', rotation: 0, cropBox: null } },
      objects: {
        a1: {
          id: 'a1', pageId: 'p0', kind: 'rect',
          rect: { x: 100, y: 300, w: 120, h: 80 },
          rotation: 0, z: 1, locked: false, opacity: 1,
          stroke: null, strokeWidth: 2, fill: [1, 0, 0],
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
        } as any,
      },
      nextZ: 2,
    }
    const out = svc.save(edits)
    expect(out.byteLength).toBeGreaterThan(0)
    expect(Array.from(out)).not.toEqual(Array.from(src))
  })
})

describe('PdfService.quadIndex', () => {
  it('refuses when no document is open', () => {
    expect(() => new PdfService().quadIndex(undefined, 0)).toThrow('no document open')
  })

  it('returns character geometry for a page', () => {
    const svc = new PdfService()
    svc.open(bytes('simple-text'))
    const index = svc.quadIndex(undefined, 0)
    expect(index.lines.length).toBeGreaterThan(0)
    expect(index.lines[0]!.chars[0]!.quad).toHaveLength(8)
  })

  // Extraction walks every glyph, so re-running it as the user scrolls back
  // and forth would dominate the cost of text selection. The source document
  // is never mutated, so a page's quads cannot go stale while it is open.
  it('caches per page, returning the identical object', () => {
    const svc = new PdfService()
    svc.open(bytes('simple-text'))
    expect(svc.quadIndex(undefined, 0)).toBe(svc.quadIndex(undefined, 0))
  })

  it('drops the cache on close, so the next document is not served stale quads', () => {
    const svc = new PdfService()
    svc.open(bytes('simple-text'))
    const first = svc.quadIndex(undefined, 0)
    svc.close()
    svc.open(bytes('multi-page'))
    expect(svc.quadIndex(undefined, 0)).not.toBe(first)
  })
})

// Task 50. Several documents open at once, which is the only part of the
// phase that puts more than one file's bytes in memory.
describe('PdfService multi-source', () => {
  const twoSourceDoc = (a: string, b: string) => ({
    ...emptyEditDocument(),
    sources: { [a]: { hash: '', name: 'a.pdf' }, [b]: { hash: '', name: 'b.pdf' } },
    pageOrder: ['x', 'y'],
    pages: {
      x: { sourceId: a, sourceIndex: 0, rotation: 0, cropBox: null },
      y: { sourceId: b, sourceIndex: 0, rotation: 0, cropBox: null },
    },
    objects: {},
    nextZ: 1,
  })

  it('registers a second source and reports its pages', () => {
    const svc = new PdfService()
    svc.open(bytes('simple-text'))
    const added = svc.addSource(bytes('multi-page'))
    expect(added.pageCount).toBe(12)
    expect(added.geometries).toHaveLength(12)
    expect(added.sourceId).not.toBe('')
  })

  it('keeps every source registered', () => {
    const svc = new PdfService()
    svc.open(bytes('simple-text'))
    const added = svc.addSource(bytes('multi-page'))
    expect(svc.sourceIds()).toHaveLength(2)
    expect(svc.sourceIds()).toContain(added.sourceId)
  })

  // A merged-away source still costs its full byte payload; dropping it is
  // the only way back under the size cap.
  it('drops a source and its bytes', () => {
    const svc = new PdfService()
    svc.open(bytes('simple-text'))
    const added = svc.addSource(bytes('multi-page'))
    svc.dropSource(added.sourceId)
    expect(svc.sourceIds()).toHaveLength(1)
  })

  // Dropping the file the user opened would leave nothing to render.
  it('refuses to drop the primary source', () => {
    const svc = new PdfService()
    svc.open(bytes('simple-text'))
    const [primary] = svc.sourceIds()
    svc.dropSource(primary!)
    expect(svc.sourceIds()).toContain(primary)
  })

  it('refuses a source that is not a PDF', () => {
    const svc = new PdfService()
    svc.open(bytes('simple-text'))
    expect(() => svc.addSource(new Uint8Array([1, 2, 3]))).toThrow()
  })

  it('exports pages drawn from both sources', () => {
    const svc = new PdfService()
    const primary = svc.open(bytes('simple-text')).sourceId
    const added = svc.addSource(bytes('multi-page'))
    const out = svc.save(twoSourceDoc(primary, added.sourceId) as never)
    expect(out.byteLength).toBeGreaterThan(0)
    // Two pages in, two pages out.
    const doc = PdfDocument.open(out)
    try { expect(doc.pageCount).toBe(2) } finally { doc.close() }
  })

  it('closes every source, not just the first', () => {
    const svc = new PdfService()
    svc.open(bytes('simple-text'))
    svc.addSource(bytes('multi-page'))
    svc.close()
    expect(svc.sourceIds()).toHaveLength(0)
  })

  it('reports the primary source id when a document is opened', () => {
    const svc = new PdfService()
    const info = svc.open(bytes('simple-text'))
    expect(info.sourceId).toBe(svc.sourceIds()[0])
  })
})

// The bug this guards: render() used to always use the PRIMARY document, so
// a merged-in page rendered whatever the primary happened to have at that
// index -- silently the wrong page, not an error.
describe('PdfService.render across sources', () => {
  it('renders a page from the source it belongs to', () => {
    const svc = new PdfService()
    svc.open(bytes('simple-text'))
    const added = svc.addSource(bytes('multi-page'))

    const primary = svc.render({ id: 1, page: 0, scale: 1 })!
    const secondary = svc.render({ id: 2, page: 3, scale: 1, sourceId: added.sourceId })!

    // Different documents, so the rendered pixels must differ.
    expect(Array.from(primary.rgba)).not.toEqual(Array.from(secondary.rgba))
  })

  it('renders the same page identically whichever way the source is named', () => {
    const svc = new PdfService()
    const primary = svc.open(bytes('simple-text')).sourceId
    const implicit = svc.render({ id: 1, page: 0, scale: 1 })!
    const explicit = svc.render({ id: 2, page: 0, scale: 1, sourceId: primary })!
    expect(Array.from(implicit.rgba)).toEqual(Array.from(explicit.rgba))
  })

  it('falls back to the primary for an unknown source rather than throwing', () => {
    const svc = new PdfService()
    svc.open(bytes('simple-text'))
    expect(() => svc.render({ id: 1, page: 0, scale: 1, sourceId: 'gone' })).not.toThrow()
  })

  it('renders a merged page after the primary was rendered, and back again', () => {
    const svc = new PdfService()
    svc.open(bytes('simple-text'))
    const added = svc.addSource(bytes('multi-page'))
    const first = svc.render({ id: 1, page: 0, scale: 1 })!
    svc.render({ id: 2, page: 5, scale: 1, sourceId: added.sourceId })
    // Swapping the secondary handle out and back must not corrupt the primary.
    const again = svc.render({ id: 3, page: 0, scale: 1 })!
    expect(Array.from(again.rgba)).toEqual(Array.from(first.rgba))
  })

  it('closes the secondary handle when its source is dropped', () => {
    const svc = new PdfService()
    svc.open(bytes('simple-text'))
    const added = svc.addSource(bytes('multi-page'))
    svc.render({ id: 1, page: 5, scale: 1, sourceId: added.sourceId })
    svc.dropSource(added.sourceId)
    // The source is gone, so it falls back to the primary rather than
    // rendering through a handle whose bytes were dropped.
    expect(() => svc.render({ id: 2, page: 0, scale: 1, sourceId: added.sourceId })).not.toThrow()
  })
})

// Task 70. The fill overlay reads fields from the SOURCE document, because
// the page it draws over is the source page as rendered.
describe('PdfService.listFields', () => {
  it('returns nothing for a document with no form', () => {
    const svc = new PdfService()
    svc.open(bytes('simple-text'))
    expect(svc.listFields(undefined, 0)).toEqual([])
  })

  it('throws by name when no document is open', () => {
    expect(() => new PdfService().listFields(undefined, 0)).toThrow(/no document open/)
  })

  it('reads a merged source’s fields through the same handle cache as render', () => {
    const svc = new PdfService()
    svc.open(bytes('simple-text'))
    const added = svc.addSource(bytes('multi-page'))
    // Both sources are formless, so this asserts the plumbing rather than
    // the contents: the call must resolve the secondary handle and not
    // silently answer for the primary.
    expect(() => svc.listFields(added.sourceId, 5)).not.toThrow()
    expect(svc.listFields(added.sourceId, 5)).toEqual([])
  })
})

describe('PdfService.regionCrop', () => {
  // The web package has no PNG decoder and does not want one: the pixels
  // themselves are pinned in pdf-core's cropEditedRegion tests. This layer
  // is a pass-through, and what it must prove is that the EDIT DOCUMENT
  // reaches the crop at all -- which a source-only crop, by definition,
  // cannot show.
  const RECT = { x: 100, y: 412, w: 120, h: 80 }
  const plain = () => ({
    ...emptyEditDocument(),
    sources: { 'src-0': { hash: '', name: 'a.pdf' } },
    pageOrder: ['p0'],
    pages: { p0: { sourceId: 'src-0', sourceIndex: 0, rotation: 0, cropBox: null } },
  })
  // A red rect at PDF 100,300..220,380 on a 792pt page fills RECT above,
  // which is the same box top-down -- the space the overlay hands over.
  const edited = () => ({
    ...plain(),
    objects: {
      r: {
        id: 'r', pageId: 'p0', kind: 'rect' as const,
        rect: { x: 100, y: 300, w: 120, h: 80 },
        rotation: 0, z: 1, locked: false, opacity: 1,
        fill: [1, 0, 0] as [number, number, number], stroke: null, strokeWidth: 0,
      },
    },
  })

  it('lifts the page as edited, so an edit already made comes with the copy', () => {
    const svc = new PdfService()
    svc.open(bytes('simple-text'))
    const before = svc.regionCrop(plain(), 'p0', RECT, 1)!
    const after = svc.regionCrop(edited(), 'p0', RECT, 1)!
    expect(Array.from(after.data.subarray(0, 4))).toEqual([0x89, 0x50, 0x4e, 0x47])
    expect(Array.from(after.data)).not.toEqual(Array.from(before.data))
    svc.close()
  })

  it('leaves the rendered document untouched', () => {
    const svc = new PdfService()
    svc.open(bytes('simple-text'))
    svc.regionCrop(edited(), 'p0', RECT, 1)
    const { rgba, width } = svc.render({ id: 1, page: 0, scale: 1 })!
    const i = (452 * width + 160) * 4
    expect(rgba[i]).toBeGreaterThan(240)
    expect(rgba[i + 1]).toBeGreaterThan(240)
    svc.close()
  })

  it('throws when no document is open', () => {
    expect(() => new PdfService().regionCrop(plain(), 'p0', RECT, 1)).toThrow('no document open')
  })
})

describe('PdfService.find across merged files', () => {
  it('searches every file, in the order the pages are in', () => {
    const s = new PdfService()
    const { sourceId: a } = s.open(bytes('multi-page'))
    const { sourceId: b } = s.addSource(bytes('simple-text'))
    expect(s.find('Hello margin').matches).toHaveLength(0)
    const pages = [{ sourceId: a, sourceIndex: 1 }, { sourceId: b, sourceIndex: 0 }, { sourceId: a, sourceIndex: 0 }]
    const found = s.find('Hello margin', {}, 500, pages).matches
    expect(found.length).toBeGreaterThan(0)
    expect(new Set(found.map((m) => `${m.sourceId}:${m.page}`))).toEqual(new Set([`${b}:0`]))
    const e = s.find('e', {}, 500, pages).matches.map((m) => `${m.sourceId}:${m.page}`)
    expect([...new Set(e)]).toEqual(pages.map((p) => `${p.sourceId}:${p.sourceIndex}`))
    s.close()
  })
})

describe('PdfService recognised text', () => {
  const layer = {
    languages: ['ben'],
    lines: [{
      words: [{ text: 'আয়', box: [40, 40, 80, 54] as [number, number, number, number], confidence: 90 }],
      baseline: { x: 40, y: 52 }, dir: { x: 1, y: 0 }, size: 14,
    }],
  }
  it('is found, replaced and taken away again', () => {
    const s = new PdfService()
    const { sourceId } = s.open(bytes('multi-page'))
    const key = `${sourceId}:3`
    const before = s.quadIndex(sourceId, 3).lines.map((l) => l.text)
    // Typed with the other spelling of the same letter.
    const typed = 'আ\u09DF'
    expect(s.find(typed).matches).toHaveLength(0)
    s.setOcrPages({ [key]: { ...layer, lines: [{ ...layer.lines[0]!, words: [{ ...layer.lines[0]!.words[0]!, text: typed.normalize('NFC') }] }] } })
    expect(s.find(typed).matches.map((m) => m.page)).toEqual([3])
    s.setOcrPages({ [key]: { ...layer, lines: [{ ...layer.lines[0]!, words: [{ ...layer.lines[0]!.words[0]!, text: 'নতুন' }] }] } })
    expect(s.quadIndex(sourceId, 3).lines.map((l) => l.text)).toEqual([...before, 'নতুন'])
    s.setOcrPages({ [key]: null })
    expect(s.quadIndex(sourceId, 3).lines.map((l) => l.text)).toEqual(before)
    s.close()
  })
  it('reaches a merged file, however it is opened', () => {
    const s = new PdfService()
    s.open(bytes('simple-text'))
    const { sourceId } = s.addSource(bytes('multi-page'))
    s.setOcrPages({ [`${sourceId}:0`]: layer })
    expect(s.quadIndex(sourceId, 0).lines.at(-1)!.text).toBe(layer.lines[0]!.words[0]!.text)
    expect(s.quadIndex('src-0', 0).lines.some((l) => l.text.includes('আ'))).toBe(false)
    s.close()
  })
})
