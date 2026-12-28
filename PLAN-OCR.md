# OCR for scanned PDFs: plan

**Status: approved 2026-12-28. Phase 0 is measured; no product code yet.** Work happens on `feat/ocr` and
merges to `master` after the last phase. Results: `docs/findings/28-ocr-preflight.md`.

## 1. Where we are

OCR is not supported. A scanned page is one picture, so Edit text, find, copy and text selection
find nothing on it. `apps/web/src/seo/pages.ts` tells users this, and `PLAN.md` and
`PHASE-7-DESIGN.md` §9 both deferred OCR.

Checked in the built-in browser with a scan-like PDF: choosing **Edit text** and clicking a word does
nothing, with no message.

## 2. What "100% OCR support" means here

Every text feature works on a scanned page:

- find, select and copy
- edit a line or paragraph, and find and replace
- highlight, underline, strikeout and redact
- download a searchable PDF, or the text as `.txt`

It does **not** mean 100% correct recognition. No OCR engine gives that. Published tests of stock
Tesseract on Bangla documents report roughly 88–92% of characters correct ([BRAC University][brac],
[arXiv 1908.08674][blstm]). The UI therefore has to show doubtful words and make them easy to fix.

**Languages in the first release:** English, Bangla, and both together. More can be added as data files.

**Not in this plan:** handwriting, rebuilding tables, opening JPG/PNG files directly, translation.

## 3. Approaches

| | A. Tesseract in the browser | B. PaddleOCR in the browser | C. `ocrmypdf` on a server |
|---|---|---|---|
| File leaves the device | No | No | **Yes** |
| Works offline | Yes, after first use | Yes, after first use | No |
| Bangla | Yes | Not confirmed in the [official docs][paddle] | Yes |
| Speed on long scans | Slowest | Not measured | Likely fastest |
| New infrastructure | None | None | Sandboxed worker, never yet verified |

**Chosen: A**, using `tesseract.js` 7 (Apache-2.0). It keeps the "never uploaded" promise, supports
Bangla, and needs no server. The engine sits behind a small interface, so B or C can be added later
without touching the editor.

`scribe.js-ocr` was also considered. It is AGPL-3.0, about 49 MB unpacked, and overlaps with what MuPDF
already does here.

## 4. How it works

```
page ──► pdf.worker: render at 300 DPI ──► ocr.worker: Tesseract
                                                    │ words, boxes, confidence
                                                    ▼
                                  EditDocument.ocr  (saved, undoable)
                                                    │ applyOcrLayer()
                                                    ▼
                         invisible text on the page, over the picture
                                                    │
                     find · select · copy · edit · highlight · redact · export
```

OCR results become **invisible PDF text** placed over the scan, which is how searchable PDFs normally
work. The existing tools read a page's text through `buildQuadIndex`, so they pick it up.

### Tested with throwaway scripts (synthetic one-page English scan, hand-made text layer)

| Question | Result |
|---|---|
| Does the text index read an invisible layer? | Yes: text, position, size and colour |
| Does find work on it? | Yes |
| Does Edit text open an OCR line in the current app? | Yes, with the right text in place |
| Does redaction remove it? | Yes. The text went, and so did the pixels of the JPEG scan |
| **Is the old text gone after an edit?** | **No. See below** |
| Can the invisible text be removed without harming the picture? | Yes, with text-only redaction |

**Bug to fix as part of this work.** Changing "Hello margin" to "Changed words" exported a file holding
*both*: the old words are covered on screen but can still be searched and copied. `removeLines`
deliberately leaves invisible text alone. For OCR lines the export must cover the pixels **and** delete
the hidden text.

These tests did not run a real OCR engine. Phase 0 did.

### Decisions

1. **OCR results live in `EditDocument`, not in the PDF bytes.** Export stays a pure function of source
   bytes plus edits, and undo and autosave keep working. Schema goes from v4 to v5; old records migrate
   to "no OCR".
2. **Keyed by source page** (`sourceId:sourceIndex`), so duplicated, reordered and merged pages are right.
3. **One `applyOcrLayer()` function** used in every place that opens a document: the viewer, the merged-file
   viewer, the edit preview, and export. If these differ, line numbers differ and the export's hash check
   refuses the edit.
