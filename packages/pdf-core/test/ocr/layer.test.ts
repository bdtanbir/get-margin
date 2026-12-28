import { describe, it, expect, beforeAll } from 'vitest'
import { readFileSync } from 'node:fs'
import * as mupdf from 'mupdf'
import { generateFixtures, fixturePath, type FixtureName } from '../fixtures/index.js'
import {
  PdfDocument, buildQuadIndex, emptyEditDocument, evenLighting, findInPage, hashText, isUneven, nativeCharCount,
  ocrImage, ocrKey, renderPage, replay, type EditDocument, type OcrPage,
} from '../../src/index.js'

beforeAll(async () => { await generateFixtures() }, 60_000)
const bytes = (n: FixtureName): Uint8Array => new Uint8Array(readFileSync(fixturePath(n)))

const BANGLA = 'বার্ষিক সভার বিজ্ঞপ্তি'

/** Two level lines and one running down the page, in page space. */
const LAYER: OcrPage = {
  languages: ['eng', 'ben'],
  lines: [
    {
      words: [
        { text: 'Quarterly', box: [40, 88, 100, 102], confidence: 96 },
        { text: 'report', box: [106, 88, 150, 102], confidence: 95 },
      ],
      baseline: { x: 40, y: 100 }, dir: { x: 1, y: 0 }, size: 14,
    },
    {
      words: BANGLA.split(' ').map((text, i) => ({
        text, box: [40 + i * 60, 128, 92 + i * 60, 142] as [number, number, number, number], confidence: 90,
      })),
      baseline: { x: 40, y: 140 }, dir: { x: 1, y: 0 }, size: 14,
    },
    {
      words: [{ text: 'sideways', box: [198, 160, 212, 230], confidence: 90 }],
      baseline: { x: 200, y: 160 }, dir: { x: 0, y: 1 }, size: 14,
    },
  ],
}

function editDoc(sourceIndex: number, more: Partial<EditDocument> = {}): EditDocument {
  return {
    ...emptyEditDocument(),
    sources: { 'src-0': { hash: 'h', name: 'a.pdf' } },
    pageOrder: ['p0'],
    pages: { p0: { sourceId: 'src-0', sourceIndex, rotation: 0, cropBox: null } },
    ocr: { [ocrKey('src-0', sourceIndex)]: LAYER },
    ...more,
  } as EditDocument
}

function viewer(name: FixtureName, page: number, layer = true) {
  const doc = PdfDocument.open(bytes(name))
  try {
    if (layer) doc.addOcrLayer(page, LAYER)
    return { index: buildQuadIndex(doc, page), picture: renderPage(doc, page, 1).rgba }
  } finally { doc.close() }
}

function exported(pdf: Uint8Array, page = 0) {
  const doc = PdfDocument.open(pdf)
  try { return buildQuadIndex(doc, page) } finally { doc.close() }
}

const PAGES: Array<[string, FixtureName, number]> = [
  ['upright', 'rotated', 0], ['turned 90', 'rotated', 1], ['turned 180', 'rotated', 2],
  ['turned 270', 'rotated', 3], ['cropped', 'offset-cropbox', 0],
]

