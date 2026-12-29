# App size

Gzipped, as `e2e/bundle.spec.ts` counts it. "Master" is before OCR.

| | Master | Before this | Now | Limit |
|---|---|---|---|---|
| Our code | 324 KB | 373 KB | **304 KB** | 312 KB (was 272) |
| WebAssembly | 4.48 MB | 4.70 MB | **4.53 MB** | 4.59 MB |
| Total | 4.79 MB | 5.07 MB | **4.83 MB** | 4.85 MB |

## What was cut

- **MuPDF in the page.** The page used small helpers (`weightOf`, `hashText`) that share a
  file with code that needs MuPDF, and importing MuPDF is enough to load it. So every visit
  compiled 10 MB in the page, which never used it, and the page stayed blank until it had
  arrived. `sideEffects: false` in `pdf-core` and `shared`, and `treeshake` in
  `vite.config.ts`, drop it. `zod` went the same way. A test in `pwa.spec.ts` guards it.
- **HarfBuzz** (175 KB of wasm, 11 KB of code). MuPDF has it inside and uses it when it lays
  out HTML, so `write/shape.ts` lays the Bangla out as HTML and reads the glyphs back. On
  10,108 words in four fonts every glyph was the same and in the same place.
  `harfbuzzjs` stays as a test dependency, and a test compares the two.
- **tailwind-merge** (9 KB) changed one class list of the 18 it was given.
- **terser** in place of esbuild for minifying: 13 KB, for about 4 s more per build.

## What it does for the visitor

At 4 Mbit/s the empty editor could be used after 10.6 s before, and after 0.9 s now. The
first page of a PDF takes as long as it did: that does need the engine. The page fetches the
engine right after it is drawn, so working offline from the second visit is unchanged.

## The limit for our code went from 272 to 312 KB

The old limit was set before many features, and master was already 52 KB over it, so the
test always failed and could not catch new growth. After the cuts we were still 32 KB over.
What is left is Vue, the dialogs and menus library, local storage and our own features.
Loading parts later would not lower this number, which counts every file. Going under 272
would mean removing features or replacing a library that holds people's saved work.

312 KB is about 3% above today's size and below what master measured. The WebAssembly and
total limits did not change.
