import { INK, paperOf } from './rules.js'

/** From a small letter to a large tick box, in pixels at the size OCR reads. */
const LEAST_WIDE = 12, LEAST_HIGH = 20, MOST = 110

/**
 * Take empty boxes and tick boxes out of a picture.
 *
 * The engine reads them as letters and digits: a box before 420.00, which is
 * how a font prints a currency sign it does not have, made it 1420.00. A box
 * has four straight sides and four square corners, which no letter or digit
 * has. Only its own ink goes, with a tick that touches it; a digit written
 * inside stays.
 */
export function withoutBoxes(grey: Uint8Array, w: number, h: number): Uint8Array {
  const paper = paperOf(grey), dark = paper * INK
  let out: Uint8Array | undefined
  let seen: Uint8Array | undefined

  /** How far ink goes on downwards, sideways by a pixel at most. */
  const isUpright = (x: number, y: number): boolean => {
    for (let v = y; v < y + LEAST_HIGH; v++) {
      if (v >= h) return false
      const at = v * w + x
      if (!(grey[at]! < dark || grey[at - 1]! < dark || grey[at + 1]! < dark)) return false
    }
    return true
  }

  /** All the ink that hangs together with a pixel, unless it is too large. */
  const shapeAt = (start: number): number[] | undefined => {
    const shape = [start]
    seen![start] = 1
    const x0 = start % w, y0 = (start / w) | 0
    let fits = true
    for (let i = 0; i < shape.length; i++) {
      const at = shape[i]!, x = at % w, y = (at / w) | 0
      if (Math.abs(x - x0) > MOST || y - y0 > MOST || y0 - y > MOST) { fits = false; break }
      for (let v = Math.max(0, y - 1); v <= Math.min(h - 1, y + 1); v++) {
        for (let u = Math.max(0, x - 1); u <= Math.min(w - 1, x + 1); u++) {
          const next = v * w + u
          if (!seen![next] && grey[next]! < dark) { seen![next] = 1; shape.push(next) }
        }
      }
    }
    return fits ? shape : undefined
  }

  const isBox = (shape: number[]): boolean => {
    let left = w, right = 0, top = h, bottom = 0
    for (const at of shape) {
      const x = at % w, y = (at / w) | 0
      left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y)
    }
    const wide = right - left + 1, high = bottom - top + 1
    if (wide < LEAST_WIDE || high < LEAST_HIGH || wide > MOST || high > MOST) return false
    // Every row and column has to begin and end at the edge, corners too.
    const edge = Math.max(2, Math.round(Math.min(wide, high) * 0.12))
    const rows = [new Int32Array(high).fill(w), new Int32Array(high).fill(-1)] as const
    const columns = [new Int32Array(wide).fill(h), new Int32Array(wide).fill(-1)] as const
    let inside = 0
    const deep = edge * 2
    for (const at of shape) {
      const x = at % w, y = (at / w) | 0, r = y - top, c = x - left
      rows[0][r] = Math.min(rows[0][r]!, x); rows[1][r] = Math.max(rows[1][r]!, x)
      columns[0][c] = Math.min(columns[0][c]!, y); columns[1][c] = Math.max(columns[1][c]!, y)
      if (c > deep && c < wide - 1 - deep && r > deep && r < high - 1 - deep) inside++
    }
    if (rows[0].some((x) => x - left > edge) || rows[1].some((x) => right - x > edge)) return false
    if (columns[0].some((y) => y - top > edge) || columns[1].some((y) => bottom - y > edge)) return false
    const space = Math.max(1, (wide - 2 * deep - 2) * (high - 2 * deep - 2))
    // A tick belongs in a square box. A narrow one with ink in it may be a letter.
    return inside <= space * (wide > high * 0.8 && wide < high * 1.25 ? 0.4 : 0.02)
  }

  for (let y = 1; y < h - LEAST_HIGH; y++) {
    for (let x = 1, at = y * w + 1; x < w - 1; x++, at++) {
      if (!(grey[at]! < dark) || grey[at - 1]! < dark) continue
      let end = x
      while (end < w - 1 && grey[y * w + end]! < dark) end++
      const wide = end - x
      if (wide >= LEAST_WIDE - 2 && wide <= MOST && !seen?.[at] && isUpright(x + 1, y) && isUpright(end - 2, y)) {
        seen ??= new Uint8Array(grey.length)
        const shape = shapeAt(at)
        if (shape && isBox(shape)) {
          out ??= grey.slice()
          for (const ink of shape) {
            // Its soft edges too, but no ink of anything beside it.
            for (let v = -2; v <= 2; v++) {
              for (let u = -2; u <= 2; u++) {
                const near = ink + v * w + u
                if (near >= 0 && near < grey.length && (seen[near] || grey[near]! >= dark)) out[near] = paper
              }
            }
          }
        }
      }
      x = end; at = y * w + end
    }
  }
  return out ?? grey
}
