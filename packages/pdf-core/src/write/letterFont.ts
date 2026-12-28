/** One glyph of a letter, placed relative to the letter's pen, in font units. */
export type Part = { gid: number; x: number; y: number }
export type LetterGlyph = { parts: Part[]; advance: number }

/**
 * A copy of a TrueType font in which each letter in `added` is ONE glyph,
 * numbered from the end of the font's own.
 *
 * A Bangla letter is drawn from several pieces, some of them out of order or
 * on top of each other. Written to a page piece by piece it looks right, but
 * every PDF reader then guesses at the text from where the pieces lie, and
 * splits words or loses characters. As a single glyph it is like any other
 * letter. TrueType has had glyphs made of glyphs from the start, for accents.
 *
 * Glyphs neither in `used` nor part of a letter are emptied, which leaves
 * the numbering alone and most of the file's size behind. The joining rules
 * go too: they have done their work.
 */
export function withLetters(bytes: Uint8Array, added: readonly LetterGlyph[], used: Iterable<number>): Uint8Array {
  const src = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const tables = new Map<string, Uint8Array>()
  for (let i = 0; i < src.getUint16(4); i++) {
    const at = 12 + i * 16
    const tag = String.fromCharCode(...bytes.subarray(at, at + 4))
    const offset = src.getUint32(at + 8)
    tables.set(tag, bytes.subarray(offset, offset + src.getUint32(at + 12)))
  }
  const table = (tag: string): Uint8Array => {
    const t = tables.get(tag)
    if (!t) throw new Error(`this font has no ${tag} table`)
    return t
  }
  const view = (t: Uint8Array): DataView => new DataView(t.buffer, t.byteOffset, t.byteLength)

  const head = table('head').slice(), hhea = table('hhea').slice(), maxp = table('maxp').slice()
  const glyf = table('glyf'), loca = view(table('loca')), hmtx = view(table('hmtx'))
  const long = view(head).getInt16(50) === 1
  const count = view(maxp).getUint16(4), measured = view(hhea).getUint16(34)
  const start = (g: number): number => (long ? loca.getUint32(g * 4) : loca.getUint16(g * 2) * 2)
  const outline = (g: number): Uint8Array => glyf.subarray(start(g), start(g + 1))

  // What to keep: what is used, and what that is itself made of.
  const keep = new Set<number>([0])
  const visit = (g: number): void => {
    if (keep.has(g) || g >= count) return
    keep.add(g)
    const o = outline(g)
    if (o.length === 0 || view(o).getInt16(0) >= 0) return
    const v = view(o)
    for (let at = 10, more = true; more;) {
      const flags = v.getUint16(at)
      visit(v.getUint16(at + 2))
      at += 4 + (flags & 1 ? 4 : 2) + (flags & 8 ? 2 : flags & 0x40 ? 4 : flags & 0x80 ? 8 : 0)
      more = (flags & 0x20) !== 0
    }
  }
  for (const g of used) visit(g)
  for (const l of added) for (const p of l.parts) visit(p.gid)

  const outlines: Uint8Array[] = []
  const metrics = new DataView(new ArrayBuffer((count + added.length) * 4))
  for (let g = 0; g < count; g++) {
    outlines.push(keep.has(g) ? outline(g) : new Uint8Array())
    metrics.setUint16(g * 4, hmtx.getUint16(Math.min(g, measured - 1) * 4))
    metrics.setInt16(g * 4 + 2, g < measured ? hmtx.getInt16(g * 4 + 2) : hmtx.getInt16(measured * 4 + (g - measured) * 2))
  }
  let most = 1
  added.forEach((letter, i) => {
    const parts = letter.parts.filter((p) => outline(p.gid).length > 0)
    most = Math.max(most, parts.length)
    const o = new DataView(new ArrayBuffer(parts.length === 0 ? 0 : 10 + parts.length * 8))
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
    parts.forEach((p, k) => {
      const v = view(outline(p.gid))
      x0 = Math.min(x0, v.getInt16(2) + p.x); y0 = Math.min(y0, v.getInt16(4) + p.y)
      x1 = Math.max(x1, v.getInt16(6) + p.x); y1 = Math.max(y1, v.getInt16(8) + p.y)
      const at = 10 + k * 8
      // Offsets, as words; "more follow"; and that the pieces may overlap.
      o.setUint16(at, 0x0003 | (k < parts.length - 1 ? 0x0020 : 0) | (k === 0 ? 0x0400 : 0))
      o.setUint16(at + 2, p.gid)
      o.setInt16(at + 4, p.x)
      o.setInt16(at + 6, p.y)
    })
    if (parts.length > 0) [-1, x0, y0, x1, y1].forEach((n, k) => o.setInt16(k * 2, n))
    outlines.push(new Uint8Array(o.buffer))
    metrics.setUint16((count + i) * 4, Math.max(0, letter.advance))
    metrics.setInt16((count + i) * 4 + 2, parts.length === 0 ? 0 : x0)
  })

  const total = outlines.length
  const starts = new DataView(new ArrayBuffer((total + 1) * 4))
  let end = 0
  outlines.forEach((o, i) => { starts.setUint32(i * 4, end); end += padded(o.length) })
  starts.setUint32(total * 4, end)
  const shapes = new Uint8Array(end)
  outlines.forEach((o, i) => shapes.set(o, starts.getUint32(i * 4)))

  view(head).setInt16(50, 1)
  view(hhea).setUint16(34, total)
  const m = view(maxp)
  m.setUint16(4, total)
  // Limits a reader may size its buffers by: our letters at their largest.
  const limit = (at: number, value: number): void => m.setUint16(at, Math.min(0xffff, Math.max(m.getUint16(at), value)))
  limit(10, Math.max(m.getUint16(6), m.getUint16(10)) * most)
  limit(12, Math.max(m.getUint16(8), m.getUint16(12)) * most)
  limit(28, most)
  limit(30, m.getUint16(30) + 1)

  const out: Array<[string, Uint8Array]> = []
  for (const tag of ['OS/2', 'cmap', 'cvt ', 'fpgm', 'name', 'prep']) {
    const t = tables.get(tag)
    if (t) out.push([tag, t])
  }
  // Version 3: no glyph names, which would have to match the new count.
  const post = table('post').slice(0, 32)
  view(post).setUint32(0, 0x00030000)
  out.push(
    ['glyf', shapes], ['head', head], ['hhea', hhea], ['hmtx', new Uint8Array(metrics.buffer)],
    ['loca', new Uint8Array(starts.buffer)], ['maxp', maxp], ['post', post],
  )
  return assemble(out.sort(([a], [b]) => (a < b ? -1 : 1)))
}

