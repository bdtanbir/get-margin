/** Half a millimetre or so, in pixels at the size OCR reads: thicker is not a ruled line. */
const THICK = 12
/** Two inches. The headline of a Bangla word is a line too, but never this long. */
const ACROSS = 600
/** Half an inch: taller than any letter whose strokes are that thin. */
const DOWN = 150
/** A line may be broken by this many pixels, and wander by one. */
const GAP = 4

/** Anything darker than this part of the paper's brightness is ink. */
export const INK = 0.72

/** How bright the paper is: half of a page is brighter, or as bright. */
export function paperOf(grey: Uint8Array): number {
  const hist = new Uint32Array(256)
  for (let i = 0; i < grey.length; i++) hist[grey[i]!]!++
  let paper = 255
  for (let left = grey.length / 2; paper > 0 && (left -= hist[paper]!) > 0;) paper--
  return paper
}

/** Where the lines of one table are, left to right and top to bottom, in pixels. */
export type RuledTable = { xs: number[]; ys: number[] }

type Run = { row: number; from: number; to: number }

/** Runs of ink on neighbouring rows are one line, as thick as it is drawn. */
function linesOf(runs: Run[]): Run[] {
  const lines: Run[] = []
  for (const run of runs) {
    const line = lines.find((l) => run.row - l.row <= THICK && run.from <= l.to + THICK && run.to >= l.from - THICK)
    if (!line) { lines.push({ ...run }); continue }
    line.from = Math.min(line.from, run.from)
    line.to = Math.max(line.to, run.to)
  }
  return lines
}

/** Lines that cross each other, as far as they hang together, are a table. */
function tablesOf(level: Run[], upright: Run[]): RuledTable[] {
  const cross = (l: Run, u: Run): boolean =>
    u.row >= l.from - THICK && u.row <= l.to + THICK && l.row >= u.from - THICK && l.row <= u.to + THICK
  const tables: RuledTable[] = []
  const left = new Set(upright)
  for (const start of upright) {
    if (!left.delete(start)) continue
    const ups = [start], levels = new Set<Run>()
    for (const u of ups) {
      for (const l of level) {
        if (levels.has(l) || !cross(l, u)) continue
        levels.add(l)
        for (const other of left) if (cross(l, other)) { left.delete(other); ups.push(other) }
      }
    }
    // Two rows of two cells at least: less is a frame, or a rule between columns.
    if (ups.length < 3 || levels.size < 3) continue
    const sorted = (runs: Iterable<Run>): number[] => [...runs].map((r) => r.row).sort((a, b) => a - b)
    tables.push({ xs: sorted(ups), ys: sorted(levels) })
  }
  return tables
}

/**
 * Take the ruled lines of tables and forms out of a picture.
 *
 * The engine takes a ruled table for a drawing, or reads its lines as
 * letters, and loses most of what is in the cells. Where a letter touches a
 * line the letter stays. A page without such lines comes back untouched.
 */
export function withoutRules(grey: Uint8Array, w: number, h: number): { grey: Uint8Array; tables: RuledTable[] } {
  const paper = paperOf(grey), dark = paper * INK

  let out: Uint8Array | undefined
  /** `along` and `over` are the steps in the line's direction and across it. */
  const erase = (length: number, breadth: number, along: number, over: number, least: number): Run[] => {
    const found: Run[] = []
    const run = new Uint8Array(length)
    for (let row = 1; row < breadth - 1; row++) {
      const base = row * over
      let from = -1, last = -1
      const close = (): void => {
        if (from >= 0 && last - from >= least) {
          // How far the ink reaches across the line, up to what a line may.
          let thin = 0, seen = 0
          for (let i = from; i <= last; i++) {
            const at = base + i * along
            run[i] = 0
            const start = grey[at]! < dark ? 0 : row > 0 && grey[at - over]! < dark ? -1 : 1
            if (!(grey[at + start * over]! < dark)) continue
            seen++
            let a = start, b = start
            while (b - a < THICK && row + a > 0 && grey[at + (a - 1) * over]! < dark) a--
            while (b - a < THICK && row + b < breadth - 1 && grey[at + (b + 1) * over]! < dark) b++
            if (b - a + 1 >= THICK) continue
            thin++
            run[i] = 1
          }
          if (thin > seen * 0.7) {
            out ??= grey.slice()
            found.push({ row, from, to: last })
            for (let i = from; i <= last; i++) {
              if (!run[i]) continue
              const at = base + i * along
              // Its soft edges too, up to where the paper begins.
              for (const side of [-1, 1]) {
                for (let k = side < 0 ? 0 : 1, n = 0; n < THICK; k += side, n++) {
                  const r = row + k
                  if (r < 0 || r >= breadth || grey[at + k * over]! >= paper * 0.94) break
                  out[at + k * over] = paper
                }
              }
            }
          }
        }
        from = last = -1
      }
      for (let i = 0; i < length; i++) {
        const at = base + i * along
        if (grey[at]! < dark || grey[at - over]! < dark || grey[at + over]! < dark) {
          if (from < 0) from = i
          last = i
        } else if (from >= 0 && i - last > GAP) close()
      }
      close()
    }
    return found
  }
  const level = erase(w, h, 1, w, ACROSS)
  const upright = erase(h, w, w, 1, DOWN)
  // Where two lines cross the ink is thick both ways, and a dot is left.
  const r = THICK / 2
  for (const { row: y, from, to } of level) {
    for (const { row: x, from: top, to: end } of upright) {
      if (x < from - r || x > to + r || y < top - r || y > end + r) continue
      for (let v = Math.max(0, y - r); v <= Math.min(h - 1, y + r); v++) {
        out!.fill(paper, v * w + Math.max(0, x - r), v * w + Math.min(w, x + r + 1))
      }
    }
  }
  return { grey: out ?? grey, tables: tablesOf(linesOf(level), linesOf(upright)) }
}
