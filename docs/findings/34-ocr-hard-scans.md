# OCR on harder scans

Eight made-up pages, damaged to look like real scans: stamp and signature, ruled
tables, two columns on old newsprint, a black-and-white photocopy, a slanted phone
photo in shadow, a book page with the other side showing through, 120 DPI. They are
closer to real scans than the earlier pages, and still not real ones.

## Words found, English and Bangla both chosen

| Page | Before | After |
|---|---|---|
| Bangla letter with stamp | 96.7% | 97.8% |
| Bangla bill, ruled table | 57.1% | 90.0% |
| Bangla newspaper, two columns | 98.1%, columns mixed | 99.1%, in order |
| English photocopy | 100% | 100% |
| English invoice, ruled table | 50.7% | 98.6% |
| Admission form, phone photo | not scored | 95.8% |
| Book page | not scored | 100% |
| Bangla letter, 120 DPI | not scored | 94.4% |

"Not scored": empty lines in the exported text put the pages after the fifth out of
step. That was a fault in the export, fixed too.

## What was wrong

- **The page was read as one block.** That is the library's default, never changed. It
  read across columns and lost tables. The engine now works out the layout itself. The
  24 pages of Phase 0 read as well as before or within 0.6 points, most a little better.
- **Ruled lines hid the text in the cells.** They are taken out of the copy that is
  read, never out of the document (`packages/pdf-core/src/ocr/rules.ts`).
- **A narrow column was sometimes overlooked.** A cell with nothing in it is filled
  from a second reading of just the table (`apps/web/src/features/ocr/tables.ts`).
- **Editing one cell replaced its whole column**, and dragging along a row selected
  other columns. Cells are now separate and go row by row. Scans only; ordinary PDFs
  are grouped as before.

## Still wrong

- Small print in a low-resolution scan loses decimal points, and with both languages
  chosen a Bangla ৪ can come out as 8: 40.00 was read as 80.00. All the wrong numbers
  on the bill were on the list of words to check.
- ঋণ is read as খণ, and was not on that list in one of two scans.
- Tables without lines, or slanted in a photo, are not put into cells.

## Checked

Unit: 2650 pass, 12 fail; the same 12 failed before OCR. Browser: 88 pass, 7 fail, 10
skipped. Six are old. In the seventh, `edit.spec.ts:209`, Chrome did not start in
time; on its own it passed 8 of 8. In Claude's browser: reading the pages, and editing,
redacting and selecting in the table.
