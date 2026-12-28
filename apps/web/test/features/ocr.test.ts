import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'
import type { OcrPage } from '@margin/pdf-core'
import OcrDialog from '@/features/ocr/OcrDialog.vue'
import OcrBar from '@/features/ocr/OcrBar.vue'
import { useOcrStore } from '@/features/ocr/ocrStore'
import { hasGaps, inCells } from '@/features/ocr/tables'
import { toOcrPage } from '@/features/ocr/toOcrPage'
import { readPage } from '@/features/ocr/readPage'
import { doubtfulWords, withAnswers } from '@/features/ocr/doubtful'
import OcrReview from '@/features/ocr/OcrReview.vue'
import { useEditsStore } from '@/stores/edits'
import { useDocumentStore } from '@/stores/document'

const page = (text: string): OcrPage => ({
  languages: ['eng'],
  lines: [{
    words: [{ text, box: [0, 0, 10, 10], confidence: 90 }],
    baseline: { x: 0, y: 10 }, dir: { x: 1, y: 0 }, size: 10,
  }],
})

const sure = (p: OcrPage) => ({ page: p, certainty: 95 })

const client = {
  render: vi.fn(async () => null),
  setOcrPages: vi.fn(async () => {}),
  ocrImage: vi.fn(async (_s: string, index: number) => ({ index })),
  scanInfo: vi.fn(async (_s: string, index: number) => (
    index === 1 ? { hasText: true, scanned: false } : { hasText: false, scanned: true })),
}
vi.mock('@/workers/pdfClient', () => ({ getPdfClient: () => client, closeSharedDocument: vi.fn() }))

const read = vi.fn()
const startOcrEngine = vi.fn(async (_langs: string[], _signal: AbortSignal) => ({ read, close: vi.fn() }))
vi.mock('@/features/ocr/engine', () => ({
  startOcrEngine: (l: string[], s: AbortSignal) => startOcrEngine(l, s),
}))

const target = (sourceIndex: number) => ({ sourceId: 'src-0', sourceIndex, rotation: 0 })

beforeEach(() => {
  localStorage.clear()
  setActivePinia(createPinia())
  vi.clearAllMocks()
  read.mockImplementation(async (image: { index: number }) => sure(page(`word${image.index}`)))
  const doc = useDocumentStore()
  doc.addSource({
    id: 'src-0', name: 'scan.pdf', size: 1, hash: 'h',
    geometries: [0, 1, 2].map(() => ({ cropBox: [0, 0, 100, 100], rotate: 0 as const })),
  })
  doc.status = 'ready'
})

describe('reading pages', () => {
  it('stores each page and undoes the whole run in one step', async () => {
    const edits = useEditsStore(), ocr = useOcrStore()
    await ocr.run([target(0), target(2)], ['eng'])
    expect(Object.keys(edits.doc.ocr!)).toEqual(['src-0:0', 'src-0:2'])
    expect(ocr.summary).toMatchObject({ read: 2, words: 2, failed: 0, stopped: false })
    edits.undo()
    expect(Object.keys(edits.doc.ocr ?? {})).toEqual([])
    expect(edits.canUndo).toBe(false)
    edits.redo()
    expect(Object.keys(edits.doc.ocr!)).toHaveLength(2)
  })

  it('keeps finished pages when stopped', async () => {
    const edits = useEditsStore(), ocr = useOcrStore()
    read.mockImplementationOnce(async () => sure(page('first')))
    read.mockImplementationOnce(async () => { ocr.stop(); throw new Error('stopped') })
    await ocr.run([target(0), target(2)], ['eng'])
    expect(Object.keys(edits.doc.ocr!)).toEqual(['src-0:0'])
    expect(ocr.summary).toMatchObject({ read: 1, stopped: true })
    expect(ocr.running).toBe(false)
  })

  it('goes on past a page that cannot be read, with a new engine', async () => {
    const ocr = useOcrStore()
    read.mockRejectedValueOnce(new Error('too long'))
    await ocr.run([target(0), target(2)], ['eng'])
    expect(ocr.summary).toMatchObject({ read: 1, failed: 1, error: '' })
    expect(startOcrEngine).toHaveBeenCalledTimes(2)
  })

  it('says so when the engine cannot be loaded', async () => {
    startOcrEngine.mockRejectedValueOnce(new Error('network'))
    const ocr = useOcrStore()
    await ocr.run([target(0)], ['eng'])
    expect(ocr.summary?.error).toMatch(/could not be loaded/)
    expect(ocr.running).toBe(false)
  })

  it('writes nothing into the next document when this one is closed', async () => {
    const edits = useEditsStore(), ocr = useOcrStore()
    read.mockImplementationOnce(async () => { ocr.cancel(); return sure(page('late')) })
    await ocr.run([target(0)], ['eng'])
    expect(edits.doc.ocr).toBeUndefined()
    expect(ocr.summary).toBeNull()
  })
})

