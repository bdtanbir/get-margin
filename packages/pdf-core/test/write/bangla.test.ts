import { readFileSync } from 'node:fs'
import * as hb from 'harfbuzzjs'
import { describe, expect, it } from 'vitest'
import * as mupdf from 'mupdf'
import { PDFDocument } from 'pdf-lib'
import { buildQuadIndex, emptyEditDocument, PdfDocument, replay, type EditObject } from '../../src/index.js'
import { createMeasurer } from '../../src/write/fonts.js'
import { glyphCount, withLetters } from '../../src/write/letterFont.js'
import { runsAdvance, truncateRuns } from '../../src/write/patchRuns.js'
import { letters, shape } from '../../src/write/shape.js'

const face = (file: string): Uint8Array =>
  new Uint8Array(readFileSync(new URL(`../../../../apps/web/public/fonts/${file}.ttf`, import.meta.url)))
const SANS = 'Noto Sans Bengali', SERIF = 'Noto Serif Bengali'
const FONTS = new Map([
  [SANS, face('NotoSansBengali-400')], [`${SANS} 700`, face('NotoSansBengali-700')],
  [SERIF, face('NotoSerifBengali-400')],
])

const LINES = [
  'আমার সোনার বাংলা, আমি তোমায় ভালোবাসি।',
  'ক্ষুদ্র কৃষকের জন্য বিজ্ঞপ্তি: ৪৮,৭৫০ টাকা',
  'কর্তৃপক্ষ স্ত্রী দুর্গা চাঁদ উৎসব শ্রদ্ধা রূপ হৃদয়',
  'কৌতূহল নৌকা বৌ কোনো মৌলিক দৈনিক',
  'Office at ২৭ লেক রোড, Dhaka (ঢাকা) or call',
]

async function exported(text: string, over: Record<string, unknown> = {}): Promise<Uint8Array> {
  const blank = await PDFDocument.create()
  blank.addPage([600, 400])
  const object = {
    id: 'a', pageId: 'p', kind: 'text', text, fontFamily: SANS, fontSize: 18, color: [0, 0, 0], align: 'left',
    rect: { x: 30, y: 200, w: 540, h: 150 }, rotation: 0, z: 1, locked: false, opacity: 1, ...over,
  } as unknown as EditObject
  return replay(new Map([['s', await blank.save()]]), {
    ...emptyEditDocument(), sources: { s: { hash: '', name: 'a' } }, pageOrder: ['p'],
    pages: { p: { sourceIndex: 0, sourceId: 's', rotation: 0, cropBox: null } }, objects: { a: object },
  }, { fonts: FONTS })
}
const read = (bytes: Uint8Array): string[] => buildQuadIndex(PdfDocument.open(bytes), 0).lines.map((l) => l.text)

describe('letters', () => {
  it('keeps joined letters and their signs together, and everything else apart', () => {
    expect(letters('ক্ষুদ্র কি')).toEqual(['ক্ষু', 'দ্র', ' ', 'কি'])
    expect(letters('স্ত্রী চাঁদ')).toEqual(['স্ত্রী', ' ', 'চাঁ', 'দ'])
    expect(letters('a😀é')).toEqual(['a', '😀', 'é'])
    for (const l of LINES) expect(letters(l).join('')).toBe(l)
  })

  it('is what a line is cut and spaced by', () => {
    const run = { text: 'ক্ষুদ্র', weight: 400, italic: false, scale: 1, rise: 0, color: [0, 0, 0] as [number, number, number] }
    expect(truncateRuns([run], 1)[0]!.text).toBe('ক্ষু')
    expect(runsAdvance([run], 10, 3, () => 0)).toBe(3)
  })
})

