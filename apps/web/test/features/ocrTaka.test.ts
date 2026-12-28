import { describe, expect, it } from 'vitest'
import type { Line } from 'tesseract.js'
import { unsureButLikely } from '@/features/ocr/tables'
import { withTaka } from '@/features/ocr/taka'
import { toOcrPage } from '@/features/ocr/toOcrPage'
import { countBangla } from '@/features/ocr/bangla'

type W = [text: string, x0: number, x1: number, confidence?: number]
const line = (...words: W[]): Line => ({
  text: words.map((w) => w[0]).join(' '), confidence: 90,
  words: words.map(([text, x0, x1, confidence = 95]) => ({ text, confidence, bbox: { x0, y0: 100, x1, y1: 130 } })),
  bbox: { x0: words[0]![1], y0: 100, x1: words.at(-1)![2], y1: 130 },
  baseline: { x0: words[0]![1], y0: 130, x1: words.at(-1)![2], y1: 130 }, rowAttributes: { rowHeight: 34 },
}) as unknown as Line
const sign = (x0: number, y0 = 102) => ({ x0, y0, x1: x0 + 22, y1: y0 + 27, pixels: new Uint8Array() })
const text = (lines: Line[]): string[] => lines.map((l) => l.words.map((w) => w.text).join(' '))

describe('withTaka', () => {
  it('puts the sign in front of its amount', () => {
    const { lines, wrong } = withTaka([line(['total', 0, 80], ['১,২৫০', 125, 200], ['only', 220, 280])], [sign(100)])
    expect(text(lines)).toEqual(['total ৳১,২৫০ only'])
    expect(lines[0]!.words[1]!.bbox.x0).toBe(100)
    expect(wrong).toEqual([])
  })

  it('puts it inside a minus and brackets', () => {
    expect(text(withTaka([line(['-500', 90, 200])], [sign(100)]).lines)).toEqual(['-৳500'])
    expect(text(withTaka([line(['Amount', 0, 80], ['(', 88, 96], ['):', 126, 140])], [sign(100)]).lines)).toEqual(['Amount (৳):'])
  })

  it('leaves it by itself where no amount follows', () => {
    expect(text(withTaka([line(['Taka', 0, 80])], [sign(600)]).lines)).toEqual(['৳', 'Taka'].reverse())
    expect(text(withTaka([], [sign(600)]).lines)).toEqual(['৳'])
  })

  it('hands back what was a letter', () => {
    const b = sign(100)
    expect(withTaka([line(['ook', 125, 180])], [b]).wrong).toEqual([b])
    expect(withTaka([line(['jo', 60, 98])], [b]).wrong).toEqual([b])
  })
})

describe('words the engine is unsure of', () => {
  const image = { toPage: [1, 0, 0, 1, 0, 0] as [number, number, number, number, number, number], scale: 1 }
  const read = (...words: W[]): string[] => {
    const lines = [line(...words)]
    return toOcrPage(lines, image, ['eng', 'ben'], undefined, unsureButLikely(lines)).lines.flatMap((l) => l.words.map((w) => w.text))
  }

  it('keeps them in a line that is otherwise read well, to be checked', () => {
    expect(read(['Won', 0, 40], ['Lira', 50, 90], ['5000', 100, 150, 7])).toEqual(['Won', 'Lira', '5000'])
    expect(read(['Name', 0, 40], ['/', 50, 55, 56], ['নাম', 60, 90])).toEqual(['Name', '/', 'নাম'])
  })

  it('still drops a line of smudges', () => {
    expect(read(['x~', 0, 40, 10], ['Noo', 50, 90, 5], ['ok', 100, 120])).toEqual(['ok'])
  })

  it('takes a 9 in a Bangla number for the ৭ it looks like, and asks about it', () => {
    const [read9] = toOcrPage([line(['9৮,৪৮৮', 0, 90])], image, ['eng', 'ben']).lines
    expect(read9!.words[0]).toMatchObject({ text: '৭৮,৪৮৮', confidence: 84 })
  })

  it('puts right words that are none, and leaves খণ্ড', () => {
    expect(read(['খতু', 0, 40], ['খণের', 50, 90], ['খণ্ড', 100, 140], ['স্তী', 150, 190])).toEqual(['ঋতু', 'ঋণের', 'খণ্ড', 'স্ত্রী'])
  })
})

describe('countBangla', () => {
  const headlines = [0, 100, 200].map((x) => ({ from: x, to: x + 80, top: 102, bottom: 105 }))

  it('needs words on a line where nothing was read with certainty', () => {
    expect(countBangla(headlines, [line(['ETHIE', 0, 80, 40], ['AC', 100, 180, 20])])).toBe(3)
    expect(countBangla(headlines, [])).toBe(3)
    expect(countBangla(headlines, [line(['TOTAL', 0, 80])])).toBe(2)
  })
})
