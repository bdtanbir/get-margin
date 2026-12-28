import * as mupdf from 'mupdf'
import type { PdfDocument } from '../engine.js'
import { PDF_UNITS_PER_INCH } from '../raster.js'
import { withoutBoxes } from './boxes.js'
import { withoutFaintness } from './faint.js'
import { findHeadlines, type Headline } from './headlines.js'
import { withoutRules, type RuledTable } from './rules.js'
import { findSkew } from './skew.js'
import { takeTaka, type TakaSign } from './taka.js'

/** What the engine reads best. */
const OCR_DPI = 300
/** A4 at 300 DPI is 8.7 million. Past this a phone runs short of memory. */
const MAX_PIXELS = 12_000_000
/** The long side of the small copy the tilt is measured on. */
const LOOK_PIXELS = 1200

export type OcrImage = {
  /** A binary PGM: 8-bit grey, no compression to undo on the other side. */
  bytes: Uint8Array
  width: number
  height: number
  /** Pixels per point. */
  scale: number
  /** From a pixel of this picture back to MuPDF page space. */
  toPage: [number, number, number, number, number, number]
  /** The writing runs up and down this picture; turn it before reading. */
  sideways: boolean
  /** The ruled tables on it. */
  tables: RuledTable[]
  /** The taka signs that were on it, which the engine cannot read. */
  taka: TakaSign[]
  /** The lines that words hang from, as Bangla ones do. */
  headlines: Headline[]
}

/** The picture with those taken back that were no taka signs. */
export function withSignsBack(image: OcrImage, signs: TakaSign[]): OcrImage {
  const bytes = image.bytes.slice()
  const start = bytes.length - image.width * image.height
  for (const { x0, y0, x1, y1, pixels } of signs) {
    const wide = x1 - x0
    for (let y = y0; y < y1; y++) bytes.set(pixels.subarray((y - y0) * wide, (y - y0 + 1) * wide), start + y * image.width + x0)
  }
  return { ...image, bytes, taka: image.taka.filter((s) => !signs.includes(s)) }
}

/** Grey pixels without the padding MuPDF leaves at the end of each row. */
function greyOf(pixmap: mupdf.Pixmap): { grey: Uint8Array; width: number; height: number } {
  const width = pixmap.getWidth(), height = pixmap.getHeight(), stride = pixmap.getStride()
  const pixels = pixmap.getPixels()
  const grey = new Uint8Array(width * height)
  for (let y = 0; y < height; y++) grey.set(pixels.subarray(y * stride, y * stride + width), y * width)
  return { grey, width, height }
}

/**
 * One page as the picture OCR reads, with its lines made level.
 *
 * `rotation` is the turn the USER gave the page, on top of its own: someone
 * who turned a sideways scan upright expects the upright page to be read.
 */
export function ocrImage(doc: PdfDocument, index: number, rotation = 0): OcrImage {
  doc.pageGeometry(index)
  const page = doc._raw().loadPage(index)
  const { Matrix } = mupdf
  // Without the fields of a form: they are filled in, not read, and their
  // frames come out as letters.
  const draw = (matrix: mupdf.Matrix): mupdf.Pixmap => {
    const pixmap = new mupdf.Pixmap(mupdf.ColorSpace.DeviceGray, mupdf.Rect.transform(page.getBounds(), matrix), false)
    pixmap.clear(255)
    const device = new mupdf.DrawDevice(Matrix.identity, pixmap)
    try {
      page.runPageContents(device, matrix)
      page.runPageAnnots(device, matrix)
      device.close()
    } finally {
      device.destroy()
    }
    return pixmap
  }
  let pixmap: mupdf.Pixmap | undefined
  try {
    const bounds = page.getBounds()
    const [x0, y0, x1, y1] = bounds
    // A small copy first: it answers how the page lies for a tenth of the cost.
    const small = LOOK_PIXELS / Math.max(1, x1 - x0, y1 - y0)
    pixmap = draw(Matrix.concat(Matrix.scale(small, small), Matrix.rotate(rotation)))
    const look = greyOf(pixmap)
    pixmap.destroy()
    pixmap = undefined
    const { angle, sideways } = findSkew(look.grey, look.width, look.height)
    // Judged here: the white corners of a straightened page are not light.
    const uneven = isUneven(look.grey, look.width, look.height, 1)

    const turn = Matrix.rotate(rotation - angle)
    const [tx0, ty0, tx1, ty1] = mupdf.Rect.transform(bounds, turn)
    const area = Math.max(1, (tx1 - tx0) * (ty1 - ty0))
    const scale = Math.min(OCR_DPI / PDF_UNITS_PER_INCH, Math.sqrt(MAX_PIXELS / area))
    const matrix = Matrix.concat(Matrix.scale(scale, scale), turn)
    pixmap = draw(matrix)
    // Turning a page swings it off the origin; the pixmap starts wherever
    // it landed, and that offset has to come back out.
    const toPage = Matrix.concat(
      Matrix.translate(pixmap.getX(), pixmap.getY()), Matrix.invert(matrix),
    ) as OcrImage['toPage']
    const { grey, width, height } = greyOf(pixmap)
    const { grey: unruled, tables } = withoutRules(uneven ? evenLighting(grey, width, height) : grey, width, height)
    const boxless = withoutBoxes(unruled, width, height)
    // Evening the light has already darkened what is faint, and once more is too much.
    const clean = uneven ? boxless : withoutFaintness(boxless, width, height)
    const taka = takeTaka(clean, width, height)
    const header = new TextEncoder().encode(`P5\n${width} ${height}\n255\n`)
    const bytes = new Uint8Array(header.length + clean.length)
    bytes.set(header)
    bytes.set(clean, header.length)
    return { bytes, width, height, scale, toPage, sideways, tables, taka, headlines: findHeadlines(clean, width, height) }
  } finally {
    pixmap?.destroy()
    page.destroy()
  }
}

