export { PdfDocument, PdfOpenError, looksLikePdf } from './engine.js'
export { geometryFromPageObject } from './geometry.js'
export type { RawObj } from './geometry.js'
export { renderPage, MUPDF_APPLIES_ROTATION } from './render.js'
export {
  rasterisePage, rasterSize, rasterPixels, DPI_PRESETS, DEFAULT_JPEG_QUALITY,
  PDF_UNITS_PER_INCH, MUPDF_ROUND_EPSILON,
} from './raster.js'
export type { RasterFormat, RasterisedPage, RasteriseOptions } from './raster.js'
export type { RenderedPage } from './render.js'
export type {
  ObjectId, PageId, SourceId, PageEntry,
  ObjectKind, Color, EditObject, EditDocument, Op,
  TextObject, ImageObject, ShapeObject, WhiteoutObject,
  InkObject, MarkupObject, LinkObject, SignatureObject,
  FieldObject, FieldType, FieldValue, StampObject, RedactionObject, TextPatchObject, PatchSpan, PatchParagraph,
  ImagePatchObject, RegionPatchObject,
} from './write/types.js'
export {
  patchRuns, spansMatch, truncateRuns, runsAdvance, layoutRuns, blockLayout, type PatchRun,
} from './write/patchRuns.js'
export { EDIT_DOCUMENT_VERSION, emptyEditDocument, OBJECT_KINDS, ocrKey } from './write/types.js'
export type { OcrPage, OcrLine, OcrWord } from './write/types.js'
export { ocrImage, withSignsBack, evenLighting, isUneven, type OcrImage } from './ocr/image.js'
export { nativeCharCount, imageCoverage } from './ocr/detect.js'
export { listFields, fieldKey, hasAcroForm } from './write/fields.js'
export { resolveTokens, batesNumber } from './write/objects/stamp.js'
export {
  protectedSave, removeProtection, unlock, permissionMask, grantedPermissions,
  ProtectionFailed, PERMISSION_BITS,
} from './write/protect.js'
export type { Protection, PermissionName } from './write/protect.js'
export {
  readMetadata, writeMetadata, stripMetadata, buildXmp, EMPTY_METADATA,
} from './write/metadata.js'
export type { DocumentMetadata } from './write/metadata.js'
export { recompressImages, PRESETS as COMPRESSION_PRESETS } from './write/compress.js'
export { findInPage } from './text/find.js'
export { hashText, missingGlyphs, missingGlyphsFor, PatchRefused } from './write/objects/patch.js'
export type { Match, FindOptions } from './text/find.js'
export type { CompressionPreset, CompressionResult } from './write/compress.js'
export type { StampContext } from './write/objects/stamp.js'
export type { SourceField, SourceFieldType } from './write/fields.js'
export { migrateEditDocument, LEGACY_SOURCE_ID } from './write/migrate.js'
export { replay, WRITERS, type ObjectWriter, type WriteContext } from './write/index.js'
/**
 * The family-and-style addressing the writer and the browser share. The
 * app builds its provider map with these keys; the writers look faces up by
 * them. See write/fonts.ts.
 */
export {
  faceKey, weightOf, nearestWeight, WEIGHTS, REGULAR_WEIGHT, BOLD_THRESHOLD,
  type FaceStyle, type Weight, type FontProvider,
} from './write/fonts.js'
export { letters, needsShaping, loadShaper } from './write/shape.js'
export {
  stripActiveContent, anythingStripped, nothingStripped, type StrippedContent,
} from './write/sanitize.js'

// Task 36. Per-page text geometry for selection, in MuPDF page space.
export { buildQuadIndex } from './text/index.js'
export type { Quad, CharQuad, LineRun, LineSpan, PageQuadIndex } from './text/index.js'
export { repairMissingGlyphs } from './text/notdef.js'
export { renderWithoutLines } from './text/removeLines.js'
export { isBoldWeight, weightFromName, usWeightClass } from './text/fontWeights.js'
export { pageImages, placementHash, buildImageIndex, cropImage, cropRegion } from './images/index.js'
export { cropEditedRegion } from './write/editedRegion.js'
export type { ImagePlacement, PageImageIndex } from './images/index.js'