/** How many glyphs a TrueType font has. */
export function glyphCount(bytes: Uint8Array): number {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  for (let i = 0; i < v.getUint16(4); i++) {
    const at = 12 + i * 16
    if (v.getUint32(at) === 0x6d617870 /* maxp */) return v.getUint16(v.getUint32(at + 8) + 4)
  }
  throw new Error('this font has no maxp table')
}

const padded = (n: number): number => (n + 3) & ~3

function assemble(tables: ReadonlyArray<[string, Uint8Array]>): Uint8Array {
  const n = tables.length, power = 2 ** Math.floor(Math.log2(n))
  const top = 12 + n * 16
  const file = new Uint8Array(top + tables.reduce((sum, [, t]) => sum + padded(t.length), 0))
  const v = new DataView(file.buffer)
  v.setUint32(0, 0x00010000)
  v.setUint16(4, n)
  v.setUint16(6, power * 16)
  v.setUint16(8, Math.log2(power))
  v.setUint16(10, (n - power) * 16)
  const sum = (from: number, length: number): number => {
    let s = 0
    for (let i = from; i < from + length; i += 4) s = (s + v.getUint32(i)) >>> 0
    return s
  }
  let at = top, headAt = 0
  tables.forEach(([tag, t], i) => {
    file.set(t, at)
    if (tag === 'head') { headAt = at; v.setUint32(at + 8, 0) }
    const entry = 12 + i * 16
    for (let k = 0; k < 4; k++) file[entry + k] = tag.charCodeAt(k)
    v.setUint32(entry + 4, sum(at, padded(t.length)))
    v.setUint32(entry + 8, at)
    v.setUint32(entry + 12, t.length)
    at += padded(t.length)
  })
  v.setUint32(headAt + 8, (0xb1b0afba - sum(0, file.length)) >>> 0)
  return file
}
