import { readFileSync } from 'node:fs'
import * as mupdf from 'mupdf'
import { describe, expect, it } from 'vitest'
import { PdfDocument } from '../../src/engine.js'
import { ocrImage, withSignsBack } from '../../src/ocr/image.js'
import { withoutFaintness } from '../../src/ocr/faint.js'
import { takeTaka } from '../../src/ocr/taka.js'

const W = 1600, H = 200
const face = (name: string): mupdf.Font =>
  new mupdf.Font(name, readFileSync(new URL(`../../../../apps/web/public/fonts/${name}.ttf`, import.meta.url)))

/** Text as grey pixels, black on white unless told otherwise. */
function drawn(text: string, font: mupdf.Font, size = 44, ink = 0): Uint8Array {
  const pixmap = new mupdf.Pixmap(mupdf.ColorSpace.DeviceGray, [0, 0, W, H], false)
  pixmap.clear(255)
  const line = new mupdf.Text()
  line.showString(font, [size, 0, 0, -size, 40, 120], text)
  const device = new mupdf.DrawDevice(mupdf.Matrix.identity, pixmap)
  device.fillText(line, mupdf.Matrix.identity, mupdf.ColorSpace.DeviceGray, [ink], 1)
  device.close()
  return pixmap.getPixels().slice()
}

describe('takeTaka', () => {
  const faces = ['NotoSansBengali-400', 'NotoSansBengali-700', 'NotoSerifBengali-400'].map(face)

  it('takes the sign out and leaves the amount', () => {
    for (const font of faces) {
      const grey = drawn('৳  500  ৳', font)
      const signs = takeTaka(grey, W, H)
      expect(signs).toHaveLength(2)
      expect(takeTaka(grey, W, H)).toHaveLength(0)
      expect(grey.some((v) => v < 100)).toBe(true)
    }
  })

  it('is not taken in by the Bangla eight or by letters', () => {
    for (const font of faces) expect(takeTaka(drawn('৮১,২৫০ ৮ ৮৮ ০১২৩৪৫৬৭৯', font), W, H)).toHaveLength(0)
    for (const name of ['Arimo-400', 'Tinos-400', 'Tinos-700', 'Cousine-400', 'Gelasio-400']) {
      expect(takeTaka(drawn('abdhkt bBt5 $£€¥ 68 &', face(name)), W, H), name).toHaveLength(0)
    }
  })

  it('can put back what was no sign after all', () => {
    const before = drawn('৳', faces[0]!)
    const grey = before.slice()
    const taka = takeTaka(grey, W, H)
    const image = { bytes: grey, width: W, height: H, scale: 1, toPage: [1, 0, 0, 1, 0, 0] as [number, number, number, number, number, number], sideways: false, tables: [], taka, headlines: [] }
    const back = withSignsBack(image, taka)
    expect(back.taka).toEqual([])
    expect(back.bytes).toEqual(before)
  })
})

describe('withoutFaintness', () => {
  const font = face('Tinos-400')
  const darkest = (grey: Uint8Array): number => grey.reduce((a, b) => Math.min(a, b), 255)

  it('makes pale print dark, and leaves dark print alone', () => {
    expect(darkest(withoutFaintness(drawn('Low contrast', font, 44, 0.68), W, H))).toBeLessThan(40)
    const dark = drawn('Contrast', font)
    expect(withoutFaintness(dark, W, H)).toBe(dark)
  })

  it('leaves a tinted panel and what shows through from the back', () => {
    const panel = new Uint8Array(W * H).fill(255)
    for (let y = 40; y < 160; y++) panel.fill(180, y * W + 100, y * W + 900)
    const after = withoutFaintness(panel, W, H)
    expect(after[100 * W + 500]).toBe(180)
    const ghost = drawn('Other side', font, 44, 0.88)
    expect(withoutFaintness(ghost, W, H)).toBe(ghost)
  })
})

it('leaves the fields of a form out of the picture', () => {
  const doc = new mupdf.PDFDocument()
  const page = doc.addPage([0, 0, 300, 300], 0, doc.newDictionary(), '')
  doc.insertPage(-1, page)
  const box = doc.addStream('0 0 0 rg 0 0 100 40 re f', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 100, 40] })
  const field = doc.addObject({ Type: 'Annot', Subtype: 'Widget', FT: 'Tx', T: '(name)', F: 4, Rect: [50, 50, 150, 90], AP: { N: box } })
  doc.findPage(0).put('Annots', [field])
  doc.getTrailer().get('Root').put('AcroForm', { Fields: [field] })
  const image = ocrImage(PdfDocument.open(doc.saveToBuffer('').asUint8Array().slice()), 0)
  expect(image.bytes.subarray(-image.width * image.height).some((v) => v < 200)).toBe(false)
})
