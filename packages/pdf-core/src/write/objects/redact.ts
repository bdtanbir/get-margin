import * as mupdf from 'mupdf'
import type { EditDocument, RedactionObject } from '../types.js'
import { withPage } from '../session.js'

/**
 * Apply every redaction, as a PASS over the assembled export copy.
 *
 * Not an ObjectWriter, unlike every other kind. `applyRedactions` operates
 * on a whole page at once and permanently rewrites its content stream, so
 * running it per object would mean re-walking and re-encoding the page once
 * per redacted word. It also has to run AFTER the ordinary writers: a
 * redaction is meant to remove what the source document said, not what the
 * user drew on top of it a moment ago.
 *
 * WHY THIS IS SAFE TO CALL REDACTION. `PLAN.md` 2.4 makes independent
 * verification a release gate rather than a nice-to-have, because the
 * original evidence was MuPDF re-reading its own output. That gate is met:
 * docs/findings/14-phase-6-preflight.md 1 records eight cases -- a word, a
 * word mid-line, PART of a word, all four page rotations, and black boxes
 * off -- each checked with pypdf, pdfminer.six, and a raw byte search.
 * test/write/redact-independent.test.ts re-runs that check on every commit
 * rather than leaving it as a one-time result.
 *
 * PICTURES TOO, because the words of a scan are pixels. MuPDF rewrites the
 * pixels of an image the page draws, in every format scanners use
 * (redact-images.test.ts), but not those of an image drawn some other way:
 * by a pattern, as a soft mask, inside a stamp. There the black box would be
 * drawn over a picture that still shows the words to anyone who extracts it.
 * So the result is LOOKED AT, and refused if anything is left.
 */
export class RedactionRefused extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'RedactionRefused'
  }
}

/** How far two pixels may differ and still be one flat colour. */
const FLAT = 8

/** Whether any picture on the page still has something to see inside a quad. */
function pictureLeftUnder(page: mupdf.PDFPage, quads: number[][]): boolean {
  let found = false

  const look = (image: mupdf.Image, ctm: mupdf.Matrix): void => {
    if (found) return
    const [a, b, c, d, e, f] = ctm as unknown as [number, number, number, number, number, number]
    const det = a * d - b * c
    if (Math.abs(det) < 1e-9) return
    /** Page space to the image's unit square: (0, 0) its top left pixel. */
    const unit = (x: number, y: number): [number, number] =>
      [(d * (x - e) - c * (y - f)) / det, (a * (y - f) - b * (x - e)) / det]
    const areas = quads
      // MuPDF's order is upper left, upper right, lower left, lower right.
      .map((q) => [0, 2, 4, 6].map((i) => unit(q[i]!, q[i + 1]!)))
      .filter((q) => Math.max(...q.map((p) => p[0])) > 0 && Math.min(...q.map((p) => p[0])) < 1 &&
        Math.max(...q.map((p) => p[1])) > 0 && Math.min(...q.map((p) => p[1])) < 1)
    if (areas.length === 0) return

    const pixmap = image.toPixmap()
    try {
      const w = pixmap.getWidth(), h = pixmap.getHeight()
      const n = pixmap.getNumberOfComponents(), stride = pixmap.getStride()
      const px = pixmap.getPixels()
      for (const area of areas) {
        const [ul, ur, ll, lr] = area.map(([x, y]) => [x * w, y * h]) as [number[], number[], number[], number[]]
        const wide = Math.ceil(Math.hypot(ur[0]! - ul[0]!, ur[1]! - ul[1]!))
        const tall = Math.ceil(Math.hypot(ll[0]! - ul[0]!, ll[1]! - ul[1]!))
        const lo = new Array<number>(n).fill(255), hi = new Array<number>(n).fill(0)
        // Two pixels in from the edge, which the redaction may round either way.
        for (let j = 2; j <= tall - 2; j++) {
          for (let i = 2; i <= wide - 2; i++) {
            const s = i / wide, t = j / tall
            const x = Math.floor((1 - t) * ((1 - s) * ul[0]! + s * ur[0]!) + t * ((1 - s) * ll[0]! + s * lr[0]!))
            const y = Math.floor((1 - t) * ((1 - s) * ul[1]! + s * ur[1]!) + t * ((1 - s) * ll[1]! + s * lr[1]!))
            if (x < 0 || y < 0 || x >= w || y >= h) continue
            for (let k = 0; k < n; k++) {
              const v = px[y * stride + x * n + k]!
              if (v < lo[k]!) lo[k] = v
              if (v > hi[k]!) hi[k] = v
            }
          }
        }
        if (hi.some((v, k) => v - lo[k]! > FLAT)) { found = true; return }
      }
    } finally {
      pixmap.destroy()
    }
  }
  const lookAtBoth = (image: mupdf.Image, ctm: mupdf.Matrix): void => {
    look(image, ctm)
    const mask = image.getMask()
    if (mask) look(mask, ctm)
  }

  const device = new mupdf.Device({
    fillImage: lookAtBoth,
    fillImageMask: lookAtBoth,
    clipImageMask: lookAtBoth,
  })
  try {
    page.run(device, mupdf.Matrix.identity)
    device.close()
  } finally {
    device.destroy()
  }
  return found
}