4. **A separate worker for OCR**, so scrolling and editing continue while it runs.
5. **An embedded glyphless font with a Unicode map** for the layer. The current font writer drops any
   character its font lacks, which would lose Bangla.
6. **Everything self-hosted.** `tesseract.js` fetches its worker, engine and language data from a CDN
   by default. We serve them ourselves, so no third party is contacted.
7. **Pages that already have text are skipped by default**, so good text is not duplicated.

### Data shape

```ts
type OcrWord = { text: string; box: [number, number, number, number]; confidence: number }
type OcrLine = {
  words: OcrWord[]
  baseline: { x: number; y: number }
  dir: { x: number; y: number }
  size: number                       // points
  color: Color                       // ink sampled from the scan; Edit text inherits it
}
type OcrPage = { languages: string[]; engine: string; lines: OcrLine[] }

// EditDocument v5
ocr: Record<`${SourceId}:${number}`, OcrPage>

// EditOp
{ type: 'setOcrPages'; pages: Record<string, OcrPage | null> }   // null removes
```

Coordinates are MuPDF page space, like the rest of the text code.

## 5. What the user sees

**On opening a scan**, a dismissible bar. OCR never starts by itself:

```
┌──────────────────────────────────────────────────────────────┐
│ This looks like a scan. Recognize its text to search and     │
│ edit it. Your file stays on this device.  [Recognize text] ✕ │
└──────────────────────────────────────────────────────────────┘
```

**The dialog**

```
┌─ Recognize text ─────────────────────────┐
│ Language   [✓] English   [✓] বাংলা        │
│ Pages      (•) Scanned pages (12)        │
│            ( ) This page                 │
│            ( ) Range  [ 1-5 ]            │
│ First use downloads language data (X MB) │
│                   [Cancel]  [Recognize]  │
└──────────────────────────────────────────┘
     Page 4 of 12  ████████░░░░░  [Stop]
```

- Stopping keeps the pages already finished. The whole run is one undo step.
- Afterwards: "12 pages recognized. 34 words may be wrong. **[Review]**" steps through doubtful words.
- Correcting a doubtful word changes the hidden text only and leaves the picture alone. Edit text
  changes what the page shows. The UI must keep these two actions distinct.
- Clicking a scan with Edit text or searching it offers OCR instead of doing nothing.
- It is also reachable from the command palette and the phone layout.

## 6. Phases

Each phase is tested in Claude's built-in browser, then shown to you. Commit and push happen only after
your OK.

### Phase 0: measure the real engine (go / no-go)

Throwaway code. Collect about 20 real pages: clean English, clean Bangla, mixed, phone photo, skewed,
low resolution. Measure for each:

- character and word accuracy, comparing the `fast` and `best` language data
- seconds per page and peak memory, on this Mac and on a real phone
- download size of the engine and each language

**Go if**, on clean 300 DPI pages, English is at least 98% and Bangla at least 88% of characters correct,
and a phone finishes 10 pages without the tab being killed. If Bangla misses, ship English and evaluate
another Bangla engine separately. Results go in `docs/findings/28-ocr-preflight.md`.

### Phase 1: searchable scans

**Built, waiting for review.** Results: `docs/findings/29-ocr-phase-1.md`. Copying text was missing
from the whole app and was added here. Pages slanted by 2 degrees or more in Preview move to Phase 3.

- `packages/pdf-core/src/ocr/`: types, `applyOcrLayer`, glyphless font, scanned-page detection
- `EditDocument` v5: migration, `setOcrPages`, undo
- `apps/web/src/workers/ocr.worker.ts` and `ocrClient.ts`: start, progress, stop, clean-up
- `rasterise` takes a `sourceId` (it only reads the first file today) and the user's page rotation
- Clear the cached text index when a page's OCR changes
- Even out page lighting before OCR, and drop junk words (Phase 0 showed photos are unusable without it)
- `apps/web/src/features/ocr/`: bar, dialog, progress, `.txt` download
- Service worker: OCR files get their **own** cache. The `margin-wasm` cache holds only 2 entries, so
  OCR would push MuPDF out. Keep OCR files out of the first-visit download