describe('a long scan', () => {
  const targets = Array.from({ length: 12 }, (_, i) => target(i))
  const desktop = (cores: number, touch: boolean) => {
    vi.stubGlobal('matchMedia', () => ({ matches: touch, addEventListener() {}, removeEventListener() {} }))
    vi.spyOn(navigator, 'hardwareConcurrency', 'get').mockReturnValue(cores)
  }
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

  it('is read by two engines on a computer, each page once', async () => {
    desktop(8, false)
    const ocr = useOcrStore()
    await ocr.run(targets, ['eng'])
    expect(startOcrEngine).toHaveBeenCalledTimes(2)
    expect(client.ocrImage.mock.calls.map((c) => c[1]).sort((a, b) => a - b)).toEqual(targets.map((t) => t.sourceIndex))
    expect(ocr.summary).toMatchObject({ read: 12, failed: 0, error: '' })
    useEditsStore().undo()
    expect(Object.keys(useEditsStore().doc.ocr ?? {})).toEqual([])
  })

  it('is read by one on a phone', async () => {
    desktop(8, true)
    await useOcrStore().run(targets, ['eng'])
    expect(startOcrEngine).toHaveBeenCalledTimes(1)
  })

  it('is finished by one engine when the other cannot start', async () => {
    desktop(8, false)
    startOcrEngine.mockRejectedValueOnce(new Error('out of memory'))
    const ocr = useOcrStore()
    await ocr.run(targets, ['eng'])
    expect(ocr.summary).toMatchObject({ read: 12, error: '' })
  })

  it('keeps nothing running after a stop', async () => {
    desktop(8, false)
    const ocr = useOcrStore()
    read.mockImplementation(async (image: { index: number }) => {
      if (image.index === 5) ocr.stop()
      return sure(page('x'))
    })
    await ocr.run(targets, ['eng'])
    expect(ocr.summary?.stopped).toBe(true)
    expect(ocr.summary!.read).toBeLessThan(8)
    expect(Object.keys(useEditsStore().doc.ocr!)).toHaveLength(ocr.summary!.read)
  })
})

describe('which way up a page lies', () => {
  /** An engine that can only read the page at one turn. */
  const lying = (right: number, sideways: boolean) => {
    const turns: number[] = []
    const draw = async (turn: number) => ({ turn, sideways: turn % 180 === 0 ? sideways : !sideways }) as never
    const engine = { read: async (image: { turn: number }) => {
      turns.push(image.turn)
      return { page: page(`at ${image.turn}`), certainty: image.turn === right ? 94 : 35 }
    } } as never
    return { turns, read: () => readPage(draw, engine, () => {}, new AbortController().signal) }
  }

  it.each([
    [0, false, [0]], [180, false, [0, 180]], [270, true, [270]], [90, true, [270, 90]],
    // The picture misled: the other two are tried as well.
    [0, true, [270, 90, 0]],
  ])('finds the turn %i', async (right, sideways, tried) => {
    const p = lying(right, sideways)
    expect((await p.read()).lines[0]!.words[0]!.text).toBe(`at ${right}`)
    expect(p.turns).toEqual(tried)
  })
})

