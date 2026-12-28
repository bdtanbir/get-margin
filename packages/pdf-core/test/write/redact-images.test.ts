import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { deflateSync } from 'node:zlib'
import { fileURLToPath } from 'node:url'
import * as mupdf from 'mupdf'
import { emptyEditDocument, replay, type EditDocument } from '../../src/index.js'

/**
 * Redaction of PICTURES, which is what a scanned page is.
 *
 * Every case is one 400 x 200 picture with a chequered patch on the left,
 * which is redacted, and one on the right, which is not. What is checked is
 * not how the page looks -- a black box looks right over anything -- but the
 * pixels of every image left in the file.
 */
const file = (n: string): Uint8Array =>
  new Uint8Array(readFileSync(fileURLToPath(new URL(`../fixtures/scan-images/${n}`, import.meta.url))))
const W = 400, H = 200
const G4 = file('bilevel.g4')

const chequered = (x: number, y: number): boolean => {
  const inside = (x >= 24 && x < 176 && y >= 24 && y < 88) || (x >= 224 && x < 376 && y >= 120 && y < 184)
  return inside && ((x >> 3) + (y >> 3)) % 2 === 0
}
const GRAY = Uint8Array.from({ length: W * H }, (_, i) => (chequered(i % W, Math.floor(i / W)) ? 0 : 255))
const BITS = new Uint8Array((W / 8) * H)
GRAY.forEach((v, i) => { if (v) BITS[i >> 3]! |= 128 >> (i & 7) })

/** The fax data as a JBIG2 page: a page header and one region coded with MMR. */
function jbig2(): Uint8Array {
  const u32 = (n: number): number[] => [n >>> 24 & 255, n >>> 16 & 255, n >>> 8 & 255, n & 255]
  const size = [...u32(W), ...u32(H)]
  return new Uint8Array([
    ...u32(0), 48, 0, 1, ...u32(19), ...size, ...new Array<number>(11).fill(0),
    ...u32(1), 38, 0, 1, ...u32(18 + G4.length), ...size, ...new Array<number>(9).fill(0), 1, ...G4,
  ])
}

type Doc = mupdf.PDFDocument
const name = (d: Doc, s: string): mupdf.PDFObject => d.newName(s)
const picture = (d: Doc, data: Uint8Array, filter: string, extra: object): mupdf.PDFObject =>
  d.addRawStream(data, {
    Type: name(d, 'XObject'), Subtype: name(d, 'Image'), Width: W, Height: H, BitsPerComponent: 8,
    Filter: name(d, filter), ...extra,
  })
const jpeg = (d: Doc): mupdf.PDFObject => picture(d, file('rgb.jpg'), 'DCTDecode', { ColorSpace: name(d, 'DeviceRGB') })
const flate = (d: Doc, data: Uint8Array, extra: object): mupdf.PDFObject =>
  picture(d, new Uint8Array(deflateSync(data)), 'FlateDecode', extra)
const stencil = (d: Doc): mupdf.PDFObject => flate(d, BITS, { ImageMask: true, BitsPerComponent: 1 })

const FULL = `q ${W} 0 0 ${H} 0 0 cm /I Do Q`
const page = (d: Doc, resources: object, content: string, w = W, h = H): void => {
  d.insertPage(-1, d.addPage([0, 0, w, h], 0, d.addObject(resources), content))
}
const drawn = (make: (d: Doc) => mupdf.PDFObject) => (d: Doc): void => page(d, { XObject: { I: make(d) } }, `0 g ${FULL}`)
const form = (d: Doc, extra: object = {}): mupdf.PDFObject => d.addStream(FULL, {
  Type: name(d, 'XObject'), Subtype: name(d, 'Form'), BBox: [0, 0, W, H], Resources: { XObject: { I: jpeg(d) } }, ...extra,
})

const LEFT = [20, 20, 180, 20, 20, 92, 180, 92]

function redact(make: (d: Doc) => void, quad = LEFT): Uint8Array {
  const d = new mupdf.PDFDocument()
  make(d)
  const source = d.saveToBuffer('').asUint8Array().slice()
  d.destroy()
  const doc: EditDocument = {
    ...emptyEditDocument(),
    sources: { s: { hash: '', name: 'scan.pdf' } },
    pageOrder: ['p'],
    pages: { p: { sourceIndex: 0, sourceId: 's', rotation: 0, cropBox: null } },
    objects: {
      r: {
        id: 'r', pageId: 'p', kind: 'redaction', quads: [quad], blackBox: true,
        rect: { x: 0, y: 0, w: 0, h: 0 }, rotation: 0, z: 1, locked: false, opacity: 1,
      },
    },
    nextZ: 2,
  }
  return replay(new Map([['s', source]]), doc)
}