**Done when:** a scanned PDF can be recognized, searched, selected and copied, and the downloaded file is
searchable in Chrome and Preview.

### Phase 2: edit, highlight and redact scans

**Built, waiting for review.** Results: `docs/findings/30-ocr-phase-2.md`. An edit covers the old
pixels, only a redaction erases them. Redacted colour scans grow a lot; that moves to Phase 3.

- Fix the leftover-text bug from §4, for single lines, paragraphs and find and replace
- Match text size and ink colour to the scan; warn when the paper behind is uneven
- Redaction: test JPEG, PNG, JPEG 2000, CCITT and JBIG2 scans by extracting the image from the output
  and checking its pixels. **Refuse to redact any format that fails**
- Only then change the help text and SEO pages that say redaction does not affect scans

**Done when:** after an edit or redaction, the old words cannot be found by search, copy, or an independent
PDF reader.

### Phase 3: difficult pages and long files

**Built, waiting for review.** Results: `docs/findings/31-ocr-phase-3.md`. Tilted and sideways scanned
lines can be searched, copied, highlighted and redacted, but not edited.

- Straighten strongly skewed pages and detect sideways pages
- Review flow for doubtful words
- One worker on phones, two on desktop; free memory between pages
- Make find search merged files. Today it reads only the first one
  (`docs/findings/24-merged-text-index.md`)

**Done when:** a 100-page scan completes on desktop, can be stopped at any time, and survives reload.

### Phase 4: Bangla editing

**Built, waiting for review.** Results: `docs/findings/32-ocr-phase-4.md`.

Search and copy work for Bangla from Phase 1. **Editing** needs more, because the export places one
glyph per character and Bangla needs joined letters (ক্ষ) and reordered vowels (কি).

- Bundle a Bangla font, such as Noto Sans Bengali
- Add text shaping to export, using HarfBuzz
- Until this ships, Edit text on a Bangla line explains that it is not supported yet, so no broken text
  is ever exported

**Done when:** edited Bangla looks the same on screen and in the download, and copies back correctly.

### Phase 5: launch

**Built, waiting for review.** Results: `docs/findings/33-ocr-phase-5.md`. The real phone is still to do.

Harder made-up scans afterwards found and fixed tables and columns: `docs/findings/34-ocr-hard-scans.md`.
Bangla numbers misread as English ones: `docs/findings/35-ocr-bangla-numbers.md`.

- An `/ocr-pdf` page, sitemap entry, README and help text
- Update the "Does it work on scanned PDFs?" answer
- Full check on desktop and a real phone, including offline

## 7. Testing

- **Unit:** layer position on all four page rotations and cropped pages, v4 to v5 migration, undo,
  Bangla text surviving export and extraction.
- **Same answer everywhere:** viewer, preview and export report identical line numbers for an OCR page.
- **Privacy:** an end-to-end test that fails if OCR contacts any other host.
- **End to end:** one small real scan through the real engine. Other tests use saved results so they stay
  fast and stable.
- **Unchanged:** opening and downloading a PDF without OCR still returns identical bytes.

## 8. Risks

| Risk | Response |
|---|---|
| Bangla accuracy is too low | Phase 0 decides before any product code is written |
| Phones run out of memory | One page at a time, one worker, tested on a real phone |
| Redaction looks done but is not | Pixel-level tests per image format; refuse when unproven |
| OCR text is trusted when wrong | Doubtful words are counted and reviewable |
| First-use download feels slow | Size shown first, then cached for offline use |

## 9. Decision

Approved: browser-based OCR, English and Bangla first. Real scans and a real phone must be checked before
the merge to `master`.

[brac]: https://dspace.bracu.ac.bd/bitstreams/ba79fe28-fbb3-41bb-8f7b-53990b1f892d/download
[blstm]: https://arxiv.org/pdf/1908.08674
[paddle]: https://paddlepaddle.github.io/PaddleOCR/main/en/version3.x/algorithm/PP-OCRv5/PP-OCRv5_multi_languages.html
