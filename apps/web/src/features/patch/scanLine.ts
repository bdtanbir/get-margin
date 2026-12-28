import type { Color, LineRun } from '@margin/pdf-core'
import type { Bitmap } from './sampleBackground'
import { lineBox } from './linePatch'
import type { Rect } from './paragraphs'

/** Too little difference from the paper to be ink. */
const FAINT = 40

/**
 * The colour of the letters in a picture of a line: that of the pixels
 * least like the paper. Black when there is no picture or nothing on it.
 *
 * Only the strongest tenth, because at reading size most of a letter's
 * pixels are its soft edges, and an average of those is a washed-out grey.
 */
export function sampleInk(bitmap: (Bitmap & { scale: number }) | undefined, box: Rect): Color {
  if (!bitmap) return [0, 0, 0]
  const { width, height, rgba, scale } = bitmap
  const x0 = Math.max(0, Math.floor(box.x * scale)), x1 = Math.min(width, Math.ceil((box.x + box.w) * scale))
  const y0 = Math.max(0, Math.floor(box.y * scale)), y1 = Math.min(height, Math.ceil((box.y + box.h) * scale))
  const at: number[] = []
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) at.push((y * width + x) * 4)
  if (at.length === 0) return [0, 0, 0]

  const median = (from: number[], channel: number): number =>
    from.map((i) => rgba[i + channel]!).sort((a, b) => a - b)[from.length >> 1]!
  // Most of a line's box is paper, so the median of it is the paper.
  const paper = [median(at, 0), median(at, 1), median(at, 2)]
  const far = at
    .map((i) => ({ i, d: Math.max(...paper.map((p, k) => Math.abs(rgba[i + k]! - p))) }))
    .filter((p) => p.d > FAINT)
    .sort((a, b) => b.d - a.d)
  if (far.length === 0) return [0, 0, 0]
  const ink = far.slice(0, Math.ceil(far.length / 10)).map((p) => p.i)
  return [median(ink, 0) / 255, median(ink, 1) / 255, median(ink, 2) / 255]
}

/**
 * A line as the reader sees it. A scan's words are invisible text over a
 * picture, so their own colour means nothing; the picture's does.
 */
export function asSeen(line: LineRun, bitmap: (Bitmap & { scale: number }) | undefined): LineRun {
  if (!line.hidden || line.chars.length === 0) return line
  return { ...line, color: sampleInk(bitmap, lineBox(line)) }
}

/**
 * A scanned line in a script none of our fonts has, such as Bangla.
 *
 * Editing covers the picture and draws the words again, and these would
 * come out as empty boxes where the scan was perfectly readable.
 */
export function cannotRedraw(line: { hidden?: true | undefined; text: string } | undefined): boolean {
  return line?.hidden === true &&
    !/^[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{Script=Common}\p{Script=Inherited}]*$/u.test(line.text)
}

export const CANNOT_REDRAW =
  'This scanned text is in a script the editor cannot write yet, so it cannot be changed. You can still search, copy, highlight and redact it.'
