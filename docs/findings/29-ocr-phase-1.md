# OCR Phase 1: searchable scans

Built on `feat/ocr`. A scanned PDF can be read on the device, then searched,
selected, copied and downloaded as a searchable PDF or a text file.

## Measured

Test file: four generated scans (English, Bangla, mixed at a slant, a shadowed
photo) and one page of ordinary text. **Not real scans.**

| | Result |
|---|---|
| Characters right, page by page | 100, 99.65, 100, 100 % |
| Four pages in Claude's browser, engine start included | 4.7 s |
| Longest pause of the page while reading | about 3 ms |
| Added to the app's own code, gzipped | 14 KB (325 to 339) |
| Fetched on first use | about 6 MB, from our own origin |

## Found on the way

- **Preview needs one straight line per line.** The engine measures baselines to
  the pixel, so level text came back tilted by a hair, and PDFKit then read every
  word separately and out of order. `level()` in `ocr/layer.ts` straightens those,
  and each line is written with one pen position. A two-word search now works in
  PDFKit on level pages. On pages slanted by about 2 degrees or more PDFKit still
  breaks some lines up: single words are found, phrases may not be. Our own search
  is not affected. Phase 3.
- **A language that fails to download hangs tesseract.js.** Its promise never
  settles. `engine.ts` races every call against its error handler and a timeout.
- **The app had no way to copy text at all**, in any PDF. Added: the browser's
  `copy` event, and a button on the selection toolbar.
- **Wrong language was a dead end.** Once read, "All scanned pages" had nothing
  left to offer. It now reads them again.
- Bangla ড়, ঢ় and য় have two spellings in Unicode. Search treats them as one.

## Known, and left for later

- Editing a recognised line leaves the old words hidden in the file. Phase 2.
- Lines edited on a page stop that page from being read again, on purpose: their
  line numbers would change.
- Not tested: real scans, a real phone, Safari, Firefox, Chrome's own PDF viewer
  (its search was not checked), a long scanned document.

## Checks

- Unit: 2553 pass, 12 fail. The same 12 failed before (no Playwright browser here).
- End to end, installed Chrome: 83 pass, 6 fail. The same 6 fail on the code from
  before this phase: the bundle budget (already 325 KB against 272) and five in
  `edit.spec.ts` / `documentOps.spec.ts`.
- `e2e/ocr.spec.ts` fails if reading a scan contacts any other server.
