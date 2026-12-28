import type { OcrImage } from '@margin/pdf-core'
import type { Line, Word } from 'tesseract.js'

type Sign = OcrImage['taka'][number]
type Box = Word['bbox']

const isBeside = (sign: Sign, { y0, y1 }: Box): boolean => {
  const middle = (sign.y0 + sign.y1) / 2
  return middle > y0 - (y1 - y0) * 0.3 && middle < y1 + (y1 - y0) * 0.3
}
const around = (a: Box, b: Box): Box =>
  ({ x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) })

/**
 * Put the taka signs that were taken out of the picture back in what was
 * read: in front of the amount, or by themselves. One that would stand in
 * the middle of a word was a letter after all; those are handed back.
 */
export function withTaka(lines: Line[], signs: Sign[]): { lines: Line[]; wrong: Sign[] } {
  const out = lines.map((line) => ({ ...line, words: [...line.words] }))
  const wrong: Sign[] = []
  for (const sign of signs) {
    const { x0, y0, x1, y1 } = sign
    const box: Box = { x0, y0, x1, y1 }
    const high = y1 - y0
    const near = out.flatMap((line) => line.words.map((word, at) => ({ line, word, at })))
      .filter(({ word }) => isBeside(sign, word.bbox))
    const change = ({ line, word, at }: (typeof near)[number], text: string): void => {
      line.words[at] = { ...word, text, bbox: around(word.bbox, box) }
    }

    // -৳500 and (৳) may come back as one word with a hole in it.
    const over = near.find(({ word: { bbox: b } }) => b.x0 < x0 && b.x1 > x1)
    if (over) {
      const parts = /^([-–−(]+)([0-9০-৯)].*)$/.exec(over.word.text)
      if (parts) change(over, `${parts[1]}৳${parts[2]}`)
      else wrong.push(sign)
      continue
    }
    const middle = (x0 + x1) / 2
    const after = near.filter(({ word: { bbox: b } }) => (b.x0 + b.x1) / 2 > middle).sort((a, b) => a.word.bbox.x0 - b.word.bbox.x0)[0]
    const before = near.filter(({ word: { bbox: b } }) => (b.x0 + b.x1) / 2 <= middle).sort((a, b) => b.word.bbox.x1 - a.word.bbox.x1)[0]
    const space = after ? after.word.bbox.x0 - x1 : Infinity
    if (before && x0 - before.word.bbox.x1 < high * 0.2 && /[\p{L}\p{M}\p{N}]$/u.test(before.word.text)) { wrong.push(sign); continue }
    if (after && space < high * 0.6 && /^[0-9০-৯]/.test(after.word.text)) { change(after, `৳${after.word.text}`); continue }
    if (after && space < high * 0.2 && /^[\p{L}\p{M}]/u.test(after.word.text)) { wrong.push(sign); continue }

    // (৳), of which the brackets came back as words of their own.
    if (before && after && /\($/.test(before.word.text) && /^\)/.test(after.word.text) && space < high && x0 - before.word.bbox.x1 < high) {
      before.line.words[before.at] = {
        ...before.word, text: `${before.word.text}৳${after.word.text}`, bbox: around(around(before.word.bbox, box), after.word.bbox),
        // Brackets around a gap are never read with much certainty.
        confidence: 95,
      }
      after.line.words.splice(after.at, 1)
      continue
    }

    const like = after ?? before
    const word = { ...(like?.word ?? {}), text: '৳', confidence: 95, bbox: box } as Word
    if (like && Math.min(space, before ? x0 - before.word.bbox.x1 : Infinity) < high * 3) {
      like.line.words.splice(after ? after.at : like.at + 1, 0, word)
      continue
    }
    // Nothing near it: a line of its own, as in a table's cell.
    const next = out.findIndex(({ bbox: b }) => (b.y0 + b.y1) / 2 > y1 || (b.y1 > y0 && b.x0 > x1))
    out.splice(next < 0 ? out.length : next, 0, {
      text: '৳', confidence: 95, bbox: box, words: [word],
      baseline: { x0, y0: y1, x1, y1 }, rowAttributes: { rowHeight: high * 1.3 },
    } as unknown as Line & { words: Word[] })
  }
  return { lines: out, wrong }
}
