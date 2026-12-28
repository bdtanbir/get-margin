/** Which way the writing on a page runs, and how far off straight it is. */
export type Skew = {
  /** Degrees the lines are tilted, clockwise as seen. 0 when unsure. */
  angle: number
  /** The lines run up and down the page: it is lying on its side. */
  sideways: boolean
}

/** A page tilted further than this is turned by hand. */
const MAX_TILT = 15
/** Not worth resampling the picture for. */
const MIN_TILT = 0.25

/**
 * Where the ink is, without the paper, photographs or dark panels: a pixel
 * counts when it is clearly darker than what is around it.
 */
function inkPoints(grey: Uint8Array, w: number, h: number): Int16Array {
  const r = Math.max(4, Math.round(Math.max(w, h) / 80))
  const row = w + 1
  const sums = new Uint32Array(row * (h + 1))
  for (let y = 0; y < h; y++) {
    let line = 0
    for (let x = 0; x < w; x++) {
      line += grey[y * w + x]!
      sums[(y + 1) * row + x + 1] = sums[y * row + x + 1]! + line
    }
  }
  const points: number[] = []
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1)
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1)
      const mean = (sums[y1 * row + x1]! - sums[y0 * row + x1]! - sums[y1 * row + x0]! + sums[y0 * row + x0]!)
        / ((x1 - x0) * (y1 - y0))
      if (grey[y * w + x]! < mean * 0.8) points.push(x, y)
    }
  }
  return Int16Array.from(points)
}

/**
 * How sharply the ink falls into rows when read at this slope. Rows of text
 * with clear gaps between them score high; read across the slope they smear
 * into each other.
 */
function rowScore(points: Int16Array, size: number, angle: number, down: boolean): number {
  const slope = Math.tan((angle * Math.PI) / 180)
  const offset = Math.ceil(size * Math.abs(slope)) + 1
  const rows = new Float64Array(size + 2 * offset + 2)
  for (let i = 0; i < points.length; i += 2) {
    // Sideways, the rows are columns and lean the other way.
    const at = down ? points[i]! + points[i + 1]! * slope : points[i + 1]! - points[i]! * slope
    rows[Math.round(at) + offset]!++
  }
  let score = 0
  for (let i = 1; i < rows.length; i++) score += (rows[i]! - rows[i - 1]!) ** 2
  return score
}

/** `grey` is the whole page, small: around a thousand pixels on the long side. */
export function findSkew(grey: Uint8Array, w: number, h: number): Skew {
  const points = inkPoints(grey, w, h)
  const none: Skew = { angle: 0, sideways: false }
  // A few marks have a direction too, and it means nothing.
  if (points.length < 2 * 400) return none

  const size = Math.max(w, h)
  const best = (down: boolean): { angle: number; score: number; typical: number; level: number } => {
    let angle = 0, score = 0
    const all: number[] = []
    const look = (a: number): number => {
      const s = rowScore(points, size, a, down)
      if (s > score) { score = s; angle = a }
      return s
    }
    for (let a = -MAX_TILT; a <= MAX_TILT; a += 0.5) all.push(look(a))
    const near = angle
    for (let a = near - 0.45; a <= near + 0.45; a += 0.05) look(a)
    all.sort((a, b) => a - b)
    return { angle, score, typical: all[all.length >> 1]!, level: rowScore(points, size, 0, down) }
  }
  const across = best(false), down = best(true)
  // Clearly more, because a table lines up both ways and is upright more
  // often than not.
  const sideways = down.score / down.typical > (1.3 * across.score) / across.typical
  const { angle, score, typical, level } = sideways ? down : across
  // No slope stands out: a photograph, handwriting, a drawing.
  if (score < typical * 1.3) return none
  // A line or two fit several slopes about as well, and level is one of them.
  const tilted = score > level * 1.1 && Math.abs(angle) >= MIN_TILT && Math.abs(angle) < MAX_TILT
  return { angle: tilted ? angle : 0, sideways }
}
