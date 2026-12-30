# Safari and Firefox

Run in the engines, not the shops' own builds: WebKit 27.2 (Safari's engine; desktop and
iPhone 13 size) and Firefox 162, both driven by Playwright. A real iPhone was tried after.

## Reading scans

Four files, 14 pages (the two sample PDFs, the hard scans, the Bangla numbers), read with
English and Bangla in Chrome, Firefox and WebKit. The text was the same to the letter.

| | Chrome | WebKit | Firefox |
|---|---|---|---|
| 8 hard pages | 11.4 s | 11.9 s | 14.0 s |

A Bangla line retyped and downloaded reads back the same from all three. In WebKit at iPhone
size, 18 pages of a 100-page scan took 40 s with no crash, Stop answered at once, and read
text came back after a reload.

## On a real iPhone

On 30 December 2026, in Safari on iOS 18.7, a 10-page scan was read to the end in English and
Bangla, and the tab did not close. The time it took and longer files were not measured.

To repeat it on a local network, serve the build over https: on a plain http address the
browser has no `crypto.subtle`, and no PDF can be opened.

## Found and fixed

- **Redact was off the screen on a phone.** The toolbar over selected text is 335 px wide and
  a page on a phone is about 254, so its last button could not be reached, in any PDF. It
  wraps now. Over the first line of a page it was also cut off at the top; it goes below the
  text when there is no room above.
- **Copying could copy nothing in Safari.** While text is dragged over, Safari made a
  selection of its own out of blank lines, and the app leaves copying to the browser when the
  browser has a selection. A drag over page text no longer lets the browser start one.
- **Five browser tests had been failing in every engine since before OCR.** The app was
  right and the tests were old: it opens on Edit text, Enter starts a new line, and the
  line editor is no longer an `<input>`. They are corrected and pass.

## Results

| | Pass | Fail |
|---|---|---|
| Firefox | 75 | 0 |
| WebKit, desktop and iPhone size | 152 | 0 |
| Chrome | 98 | 1: Chrome did not start in time; 12 of 12 when repeated |
| Unit | 2,683 | 12, all in `apps/worker`, older than OCR |

Working offline is only tested in Chrome: Playwright cannot drive a service worker in the
other two.

## Running these again

`pnpm e2e` needs the browser builds that match the project's Playwright
(`npx playwright install firefox webkit`). They were not installed, so this used newer builds
that were, set up outside the project.