describe('the recognised text layer', () => {
  it.each(PAGES)('lands on the words it was read from: %s page', (_n, name, page) => {
    const { index } = viewer(name, page)
    for (const line of LAYER.lines) {
      const text = line.words.map((w) => w.text).join(' ')
      const found = index.lines.find((l) => l.text === text)
      expect(found, text).toBeDefined()
      const x0 = Math.min(...line.words.map((w) => w.box[0])), x1 = Math.max(...line.words.map((w) => w.box[2]))
      const y0 = Math.min(...line.words.map((w) => w.box[1])), y1 = Math.max(...line.words.map((w) => w.box[3]))
      const got = found!.bbox
      for (const [a, b] of [[got[0], x0], [got[1], y0], [got[2], x1], [got[3], y1]]) {
        expect(Math.abs(a! - b!)).toBeLessThan(4)
      }
    }
  })

  it.each(PAGES)('draws nothing: %s page', (_n, name, page) => {
    expect(viewer(name, page).picture).toEqual(viewer(name, page, false).picture)
  })

  // An edit names its line by number; the export looks that number up.
  it.each(PAGES)('gives the export the same lines as the viewer: %s page', (_n, name, page) => {
    const out = exported(replay(new Map([['src-0', bytes(name)]]), editDoc(page)))
    const seen = viewer(name, page).index
    expect(out.lines.map((l) => l.text)).toEqual(seen.lines.map((l) => l.text))
    out.lines.forEach((l, i) => l.bbox.forEach((v, k) => expect(v).toBeCloseTo(seen.lines[i]!.bbox[k]!, 1)))
  })

  it('stays on the words when the user also turns and crops the page', () => {
    const doc = editDoc(0)
    doc.pages.p0 = { ...doc.pages.p0!, rotation: 90, cropBox: [10, 10, 300, 700] }
    const texts = exported(replay(new Map([['src-0', bytes('rotated')]]), doc)).lines.map((l) => l.text)
    expect(texts).toContain('Quarterly report')
  })

  it('is written once when a page appears twice', () => {
    const doc = editDoc(0)
    doc.pageOrder = ['p0', 'p1']
    doc.pages.p1 = { ...doc.pages.p0! }
    const pdf = replay(new Map([['src-0', bytes('simple-text')]]), doc)
    for (const page of [0, 1]) {
      expect(exported(pdf, page).lines.filter((l) => l.text === 'Quarterly report')).toHaveLength(1)
    }
  })

  // Preview reads a line tilted by a hair as separate words in any order.
  it('straightens a line that is off by a pixel, and leaves a real tilt', () => {
    const tilted = (slope: number): number => {
      const doc = PdfDocument.open(bytes('simple-text'))
      try {
        const n = Math.hypot(1, slope)
        doc.addOcrLayer(0, { ...LAYER, lines: [{ ...LAYER.lines[0]!, dir: { x: 1 / n, y: slope / n } }] })
        const { chars } = buildQuadIndex(doc, 0).lines.at(-1)!
        return chars.at(-1)!.quad[5]! - chars[0]!.quad[5]!
      } finally { doc.close() }
    }
    expect(tilted(0.01)).toBe(0)
    expect(tilted(-0.01)).toBe(0)
    expect(tilted(0.1)).toBeGreaterThan(8)
  })

  it('keeps the size of a Bangla line, in a box its signs fit in', () => {
    const { lines } = viewer('simple-text', 0).index
    const bangla = lines.find((l) => l.text.includes('সভার'))!, latin = lines.find((l) => l.text.startsWith('Quarterly'))!
    expect(bangla.size).toBeCloseTo(14, 1)
    expect(latin.size).toBeCloseTo(14, 1)
    // The baseline is at 140.
    const [, top, , , , bottom] = bangla.chars[0]!.quad
    expect(top).toBeLessThan(140 - 14)
    expect(bottom).toBeGreaterThan(140 + 14 * 0.39)
    expect(latin.chars[0]!.quad[5] - latin.chars[0]!.quad[1]).toBeCloseTo(14, 1)
  })

  it.each(['সভায়', 'বন্ধু', 'কর্তৃ', 'চাঁদ', 'হৃদয়'])('leaves no gap in the box of %s, wherever its signs are', (text) => {
    const w = text.normalize('NFC')
    const doc = PdfDocument.open(bytes('simple-text'))
    try {
      const word = (t: string, x0: number, x1: number) =>
        ({ text: t, box: [x0, 100, x1, 114] as [number, number, number, number], confidence: 90 })
      const line = (words: ReturnType<typeof word>[]) =>
        ({ words, baseline: { x: 40, y: 112 }, dir: { x: 1, y: 0 }, size: 14 })
      // In the middle of a line, and at its end.
      doc.addOcrLayer(0, { languages: ['ben'], lines: [
        line([word('ক', 20, 34), word(w, 40, 100), word('পর', 110, 140)]),
        { ...line([word('পর', 10, 34), word(w, 40, 100)]), baseline: { x: 40, y: 212 } },
      ] })
      const found = buildQuadIndex(doc, 0).lines.filter((l) => l.text.includes(w))
      expect(found).toHaveLength(2)
      for (const { text: all, chars } of found) {
        const quads = chars.slice(all.indexOf(w), all.indexOf(w) + w.length).map((c) => c.quad)
        expect(quads[0]![0]).toBeCloseTo(40, 0)
        expect(quads.at(-1)![2]).toBeCloseTo(100, 0)
        for (let i = 1; i < quads.length; i++) expect(quads[i]![0]).toBeCloseTo(quads[i - 1]![2], 1)
      }
    } finally { doc.close() }
  })

  it('finds a Bangla word', () => {
    expect(findInPage(viewer('simple-text', 0).index, 'সভার', {})).toHaveLength(1)
  })

  it('survives being saved, reopened and saved again', () => {
    const once = replay(new Map([['src-0', bytes('simple-text')]]), editDoc(0))
    const raw = mupdf.Document.openDocument(once, 'application/pdf') as mupdf.PDFDocument
    const twice = new Uint8Array(raw.saveToBuffer('compress,garbage=compact').asUint8Array())
    raw.destroy()
    expect(exported(twice).lines.map((l) => l.text)).toContain(BANGLA)
  })

  it('leaves a document with nothing recognised byte for byte alone', () => {
    const src = bytes('simple-text')
    expect(replay(new Map([['src-0', src]]), editDoc(0, { ocr: {} }))).toEqual(src)
    // Nor does text recognised on a page that has since been deleted count.
    expect(replay(new Map([['src-0', src]]), editDoc(0, { ocr: { 'src-0:7': LAYER } }))).toEqual(src)
  })

  it('is not counted as text the page came with', () => {
    const own = nativeCharCount(viewer('simple-text', 0, false).index)
    expect(own).toBeGreaterThan(0)
    expect(nativeCharCount(viewer('simple-text', 0).index, LAYER)).toBe(own)
  })
})

