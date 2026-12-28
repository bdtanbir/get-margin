import type { Line, Word } from 'tesseract.js'
import { DOUBTFUL } from './doubtful'

const BANGLA_NUMBER = /^[(]?[০-৯](?:[০-৯.,/:-]*[০-৯])?[).,%।]*$/
const count = (text: string, digits: RegExp): number => text.match(digits)?.length ?? 0
const bangla = (text: string): number => count(text, /[০-৯]/g)
const latin = (text: string): number => count(text, /[0-9]/g)

/**
 * Whether the numbers around a word are Bangla ones: in its line, or in the
 * lines about it, as most of a row may have been misread together.
 */
function amongBangla(lines: Line[], at: number, word: Word): boolean {
  const around = (from: number, to: number): number => {
    let more = 0
    for (const line of lines.slice(Math.max(0, from), to)) {
      for (const w of line.words) if (w !== word) more += Math.sign(bangla(w.text) - latin(w.text))
    }
    return more
  }
  return around(at, at + 1) > 0 || around(at - 3, at + 4) > 0
}

/** Words that stand where a Bangla number should and are not one, and Bangla numbers the engine is unsure of. */
function suspects(lines: Line[]): Word[] {
  return lines.flatMap((line, i) => line.words.filter((w) =>
    !/\p{Script=Bengali}/u.test(w.text.replace(/[০-৯]/g, '')) &&
    (BANGLA_NUMBER.test(w.text)
      ? w.confidence < DOUBTFUL
      : (latin(w.text) > 0 || w.confidence < DOUBTFUL || w.text.length === 1) && amongBangla(lines, i, w))))
}

/** Whether a page read in both languages should be read again in Bangla alone. */
export const needsBangla = (lines: Line[]): boolean => suspects(lines).length > 0

/**
 * Bangla numbers that were read as English ones, put right.
 *
 * With both languages to choose from the engine takes ৪০.০০ for 80.00, and
 * is sure of it. Among Bangla numbers such a word is replaced by what
 * Bangla alone makes of it, if that is a Bangla number through and through:
 * a number that really is English comes back with English digits in it.
 * Of two Bangla readings the surer one is kept.
 */
export function withBangla(lines: Line[], again: Line[]): Line[] {
  const readings = again.flatMap((l) => l.words)
  const better = new Map<Word, Word>()
  for (const word of suspects(lines)) {
    const { x0, y0, x1, y1 } = word.bbox
    const same = readings.find(({ bbox: b }) => {
      const across = Math.min(x1, b.x1) - Math.max(x0, b.x0), down = Math.min(y1, b.y1) - Math.max(y0, b.y0)
      return down > 0 && across > 0.7 * Math.max(x1 - x0, b.x1 - b.x0)
    })
    if (!same || !BANGLA_NUMBER.test(tidyNumber(same.text))) continue
    if (!BANGLA_NUMBER.test(word.text) || same.confidence > word.confidence) better.set(word, same)
  }
  return lines.map((line) => ({
    ...line,
    words: line.words.map((w) => {
      const same = better.get(w)
      return same ? { ...w, text: same.text, confidence: same.confidence } : w
    }),
  }))
}

/**
 * What can only be a slip in a number, put right: digits of two scripts in
 * one number, where ৪ and 8 look alike, and a doubled or misread point.
 */
export function tidyNumber(text: string): string {
  if (!/^[^\p{L}]*$/u.test(text) || bangla(text) + latin(text) < 2) return text
  let out = text
  if (bangla(out) > 0 && latin(out) > 0) {
    // One ৪ is often reported twice, once in each script.
    out = out.replace(/8৪|৪8/g, (pair) => (bangla(text) >= latin(text) ? '৪' : pair))
    out = bangla(out) >= latin(out) ? out.replace(/8/g, '৪') : out.replace(/৪/g, '8')
    // ৭ looks like a 9.
    if (bangla(out) > latin(out)) out = out.replace(/9/g, '৭')
  }
  // The last group of a number has three digits, so two are a fraction.
  return out.replace(/(?<=[0-9০-৯])(?:,\.|\.,)(?=[0-9০-৯])/g, '.')
    .replace(/^([0-9০-৯]{1,3}(?:,[0-9০-৯]{2,3})*,[0-9০-৯]{3}),(?=[0-9০-৯]{2}$)/, '$1.')
    .replace(/^([০-৯]{1,3}):([০-৯]{2})$/, (time, hours: string, minutes: string) =>
      (hours <= '২৩' && hours.length <= 2 || hours.length === 1) && minutes <= '৫৯' ? time : `${hours}.${minutes}`)
}

/** A number put together wrongly, or put right by guessing: worth a look, however sure the engine was. */
export const isOddNumber = (read: string, tidy: string): boolean =>
  (/[০-৯]/.test(tidy) && read !== tidy) || /^[০-৯]{1,3},[০-৯]{2}$/.test(tidy)
