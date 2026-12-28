import { describe, it, expect } from 'vitest'
import * as mupdf from 'mupdf'
import { ocrImage, PdfDocument } from '../../src/index.js'
import { findSkew } from '../../src/ocr/skew.js'

const WORDS = 'The annual meeting of all members will be held in the main hall on Friday'.split(' ')
/** Each line different, as in a real page: the same one over and over lines up in columns too. */
const line = (i: number): string => WORDS.map((_, k) => WORDS[(k * (1 + (i % 5)) + i * 3) % WORDS.length]).join(' ').slice(0, 58 + (i * 7) % 9)

/** A page of text turned clockwise about its middle, on paper of the shape it needs. */
function page(degrees: number, content?: string): PdfDocument {
  const d = new mupdf.PDFDocument()
  const lying = Math.abs(degrees % 180) > 45 && Math.abs(degrees % 180) < 135
  const [w, h] = lying ? [842, 595] : [595, 842]
  const r = (-degrees * Math.PI) / 180
  const c = Math.cos(r).toFixed(6), s = Math.sin(r).toFixed(6), m = (-Math.sin(r)).toFixed(6)
  const font = d.addSimpleFont(new mupdf.Font('Helvetica'), 'Latin')
  const lines = Array.from({ length: 22 }, (_, i) => `1 0 0 1 90 ${730 - i * 26} Tm (${line(i)}) Tj`).join('\n')
  d.insertPage(-1, d.addPage([0, 0, w, h], 0, d.addObject({ Font: { F: font } }),
    `1 0 0 1 ${w / 2} ${h / 2} cm ${c} ${s} ${m} ${c} 0 0 cm 1 0 0 1 -297.5 -421 cm ` +
    (content ?? `BT /F 13 Tf ${lines} ET`)))
  const bytes = d.saveToBuffer('').asUint8Array().slice()
  d.destroy()
  return PdfDocument.open(bytes)
}
/** How far the picture was turned from the page, clockwise. */
const turned = (m: number[]): number => (-Math.atan2(m[1]!, m[0]!) * 180) / Math.PI

describe('straightening a page', () => {
  it.each([1, -3, 7, -12])('levels lines tilted by %i degrees', (degrees) => {
    const doc = page(degrees)
    try {
      const image = ocrImage(doc, 0)
      expect(turned(image.toPage)).toBeCloseTo(-degrees, 0)
      expect(Math.abs(turned(image.toPage) + degrees)).toBeLessThan(0.15)
      expect(image.sideways).toBe(false)
      // The middle of the picture is still the middle of the page.
      const [a, b, c, d, e, f] = image.toPage
      const x = image.width / 2, y = image.height / 2
      expect(a * x + c * y + e).toBeCloseTo(297.5, 0)
      expect(b * x + d * y + f).toBeCloseTo(421, 0)
    } finally { doc.close() }
  })

  it('leaves a level page exactly as it was', () => {
    const doc = page(0)
    try {
      const image = ocrImage(doc, 0)
      expect(turned(image.toPage)).toBeCloseTo(0, 6)
      expect(image.sideways).toBe(false)
    } finally { doc.close() }
  })

  it.each([90, 270, 93])('knows a page at %i degrees lies on its side, and that turning it helps', (degrees) => {
    const doc = page(degrees)
    try {
      expect(ocrImage(doc, 0).sideways).toBe(true)
      expect(ocrImage(doc, 0, 90).sideways).toBe(false)
    } finally { doc.close() }
  })

  it('does not turn a page with nothing to go by', () => {
    const doc = page(4, '')
    try { expect(turned(ocrImage(doc, 0).toPage)).toBeCloseTo(0, 6) } finally { doc.close() }
    // Noise has no direction.
    let s = 7
    const noise = Uint8Array.from({ length: 600 * 800 }, () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) >> 8) % 256)
    expect(findSkew(noise, 600, 800).angle).toBe(0)
  })
})