/**
 * A tilted quad as a row of short ones.
 *
 * MuPDF erases the upright rectangle AROUND a quad. For a whole line of a
 * tilted scan that takes in the lines above and below, which nobody asked
 * to lose. Around a piece shorter than the line is tall it is a near fit.
 */
function slices(quad: number[]): number[][] {
  const [ax, ay, bx, by, cx, cy, dx, dy] = quad as [number, number, number, number, number, number, number, number]
  const length = Math.hypot(bx - ax, by - ay), height = Math.hypot(cx - ax, cy - ay)
  const lean = Math.min(Math.abs(bx - ax), Math.abs(by - ay))
  // Upright or on its side, give or take less than a point over its length.
  if (lean < 0.5 || height < 0.5) return [quad]
  const n = Math.max(1, Math.ceil((2 * length) / height))
  // Overlapping a little, so that no hairline is left between two.
  const over = Math.min(0.5, 0.25 / Math.max(length, 1))
  return Array.from({ length: n }, (_, i) => {
    const s = Math.max(0, i / n - over), t = Math.min(1, (i + 1) / n + over)
    return [
      ax + (bx - ax) * s, ay + (by - ay) * s, ax + (bx - ax) * t, ay + (by - ay) * t,
      cx + (dx - cx) * s, cy + (dy - cy) * s, cx + (dx - cx) * t, cy + (dy - cy) * t,
    ]
  })
}

/** Fine enough that a scan saved once more looks the same. */
const JPEG_QUALITY = 90

/** Every picture a page can draw, by object number, forms included. */
function picturesOf(resources: mupdf.PDFObject, found = new Map<number, mupdf.PDFObject>(), seen = new Set<number>()): Map<number, mupdf.PDFObject> {
  const xobjects = resources.get('XObject')
  if (!xobjects.isDictionary()) return found
  xobjects.forEach((x) => {
    if (!x.isIndirect() || seen.has(x.asIndirect())) return
    seen.add(x.asIndirect())
    const kind = String(x.get('Subtype'))
    if (kind === '/Image') found.set(x.asIndirect(), x)
    else if (kind === '/Form' && x.get('Resources').isDictionary()) picturesOf(x.get('Resources'), found, seen)
  })
  return found
}
const filterOf = (picture: mupdf.PDFObject): string => String(picture.get('Filter'))
const isPhoto = (picture: mupdf.PDFObject): boolean => /DCTDecode|JPXDecode/.test(filterOf(picture))

/** What a stream takes up once saved. MuPDF packs streams only then. */
function packedSize(data: mupdf.Buffer): number {
  const scratch = new mupdf.PDFDocument()
  try {
    scratch.insertPage(-1, scratch.addPage([0, 0, 1, 1], 0, scratch.addObject({}), data))
    return scratch.saveToBuffer('compress').getLength()
  } finally {
    scratch.destroy()
  }
}

