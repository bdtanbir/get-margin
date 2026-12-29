import * as mupdf from 'mupdf'
import type { LetterGlyph } from './letterFont.js'

/**
 * Bangla, whose letters join and change places when they are written: ক্ষ is
 * one shape for three characters, and the vowel of কি is drawn before the
 * consonant it follows. MuPDF does the same work the browser does for the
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

/** The family MuPDF asks us for below, and nothing else would ask for. */
const FAMILY = 'margin-shaper'
let current: mupdf.Font | undefined
let hooked = false
const fonts = new WeakMap<Uint8Array, mupdf.Font>()

/** The stretches of `text`, each marked with whether it is shaped. */
export function stretches(text: string): Array<{ text: string; shaped: boolean }> {
  return (text.match(STRETCHES) ?? []).map((s) => ({ text: s, shaped: needsShaping(s) }))
}

/** Lengths come out in thousandths of the font size, whatever the font's own unit. */
const UPEM = 1000

/**
 * Shape one stretch of Bangla, letter by letter.
 *
 * MuPDF has HarfBuzz inside but does not offer it, except by laying out a
 * page of HTML. So the stretch is laid out as one, on one endless line, and
 * its glyphs are read back. A second HarfBuzz was most of half a megabyte.
 */
export function shape(bytes: Uint8Array, text: string): { letters: ShapedLetter[]; upem: number } {
  let font = fonts.get(bytes)
  if (!font) fonts.set(bytes, font = new mupdf.Font(FAMILY, bytes))
  if (!hooked) {
    // Null for every other name leaves MuPDF to its own choice, as before.
    mupdf.installLoadFontFunction((name) => (name === FAMILY ? current ?? null : null))
    hooked = true
  }
  // The full stop marks where the last letter ends.
  const html = `<html><body style="margin:0;font-family:${FAMILY};font-size:${UPEM}px">`
    + `<p style="margin:0;white-space:pre">${text}<span>.</span></p></body></html>`
  const glyphs: Array<{ gid: number; unicode: number; x: number; y: number }> = []
  current = font
  const doc = mupdf.Document.openDocument(new TextEncoder().encode(html), 'text/html')
  try {
    doc.layout(1e7, 1e5, UPEM)
    const page = doc.loadPage(0)
    const device = new mupdf.Device({
      fillText: (t: mupdf.Text) => t.walk({
        // A character this font lacks comes from another one, whose numbers mean nothing here.
        showGlyph: (f, m, gid, unicode) => {
          glyphs.push({ gid: f.getName() === FAMILY ? gid : 0, unicode, x: m[4], y: m[5] })
        },
      }),
    })
    page.run(device, mupdf.Matrix.identity)
    device.close(); device.destroy(); page.destroy()
  } finally { doc.destroy(); current = undefined }

  // Glyphs come in the order of the characters. One with no character of its
  // own belongs with the one before; a character with no glyph joined another.
  const all = letters(text)
  const owner = all.flatMap((t, i) => Array.from(t, () => i))
  const placed = all.map((): typeof glyphs => [])
  const end = glyphs.pop()
  let at = -1
  for (const g of glyphs) {
    if (g.unicode !== -1) at++
    // Glyph 0 is the font's "missing" box, which is never drawn.
    if (g.gid > 0) placed[owner[Math.max(at, 0)]!]?.push(g)
  }
  if (!end || at + 1 !== owner.length) throw new Error('Bangla text could not be laid out.')

  const out: ShapedLetter[] = []
  let next = end.x
  for (let i = all.length - 1; i >= 0; i--) {
    const parts = placed[i]!.sort((a, b) => a.x - b.x)
    if (parts.length === 0) continue
    // Signs above and below have no width and may stand left of the letter.
    const start = (parts.find((g) => font.advanceGlyph(g.gid, 0) > 0) ?? parts[0]!).x
    out.unshift({
      text: all[i]!, advance: next - start,
      parts: parts.map((g) => ({ gid: g.gid, x: g.x - start, y: end.y - g.y })),
    })
    next = start
  }
  return { letters: out, upem: UPEM }
}
