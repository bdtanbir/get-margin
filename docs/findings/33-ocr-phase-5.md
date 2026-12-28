# OCR Phase 5: page and help

Built on `feat/ocr`.

- `/ocr-pdf`, with its sitemap entry and links from Edit PDF and Redact PDF. A scan
  opened there goes straight to the Recognize text dialog.
- A "Scanned pages" section in Help, the scanned-PDF answer on `/edit-pdf`, README.
- A PDF that already has its text is told so, instead of only "No scanned pages".

## Found while testing, and fixed

- **The privacy page was wrong.** It said the text of a PDF is never stored. Text read
  from a scan is, since Phase 1: it is saved with the edits. The page now says so, and
  "Clear everything stored" also forgets the chosen languages. The test that guards
  this page only knew keys every document has; it now covers this one.
- **`/ocr-pdf` could overwrite earlier work.** The dialog covered the "restore your
  edits?" question, and reading the scan would then have been saved over those edits.
  The question now comes first, and the dialog is skipped if the restored work already
  has text in it.

## Checked

In Claude's browser: the page, the dialog (desktop and phone size), restore first,
Help and Privacy. By an automated test in Chrome: reading a scan with the network cut,
once one has been read online.

Unit: 2641 pass, 12 fail; the same 12 failed before OCR.
Browser: 87 pass, 7 fail, 10 skipped. Six are the ones that failed before OCR. The
seventh, `gestures.spec.ts:105` (pinch to zoom), timed out
while Chrome was starting, before the app opened, with the unit tests running
alongside. On its own it passed 13 times of 14; the message of that one failure was
not kept.

## Before merging to `master`

- Real English and Bangla scans. Every page so far was made for the test.
- A real phone: 10 pages without the tab being closed.
- Safari and Firefox.
- The size budget test fails: app 363 KB of 272, WebAssembly 4.70 MB of 4.59, total
  5.06 MB of 4.85. The app part was over before OCR too (325 KB). Raise it or trim.
