import type { OcrImage } from '@margin/pdf-core'
import type { Line, Page, Word } from 'tesseract.js'

export type RuledTable = OcrImage['tables'][number]
/** What is read of one table by itself, beside the page it is on. */
export type TableReading = { table: RuledTable; lines: Line[] }

/** Below this a "word" is almost always a smudge, a rule or a photograph. */
export const MIN_CONFIDENCE = 30

export const linesOf = (page: Pick<Page, 'blocks'>): Line[] =>
  (page.blocks ?? []).flatMap((b) => b.paragraphs.flatMap((p) => p.lines))

/**
 * Words the engine gives nearly nothing for, in a line it otherwise reads
 * well. There is a word there, so it is kept for the reader to check: left
 * out, an amount would be missing without a sign of it.
 */
export function unsureButLikely(lines: Line[]): Set<Word> {
  return new Set(lines.flatMap(({ words }) => {
    const sure = words.filter((w) => w.confidence >= 80 && /[\p{L}\p{N}]/u.test(w.text)).length
    if (sure === 0 || sure * 2 < words.length) return []
    return words.filter((w, i) => {
      const letters = w.text.match(/[\p{L}\p{M}\p{N}]/gu)?.length ?? 0
      // A bracket or a slash between words, as in "Name / নাম" or "Amount (৳)".
      return letters === 0 ? i > 0 && w.confidence >= 45 && /^[()/:]+$/.test(w.text) : letters >= (sure > 1 ? 2 : 3)
    })
  }))
}

type Cells = Map<number, Line[]>

/** The parts of lines that are in the table's cells, and what is outside. */
function split(lines: Line[], { xs, ys }: RuledTable): { cells: Cells; rest: Line[]; first: number } {
  const cells: Cells = new Map()
  const rest: Line[] = []
  let first = -1
  for (const line of lines) {
    const outside: Line['words'] = []
    const parts = new Map<number, Line['words']>()
    for (const word of line.words) {
      const x = (word.bbox.x0 + word.bbox.x1) / 2, y = (word.bbox.y0 + word.bbox.y1) / 2
      const column = xs.filter((e) => e < x).length, row = ys.filter((e) => e < y).length
      if (column === 0 || column === xs.length || row === 0 || row === ys.length) { outside.push(word); continue }
      const cell = row * xs.length + column
      parts.set(cell, [...(parts.get(cell) ?? []), word])
    }
    if (parts.size > 0 && first < 0) first = rest.length
    for (const [cell, words] of parts) cells.set(cell, [...(cells.get(cell) ?? []), { ...line, words }])
    if (outside.length > 0) rest.push(outside.length === line.words.length ? line : { ...line, words: outside })
  }
  return { cells, rest, first: first < 0 ? rest.length : first }
}

const isRead = (lines: Line[] | undefined): boolean =>
  lines?.some((l) => l.words.some((w) => w.confidence >= MIN_CONFIDENCE)) ?? false

/** Whether a cell came back with nothing in it: it may be empty, or missed. */
export function hasGaps(lines: Line[], table: RuledTable): boolean {
  const { cells } = split(lines, table)
  for (let row = 1; row < table.ys.length; row++) {
    for (let column = 1; column < table.xs.length; column++) {
      if (!isRead(cells.get(row * table.xs.length + column))) return true
    }
  }
  return false
}

/**
 * A page's lines, with its ruled tables put cell by cell, row after row.
 *
 * The engine goes down a table's columns, so somebody dragging across a row
 * would select the rest of every column on the way. It also overlooks a
 * narrow column now and then: a cell it found nothing in is filled from the
 * reading of the table by itself, which sees them all but reads less well.
 */
export function inCells(lines: Line[], readings: TableReading[]): Line[] {
  return readings.reduce((before, { table, lines: again }) => {
    const { cells, rest, first } = split(before, table)
    for (const [cell, found] of split(again, table).cells) if (!isRead(cells.get(cell))) cells.set(cell, found)
    const ordered = [...cells].sort(([a], [b]) => a - b).flatMap(([, l]) => l)
    return [...rest.slice(0, first), ...ordered, ...rest.slice(first)]
  }, lines)
}
