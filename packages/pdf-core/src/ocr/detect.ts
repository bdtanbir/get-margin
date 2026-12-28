import type { PageImageIndex } from '../images/index.js'
import type { PageQuadIndex } from '../text/index.js'
import type { OcrPage } from '../write/types.js'

const visibleChars = (s: string): number => s.replace(/\s/g, '').length

/** Characters the page itself carries, not counting recognised ones. */
export function nativeCharCount(index: PageQuadIndex, layer?: OcrPage): number {
  let n = 0
  for (const line of index.lines) n += visibleChars(line.text)
  for (const line of layer?.lines ?? []) for (const w of line.words) n -= visibleChars(w.text)
  return Math.max(0, n)
}

/** How much of the page its pictures cover, 0 to 1. Strips are added up. */
export function imageCoverage(index: PageImageIndex, width: number, height: number): number {
  let area = 0
  for (const { bbox: [x0, y0, x1, y1] } of index.images) {
    const w = Math.min(width, x1) - Math.max(0, x0)
    const h = Math.min(height, y1) - Math.max(0, y0)
    if (w > 0 && h > 0) area += w * h
  }
  return Math.min(1, area / Math.max(1, width * height))
}