/** How far the paper's brightness may vary before it counts as shadow. */
const UNEVEN = 30

/**
 * Whether the paper is brighter in some places than others.
 *
 * Reads the brightest tenth of each block, which is paper and not ink, and
 * ignores the extreme tenth of blocks -- so a dark heading bar on an evenly
 * lit page is not taken for a shadow.
 */
export function isUneven(grey: Uint8Array, w: number, h: number, step = 4): boolean {
  const n = 12
  const paper: number[] = []
  for (let by = 0; by < n; by++) {
    for (let bx = 0; bx < n; bx++) {
      const hist = new Uint32Array(256)
      let count = 0
      for (let y = Math.floor((by * h) / n); y < Math.floor(((by + 1) * h) / n); y += step) {
        for (let x = Math.floor((bx * w) / n); x < Math.floor(((bx + 1) * w) / n); x += step) {
          hist[grey[y * w + x]!]!++
          count++
        }
      }
      if (count === 0) continue
      let left = count * 0.1, v = 255
      while (v > 0 && (left -= hist[v]!) > 0) v--
      paper.push(v)
    }
  }
  paper.sort((a, b) => a - b)
  const at = (q: number): number => paper[Math.floor(q * (paper.length - 1))] ?? 255
  return at(0.9) - at(0.1) > UNEVEN
}

/**
 * Take the shadow off a photographed page.
 *
 * The engine picks ONE brightness that separates ink from paper. On a page
 * lit from one side no such brightness exists, and it reads the shadow as
 * hundreds of words of nonsense (docs/findings/28-ocr-preflight.md). Each
 * pixel is divided by the paper around it, after a small blur for sensor
 * noise.
 *
 * Only for a page that `isUneven`: on an evenly lit one, dividing by the
 * surroundings would erase light text on a dark panel.
 */
export function evenLighting(grey: Uint8Array, w: number, h: number): Uint8Array {
  /** Mean over a (2r+1)-square, from a running-sum table. */
  const mean = (src: Uint8Array, r: number): Uint8Array => {
    const row = w + 1
    // Fits: 255 x MAX_PIXELS is under 2^32.
    const sums = new Uint32Array(row * (h + 1))
    for (let y = 0; y < h; y++) {
      let line = 0
      for (let x = 0; x < w; x++) {
        line += src[y * w + x]!
        sums[(y + 1) * row + x + 1] = sums[y * row + x + 1]! + line
      }
    }
    const out = new Uint8Array(w * h)
    for (let y = 0; y < h; y++) {
      const y0 = Math.max(0, y - r) * row, y1 = Math.min(h, y + r + 1) * row
      for (let x = 0; x < w; x++) {
        const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1)
        const sum = sums[y1 + x1]! - sums[y0 + x1]! - sums[y1 + x0]! + sums[y0 + x0]!
        out[y * w + x] = sum / ((x1 - x0) * ((y1 - y0) / row))
      }
    }
    return out
  }

  const smooth = mean(grey, 1)
  const around = mean(grey, Math.max(8, Math.round(w / 30)))
  const out = new Uint8Array(w * h)
  for (let i = 0; i < out.length; i++) {
    // Ink is at most ~0.55 of the paper around it; paper is 0.9 and up.
    const v = (smooth[i]! / Math.max(1, around[i]!) - 0.55) / 0.35
    out[i] = v <= 0 ? 0 : v >= 1 ? 255 : v * 255
  }
  return out
}
