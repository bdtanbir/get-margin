import { INK, paperOf } from './rules.js'

/** The grid a shape is compared on, and the sizes it is looked for in, in pixels at the size OCR reads. */
const ACROSS = 14, DOWN = 18, LEAST = 16, MOST = 130

/**
 * How alike a shape has to be, and by how much more than to a letter. In
 * small print a sign and a "b" come close, so one very like it is let off:
 * measured on 18,000 other letters, none was. See `withTaka` for the rest.
 */
const ALIKE = 0.72, CLEARLY = 0.02, VERY = 0.82, NEARLY = -0.05

/** The sign in seven typefaces: how full each square of the grid is, 0 to 9, row by row. */
const TAKA = [
  '378610000000009999600000000069998000000000028980000000000079800000000088999888888870889998888888700079800000000000798000366620007980029999940079800499999800798001698899007980000007990079800000299600798000018992007993003899400029999999830000037999751000',
  '168750000000006999960000000069999910000000289999200000000079992000000038999988888860399999999999603789997777775000699920134300006999228999820069992599999700699923999999006999203699990069992001999600699930289992003999979999500006999999940000004798741000',
  '999940000000005999930000000016689700000000000599000000007778997777777499999999999996222499222233210001990006996000019900499996000199005999990001990029999900019900024469000199000001890001990000289600019930148992000199999999500000699999950000000599852000',
  '396100000000005998100000000003895000000000006970000000000049700000000000497000000000567986666666669999999999999934698444444444004970001420000049700699971000497009999970004970038869800049700000398000497000006970002994001799200005998799830000003899951000',
  '998300000000009999300000000013896000000000005980000000000059800000000011598111475300999999679999609999995286699500598000000699005980000004990059800000049900598000000498005980000007960059800000399300598000018981002996225899200006999999840000004899851000',
  '379710000000007569700000000000079100000000000492000000000003920000000001469544444444018898888888870003920000000000039201564000000392199986000003924999273000039249991350000392056403500003920000063000039200003810000392001493000003987799400000006998610000',
  '399910000000007999300000000015798000000000005980000000000059800000000000598000000000115991101999407999996179999215799552799992005980007999960059800029999900598000014999005980000049920059800003997100598000089930002794035997100002886899710000002999921000',
].map(squares)

/** The letters nearest to it, "a" and "b" of some faces. ৮ is not: nothing crosses its stem. */
const LETTERS = [
  '045830000000007999800000000029998000000000039982000000000399800000000003998000000000039996799984000399999999996003999997699994039996000599970399820001899703998000007997039980000079970399800001899203999300059960039999556998200399999999500000455999510000',
  '493000000000009930000000000029943333200000169999998610000005666668820000000000069600999999999999999999999999999400696000000000006960003610000069600999960000696009999830006960016699400069600004971000696000179600006960017982000049999997500000039999610000',
  '699500000000004798000000000000780000000000007800000000000078001220000000780569953000007969855798100079951001797000796000000792007930000001860078000000006900780000000069007800000000670079300000028400797000000582248997300269608998598778861044430389962000',
  '006800000000003999940000000099999500000000899999200000001899992000000003899940000000006999933300000069999999442000699999999961006999999999920069999999999600699993379999006999900699990069999778999900699999999993006999999999920018999999961000019999991000',
  '699995000000004999970000000039999700000000079997000000000799983111100007999999999400079999999999500799997689999307999930399995079997002999990899970029999907999700299999079997002999990799981029999707999940499993079999849999400799999999941001444599962000',
].map(squares)

function squares(digits: string): Float64Array {
  return Float64Array.from(digits, Number)
}

