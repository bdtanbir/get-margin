import { describe, expect, it } from 'vitest'
import { withoutRules } from '../../src/ocr/rules.js'

const W = 1000, H = 600
type Box = [x0: number, y0: number, x1: number, y1: number]
function picture(...ink: Box[]): Uint8Array {
  const grey = new Uint8Array(W * H).fill(240)
  for (const [x0, y0, x1, y1] of ink) for (let y = y0; y < y1; y++) grey.fill(30, y * W + x0, y * W + x1)
  return grey
}
const darkIn = (grey: Uint8Array, [x0, y0, x1, y1]: Box): number => {
  let n = 0
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (grey[y * W + x]! < 200) n++
  return n
}

describe('withoutRules', () => {
  it('takes out the lines of a table, crossings too, and leaves what is in the cells', () => {
    const letter: Box = [300, 200, 320, 240]
    const out = withoutRules(picture(
      [100, 100, 900, 104], [100, 300, 900, 304], [100, 100, 104, 304], [500, 100, 504, 304], [896, 100, 900, 304], letter,
    ), W, H).grey
    expect(darkIn(out, letter)).toBe(20 * 40)
    expect(darkIn(out, [0, 0, W, H])).toBe(20 * 40)
  })

  it('keeps a letter whole where it stands on a line', () => {
    const letter: Box = [300, 260, 320, 300]
    const out = withoutRules(picture([100, 300, 900, 304], letter), W, H).grey
    expect(darkIn(out, letter)).toBe(20 * 40)
    expect(darkIn(out, [330, 290, 900, 310])).toBe(0)
  })

  it('follows a line that is off level by a pixel or two', () => {
    const out = withoutRules(picture([100, 300, 500, 303], [500, 301, 900, 304]), W, H).grey
    expect(darkIn(out, [0, 0, W, H])).toBe(0)
  })

  it('does not touch a page without lines, a dark panel, or the headline of a word', () => {
    for (const grey of [
      picture([300, 200, 320, 240]),
      picture([100, 100, 900, 180]),
      picture([100, 100, 500, 105], [150, 105, 160, 140]),
    ]) expect(withoutRules(grey, W, H).grey).toBe(grey)
  })

  it('says where the lines of a table are, and calls nothing else a table', () => {
    const grid = withoutRules(picture(
      [100, 100, 900, 104], [100, 200, 900, 204], [100, 300, 900, 304],
      [100, 100, 104, 304], [500, 100, 504, 304], [896, 100, 900, 304],
    ), W, H).tables
    expect(grid).toHaveLength(1)
    expect(grid[0]!.xs.map((x) => Math.round(x / 100))).toEqual([1, 5, 9])
    expect(grid[0]!.ys.map((y) => Math.round(y / 100))).toEqual([1, 2, 3])
    // A heading's rule and the one between two columns.
    expect(withoutRules(picture([100, 100, 900, 104], [500, 104, 504, 500]), W, H).tables).toEqual([])
  })
})