/** How often neighbouring pixels differ sharply, in each patch, over every image in the file. */
function patches(pdf: Uint8Array): { left: number; right: number; images: number } {
  const d = mupdf.Document.openDocument(pdf, 'application/pdf') as mupdf.PDFDocument
  const sum = { left: 0, right: 0, images: 0 }
  try {
    for (let i = 1; i < d.countObjects(); i++) {
      const ref = d.newIndirect(i)
      if (!ref.isStream() || ref.get('Subtype').toString() !== '/Image') continue
      sum.images++
      const pixmap = d.loadImage(ref).toPixmap()
      const px = pixmap.getPixels(), stride = pixmap.getStride(), n = pixmap.getNumberOfComponents()
      const count = (x0: number, y0: number, x1: number, y1: number): number => {
        let edges = 0
        for (let y = y0; y < y1; y += 4) {
          for (let x = x0 + 1; x < x1; x++) {
            // In any channel: black in a CMYK picture is only in the fourth.
            for (let k = 0; k < n; k++) {
              if (Math.abs(px[y * stride + x * n + k]! - px[y * stride + (x - 1) * n + k]!) > 60) { edges++; break }
            }
          }
        }
        return edges
      }
      sum.left += count(26, 26, 174, 86)
      sum.right += count(226, 122, 374, 182)
    }
  } finally {
    d.destroy()
  }
  return sum
}