describe('ocrImage', () => {
  it.each([0, 90, 180, 270])('maps its pixels back to the page, turned %i', (rotation) => {
    const doc = PdfDocument.open(bytes('rotated'))
    try {
      const img = ocrImage(doc, 1, rotation)
      const box = doc.pageGeometry(1)
      const at = (x: number, y: number) => {
        const [a, b, c, d, e, f] = img.toPage
        return [a * x + c * y + e, b * x + d * y + f]
      }
      const xs = [at(0, 0), at(img.width, img.height)]
      const w = Math.abs(xs[0]![0]! - xs[1]![0]!), h = Math.abs(xs[0]![1]! - xs[1]![1]!)
      const cw = box.cropBox[2] - box.cropBox[0], ch = box.cropBox[3] - box.cropBox[1]
      expect(w).toBeCloseTo(ch, 0); expect(h).toBeCloseTo(cw, 0)
      expect(Math.min(xs[0]![0]!, xs[1]![0]!)).toBeCloseTo(0, 0)
      expect(Math.min(xs[0]![1]!, xs[1]![1]!)).toBeCloseTo(0, 0)
      expect(new TextDecoder().decode(img.bytes.subarray(0, 2))).toBe('P5')
    } finally { doc.close() }
  })
})

describe('evenLighting', () => {
  const w = 600, h = 800
  /** Ink bars every 40 rows, on paper as bright as `paper` says. */
  const page = (paper: (x: number) => number): Uint8Array => {
    const g = new Uint8Array(w * h)
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      g[y * w + x] = paper(x) * (y % 40 < 4 && x % 20 < 12 ? 0.3 : 1)
    }
    return g
  }
  it('is wanted for a shadow, and not for an evenly lit page', () => {
    expect(isUneven(page(() => 240), w, h)).toBe(false)
    expect(isUneven(page((x) => 80 + (160 * x) / w), w, h)).toBe(true)
  })
  it('separates ink from paper across a shadow', () => {
    const out = evenLighting(page((x) => 80 + (160 * x) / w), w, h)
    for (const x of [102, 302, 502]) {
      expect(out[401 * w + x]).toBeLessThan(100)
      expect(out[420 * w + x]).toBeGreaterThan(200)
    }
  })
})

describe('editing a scanned page', () => {
  it.each<[string, number | undefined]>([
    ['one line', undefined],
    ['a paragraph', 1],
  ])('leaves none of the old words in the file: %s', (_what, second) => {
    const sources = new Map([['src-0', bytes('simple-text')]])
    const base: EditDocument = {
      ...emptyEditDocument(),
      sources: { 'src-0': { hash: '', name: 'a.pdf' } },
      pageOrder: ['p0'],
      pages: { p0: { sourceIndex: 0, sourceId: 'src-0', rotation: 0, cropBox: null } },
      ocr: { [ocrKey('src-0', 0)]: LAYER },
    }
    const read = (pdf: Uint8Array) => {
      const d = PdfDocument.open(pdf)
      try { return buildQuadIndex(d, 0).lines } finally { d.close() }
    }
    const lines = read(replay(sources, base))
    const at = lines.findIndex((l) => l.text === 'Quarterly report')
    expect(lines[at]!.hidden).toBe(true)
    // Whatever each word was stretched by to fit.
    expect(lines[at]!.size).toBeCloseTo(14, 1)
    expect(lines[at]!.spans).toBeUndefined()
    const own = (i: number) => (
      { lineIndex: i, originalHash: hashText(lines[i]!.text), originalText: lines[i]!.text })
    const inter = new Uint8Array(readFileSync(
      new URL('../../../../apps/web/public/fonts/Inter-400.ttf', import.meta.url)))
    const out = replay(sources, {
      ...base,
      objects: {
        e: {
          id: 'e', pageId: 'p0', kind: 'textPatch', ...own(at), text: 'Yearly summary', fontFamily: 'Inter',
          fontSize: 14, color: [0, 0, 0], background: [1, 1, 1], backgroundConfidence: 1, fit: 'overflow',
          rect: { x: 40, y: 88, w: 110, h: 14 }, rotation: 0, z: 1, locked: false, opacity: 1,
          ...(second ? { paragraph: { lines: [own(at + second)], width: 0, leading: 1.2, indent: 0 } } : {}),
        },
      },
      nextZ: 2,
    }, { fonts: new Map([['Inter', inter]]) })
    const text = read(out).map((l) => l.text).join('\n')
    expect(text).toContain('Yearly summary')
    expect(text).not.toMatch(/Quarterly|report/)
    expect(text.includes('বার্ষিক')).toBe(!second)
  })
})