describe('checking words', () => {
  const shaky = (...words: Array<[string, number]>): OcrPage => ({
    languages: ['eng'],
    lines: words.map(([text, confidence], i) => ({
      words: [{ text, confidence, box: [0, i * 20, 40, i * 20 + 10] as [number, number, number, number] }],
      baseline: { x: 0, y: i * 20 + 10 }, dir: { x: 1, y: 0 }, size: 10,
    })),
  })
  const seed = (p: OcrPage, q?: OcrPage) => useEditsStore().applyOp(
    { type: 'setOcrPages', pages: { 'src-0:0': p, ...(q ? { 'src-0:2': q } : {}) } }, 'x')
  const texts = (key = 'src-0:0') => useEditsStore().doc.ocr![key]!.lines.map((l) => l.words.map((w) => w.text).join(' '))

  it('lists only the unsure ones, and none from a page with edited lines', () => {
    const edits = useEditsStore()
    seed(shaky(['Notice', 96], ['0f', 40]), shaky(['mectlng', 60]))
    expect(doubtfulWords(edits.doc).map((d) => [d.word.text, d.pageIndex])).toEqual([['0f', 0], ['mectlng', 2]])
    edits.applyOp({ type: 'addObject', object: { id: 't', kind: 'textPatch', pageId: edits.doc.pageOrder[0]! } as never }, 'x')
    expect(doubtfulWords(edits.doc).map((d) => d.word.text)).toEqual(['mectlng'])
  })

  it('drops a line whose only word was not one', () => {
    const p = shaky(['a', 50], ['|~', 40], ['c', 50])
    expect(withAnswers(p, [{ line: 1, index: 0, text: ' ' }]).lines).toHaveLength(2)
  })

  it('puts each answer on its own word, and undoes them together', async () => {
    seed(shaky(['one', 50], ['junk', 40], ['thrce', 50], ['four', 99]), shaky(['fivc', 70]))
    const w = mount(OcrReview, { attachTo: document.body })
    await flushPromises()
    const input = () => w.get('[data-ocr-review-input]')
    expect((input().element as HTMLInputElement).value).toBe('one')
    expect(w.get('[data-ocr-review-save]').text()).toBe('Correct')
    await w.get('form').trigger('submit')
    await w.get('[data-ocr-review-remove]').trigger('click')
    await input().setValue('three')
    expect(w.get('[data-ocr-review-save]').text()).toBe('Save')
    await w.get('form').trigger('submit')
    // The page is finished, so it is stored before the last word is answered.
    expect(texts()).toEqual(['one', 'three', 'four'])
    await input().setValue('five')
    await w.get('form').trigger('submit')
    expect(w.get('[data-ocr-review-done]').text()).toContain('4 checked')
    expect(texts('src-0:2')).toEqual(['five'])
    expect(doubtfulWords(useEditsStore().doc)).toEqual([])
    w.unmount()
    useEditsStore().undo()
    expect(texts()).toEqual(['one', 'junk', 'thrce', 'four'])
    expect(texts('src-0:2')).toEqual(['fivc'])
  })

  it('keeps what was answered when closed half way', async () => {
    seed(shaky(['onc', 50], ['twc', 50]))
    const w = mount(OcrReview)
    await flushPromises()
    await w.get('[data-ocr-review-input]').setValue('one')
    await w.get('form').trigger('submit')
    w.unmount()
    expect(texts()).toEqual(['one', 'twc'])
  })
})

describe('OcrDialog', () => {
  it('reads scanned pages only, and skips one that has text', async () => {
    const run = vi.spyOn(useOcrStore(), 'run').mockResolvedValue()
    const w = mount(OcrDialog)
    await flushPromises()
    expect(w.get('[data-ocr-note]').text()).toContain('2 pages will be read')
    await w.get('[data-ocr-lang="ben"]').setValue(true)
    await w.get('[data-ocr-start]').trigger('click')
    expect(run).toHaveBeenCalledWith([target(0), target(2)], ['eng', 'ben'])
  })

  it('offers to read again when every scan has been read, as after a wrong language', async () => {
    const edits = useEditsStore()
    edits.applyOp({ type: 'setOcrPages', pages: { 'src-0:0': page('a') } }, 'x')
    let w = mount(OcrDialog)
    await flushPromises()
    expect(w.get('[data-ocr-note]').text()).toBe('1 page will be read.')
    w.unmount()
    edits.applyOp({ type: 'setOcrPages', pages: { 'src-0:2': page('b') } }, 'x')
    w = mount(OcrDialog)
    await flushPromises()
    expect(w.get('[data-ocr-note]').text()).toContain('2 pages will be read again')
  })

  it('explains why a page in the range is skipped', async () => {
    const w = mount(OcrDialog)
    await flushPromises()
    await w.get('[data-ocr-scope="range"]').setValue(true)
    await w.get('[data-ocr-range]').setValue('1-2')
    expect(w.get('[data-ocr-note]').text()).toBe('1 page will be read. 1 page skipped: the text is already there.')
  })
})

