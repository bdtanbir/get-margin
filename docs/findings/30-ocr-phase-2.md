# OCR Phase 2: edit, highlight and redact scans

Built on `feat/ocr`. Latin-script lines of a recognized scan can be retyped, and
words in any scan can be highlighted and redacted.

## What happens to the old words

| | Hidden text layer | Pixels of the scan |
|---|---|---|
| Edit, find and replace | Removed | **Still there, under a cover** |
| Redact | Removed | Erased |

An edit is a cover, as it is for a line that cannot be lifted off an ordinary
page. Anyone who extracts the picture sees the old line. The help text says to use
Redact for anything secret.

Checked on a file downloaded in Claude's browser: PDFKit finds neither the edited
nor the redacted words, and the page picture taken out of the file has a blank
where the redacted amount was.

## Redaction, format by format

`redact-images.test.ts` redacts half of a picture and then reads the pixels of
every image left in the file.

- **Erased:** JPEG (colour, grey, CMYK), PNG-style, indexed, black and white,
  stencil, JPEG 2000, CCITT fax, JBIG2, pictures with a soft or stencil mask,
  layered scans, pictures in a form, drawn twice, or on their side.
- **Not erased by MuPDF:** a picture drawn by a pattern, as a soft mask of the
  page, or inside a stamp. The black box looked right and the pixels were all
  there. The export now looks at the result and refuses.
- **The page's embedded thumbnail** kept a readable copy. It is now deleted, with
  the page's `PieceInfo`.

## Also found

- Where printed text lies over a hidden line, the hidden words were left behind.
  The removal now aims at a free part of each character. If there is none at all
  (printed text covering the hidden line completely) they still stay.
- MuPDF reports a sideways-stretched glyph as a larger one, so one scanned line
  opened in several sizes. The index now reads the size off the height.
- The engine's row height gave 10.0 to 11.9 pt for lines all set in 12. Size now
  comes from how wide the words are: 11.0 to 11.3 on the same page, which is right
  for the width, since the page is in Times and is redrawn in Arimo.
- Clicking a Bangla line would have replaced it with empty boxes, because no
  bundled font has Bangla. It is refused with a message until Phase 4.

## Known, and left for later

- A redacted colour scan grows: MuPDF stores the picture without JPEG. One page
  took the test file from 2.8 to 8.9 MB, and about 2 seconds. Phase 3.
- A scan is always redrawn in a sans face, upright and regular, whatever it was
  set in. The inspector changes it.
- A redacted page that is also in the document a second time keeps its other copy.
- Redaction needs recognized words. A signature or a face cannot be selected.
- Not tested: real scans, a real phone, Safari, Firefox.
- Find and replace on a scan is covered by unit tests only, not tried in a browser.

## Checks

- Unit: 2584 pass, 12 fail, the same 12 as before OCR.
- End to end, installed Chrome: 84 pass, 6 fail, the same 6 as before OCR.
- App size 341.6 KB gzipped: 325 before OCR, 339 after Phase 1. The budget is 272.
