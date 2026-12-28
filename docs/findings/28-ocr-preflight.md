# Phase 0: does browser OCR work well enough?

Measured 2026-12-28 on an 8-core, 16 GB Mac. Plan: `PLAN-OCR.md`. No product code was written.

**Decision: go for desktop. Two gates stay open: real scans and a real phone.**

## Setup

- `tesseract.js` 7.0.0, LSTM engine, `4.0.0_best_int` language data
- 24 generated A4 pages: English, Bangla and mixed text, two fonts each, in four conditions:
  clean 300 DPI, 150 DPI JPEG, 2° skew with noise, and a simulated phone photo (blur, slant, shadow, noise)
- Score: share of characters correct against the known text

The pages were **generated, not scanned**, and use one text per language in clean fonts. Expect real
documents to score lower. Published Bangla results (`PLAN-OCR.md` §2) are 88–92%.

## Accuracy (lowest to highest, characters correct)

| Pages | No clean-up | Sauvola threshold | Even out the lighting |
|---|---|---|---|
| English, not photo | 100% | 100% | 100% |
| Bangla, not photo | 97.0–100% | 96.3–100% | 99.5–100% |
| Mixed, not photo | 98.1–100% | 98.4–100% | 97.9–100% |
| Photo, all languages | **unusable** | 96.8–99.7% | 98.4–100% |

**The default settings fail badly on shadowed photos.** They invent 760–1,015 "words" on a page of
about 100, and take 10–19 s. Leptonica's tiled Otsu (`thresholding_method` 1) is worse still, at 59–96 s.

**Use:** a 3×3 blur, then divide each pixel by the local paper brightness. It costs 0.07–0.65 s per
page. Sauvola (`thresholding_method` 2) is a one-line fallback.

## Speed and memory

| | Result |
|---|---|
| Claude's built-in browser, 18 pages, English + Bangla loaded | 24.8 s; 0.7–2.1 s per page |
| Words found in that run (photo pages excluded) | 99.7% |
| Longest page freeze seen while OCR ran | 56 ms |
| Node process over 40 pages | 284 MB at page 10, 284 MB at page 40 |

These times exclude rendering the PDF page to an image.

## Download size, compressed

| File | Size |
|---|---|
| Engine | 1.5 MB |
| English | 3.0 MB |
| Bangla | 1.4 MB |

## Consequences for the build

1. Lighting clean-up belongs in **Phase 1**, not Phase 3. Without it, a photo fills the file with junk text.
2. Drop low-confidence words. On failed photos most junk scored below 70, but 10–52 junk words per page
   scored above it, so confidence alone is not enough. Also stop a page that takes far too long.
3. The default worker URL is `cdn.jsdelivr.net`. Set `workerPath`, `corePath` and `langPath`. The browser
   run used local paths; the network log showed only local requests, but it does not list requests made
   inside the worker. Phase 1 needs a test that does.
4. The engine works without cross-origin isolation, so no new server headers are needed.

## Still open

- [ ] Real scans, English and Bangla
- [ ] A real phone: 10 pages without the tab being killed
- [ ] `fast` language data was not compared; it is not in the npm packages used

## Existing tests

Before and after are identical: 2,507 pass, 12 fail. All 12 are the HTML converter in `apps/worker`
and need a Playwright browser that is not installed on this Mac. Typecheck passes.