/**
 * Put rewritten scans back into JPEG.
 *
 * MuPDF stores a picture it has redacted without loss, which makes a colour
 * scan several times larger than the whole file was. Called after the check
 * that the pixels are gone, so there is nothing left to bring back.
 */
function shrinkRewritten(raw: mupdf.PDFDocument, page: mupdf.PDFPage, before: Map<number, mupdf.PDFObject>): void {
  for (const [id, picture] of picturesOf(page.getObject().getInheritable('Resources'))) {
    if (before.has(id) || !['null', '/FlateDecode'].includes(filterOf(picture))) continue
    if (picture.get('BitsPerComponent').asNumber() !== 8 || !picture.get('Decode').isNull()) continue
    const space = picture.get('ColorSpace').resolve()
    const channels = String(space) === '/DeviceRGB' ? 3 : String(space) === '/DeviceGray' ? 1
      : space.isArray() && String(space.get(0).resolve()) === '/ICCBased' ? space.get(1).get('N').asNumber() : 0
    if (channels !== 1 && channels !== 3) continue

    const image = raw.loadImage(picture)
    const pixmap = image.toPixmap()
    try {
      if (pixmap.getNumberOfComponents() !== channels) continue
      const jpeg = pixmap.asJPEG(JPEG_QUALITY)
      // A drawing packs well as it is, and JPEG would only blur it.
      if (jpeg.length > packedSize(picture.readStream()) / 2) continue
      picture.writeRawStream(jpeg)
      picture.put('Filter', raw.newName('DCTDecode'))
      picture.delete('DecodeParms')
    } finally {
      pixmap.destroy()
      image.destroy()
    }
  }
}

export function applyRedactions(raw: mupdf.PDFDocument, editDoc: EditDocument): void {
  const byPage = new Map<string, RedactionObject[]>()
  for (const object of Object.values(editDoc.objects)) {
    if (object.kind !== 'redaction') continue
    const list = byPage.get(object.pageId)
    if (list) list.push(object)
    else byPage.set(object.pageId, [object])
  }
  if (byPage.size === 0) return

  editDoc.pageOrder.forEach((pageId, index) => {
    const redactions = byPage.get(pageId)
    if (!redactions || redactions.length === 0) return

    withPage(raw, index, (page) => {
      // One Redact annotation per object, then ONE applyRedactions call for
      // the page: the call is what rewrites the content stream, and doing
      // it once is both faster and the only way the annotations can be
      // considered together.
      for (const redaction of redactions) {
        const annot = page.createAnnotation('Redact')
        // QuadPoints-driven, not Rect-driven -- 2.4, and confirmed by the
        // pre-flight, which redacted part of a word this way.
        annot.setQuadPoints(redaction.quads.flatMap((q) => slices(q as unknown as number[])) as never)
        annot.update()
      }

      // `blackBoxes` decides whether a mark is drawn, NOT whether the text
      // is removed -- the pre-flight verified removal with it false. A
      // redaction that leaves no mark is the wrong kind of quiet, so the
      // default is true and "no mark" is an explicit choice.
      const before = picturesOf(page.getObject().getInheritable('Resources'))
      const photos = [...before.values()].some(isPhoto)
      const blackBoxes = redactions.some((r) => r.blackBox)
      page.applyRedactions(blackBoxes)

      // Copies of the page kept beside it: a small picture of the whole
      // page, and the private data of the program that made it.
      const pageObj = page.getObject()
      pageObj.delete('Thumb')
      pageObj.delete('PieceInfo')

      if (pictureLeftUnder(page, redactions.flatMap((r) => r.quads as unknown as number[][]))) {
        throw new RedactionRefused(
          `Page ${index + 1} holds a picture in a form that cannot be redacted safely, so ` +
          'nothing was saved. Remove the redaction from that page, or the page itself.',
        )
      }
      if (photos) shrinkRewritten(raw, page, before)
    })
  })
}
