import type { OcrImage } from '@margin/pdf-core'
import type { Line, Page } from 'tesseract.js'

export type RuledTable = OcrImage['tables'][number]
/** What is read of one table by itself, beside the page it is on. */
export type TableReading = { table: RuledTable; lines: Line[] }

/** Below this a "word" is almost always a smudge, a rule or a photograph. */
export const MIN_CONFIDENCE = 30

export const linesOf = (page: Pick<Page, 'blocks'>): Line[] =>
  (page.blocks ?? []).flatMap((b) => b.paragraphs.flatMap((p) => p.lines))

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
export function hasGaps(page: Pick<Page, 'blocks'>, table: RuledTable): boolean {
  const { cells } = split(linesOf(page), table)
  for (let row = 1; row < table.ys.length; row++) {
    for (let column = 1; column < table.xs.length; column++) {
      if (!isRead(cells.get(row * table.xs.length + column))) return true
    }
  }
  return false
}

/**
 * The page's lines, with its ruled tables put cell by cell, row after row.
 *
 * The engine goes down a table's columns, so somebody dragging across a row
 * would select the rest of every column on the way. It also overlooks a
 * narrow column now and then: a cell it found nothing in is filled from the
 * reading of the table by itself, which sees them all but reads less well.
 */
export function inCells(page: Pick<Page, 'blocks'>, readings: TableReading[]): Line[] {
  return readings.reduce((lines, { table, lines: again }) => {
    const { cells, rest, first } = split(lines, table)
    for (const [cell, found] of split(again, table).cells) if (!isRead(cells.get(cell))) cells.set(cell, found)
    const ordered = [...cells].sort(([a], [b]) => a - b).flatMap(([, l]) => l)
    return [...rest.slice(0, first), ...ordered, ...rest.slice(first)]
  }, linesOf(page))
}
