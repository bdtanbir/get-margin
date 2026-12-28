import { paperOf } from './rules.js'

/** The side of the squares a page is judged in, in pixels at the size OCR reads. */
const SQUARE = 32
/** Ink between these parts of the paper's brightness is faint. Lighter is a stain, or the other side showing through. */
const DARKEST = 0.45, LIGHTEST = 0.8

/**
 * Make faint print as dark as the rest.
 *
 * The engine picks one brightness that separates ink from paper. On a page
 * with black text that leaves pale grey text on the side of the paper, and
 * the line is missing without a word about it. Only where nothing darker is
 * near, and never a tinted panel, which is all ink and no paper.
 */
export function withoutFaintness(grey: Uint8Array, w: number, h: number): Uint8Array {
  const paper = paperOf(grey)
  const across = Math.ceil(w / SQUARE), down = Math.ceil(h / SQUARE)
  const ink = new Uint8Array(across * down).fill(255)
  const isPrint = new Uint8Array(across * down)
  for (let r = 0; r < down; r++) {
    for (let c = 0; c < across; c++) {
      const hist = new Uint32Array(256)
      let count = 0
      for (let y = r * SQUARE; y < Math.min(h, (r + 1) * SQUARE); y++) {
        for (let x = c * SQUARE; x < Math.min(w, (c + 1) * SQUARE); x++) { hist[grey[y * w + x]!]!++; count++ }
      }
      // Not the very darkest: that may be a speck.
      let v = 0
      for (let few = 6; v < 255 && (few -= hist[v]!) > 0;) v++
      ink[r * across + c] = v
      let light = 0
      for (let p = Math.floor(paper * 0.9); p < 256; p++) light += hist[p]!
      isPrint[r * across + c] = v < paper * LIGHTEST && light > count * 0.4 ? 1 : 0
    }
  }

  let out: Uint8Array | undefined
  for (let r = 0; r < down; r++) {
    for (let c = 0; c < across; c++) {
      let near = 255, print = false
      for (let v = Math.max(0, r - 1); v <= Math.min(down - 1, r + 1); v++) {
        for (let u = Math.max(0, c - 1); u <= Math.min(across - 1, c + 1); u++) {
          near = Math.min(near, ink[v * across + u]!)
          if (isPrint[v * across + u]) print = true
        }
      }
      // A square with no paper in it is a panel, whatever is beside it.
      if (!print || near < paper * DARKEST || (ink[r * across + c]! < paper * LIGHTEST && !isPrint[r * across + c])) continue
      out ??= grey.slice()
      const stretch = paper / (paper - near)
      for (let y = r * SQUARE; y < Math.min(h, (r + 1) * SQUARE); y++) {
        for (let x = c * SQUARE; x < Math.min(w, (c + 1) * SQUARE); x++) {
          const at = y * w + x
          out[at] = Math.max(0, Math.min(255, paper - (paper - grey[at]!) * stretch))
        }
      }
    }
  }
  return out ?? grey
}
