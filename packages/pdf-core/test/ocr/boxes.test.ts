import { describe, expect, it } from 'vitest'
import { withoutBoxes } from '../../src/ocr/boxes.js'

const W = 200, H = 120
type Box = [x0: number, y0: number, x1: number, y1: number]
const picture = (...ink: Box[]): Uint8Array => {
  const grey = new Uint8Array(W * H).fill(240)
  for (const [x0, y0, x1, y1] of ink) for (let y = y0; y < y1; y++) grey.fill(30, y * W + x0, y * W + x1)
  return grey
}
const outline = (x0: number, y0: number, x1: number, y1: number, t = 3): Box[] =>
  [[x0, y0, x1, y0 + t], [x0, y1 - t, x1, y1], [x0, y0, x0 + t, y1], [x1 - t, y0, x1, y1]]
const ink = (grey: Uint8Array): number => grey.reduce((n, v) => n + (v < 200 ? 1 : 0), 0)

describe('withoutBoxes', () => {
  it('takes out an empty box and leaves the number beside it', () => {
    const digit: Box = [60, 40, 66, 70]
    expect(ink(withoutBoxes(picture(...outline(30, 40, 50, 72), digit), W, H))).toBe(6 * 30)
  })

  it('takes a tick that touches its box, but not a digit written in one', () => {
    const tick: Box[] = Array.from({ length: 36 }, (_, i) => [42 + i, 78 - i, 46 + i, 82 - i])
    expect(ink(withoutBoxes(picture(...outline(40, 40, 82, 82), ...tick), W, H))).toBe(0)
    expect(ink(withoutBoxes(picture(...outline(40, 40, 82, 82), [58, 50, 63, 72]), W, H))).toBe(5 * 22)
  })

  it('leaves letters and digits: round corners, an open side, a bar across, a filled block', () => {
    const zero = Array.from({ length: 44 }, (_, y): Box[] => {
      const x = Math.round(14 * Math.sqrt(1 - ((y - 21.5) / 22) ** 2))
      const hole = Math.abs(y - 21.5) < 18 ? Math.round(10 * Math.sqrt(1 - ((y - 21.5) / 18) ** 2)) : 0
      return hole ? [[60 - x, 30 + y, 60 - hole, 31 + y], [60 + hole, 30 + y, 60 + x, 31 + y]] : [[60 - x, 30 + y, 60 + x, 31 + y]]
    }).flat()
    const [top, bottom, left, right] = outline(40, 40, 64, 76, 4) as [Box, Box, Box, Box]
    for (const shape of [zero, [top, left, right], [top, bottom, left], [top, bottom, left, right, [40, 56, 64, 60] as Box], [[40, 40, 70, 70] as Box]]) {
      const grey = picture(...shape)
      expect(withoutBoxes(grey, W, H)).toBe(grey)
    }
  })
})
