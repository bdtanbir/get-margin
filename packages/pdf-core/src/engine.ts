import * as mupdf from 'mupdf'
import type { PageGeometry } from '@margin/transform'
import { geometryFromPageObject, type RawObj } from './geometry.js'
import { blankNotdefGlyphs } from './text/notdef.js'
import { createOcrWriter, type OcrWriter } from './ocr/layer.js'
import type { OcrPage } from './write/types.js'

export class PdfOpenError extends Error {
  constructor(cause: unknown) {
    super('Could not open this file as a PDF')
    this.name = 'PdfOpenError'
    this.cause = cause
  }
}

const PDF_MAGIC = [0x25, 0x50, 0x44, 0x46] // "%PDF"

/** Spec §2.1 / §4: validate magic bytes, never the filename extension. */
export function looksLikePdf(bytes: Uint8Array): boolean {
  // The header may be preceded by junk in tolerant readers; check the first 1KB.
  const limit = Math.min(bytes.length - PDF_MAGIC.length, 1024)
  for (let i = 0; i <= limit; i++) {
    if (PDF_MAGIC.every((b, k) => bytes[i + k] === b)) return true
  }
  return false
}

/**
 * Owns one open MuPDF document. Every other module in the app holds this
 * handle rather than a raw mupdf object, so lifetime and disposal live here.
 */
export class PdfDocument {
  #doc: mupdf.PDFDocument | undefined
  #geometryCache = new Map<number, PageGeometry>()
  #authenticated = false

  private constructor(doc: mupdf.PDFDocument) {
    this.#doc = doc
  }

  static open(bytes: Uint8Array): PdfDocument {
    if (!looksLikePdf(bytes)) throw new PdfOpenError('missing %PDF header')
    try {
      const doc = mupdf.Document.openDocument(bytes, 'application/pdf') as mupdf.PDFDocument
      return new PdfDocument(doc)
    } catch (e) {
      throw new PdfOpenError(e)
    }
  }

  #live(): mupdf.PDFDocument {
    if (!this.#doc) throw new Error('PdfDocument is closed')
    return this.#doc
  }

  get pageCount(): number {
    return this.#live().countPages()
  }

  /**
   * True while the document is still locked.
   *
   * MuPDF's own needsPassword() keeps returning true AFTER a successful
   * authenticatePassword, so it cannot be asked twice. Callers building a
   * DocumentInfo after authenticating got pageCount 0 and an empty page
   * list for a perfectly open document -- a blank editor.
   */
  needsPassword(): boolean {
    return !this.#authenticated && this.#live().needsPassword()
  }

  /** Returns true if the password was accepted. */
  authenticate(password: string): boolean {
    // MuPDF returns 0 on failure, non-zero for various success flavours.
    const ok = Boolean(this.#live().authenticatePassword(password))
    if (ok) this.#authenticated = true
    return ok
  }

  pageGeometry(index: number): PageGeometry {
    const doc = this.#live()
    if (!Number.isInteger(index) || index < 0 || index >= doc.countPages()) {
      throw new RangeError(`page index ${index} out of range (0..${doc.countPages() - 1})`)
    }
    const cached = this.#geometryCache.get(index)
    if (cached) return cached

    const page = doc.loadPage(index)
    try {
      const obj = page.getObject() as unknown as RawObj
      const geom = geometryFromPageObject(obj)
      this.#geometryCache.set(index, geom)
      return geom
    } finally {
      page.destroy()
    }
  }

  #notdefBlanked = false

  /**
   * Stop drawing the "missing glyph" box in this document's embedded fonts,
   * as other viewers do. For the document the app DRAWS, never one it saves:
   * it rewrites font programs in memory. See text/notdef.ts.
   *
   * Runs once; a locked document waits until it has been unlocked, since
   * its font streams cannot be read before then. Call it before any page is
   * drawn or indexed -- MuPDF caches a font the first time a page uses it.
   */
  blankMissingGlyphs(): void {
    if (this.#notdefBlanked || this.needsPassword()) return
    this.#notdefBlanked = true
    blankNotdefGlyphs(this.#live())
  }

  #writeOcr: OcrWriter | undefined

  /**
   * Put recognised text on a page, invisibly. The same writer the export
   * uses, so both read the same lines in the same order. For the document
   * the app draws; it cannot be taken off again except by reopening.
   */
  addOcrLayer(index: number, layer: OcrPage): void {
    const doc = this.#live()
    this.pageGeometry(index) // validates the index
    this.#writeOcr ??= createOcrWriter(doc)
    const page = doc.loadPage(index)
    try {
      this.#writeOcr(page, layer)
    } finally {
      page.destroy()
    }
  }

  /** Internal: hands the raw document to sibling modules in this package. */
  _raw(): mupdf.PDFDocument {
    return this.#live()
  }

  close(): void {
    const doc = this.#doc
    this.#doc = undefined
    this.#geometryCache.clear()
    doc?.destroy()
  }
}
