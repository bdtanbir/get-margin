import type { OcrImage, OcrLine, OcrPage, OcrWord } from '@margin/pdf-core'
import type { Page } from 'tesseract.js'

/** Below this a "word" is almost always a smudge, a rule or a photograph. */
const MIN_CONFIDENCE = 30
/** Stricter for things with no letter or digit in them, such as `|` or `~`. */
const MIN_SYMBOL_CONFIDENCE = 70

/**
 * The size a line is set in. The engine's own figure is the height of the
 * row, which comes out differently for "same" and "gypsy" in one size; how
 * wide the words are for their letters does not. Within reason: past that
 * it is a face nothing like ours, and the height is the better guess.
 */
function sizeOf(words: OcrWord[], along: 'x' | 'y', height: number, measure?: (text: string) => number): number {
  let drawn = 0, natural = 0
  for (const { text, box } of words) {
    const width = measure?.(text) ?? 0
    // Only what the measuring face can draw.
    if (width <= 0 || !/^[\p{Script=Latin}\p{Script=Common}]+$/u.test(text)) continue
    natural += width
    drawn += along === 'x' ? box[2] - box[0] : box[3] - box[1]
  }
  const fitted = natural > 0 ? drawn / natural : 0
  return fitted > height * 0.75 && fitted < height * 1.5 ? fitted : height
}

/**
 * The engine's answer, in page space and without the noise. `measure` is
 * how wide a text is at size 1, in the face scans are edited in.
 */
export function toOcrPage(
  page: Pick<Page, 'blocks'>, image: Pick<OcrImage, 'toPage' | 'scale'>, languages: string[],
  measure?: (text: string) => number,
): OcrPage {
  const [a, b, c, d, e, f] = image.toPage
  const at = (x: number, y: number): { x: number; y: number } =>
    ({ x: a * x + c * y + e, y: b * x + d * y + f })

  const lines: OcrLine[] = []
  for (const block of page.blocks ?? []) {
    for (const line of block.paragraphs.flatMap((p) => p.lines)) {
      const words: OcrWord[] = []
      for (const word of line.words) {
        // Bangla vowels arrive in pieces from some engines; one spelling
        // is what makes a search for them match.
        const text = word.text.normalize('NFC').trim()
        const least = /[\p{L}\p{N}]/u.test(text) ? MIN_CONFIDENCE : MIN_SYMBOL_CONFIDENCE
        if (text === '' || word.confidence < least) continue
        const p = at(word.bbox.x0, word.bbox.y0), q = at(word.bbox.x1, word.bbox.y1)
        words.push({
          text,
          box: [Math.min(p.x, q.x), Math.min(p.y, q.y), Math.max(p.x, q.x), Math.max(p.y, q.y)],
          confidence: Math.round(word.confidence),
        })
      }
      if (words.length === 0) continue
      const from = at(line.baseline.x0, line.baseline.y0), to = at(line.baseline.x1, line.baseline.y1)
      const length = Math.hypot(to.x - from.x, to.y - from.y)
      if (length < 0.1) continue
      const dir = { x: (to.x - from.x) / length, y: (to.y - from.y) / length }
      lines.push({
        words,
        baseline: from,
        dir,
        size: Math.max(1, sizeOf(
          words, Math.abs(dir.x) > Math.abs(dir.y) ? 'x' : 'y', line.rowAttributes.rowHeight / image.scale, measure,
        )),
      })
    }
  }
  return { languages, lines }
}
