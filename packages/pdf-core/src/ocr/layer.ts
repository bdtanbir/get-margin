import type * as mupdf from 'mupdf'
import { geometryFromPageObject, type RawObj } from '../geometry.js'
import { addResource, appendContent } from '../write/content.js'
import { num, pageDirToContent, pagePointToContent, textMatrix } from '../write/coords.js'
import type { OcrLine, OcrPage } from '../write/types.js'
import { needsShaping } from '../write/shape.js'
import { addOcrFont, BANGLA, GLYPH_WIDTH, LATIN, ocrText, type Reach } from './font.js'

export type OcrWriter = (page: mupdf.PDFPage, layer: OcrPage) => void

/**
 * A line that is level but for a pixel or two, made exactly level.
 *
 * The engine measures baselines to the pixel, so a straight line comes back
 * tilted by a hair -- and Preview reads a line that is tilted at all as a
 * scatter of separate words, in no useful order. Moved by at most a sixth
 * of the text's size at either end; past that the tilt is real.
 */
function level(line: OcrLine): Pick<OcrLine, 'dir' | 'baseline' | 'size'> {
  const { dir, baseline, size, words } = line
  const boxes = words.map((w) => w.box)
  const across = Math.abs(dir.x) > Math.abs(dir.y)
  const [lo, hi] = across ? [0, 2] as const : [1, 3] as const
  const from = Math.min(...boxes.map((b) => b[lo])), to = Math.max(...boxes.map((b) => b[hi]))
  const [run, rise] = across ? [dir.x, dir.y] : [dir.y, dir.x]
  if (Math.abs((rise / run) * (to - from)) > size / 3) return line
  const middle = ((from + to) / 2 - (across ? baseline.x : baseline.y)) * (rise / run)
  return across
    ? { size, dir: { x: Math.sign(dir.x), y: 0 }, baseline: { x: baseline.x, y: baseline.y + middle } }
    : { size, dir: { x: 0, y: Math.sign(dir.y) }, baseline: { x: baseline.x + middle, y: baseline.y } }
}

/**
 * Writes recognised text onto pages of one document, invisibly (text render
 * mode 3), over the picture it was read from.
 *
 * ONE writer for the viewer, the edit preview and the export. An edit is
 * addressed by its line's number on the page, so all three have to see the
 * same lines in the same order. Appended after the page's own content, so
 * lines the page already had keep their numbers.
 */
export function createOcrWriter(raw: mupdf.PDFDocument): OcrWriter {
  const fonts = new Map<Reach, mupdf.PDFObject>()
  /** A page listed twice in the document is one object; write to it once. */
  const written = new Set<number>()

  return (page, layer) => {
    const lines = layer.lines.filter((l) => l.words.length > 0 && l.size > 0)
    if (lines.length === 0) return
    const pageObj = page.getObject()
    if (pageObj.isIndirect()) {
      const id = pageObj.asIndirect()
      if (written.has(id)) return
      written.add(id)
    }
    const names = new Map<Reach, string>()
    const nameOf = (reach: Reach): string => {
      const font = fonts.get(reach) ?? addOcrFont(raw, reach)
      fonts.set(reach, font)
      const name = names.get(reach) ?? addResource(raw, page, 'Font', 'OcrF', font)
      names.set(reach, name)
      return name
    }
    const geometry = geometryFromPageObject(pageObj as unknown as RawObj)

    const ops = ['BT', '3 Tr']
    for (const line of lines) {
      const { dir, baseline, size } = level(line)
      const spans = line.words.map((w) => {
        const [x0, y0, x1, y1] = w.box
        const along = [[x0, y0], [x1, y0], [x0, y1], [x1, y1]]
          .map(([x, y]) => (x! - baseline.x) * dir.x + (y! - baseline.y) * dir.y)
        return { text: w.text, from: Math.min(...along), to: Math.max(...along) }
      })
      const start = spans[0]!.from
      const pen = pagePointToContent(
        { x: baseline.x + dir.x * start, y: baseline.y + dir.y * start }, geometry,
      )
      const reach = line.words.some((w) => needsShaping(w.text)) ? BANGLA : LATIN
      ops.push(`/${nameOf(reach)} ${num(size)} Tf`, textMatrix(pageDirToContent(dir, geometry), pen.x, pen.y))

      // ONE operator for the whole line, each letter moved to where its word
      // puts it. Preview takes text drawn by separate operators apart as soon
      // as the line is tilted, or upside down, and a search for two words in
      // a row then finds nothing.
      let at = start
      const letters: Array<{ text: string; step: number }> = []
      const place = (text: string, to: number): void => {
        const natural = (text.length * GLYPH_WIDTH * size) / 1000
        // Never backwards, and never nothing: on a slanted line the boxes
        // overlap a little.
        const width = Math.max(to - at, natural * 0.05)
        letters.push({ text, step: width / text.length })
        at += width
      }
      spans.forEach((span, i) => {
        const next = spans[i + 1]
        place(span.text, next ? Math.min(span.to, next.from) : span.to)
        // The space is written, not left for the reader to infer.
        if (next) place(' ', next.from)
      })
      // One stretch for the line: enough for its widest word, because a gap
      // between two letters is read as a space. Within reason, since one
      // misjudged word must not blow up the rest. Letters that come out too
      // wide lie over the next one; `buildQuadIndex` trims them.
      const letter = (GLYPH_WIDTH * size) / 1000
      const count = letters.reduce((n, l) => n + l.text.length, 0)
      const widest = Math.max(0, ...letters.filter((l) => l.text.length > 1).map((l) => l.step))
      const stretch = Math.max(
        Math.min(widest / letter, (2 * (at - start)) / (count * letter)),
        // Nothing else marks where the last letter ends.
        letters[letters.length - 1]!.step / letter,
      )
      const shown = letters.map(({ text, step }) => {
        const back = num(((letter - step / stretch) * 1000) / size)
        return Array.from({ length: text.length }, (_, i) => `${ocrText(text[i]!)}${back}`).join('')
      })
      ops.push(`${num(100 * stretch)} Tz`, `[${shown.join('')}] TJ`)
    }
    ops.push('ET')
    appendContent(raw, page, ops.join('\n'))
  }
}