/** 1 for the same shape, 0 for shapes with nothing in common. */
function likeness(a: Float64Array, b: Float64Array): number {
  let ma = 0, mb = 0
  for (let i = 0; i < a.length; i++) { ma += a[i]!; mb += b[i]! }
  ma /= a.length; mb /= b.length
  let both = 0, aa = 0, bb = 0
  for (let i = 0; i < a.length; i++) {
    const p = a[i]! - ma, q = b[i]! - mb
    both += p * q; aa += p * p; bb += q * q
  }
  return both / Math.sqrt(aa * bb || 1)
}

const nearest = (shapes: Float64Array[], to: Float64Array): number => Math.max(...shapes.map((s) => likeness(s, to)))

/** A taka sign taken out of the picture: where it was, and what to put back if it was none. */
export type TakaSign = { x0: number; y0: number; x1: number; y1: number; pixels: Uint8Array }

/**
 * Take the taka signs out of a picture, and say where they were.
 *
 * The engine has never seen one. It reads ৳1,500.00 as $1,500.00, and
 * ৳১,২৫০ as ৮১,২৫০, eighty-one thousand, and is sure of both. Without
 * the sign it reads the amount right, and the sign is put in front again.
 *
 * Changes the picture it is given.
 */
export function takeTaka(grey: Uint8Array, w: number, h: number): TakaSign[] {
  const paper = paperOf(grey), dark = paper * INK
  const seen = new Uint8Array(grey.length)
  const signs: TakaSign[] = []
  for (let start = 0; start < grey.length; start++) {
    if (seen[start] || grey[start]! >= dark) continue
    const shape = [start]
    seen[start] = 1
    const startX = start % w, startY = (start / w) | 0
    let left = startX, right = startX, bottom = startY, fits = true
    for (let i = 0; i < shape.length; i++) {
      const at = shape[i]!, x = at % w, y = (at / w) | 0
      if (Math.abs(x - startX) > MOST || y - startY > MOST) { fits = false; break }
      left = Math.min(left, x); right = Math.max(right, x); bottom = Math.max(bottom, y)
      for (let v = Math.max(0, y - 1); v <= Math.min(h - 1, y + 1); v++) {
        for (let u = Math.max(0, x - 1); u <= Math.min(w - 1, x + 1); u++) {
          const next = v * w + u
          if (!seen[next] && grey[next]! < dark) { seen[next] = 1; shape.push(next) }
        }
      }
    }
    const wide = right - left + 1, high = bottom - startY + 1
    if (!fits || high < LEAST || high > MOST || wide < high * 0.5 || wide > high * 1.15) continue

    const grid = new Float64Array(ACROSS * DOWN)
    for (const at of shape) {
      const x = ((at % w) - left) * ACROSS / wide, y = (((at / w) | 0) - startY) * DOWN / high
      const x1 = x + ACROSS / wide, y1 = y + DOWN / high
      // A pixel can lie across several squares.
      for (let r = Math.floor(y); r < y1 && r < DOWN; r++) {
        for (let c = Math.floor(x); c < x1 && c < ACROSS; c++) {
          const square = r * ACROSS + c
          grid[square] = grid[square]! + (Math.min(x1, c + 1) - Math.max(x, c)) * (Math.min(y1, r + 1) - Math.max(y, r))
        }
      }
    }
    const alike = nearest(TAKA, grid)
    if (alike < ALIKE || alike < nearest(LETTERS, grid) + (alike >= VERY ? NEARLY : CLEARLY)) continue

    // Its soft edges go too, but no ink of anything beside it.
    const x0 = Math.max(0, left - 2), y0 = Math.max(0, startY - 2), x1 = Math.min(w, right + 3), y1 = Math.min(h, bottom + 3)
    const own = new Set(shape)
    const pixels = new Uint8Array((x1 - x0) * (y1 - y0))
    for (let y = y0, i = 0; y < y1; y++) {
      for (let x = x0; x < x1; x++, i++) {
        const at = y * w + x
        pixels[i] = grey[at]!
        if (own.has(at) || grey[at]! >= dark) grey[at] = paper
      }
    }
    signs.push({ x0, y0, x1, y1, pixels })
  }
  return signs
}
