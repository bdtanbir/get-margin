import type { Line } from 'tesseract.js'
import type { RuledTable } from './tables'

type Side = 'left' | 'right'
type Gutter = { from: number; to: number }

/** Lines side by side for fewer rows than this are not columns of an article. */
const LEAST_LINES = 3

const heightOf = (line: Line): number => Math.max(1, line.rowAttributes.rowHeight)
const median = (n: number[]): number => [...n].sort((a, b) => a - b)[n.length >> 1] ?? 0

/** The wide spaces in a line, left to right. */
function gapsIn(line: Line): Gutter[] {
  const gaps: Gutter[] = []
  line.words.forEach((w, i) => {
    const next = line.words[i + 1]
    if (next && next.bbox.x0 - w.bbox.x1 > heightOf(line)) gaps.push({ from: w.bbox.x1, to: next.bbox.x0 })
  })
  return gaps
}

/** What is left of a gutter once a line's words are kept out of it. */
function narrowed(gutter: Gutter, line: Line): Gutter | undefined {
  let { from, to } = gutter
  for (const { bbox } of line.words) {
    if (bbox.x1 <= from || bbox.x0 >= to) continue
    if ((bbox.x0 + bbox.x1) / 2 < (from + to) / 2) from = bbox.x1
    else to = bbox.x0
  }
  return to - from > heightOf(line) * 0.6 ? { from, to } : undefined
}

function sideOf(line: Line, { from, to }: Gutter, side: Side): Line | undefined {
  const middle = (from + to) / 2
  const words = line.words.filter((w) => ((w.bbox.x0 + w.bbox.x1) / 2 < middle) === (side === 'left'))
  return words.length === 0 ? undefined : words.length === line.words.length ? line : { ...line, words }
}

/** Sentences that fill their column, as the cells of a table do not. */
function isRunning(lines: Line[]): boolean {
  if (lines.length < LEAST_LINES) return false
  const words = lines.map((l) => l.words.filter((w) => /\p{L}/u.test(w.text)).length)
  const ends = lines.map((l) => [l.words[0]!.bbox.x0, l.words.at(-1)!.bbox.x1] as const)
  const width = Math.max(...ends.map((e) => e[1])) - Math.min(...ends.map((e) => e[0]))
  return median(words) >= 3 && median(ends.map(([a, b]) => b - a)) > 0.7 * width
}

/**
 * Lines that run straight across the columns of an article, taken apart and
 * put one column after the other.
 *
 * The engine can find columns itself, but then it overlooks narrow ones: of
 * the numbers in test tables it missed a quarter. Told to read straight
 * across it misses next to none, and this is what that costs.
 */
export function inColumns(lines: Line[], tables: RuledTable[] = []): Line[] {
  // What is above a ruled table is not in one column with what is below it.
  const inside = (line: Line): number => tables.findIndex(({ ys }) => {
    const y = (line.bbox.y0 + line.bbox.y1) / 2
    return y > ys[0]! && y < ys.at(-1)!
  })
  const out: Line[] = []
  for (let from = 0, to = 0; from < lines.length; from = to) {
    const table = tables.length > 0 ? inside(lines[from]!) : -1
    while (to < lines.length && (tables.length > 0 ? inside(lines[to]!) : -1) === table) to++
    const part = lines.slice(from, to)
    out.push(...(table < 0 ? apart(part) : part))
  }
  return out
}

function apart(lines: Line[]): Line[] {
  const out: Line[] = []
  for (let i = 0; i < lines.length;) {
    let best: { gutter: Gutter; end: number } | undefined
    for (const gap of gapsIn(lines[i]!)) {
      let gutter = gap, end = i + 1
      for (; end < lines.length; end++) {
        const next = narrowed(gutter, lines[end]!)
        if (!next) break
        gutter = next
      }
      if (!best || end > best.end) best = { gutter, end }
    }
    if (best) {
      const part = lines.slice(i, best.end)
      const [left, right] = (['left', 'right'] as const)
        .map((side) => part.flatMap((l) => sideOf(l, best.gutter, side) ?? [])) as [Line[], Line[]]
      if (isRunning(left) && isRunning(right)) {
        // A third column is still inside the right-hand one.
        out.push(...left, ...apart(right))
        i = best.end
        continue
      }
    }
    out.push(lines[i]!)
    i++
  }
  return out
}