describe('writing Bangla', () => {
  /** The same words given to HarfBuzz itself: every glyph has to land in the same place. */
  it.each([...FONTS.keys()])('joins letters as HarfBuzz does, in %s', (key) => {
    const bytes = FONTS.get(key)!
    const face = new hb.Face(new hb.Blob(bytes)), font = new hb.Font(face)
    const consonants = [...'কখগঘঙচছজঝঞটঠডঢণতথদধনপফবভমযরলশষসহ', 'য়'], signs = ['', 'া', 'ি', 'ু', 'ৃ', 'ে', 'ো', 'ৌ', 'ঁ', 'ং']
    const words = [...LINES.join(' ').match(/[\u0964\u0980-\u09FF]+/gu)!, 'র\u200C্যাব', 'র\u200D্যাব', 'লক্ষ্মী', 'ি']
    consonants.forEach((a, i) => consonants.forEach((b, j) => {
      words.push(`${a}্${b}${signs[(i + j) % signs.length]}${consonants[(i * 7 + j) % consonants.length]}`)
    }))
    const order = (a: number[], b: number[]): number => a[0]! - b[0]! || a[1]! - b[1]!
    for (const word of words) {
      const buffer = new hb.Buffer()
      buffer.addText(word)
      buffer.setDirection(hb.Direction.LTR)
      buffer.setScript('Beng')
      hb.shape(font, buffer)
      const at = buffer.getGlyphPositions()
      let pen = 0
      const wanted = buffer.getGlyphInfos().map((g, i) => {
        const p = [g.codepoint, pen + at[i]!.xOffset, at[i]!.yOffset]
        pen += at[i]!.xAdvance
        return p
      })
      const { letters: shaped, upem } = shape(bytes, word)
      let x = 0
      const got = shaped.flatMap((l) => {
        const parts = l.parts.map((p) => [p.gid, x + p.x, p.y].map((n, i) => (i ? Math.round((n * face.upem) / upem) + 0 : n)))
        x += l.advance
        return parts
      })
      expect([got.sort(order), Math.round((x * face.upem) / upem)], word).toEqual([wanted.sort(order), pen])
    }
  })

  it.each([SANS, SERIF])('copies back out of the file exactly as typed, in %s', async (fontFamily) => {
    expect(read(await exported(LINES.join('\n'), { fontFamily }))).toEqual(LINES)
  })

  it('copies back out of a bold and a letter-spaced line too', async () => {
    expect(read(await exported(LINES[2]!, { weight: 700 }))).toEqual([LINES[2]])
    expect(read(await exported('ক্ষুদ্র কৃষকের', { letterSpacing: 1 }))).toEqual(['ক্ষুদ্র কৃষকের'])
  })

  it('draws the vowel of কি before its consonant, and ক্ষ as one shape', () => {
    const { letters: [ki] } = shape(FONTS.get(SANS)!, 'কি')
    const { letters: [i] } = shape(FONTS.get(SANS)!, 'ি')
    const { letters: [ksha] } = shape(FONTS.get(SANS)!, 'ক্ষ')
    expect(ki!.parts).toHaveLength(2)
    expect(i!.parts.map((p) => p.gid)).toContain(ki!.parts[0]!.gid)
    expect(ksha!.parts).toHaveLength(1)
  })

  it('draws the same picture as the pieces placed one by one', async () => {
    const text = 'ক্ষুদ্র কৌতূহল স্ত্রী র্তৃ চাঁদ'
    const bytes = FONTS.get(SANS)!
    const { letters: shaped, upem } = shape(bytes, text)
    const pieces = new mupdf.Text(), font = new mupdf.Font('x', bytes)
    let pen = 0
    for (const l of shaped) {
      for (const p of l.parts) {
        pieces.showGlyph(font, [40, 0, 0, -40, 20 + ((pen + p.x) / upem) * 40, 60 - (p.y / upem) * 40], p.gid, 0)
      }
      pen += l.advance
    }
    const made = withLetters(bytes, shaped, [])
    const whole = new mupdf.Text(), own = new mupdf.Font('y', made), first = glyphCount(bytes)
    pen = 0
    shaped.forEach((l, i) => {
      whole.showGlyph(own, [40, 0, 0, -40, 20 + (pen / upem) * 40, 60], first + i, 0)
      expect(own.advanceGlyph(first + i)).toBeCloseTo(l.advance / upem, 4)
      pen += l.advance
    })
    const draw = (t: mupdf.Text): Uint8Array => {
      const pix = new mupdf.Pixmap(mupdf.ColorSpace.DeviceGray, [0, 0, 600, 100], false)
      pix.clear(255)
      const device = new mupdf.DrawDevice(mupdf.Matrix.identity, pix)
      device.fillText(t, mupdf.Matrix.identity, mupdf.ColorSpace.DeviceGray, [0], 1)
      device.close()
      return pix.getPixels().slice()
    }
    const a = draw(pieces), b = draw(whole)
    expect(a.filter((v) => v < 128).length).toBeGreaterThan(1000)
    // Pieces are rounded to the pixel grid one by one, so edges may differ.
    expect(a.filter((v, i) => Math.abs(v - b[i]!) > 128).length).toBeLessThan(a.filter((v) => v < 128).length * 0.02)
  })

  it('measures what it draws', () => {
    const { letters: shaped, upem } = shape(FONTS.get(SANS)!, 'কোনো')
    const wide = shaped.reduce((n, l) => n + l.advance, 0) / upem
    expect(createMeasurer(FONTS)('কোনো', SANS, 20)).toBeCloseTo(wide * 20, 4)
  })

  it('embeds only the letters used', async () => {
    expect((await exported(LINES.join('\n'))).length).toBeLessThan(40_000)
  })

  it('is redacted like any other text', async () => {
    const bytes = await exported('গোপন টাকা')
    const line = buildQuadIndex(PdfDocument.open(bytes), 0).lines[0]!
    const out = replay(new Map([['s', bytes]]), {
      ...emptyEditDocument(), sources: { s: { hash: '', name: 'a' } }, pageOrder: ['p'],
      pages: { p: { sourceIndex: 0, sourceId: 's', rotation: 0, cropBox: null } },
      objects: { r: {
        id: 'r', pageId: 'p', kind: 'redaction', quads: line.chars.slice(0, 4).map((c) => [...c.quad]), blackBox: true,
        rect: { x: 0, y: 0, w: 0, h: 0 }, rotation: 0, z: 1, locked: false, opacity: 1,
      } as unknown as EditObject },
    })
    expect(read(out).join('').trim()).toBe('টাকা')
  })
})