describe('redacting a scanned page', () => {
  it.each<[string, (d: Doc) => void]>([
    ['JPEG', drawn(jpeg)],
    ['grey JPEG', drawn((d) => picture(d, file('gray.jpg'), 'DCTDecode', { ColorSpace: name(d, 'DeviceGray') }))],
    ['CMYK JPEG', drawn((d) => picture(d, file('cmyk.jpg'), 'DCTDecode', {
      ColorSpace: name(d, 'DeviceCMYK'), Decode: [1, 0, 1, 0, 1, 0, 1, 0],
    }))],
    ['PNG-style', drawn((d) => flate(d, GRAY, { ColorSpace: name(d, 'DeviceGray') }))],
    ['indexed colour', drawn((d) => flate(d, GRAY.map((v) => v & 1), {
      ColorSpace: [name(d, 'Indexed'), name(d, 'DeviceRGB'), 1, d.newByteString(new Uint8Array([0, 0, 0, 255, 255, 255]))],
    }))],
    ['black and white', drawn((d) => flate(d, BITS, { ColorSpace: name(d, 'DeviceGray'), BitsPerComponent: 1 }))],
    ['stencil', drawn(stencil)],
    ['JPEG 2000', drawn((d) => picture(d, file('rgb.jp2'), 'JPXDecode', { ColorSpace: name(d, 'DeviceRGB') }))],
    ['CCITT fax', drawn((d) => picture(d, G4, 'CCITTFaxDecode', {
      ColorSpace: name(d, 'DeviceGray'), BitsPerComponent: 1, DecodeParms: { K: -1, Columns: W, Rows: H, BlackIs1: true },
    }))],
    ['JBIG2', drawn((d) => picture(d, jbig2(), 'JBIG2Decode', { ColorSpace: name(d, 'DeviceGray'), BitsPerComponent: 1 }))],
    ['picture shown through a soft mask', drawn((d) => flate(d, new Uint8Array(W * H), {
      ColorSpace: name(d, 'DeviceGray'),
      SMask: flate(d, GRAY.map((v) => 255 - v), { ColorSpace: name(d, 'DeviceGray') }),
    }))],
    ['picture shown through a stencil', drawn((d) => flate(d, new Uint8Array(W * H), {
      ColorSpace: name(d, 'DeviceGray'), Mask: stencil(d),
    }))],
    ['photo with its letters in a layer of their own', (d) =>
      page(d, { XObject: { I: jpeg(d), M: stencil(d) } }, `${FULL} 0 g ${FULL.replace('/I', '/M')}`)],
    ['picture inside a form', (d) => page(d, { XObject: { F: form(d) } }, '/F Do')],
    ['picture drawn twice', (d) => page(d, { XObject: { I: jpeg(d) } }, `${FULL} ${FULL}`)],
  ])('takes the pixels out of a %s', (_kind, make) => {
    const { left, right, images } = patches(redact(make))
    expect(images).toBeGreaterThan(0)
    expect(left).toBe(0)
    // And only those: the other patch is as it was.
    expect(right).toBeGreaterThanOrEqual(270)
  })

  it('takes them out of a picture that lies on its side', () => {
    const out = redact(
      (d) => page(d, { XObject: { I: jpeg(d) } }, `q 0 ${W} ${-H} 0 ${H} 0 cm /I Do Q`, H, W),
      [20, 220, 92, 220, 20, 380, 92, 380],
    )
    expect(patches(out)).toMatchObject({ left: 0, right: 270 })
  })

  it('erases along a tilted line and leaves what is above and below it', () => {
    // From the top left patch down to the right, clear of the other one --
    // though the upright box around it covers most of that.
    const out = redact(drawn(jpeg), [0, 60, 400, 90, 0, 72, 400, 102])
    const got = patches(out)
    expect(got.right).toBe(270)
    expect(got.left).toBeGreaterThan(50)
    expect(got.left).toBeLessThan(270)
  })

  it('puts a rewritten scan back into JPEG, with nothing of the old pixels', () => {
    // Paper grain, which does not pack without loss.
    const grainy = (d: Doc): mupdf.PDFObject => {
      const px = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, [0, 0, W, H], false)
      const data = px.getPixels()
      let seed = 7
      for (let i = 0; i < data.length; i++) {
        seed = (seed * 1103515245 + 12345) & 0x7fffffff
        data[i] = Math.max(0, GRAY[Math.floor(i / 3)]! - ((seed >> 8) % 10))
      }
      return picture(d, px.asJPEG(80).slice(), 'DCTDecode', { ColorSpace: name(d, 'DeviceRGB') })
    }
    const out = redact(drawn(grainy))
    expect(patches(out).left).toBe(0)
    expect(patches(out).right).toBeGreaterThan(100)
    const d = mupdf.Document.openDocument(out, 'application/pdf') as mupdf.PDFDocument
    const filters: string[] = []
    for (let i = 1; i < d.countObjects(); i++) {
      const ref = d.newIndirect(i)
      if (ref.isStream() && String(ref.get('Subtype')) === '/Image') filters.push(String(ref.get('Filter')))
    }
    d.destroy()
    expect(filters).toEqual(['/DCTDecode'])
    expect(out.length).toBeLessThan((W * H * 3) / 3)
  })

  it('drops the small copy of the page kept as its thumbnail', () => {
    const out = redact((d) => { drawn(jpeg)(d); d.findPage(0).put('Thumb', jpeg(d)) })
    expect(patches(out)).toMatchObject({ left: 0, images: 1 })
  })

  // MuPDF leaves the pixels in these, under a black box that looks right.
  it.each<[string, (d: Doc) => void]>([
    ['a pattern', (d) => page(d, {
      Pattern: { P: form(d, { Type: name(d, 'Pattern'), PatternType: 1, PaintType: 1, TilingType: 1, XStep: W, YStep: H }) },
    }, `/Pattern cs /P scn 0 0 ${W} ${H} re f`)],
    ['a soft mask of the page', (d) => page(d, {
      ExtGState: { G: { SMask: { S: name(d, 'Luminosity'), G: form(d, { Group: { S: name(d, 'Transparency'), CS: name(d, 'DeviceGray') } }) } } },
    }, `/G gs 1 0 0 rg 0 0 ${W} ${H} re f`)],
    ['a stamp', (d) => {
      page(d, {}, '')
      d.findPage(0).put('Annots', [d.addObject({
        Type: name(d, 'Annot'), Subtype: name(d, 'Stamp'), Rect: [0, 0, W, H], F: 4, AP: { N: form(d) },
      })])
    }],
  ])('refuses when the picture is %s', (_kind, make) => {
    expect(() => redact(make)).toThrow(/cannot be redacted safely/)
  })

  it('does not refuse a part of the picture with nothing in it', () => {
    expect(() => redact(drawn(jpeg), [200, 20, 390, 20, 200, 90, 390, 90])).not.toThrow()
  })
})
