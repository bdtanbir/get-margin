import type { Color, LineRun, Quad } from '@margin/pdf-core'
import type { Bitmap } from './sampleBackground'
import { lineBox } from './linePatch'
import type { Rect } from './paragraphs'

/** Too little difference from the paper to be ink. */
const FAINT = 40

/**
 * The colour of the letters in a picture of a line: that of the pixels
 * least like the paper. Black when there is no picture or nothing on it.
 *
 * Only the strongest few, because at reading size most of a letter's pixels
 * are its soft edges: small print came out a washed-out grey when a tenth of
 * them were asked.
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
  const ink = far.slice(0, Math.max(3, Math.ceil(far.length / 50))).map((p) => p.i)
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

/** Past this the cover over a line of ordinary length reaches the next one. */
const MAX_TILT = Math.tan((0.75 * Math.PI) / 180)

type Scanned = { hidden?: true | undefined; text: string; quads: readonly Quad[] }

/**
 * Why a scanned line cannot be edited, or '' if it can.
 *
 * Editing covers the picture and draws the words again. In a script none of
 * our fonts has, such as Arabic, they would come out as empty boxes. On a
 * tilted or sideways line the cover, which is a level box, would hide the
 * lines around it too.
 */
export function whyNotRedrawn({ hidden, text, quads }: Scanned): string {
  if (!hidden) return ''
  const rest = ' You can still search, copy, highlight and redact it.'
  if (!/^[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{Script=Bengali}\p{Script=Common}\p{Script=Inherited}]*$/u.test(text)) {
    return 'This scanned text is in a script the editor cannot write yet, so it cannot be changed.' + rest
  }
  const first = quads[0], last = quads[quads.length - 1]
  if (first && last) {
    const right = last[2] - first[0], down = last[3] - first[1]
    if (Math.abs(down) > right * MAX_TILT) {
      return 'This scanned text is not level, and changing it would cover the lines around it.' + rest
    }
  }
  return ''
}

export const cannotRedraw = (line: LineRun | undefined): boolean =>
  line !== undefined && whyNotRedrawn({ hidden: line.hidden, text: line.text, quads: line.chars.map((c) => c.quad) }) !== ''
