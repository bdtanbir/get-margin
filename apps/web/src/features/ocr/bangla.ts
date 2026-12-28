import type { OcrImage } from '@margin/pdf-core'
import type { Line } from 'tesseract.js'
import { DOUBTFUL } from './doubtful'

/** Fewer words than this on a page may be a logo, or blurred capitals. */
export const SURELY_BANGLA = 3

/**
 * How many Bangla words a page read without Bangla seems to have: those that
 * hang from a line, where the engine found nothing it was sure of. Either alone is
 * not enough. English that is read with certainty is English.
 */
export function countBangla(headlines: OcrImage['headlines'], lines: Line[]): number {
  const sure = lines.flatMap((l) => l.words).filter((w) => w.confidence >= DOUBTFUL && /\p{L}{2}/u.test(w.text))
  return headlines.filter(({ from, to, top, bottom }) => {
    const x = (from + to) / 2, y = (top + bottom) / 2
    return !sure.some(({ bbox: b }) => x > b.x0 && x < b.x1 && y > b.y0 - (b.y1 - b.y0) * 0.3 && y < b.y1)
  }).length
}
