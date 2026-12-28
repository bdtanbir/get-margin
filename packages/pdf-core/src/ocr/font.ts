import type * as mupdf from 'mupdf'

/**
 * How wide every character of the font is, in thousandths of the size.
 * Arbitrary: each word is stretched to its own width when it is drawn.
 */
export const GLYPH_WIDTH = 500
/** How far text reaches above and below its baseline, in thousandths of the size. */
export type Reach = { name: string; ascent: number; descent: number }
/** Named as Tesseract names the same thing in the PDFs it writes itself. */
export const LATIN: Reach = { name: 'GlyphLessFont', ascent: 800, descent: -200 }
/**
 * Bangla's signs stand above and hang below its letters: up to 1060 and 390,
 * measured in the faces of this app, macOS and Windows. A redaction erases
 * the picture inside a line's box, so a box they stick out of leaves them.
 */
export const BANGLA: Reach = { name: 'GlyphLessFontBangla', ascent: 1060, descent: -400 }

/** How tall a font of ours is for its size; undefined for any other font. */
export function ocrHeight(font: string): number | undefined {
  const reach = [LATIN, BANGLA].find((r) => r.name === font)
  return reach && (reach.ascent - reach.descent) / 1000
}

/**
 * A TrueType font with two empty glyphs, built here rather than shipped.
 *
 * Embedded, though nothing is ever drawn with it, because a viewer that has
 * no program for a font substitutes one of its own and may measure the text
 * with that instead.
 */
export function emptyTrueType({ ascent, descent } = LATIN): Uint8Array {
  const table = (size: number, fill: (v: DataView) => void): Uint8Array => {
    const bytes = new Uint8Array(size)
    fill(new DataView(bytes.buffer))
    return bytes
  }
  const tables: Array<[string, Uint8Array]> = [
    ['cmap', table(4 + 8 + 24 + 8, (v) => {
      // One format 4 subtable mapping nothing but the required 0xFFFF end.
      v.setUint16(2, 1); v.setUint16(4, 3); v.setUint16(6, 1); v.setUint32(8, 12)
      v.setUint16(12, 4); v.setUint16(14, 24); v.setUint16(18, 2); v.setUint16(20, 2)
      v.setUint16(26, 0xffff); v.setUint16(30, 0xffff); v.setInt16(32, 1)
    })],
    // Glyphs with no outline have zero length; the padding keeps the table
    // from being empty, which some readers treat as missing.
    ['glyf', new Uint8Array(4)],
    ['head', table(54, (v) => {
      v.setUint32(0, 0x00010000); v.setUint32(12, 0x5f0f3cf5)
      v.setUint16(18, 1000) // units per em
      v.setInt16(38, descent); v.setInt16(40, GLYPH_WIDTH); v.setInt16(42, ascent)
      v.setUint16(46, 8)
    })],
    ['hhea', table(36, (v) => {
      v.setUint32(0, 0x00010000); v.setInt16(4, ascent); v.setInt16(6, descent)
      v.setUint16(10, GLYPH_WIDTH); v.setUint16(34, 1)
    })],
    ['hmtx', table(6, (v) => { v.setUint16(0, GLYPH_WIDTH) })],
    ['loca', new Uint8Array(6)],
    ['maxp', table(32, (v) => { v.setUint32(0, 0x00010000); v.setUint16(4, 2); v.setUint16(14, 1) })],
    ['post', table(32, (v) => { v.setUint32(0, 0x00030000) })],
  ]
  const padded = (n: number): number => (n + 3) & ~3
  let at = 12 + tables.length * 16
  const out = new Uint8Array(at + tables.reduce((n, [, t]) => n + padded(t.length), 0))
  const v = new DataView(out.buffer)
  v.setUint32(0, 0x00010000)
  v.setUint16(4, tables.length); v.setUint16(6, 128); v.setUint16(8, 3)
  v.setUint16(10, tables.length * 16 - 128)
  tables.forEach(([tag, bytes], i) => {
    const entry = 12 + i * 16
    for (let k = 0; k < 4; k++) out[entry + k] = tag.charCodeAt(k)
    out.set(bytes, at)
    let sum = 0
    for (let o = at; o < at + padded(bytes.length); o += 4) sum = (sum + v.getUint32(o)) >>> 0
    v.setUint32(entry + 4, sum); v.setUint32(entry + 8, at); v.setUint32(entry + 12, bytes.length)
    at += padded(bytes.length)
  })
  return out
}

/** Codes ARE UTF-16 units, so the map back to text is the identity. */
const TO_UNICODE = `/CIDInit /ProcSet findresource begin
12 dict begin
begincmap
/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def
/CMapName /Adobe-Identity-UCS def
/CMapType 2 def
1 begincodespacerange
<0000> <FFFF>
endcodespacerange
1 beginbfrange
<0000> <FFFF> <0000>
endbfrange
endcmap
CMapName currentdict /CMap defineresource pop
end
end
`

/**
 * The font recognised text is written in: it holds EVERY character and
 * draws none.
 *
 * Not one of the bundled faces, which can only write what they have glyphs
 * for: text in a script none of them has would silently be left out.
 */
export function addOcrFont(raw: mupdf.PDFDocument, reach = LATIN): mupdf.PDFObject {
  const { name, ascent, descent } = reach
  const program = raw.addStream(emptyTrueType(reach), {})
  const descriptor = raw.addObject({
    Type: raw.newName('FontDescriptor'), FontName: raw.newName(name), Flags: 5,
    FontBBox: [0, descent, GLYPH_WIDTH, ascent], ItalicAngle: 0,
    Ascent: ascent, Descent: descent, CapHeight: ascent, StemV: 80, FontFile2: program,
  })
  // Every code to glyph 1, the empty one that is not ".notdef".
  const map = new Uint8Array(65536 * 2)
  for (let i = 1; i < map.length; i += 2) map[i] = 1
  const descendant = raw.addObject({
    Type: raw.newName('Font'), Subtype: raw.newName('CIDFontType2'), BaseFont: raw.newName(name),
    CIDSystemInfo: {
      Registry: raw.newString('Adobe'), Ordering: raw.newString('Identity'), Supplement: 0,
    },
    FontDescriptor: descriptor, DW: GLYPH_WIDTH, CIDToGIDMap: raw.addStream(map, {}),
  })
  return raw.addObject({
    Type: raw.newName('Font'), Subtype: raw.newName('Type0'), BaseFont: raw.newName(name),
    Encoding: raw.newName('Identity-H'), DescendantFonts: [descendant],
    ToUnicode: raw.addStream(TO_UNICODE, {}),
  })
}

/** Text as the codes `addOcrFont`'s font reads: UTF-16, two bytes each. */
export function ocrText(s: string): string {
  let hex = ''
  for (let i = 0; i < s.length; i++) hex += s.charCodeAt(i).toString(16).padStart(4, '0')
  return `<${hex}>`
}
