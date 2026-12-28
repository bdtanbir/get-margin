import { INK, paperOf } from './rules.js'

/** From a word of two small letters to a long one in a heading, in pixels at the size OCR reads. */
const LEAST = 40, MOST = 700
/** Thicker than this is a bar or a picture. */
const THICK = 14

/** The line along the top of a word. */
export type Headline = { top: number; bottom: number; from: number; to: number }

/**
 * The words on a picture that hang from a line along their top, as Bangla
 * words do and Latin ones do not.
 *
 * What tells such a line from a rule, an underline or the top of an E is
 * what is around it: several strokes going down from it, and next to
 * nothing standing on it. Blurred capitals that touch can still pass for one,
 * so what was read there has to be looked at as well.
 */
export function findHeadlines(grey: Uint8Array, w: number, h: number): Headline[] {
  const dark = paperOf(grey) * INK
  let open: Headline[] = []
  const found: Headline[] = []

  /** The ink in a row under or over a stroke: how much of it, and in how many pieces. */
  const across = (y: number, { from, to }: Headline): { part: number; pieces: number } => {
    if (y < 0 || y >= h) return { part: 0, pieces: 0 }
    let ink = 0, pieces = 0, was = false
    for (let x = from; x < to; x++) {
      const is = grey[y * w + x]! < dark
      if (is) ink++
      if (is && !was) pieces++
      was = is
    }
    return { part: ink / (to - from), pieces }
  }
  const isHeadline = (s: Headline): boolean => {
    if (s.bottom - s.top + 1 > THICK) return false
    const off = 3 + Math.round((s.bottom - s.top) / 2)
    const below = across(s.bottom + off, s), above = across(s.top - off, s)
    return below.pieces >= 2 && below.part > 0.08 && below.part < 0.75 && above.part < 0.4 && above.part < below.part
  }

  for (let y = 0; y <= h; y++) {
    const next: Headline[] = []
    for (let x = 0; y < h && x < w; x++) {
      if (grey[y * w + x]! >= dark) continue
      const from = x
      while (x < w && grey[y * w + x]! < dark) x++
      if (x - from < LEAST || x - from > MOST) continue
      const over = open.find((s) => s.from < x && s.to > from)
      if (over) {
        open.splice(open.indexOf(over), 1)
        next.push({ top: over.top, bottom: y, from: Math.min(over.from, from), to: Math.max(over.to, x) })
      } else next.push({ top: y, bottom: y, from, to: x })
    }
    for (const stroke of open) if (isHeadline(stroke)) found.push(stroke)
    open = next
  }
  return found
}
