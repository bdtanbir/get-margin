import { readFileSync } from 'node:fs'
import * as mupdf from 'mupdf'
import { describe, expect, it } from 'vitest'
import { findHeadlines } from '../../src/ocr/headlines.js'

const W = 1800, H = 200
function drawn(text: string, name: string, underline = false): Uint8Array {
  const font = new mupdf.Font(name, readFileSync(new URL(`../../../../apps/web/public/fonts/${name}.ttf`, import.meta.url)))
  const pixmap = new mupdf.Pixmap(mupdf.ColorSpace.DeviceGray, [0, 0, W, H], false)
  pixmap.clear(255)
  const line = new mupdf.Text()
  line.showString(font, [46, 0, 0, -46, 40, 120], text)
  const device = new mupdf.DrawDevice(mupdf.Matrix.identity, pixmap)
  device.fillText(line, mupdf.Matrix.identity, mupdf.ColorSpace.DeviceGray, [0], 1)
  device.close()
  const grey = pixmap.getPixels().slice()
  if (underline) for (let y = 126; y < 130; y++) grey.fill(0, y * W + 40, y * W + 600)
  return grey
}

describe('findHeadlines', () => {
  it('finds the line Bangla words hang from', () => {
    for (const name of ['NotoSansBengali-400', 'NotoSansBengali-700', 'NotoSerifBengali-400']) {
      expect(findHeadlines(drawn('আমার বাবা কলম দিয়ে নাম লেখে', name), W, H).length, name).toBeGreaterThanOrEqual(4)
    }
  })

  it('finds none in Latin text, capitals, or under an underline', () => {
    for (const name of ['Arimo-400', 'Tinos-700', 'Cousine-400', 'Gelasio-400']) {
      expect(findHeadlines(drawn('The TOTAL of FIFTEEN letters EFTZ 57', name), W, H), name).toEqual([])
      expect(findHeadlines(drawn('An underlined heading', name, true), W, H), name).toEqual([])
    }
  })
})
