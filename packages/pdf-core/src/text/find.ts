import { unionOf, type PageQuadIndex, type Quad } from './index.js'
import type { Color } from '../write/types.js'

export type FindOptions = {
  caseSensitive?: boolean
  wholeWord?: boolean
}

export type Match = {
  /** Index of the line within the page's quad index. */
  lineIndex: number
  /** Character offsets into the line's ORIGINAL text. */
  start: number
  end: number
  /** The matched text as it appears in the document. */
  text: string
  /**
   * The WHOLE line the match sits in.
   *
   * Carried because replacement is line-level (PLAN.md 2.4 chose
   * line/span patching), so acting on a match means rewriting its line --
   * and re-deriving the line from a page index the caller may not have is
   * work the search has already done.
   */
  lineText: string
  /** The PostScript name of the line's font. See `LineRun.font`. */
  font: string
  /**
   * The CSS weight the line is set in. See `LineRun.weight`.
   *
   * Carried for the same reason as `lineText`: Replace All turns a match
   * into a text patch, and a patch that does not know the line was bold
   * redraws it regular. Find and the patch editor must produce the same
   * replacement for the same line, and this is what makes them.
   */
  weight: number
  /** Whether the line is set on a slant. See `LineRun.italic`. */
  italic: boolean
  /**
   * The size the line is set in, and where its baseline sits in page space.
   *
   * Carried for the same reason as `weight`: Replace All turns a match into a
   * text patch, and a patch built without them is a patch the inspector
   * shows a zero for and the overlay draws at the wrong height.
   */
  size: number
  /** The line is a scan's invisible text. See `LineRun.hidden`. */
  hidden?: true
  baseline: number
  /** The colour the line is filled with. See `LineRun.color`. */
  color: Color
  /** One quad per matched character, for highlighting. */
  quads: Quad[]
  /**
   * The box of the WHOLE line, not of the match. A replacement redraws the
   * line, and one given only the match's box squeezes the line into it.
   */
  lineRect: { x: number; y: number; w: number; h: number }
}

/**
 * Characters that a PDF may render as one glyph but a user will type as
 * several.
 *
 * A search that misses "difficult" because the file stored "di<ffi>cult" is
 * not a search anybody trusts, and ligatures are the common case rather
 * than an exotic one -- most serif text faces substitute them automatically.
 */
const LIGATURES: Record<string, string> = {
  'ﬀ': 'ff', 'ﬁ': 'fi', 'ﬂ': 'fl', 'ﬃ': 'ffi', 'ﬄ': 'ffl',
  'ﬅ': 'st', 'ﬆ': 'st',
  // Three Bangla letters that Unicode spells two ways, and keyboards and
  // files disagree about which.
  '\u09DC': '\u09A1\u09BC', '\u09DD': '\u09A2\u09BC', '\u09DF': '\u09AF\u09BC',
}

/**
 * Characters that mean the same thing but are not the same codepoint.
 *
 * Typographic quotes and dashes are what a PDF actually contains; straight
 * quotes and hyphens are what a keyboard produces. Someone searching for
 * "don't" should find "don’t".
 */
const EQUIVALENTS: Record<string, string> = {
  '‘': "'", '’': "'", '‚': "'", '‛': "'",
  '“': '"', '”': '"', '„': '"',
  '‐': '-', '‑': '-', '‒': '-', '–': '-', '—': '-', '−': '-',
  ' ': ' ', ' ': ' ', ' ': ' ', ' ': ' ',
}

/**
 * Fold one character into the sequence a searcher would type for it.
 *
 * Returns a STRING because the mapping is one-to-many: a single ligature
 * glyph becomes two or three characters, which is what makes the offset
 * bookkeeping below necessary rather than optional.
 */
function fold(ch: string, caseSensitive: boolean): string {
  const ligature = LIGATURES[ch]
  if (ligature) return caseSensitive ? ligature : ligature.toLowerCase()
  const equivalent = EQUIVALENTS[ch] ?? ch
  return caseSensitive ? equivalent : equivalent.toLowerCase()
}

/**
 * A line's text folded for searching, plus a map back to the original.
 *
 * `origin[i]` is the index in the ORIGINAL string that folded character `i`
 * came from. Without it a match found in folded space could not be turned
 * back into character quads -- and a ligature makes the two strings
 * different lengths, so the offsets genuinely do drift.
 */
function foldLine(text: string, caseSensitive: boolean): { folded: string; origin: number[] } {
  let folded = ''
  const origin: number[] = []
  for (let i = 0; i < text.length; i++) {
    const mapped = fold(text[i]!, caseSensitive)
    for (const _ of mapped) origin.push(i)
    folded += mapped
  }
  return { folded, origin }
}

const WORD = /[\p{L}\p{N}_]/u

/**
 * Find every occurrence of `query` on a page.
 *
 * Searches LINE BY LINE rather than across the whole page, because a
 * "line" in the quad index is a homogeneous run with its own geometry, and
 * a match spanning two of them has no single set of quads to highlight.
 * The cost is that a phrase broken across a line break is missed -- which
 * is the same limitation every PDF reader has, and a smaller lie than
 * highlighting the wrong region.
 *
 * Normalisation is not optional decoration: `PLAN.md` §2.3 notes that PDFs
 * break words across spans, use ligatures, and space irregularly, so a
 * naive `indexOf` misses most real matches.
 */
export function findInPage(
  index: PageQuadIndex,
  query: string,
  options: FindOptions = {},
): Match[] {
  const caseSensitive = options.caseSensitive === true
  if (query === '') return []

  // The query is folded the same way the text is, so a user who types a
  // ligature or a curly quote is treated exactly like one who does not.
  const { folded: needle } = foldLine(query, caseSensitive)
  if (needle === '') return []

  const matches: Match[] = []

  index.lines.forEach((line, lineIndex) => {
    const source = line.chars.map((c) => c.char).join('')
    const { folded, origin } = foldLine(source, caseSensitive)

    let from = 0
    for (;;) {
      const at = folded.indexOf(needle, from)
      if (at === -1) break

      const start = origin[at]!
      // The character AFTER the match, in original coordinates. Using the
      // last matched character's origin +1 rather than origin[at+len]
      // keeps a match ending at the line's end in range.
      const lastFolded = at + needle.length - 1
      const end = (origin[lastFolded] ?? source.length - 1) + 1

      if (!options.wholeWord || isWholeWord(source, start, end)) {
        const [x0, y0, x1, y1] = unionOf(line.chars)
        matches.push({
          lineIndex,
          start,
          end,
          text: source.slice(start, end),
          lineText: source,
          font: line.font,
          weight: line.weight,
          italic: line.italic,
          size: line.size,
          ...(line.hidden ? { hidden: true as const } : {}),
          baseline: line.baseline,
          color: line.color,
          quads: line.chars.slice(start, end).map((c) => c.quad),
          lineRect: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 },
        })
      }
      // Advance past this match's START, not its end, so overlapping
      // occurrences of a self-overlapping query ("aa" in "aaa") are all
      // found rather than every other one.
      from = at + 1
    }
  })

  return matches
}

function isWholeWord(text: string, start: number, end: number): boolean {
  const before = start > 0 ? text[start - 1]! : ''
  const after = end < text.length ? text[end]! : ''
  return !WORD.test(before) && !WORD.test(after)
}
