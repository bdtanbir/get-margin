import type { OcrImage, OcrLine, OcrPage, OcrWord } from '@margin/pdf-core'
import type { Line, Page, Word } from 'tesseract.js'
import { DOUBTFUL } from './doubtful'
import { isOddNumber, tidyNumber } from './numbers'
import { linesOf, MIN_CONFIDENCE } from './tables'

/**
 * Letters the engine takes for one another, put right where what it read is
 * no word: ঋণ and ঋতু come back as খণ and খতু, স্ত্রী as স্তী. খণ্ড is a word.
 */
const tidyWord = (text: string): string =>
  text.replace(/^খ(?=তু|ণ(?!্)|ষি|দ্ধি)/, 'ঋ').replace(/^স্তী/, 'স্ত্রী')

/** Stricter for things with no letter or digit in them, such as `|` or `~`. */
const MIN_SYMBOL_CONFIDENCE = 70

/**
 * The size a line is set in. The engine's own figure is the height of the
 * row, which comes out differently for "same" and "gypsy" in one size; how
 * wide the words are for their letters does not. Within reason: past that
 * it is a face nothing like ours, and the height is the better guess.
 */
function sizeOf(words: Array<{ text: string; length: number }>, height: number, measure?: (text: string) => number): number {
  let drawn = 0, natural = 0
  for (const { text, length } of words) {
    const width = measure?.(text) ?? 0
    // Only what the measuring faces can draw.
    if (width <= 0 || !/^[\p{Script=Latin}\p{Script=Bengali}\p{Script=Common}\u200C\u200D]+$/u.test(text)) continue
    natural += width
    drawn += length
  }
  // Bangla's row holds its signs above and below the letters too: the type
  // measured 0.66 to 0.88 of it, where Latin type is as tall as its row.
  if (words.some(({ text }) => /\p{Script=Bengali}/u.test(text))) height *= 0.75
  const fitted = natural > 0 ? drawn / natural : 0
  return fitted > height * 0.75 && fitted < height * 1.5 ? fitted : height
}

/**
 * The engine's answer, in page space and without the noise. `measure` is
 * how wide a text is at size 1, in the face scans are edited in.
 */
export function toOcrPage(
  read: Line[], image: Pick<OcrImage, 'toPage' | 'scale'>, languages: string[],
  measure?: (text: string) => number, likely?: ReadonlySet<Word>,
): OcrPage {
  const [a, b, c, d, e, f] = image.toPage
  const at = (x: number, y: number): { x: number; y: number } =>
    ({ x: a * x + c * y + e, y: b * x + d * y + f })

  const lines: OcrLine[] = []
  for (const line of read) {
    const words: OcrWord[] = []
    const lengths: Array<{ text: string; length: number }> = []
    const { x0, y0, x1, y1 } = line.baseline
    const upright = Math.abs(y1 - y0) > Math.abs(x1 - x0)
    for (const word of line.words) {
      // Bangla vowels arrive in pieces from some engines; one spelling
      // is what makes a search for them match.
      const said = word.text.normalize('NFC').trim()
      const text = tidyWord(tidyNumber(said))
      const least = /[\p{L}\p{N}]/u.test(text) ? MIN_CONFIDENCE : MIN_SYMBOL_CONFIDENCE
      if (text === '' || (word.confidence < least && !likely?.has(word))) continue
      const p = at(word.bbox.x0, word.bbox.y0), q = at(word.bbox.x1, word.bbox.y1)
      const { bbox } = word
      lengths.push({ text, length: (upright ? bbox.y1 - bbox.y0 : bbox.x1 - bbox.x0) / image.scale })
      words.push({
        text,
        box: [Math.min(p.x, q.x), Math.min(p.y, q.y), Math.max(p.x, q.x), Math.max(p.y, q.y)],
        confidence: Math.min(Math.round(word.confidence), isOddNumber(said, text) ? DOUBTFUL - 1 : 100),
      })
    }
    if (words.length === 0) continue
    // The engine measures baselines to the pixel, so a level line comes back
    // off by a hair, each by a different one. In this picture the page's
    // own tilt is already gone: what is left of it is the measuring.
    const hair = !upright && Math.abs(y1 - y0) <= line.rowAttributes.rowHeight / 3
    const middle = (y0 + y1) / 2
    const from = at(x0, hair ? middle : y0), to = at(x1, hair ? middle : y1)
    const length = Math.hypot(to.x - from.x, to.y - from.y)
    if (length < 0.1) continue
    const dir = { x: (to.x - from.x) / length, y: (to.y - from.y) / length }
    lines.push({
      words,
      baseline: from,
      dir,
      size: Math.max(1, sizeOf(lengths, line.rowAttributes.rowHeight / image.scale, measure)),
    })
  }
  return { languages, lines }
}

/** How sure the engine was of the page as a whole, 0 to 100, by the letter. */
export function certainty(page: Pick<Page, 'blocks'>): number {
  let sum = 0, letters = 0
  for (const word of linesOf(page).flatMap((l) => l.words)) {
    sum += word.confidence * word.text.length
    letters += word.text.length
  }
  return letters > 0 ? sum / letters : 0
}
