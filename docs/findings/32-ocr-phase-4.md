# OCR Phase 4: editing Bangla

Built on `feat/ocr`. Bangla can be typed and exported anywhere the editor writes
text: scanned and printed lines, text boxes, stamps, Find & Replace.

All pages used here were made for the test. No real scans yet.

## How it is written

- Two faces are bundled, Noto Sans Bengali and Noto Serif Bengali (400 and 700).
  They download only when used. Text with Bangla in a family that has none moves
  to the nearer of the two, on screen and in the file alike.
- (Since replaced: MuPDF now joins the letters itself, see `38-app-size.md`.)
- HarfBuzz joins the letters. MuPDF has a copy inside but no way to call it from
  JavaScript, so `harfbuzzjs` was added (MIT, 181 KB gzipped). It is loaded only
  when a document with Bangla in it is exported.
- Each joined letter becomes one glyph of a small font built for the file.
  Written as separate glyphs, with or without `/ActualText`, copied text came back
  with broken lines, `�` or stray spaces.

## Measured

| | |
|---|---|
| Five difficult lines, two faces | copy back exactly as typed (MuPDF) |
| Words found by Apple's reader | all that were tried |
| Size of a page of Bangla | 34 KB (178 KB before unused glyphs were dropped) |

In Claude's browser: a scanned paragraph rewritten with ক্ষ, র্তৃ, স্ত্রী, কৌ and চাঁ; a
Bangla word replaced; a text box typed; undo, redo and restore after a reload. In
the downloaded file the new text was right in both readers and the old was gone.

## Found while testing, and fixed

- **Redacting Bangla could leave slivers of a word.** Signs such as the dot of য়, ৃ
  and ্ came back with no width, leaving a gap in the word's box, and the picture in
  that gap was not erased. In the code since Phase 2, never released. Each sign now
  has its share of the word, and the box is tall enough for signs above and below.
- **Edited Bangla came out about 25% too large.** The size is checked against the
  height of the row, and a Bangla row is taller for its type (type is 0.66 to 0.88
  of it).
- Making part of a word bold could cut a joined letter in two. Whole letters are
  taken now.

## Limits

- No italic: neither face has one.
- The replacement is in Noto, so it can look lighter than the scan's own type.
- Find & Replace shrinks a longer replacement to fit its line, as it always has.
- Tilted scanned lines still cannot be edited.
- Pages recognised by an earlier build keep their old sizes until read again.
- Not tried: real scans, a real phone, Safari, Firefox, Chrome's own PDF viewer.

## Existing tests

Unit: 2639 pass, 12 fail; the same 12 failed before OCR.
Browser: 84 pass, 6 fail, 10 skipped; the same 6 failed before OCR. One of them is
the size budget, which this phase adds to:

| gzipped | before Phase 4 | now | budget |
|---|---|---|---|
| App code | 347 KB | 362 KB | 272 KB |
| WebAssembly | 4.53 MB | 4.70 MB | 4.59 MB |
| Total | 4.87 MB | 5.06 MB | 4.85 MB |

The WebAssembly budget is newly exceeded. HarfBuzz is a separate file (177 KB) that
is fetched only to export Bangla, but the test counts every file in the build.
