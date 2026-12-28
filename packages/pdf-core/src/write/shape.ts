import type { LetterGlyph } from './letterFont.js'

/**
 * Bangla, whose letters join and change places when they are written: ক্ষ is
 * one shape for three characters, and the vowel of কি is drawn before the
 * consonant it follows. HarfBuzz does the same work the browser does for the
 * preview, from the same font file, so the two come out alike.
 *
 * Every other script the bundled fonts have is one glyph per character and
 * never comes here.
 */

/** Characters that are shaped, with the danda and the joiners they use. */
const SHAPED = '\\u0964\\u0965\\u0980-\\u09FF\\u200C\\u200D'
const STRETCHES = new RegExp(`[${SHAPED}]+|[^${SHAPED}]+`, 'gu')

export const needsShaping = (text: string): boolean => /[\u0980-\u09FF]/.test(text)

/**
 * Text cut into what a reader would call letters: a joined group with its
 * vowel signs is one. Outside Bangla, one per code point.
 *
 * Spacing goes between these and a word too long for its line breaks between
 * these. The preview and the export both count with it.
 */
export function letters(text: string): string[] {
  if (!needsShaping(text)) return [...text]
  return text.match(LETTER) ?? []
}
// A character; then any number of joins (hasant and another consonant) and signs.
const LETTER =
  /[\u0980-\u09FF](?:\u09CD[\u200C\u200D]?[\u0995-\u09B9\u09DC-\u09DF\u09F0\u09F1]|[\u0981-\u0983\u09BC\u09BE-\u09CD\u09D7\u09E2\u09E3\u09FE\u200C\u200D])*|[^]/gu

/** One letter as the font draws it: its pieces, and how far the pen moves after. */
export type ShapedLetter = LetterGlyph & { text: string }

type HarfBuzz = typeof import('harfbuzzjs')
let hb: HarfBuzz | undefined

/**
 * Fetch HarfBuzz. Separate, and asked for only when a document has Bangla
 * to write, because it is most of half a megabyte nobody else needs.
 */
export async function loadShaper(): Promise<void> {
  hb ??= await import('harfbuzzjs')
}

const parsed = new WeakMap<Uint8Array, { font: InstanceType<HarfBuzz['Font']>; upem: number }>()

/** The stretches of `text`, each marked with whether it is shaped. */
export function stretches(text: string): Array<{ text: string; shaped: boolean }> {
  return (text.match(STRETCHES) ?? []).map((s) => ({ text: s, shaped: needsShaping(s) }))
}

/** Shape one stretch of Bangla, letter by letter. Lengths are in font units. */
export function shape(bytes: Uint8Array, text: string): { letters: ShapedLetter[]; upem: number } {
  // Never fall back to one glyph per character: that is broken Bangla in a
  // file the user believes is right.
  if (!hb) throw new Error('Bangla text needs its shaper. Call loadShaper before exporting.')
  let face = parsed.get(bytes)
  if (!face) {
    const f = new hb.Face(new hb.Blob(bytes))
    face = { font: new hb.Font(f), upem: f.upem }
    parsed.set(bytes, face)
  }
  const buffer = new hb.Buffer()
  buffer.addText(text)
  buffer.setDirection(hb.Direction.LTR)
  buffer.setScript('Beng')
  hb.shape(face.font, buffer)
  const infos = buffer.getGlyphInfos(), at = buffer.getGlyphPositions()

  // Which of our letters each character is in. The shaper's own grouping can
  // be finer (letters kept apart by a joiner) and is folded into it.
  const owner: number[] = []
  const out = letters(text).map((t, i): ShapedLetter => {
    for (let k = 0; k < t.length; k++) owner.push(i)
    return { text: t, parts: [], advance: 0 }
  })
  infos.forEach((info, i) => {
    const letter = out[owner[info.cluster]!]!, p = at[i]!
    // Glyph 0 is the font's "missing" box, which is never drawn.
    if (info.codepoint === 0) return
    letter.parts.push({ gid: info.codepoint, x: letter.advance + p.xOffset, y: p.yOffset })
    letter.advance += p.xAdvance
  })
  return { letters: out.filter((l) => l.parts.length > 0), upem: face.upem }
}