describe('OcrBar', () => {
  it('offers on a scan and never starts by itself', async () => {
    const w = mount(OcrBar)
    await flushPromises()
    expect(w.find('[data-ocr-bar="offer"]').exists()).toBe(true)
    expect(startOcrEngine).not.toHaveBeenCalled()
    await w.get('[data-ocr-dismiss]').trigger('click')
    expect(w.find('[data-ocr-bar]').exists()).toBe(false)
  })

  it('says nothing on an ordinary document', async () => {
    client.scanInfo.mockResolvedValue({ hasText: true, scanned: false })
    const w = mount(OcrBar)
    await flushPromises()
    expect(w.find('[data-ocr-bar]').exists()).toBe(false)
  })

  it('tells the PDF worker what was added, and what undo took away', () => {
    const edits = useEditsStore()
    mount(OcrBar)
    const p = page('x')
    edits.applyOp({ type: 'setOcrPages', pages: { 'src-0:0': p } }, 'Recognize text')
    expect(client.setOcrPages).toHaveBeenLastCalledWith({ 'src-0:0': p })
    edits.undo()
    expect(client.setOcrPages).toHaveBeenLastCalledWith({ 'src-0:0': null })
    // Another edit does not send it all again.
    edits.applyOp({ type: 'setStripMetadata', strip: true }, 'x')
    expect(client.setOcrPages).toHaveBeenCalledTimes(2)
  })
})

describe('toOcrPage', () => {
  const word = (text: string, confidence: number) => ({ text, confidence, bbox: { x0: 0, y0: 0, x1: 40, y1: 20 } })
  const result = (words: unknown[]) => ({ blocks: [{ paragraphs: [{ lines: [{
    words, baseline: { x0: 0, y0: 20, x1: 100, y1: 20 }, rowAttributes: { rowHeight: 40 },
  }] }] }] }) as never
  const image = { scale: 4, toPage: [0.25, 0, 0, 0.25, 0, 0] as [number, number, number, number, number, number] }

  it('converts pixels to points and drops the noise', () => {
    const out = toOcrPage(result([word('Hello', 95), word('zq', 10), word('|', 50)]), image, ['eng'])
    expect(out.lines).toHaveLength(1)
    expect(out.lines[0]).toMatchObject({ size: 10, baseline: { x: 0, y: 5 }, dir: { x: 1, y: 0 } })
    expect(out.lines[0]!.words).toEqual([{ text: 'Hello', box: [0, 0, 10, 5], confidence: 95 }])
  })

  it('takes the size from how wide the words are, not how tall the row is', () => {
    // 40 px at 4 px a point is 10 pt across, for text 0.8 wide at size 1.
    const size = (measure: (t: string) => number, text = 'Hello') =>
      toOcrPage(result([word(text, 95)]), image, ['eng'], measure).lines[0]!.size
    expect(size(() => 0.8)).toBeCloseTo(12.5)
    // Nothing like the face it is measured with, or not one it can draw.
    expect(size(() => 0.2)).toBe(10)
    // A Bangla row is taller than its type, so less of it is within reason.
    expect(size(() => 1.6, 'সভা')).toBeCloseTo(6.25)
    expect(size(() => 1.6)).toBe(10)
    expect(size(() => 0.2, 'সভা')).toBe(7.5)
    expect(size(() => 0.8, 'سنة')).toBe(10)
  })

  it('leaves out a line that was all noise', () => {
    expect(toOcrPage(result([word('~', 20)]), image, ['eng']).lines).toEqual([])
  })
})

describe('a ruled table', () => {
  const table = { xs: [0, 100, 200], ys: [0, 50, 100] }
  const lineAt = (y: number, ...words: Array<[text: string, x: number, confidence?: number]>) => ({
    words: words.map(([text, x, confidence = 95]) => ({ text, confidence, bbox: { x0: x, y0: y, x1: x + 20, y1: y + 10 } })),
  })
  const pageOf = (...lines: unknown[]) => ({ blocks: [{ paragraphs: [{ lines }] }] }) as never
  const texts = (lines: ReturnType<typeof inCells>) => lines.map((l) => l.words.map((w) => w.text).join(' '))

  it('is put row by row where it stands, with a missed cell filled in', () => {
    // Down the columns, one line across two cells, and "7" overlooked.
    const page = pageOf(lineAt(-40, ['before', 10]), lineAt(10, ['pens', 10]), lineAt(60, ['box', 10], ['9', 110]), lineAt(140, ['after', 10]))
    expect(hasGaps(page, table)).toBe(true)
    const again = [lineAt(10, ['pans', 10], ['7', 110])] as never
    expect(texts(inCells(page, [{ table, lines: again }]))).toEqual(['before', 'pens', '7', 'box', '9', 'after'])
  })

  it('is not read twice when every cell has something in it', () => {
    expect(hasGaps(pageOf(lineAt(10, ['a', 10], ['b', 110]), lineAt(60, ['c', 10], ['d', 110])), table)).toBe(false)
    expect(hasGaps(pageOf(lineAt(10, ['a', 10], ['b', 110]), lineAt(60, ['c', 10], ['d', 110, 3])), table)).toBe(true)
  })
})
