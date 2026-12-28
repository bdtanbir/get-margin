# OCR Phase 3: difficult pages and long files

Built on `feat/ocr`. Tilted, sideways and upside-down scans are read, long files
can be stopped and resumed, doubtful words can be checked, and find covers every
file of a merged document.

All pages used here were made for the test. No real scans yet.

## Tilted and sideways pages

- The tilt is measured on a small grey copy of the page and taken out of the
  picture before reading. Pages at 0 to 12 degrees read at 97.0 to 100%. Before,
  English at 5 degrees was 95.0% and a photo at 6 degrees 89.6%.
- Which end is up is found by reading: the engine is 91 to 96% certain the right
  way up and under 46% otherwise. Pages at 90, 93 and 180 degrees read at 98.4 to
  100%.
- Preview's engine split tilted lines at every word. Each line is now written as
  one operator, and all three test phrases are found at every angle tried.

## Long files

One 100-page scan (tilted, sideways, upside down, English and Bangla) in Claude's
browser:

| | |
|---|---|
| Speed | about 1.45 pages a second, two engines |
| Stop | 0.3 s, pages read so far are kept |
| Reload after stopping | everything kept |
| Tab closed in the middle of a run | the last 9 pages lost (28 read, 19 kept) |
| Correct characters | 97.8 to 100% on every page |

Autosave used to wait for a pause that a long run never makes. It now saves at
least every 10 seconds.

Phones, small machines and short files get one engine.

## Checking words

Words the engine is less than 85% sure of are offered one at a time, with their
picture. Nearly half of those were wrong (24 of 52), against about 6 of the other
2,456. A few mistakes the engine is sure of are therefore never offered. Pages with
an edited line are left out.

## Found while testing in the browser

- **Find and replace squeezed the whole line into the width of the found word** on
  screen, on ordinary PDFs as well as scans. The download was not affected. This
  was there before OCR. A match now carries the box of its line.
- **Redacting a long tilted line erased the lines above and below it.** MuPDF
  erases the upright rectangle around a slanted box. Slanted boxes are now cut into
  short pieces first.
- **Dragging along a tilted line also selected part of its neighbour.** Letters are
  now picked along the line's own slope. Level lines are measured as before.
- **Redacting part of a word left a sliver of the next letter in the picture.** On
  a scan, a redaction now takes whole words.
- **Editing a tilted line covered its neighbours.** It is refused, with a reason;
  find and replace skips such lines and counts them.
- A redacted colour scan goes back to JPEG once its pixels are checked: 3.2 MB for
  the 2.8 MB test file, where it was 8.9.

A file downloaded from the browser was checked with MuPDF: the redacted words are
in neither the text nor the picture, and the neighbouring lines are whole.

## Known, and left for later

- Tilted or sideways scanned lines cannot be edited, only searched, copied,
  highlighted and redacted.
- Torn or dark edges of a photo can be read as stray characters. "Not a word"
  removes them.
- Not tested: real scans, a real phone, Safari, Firefox.
- App size is 347.4 KB gzipped (341.6 after Phase 2, 325 before OCR). The budget is
  272, and was exceeded before OCR.

## Checks

- Unit: 2618 pass, 12 fail, the same 12 as before OCR.
- End to end, installed Chrome: 82 pass, 8 fail. Six are the same as before OCR. In
  one of the others Chrome did not start; it passed 4 of 4 when repeated. The last,
  `documentOps.spec.ts:63`, fails now and then on the app from before OCR too (3 of
  8): the Document details window overwrites what was typed before it had loaded.
