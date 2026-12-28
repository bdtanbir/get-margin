# 35. Bangla numbers in scans

With English and Bangla both chosen, ৪০.০০ could come out as 80.00.

## Measured

12 made-up pages: 4 Bangla fonts, each at 200, 150 and 120 DPI, with 67 Bangla and 40
English numbers a page, in running text and in tables with and without lines. Read in
the app with both languages, numbers exactly right:

| Scan | Bangla before | Bangla now | English before | English now |
|---|---|---|---|---|
| 200 DPI | 228 of 268 | 262 | 142 of 160 | 158 |
| 150 DPI | 164 of 268 | 250 | 132 of 160 | 156 |
| 120 DPI | 119 of 268 | 179 | 125 of 160 | 142 |

The bill in `34-ocr-hard-scans.md` went from 90.0% to 95.7% of its words.

## Causes and fixes

- **Whole columns were missed.** Most lost numbers were not misread but not seen: looking
  for columns itself, the engine overlooks narrow ones. It now reads straight across
  (`SINGLE_COLUMN`), and `columns.ts` takes the columns of an article apart afterwards.
- **English taken for Bangla.** If a page has numbers that look wrong or doubtful, it is
  read a second time in Bangla alone, and those numbers are replaced (`numbers.ts`). A
  number that is really English comes back with English digits and is left alone.
- **Plain slips** are put right: two scripts in one number (8৪২,৫৪৮), a doubled point
  (৩,৩৬৩,.৮৫), a colon that cannot be a time (৭৮:৮০). A Bangla number changed this way
  always goes on the "Check words" list.

The library adds to the list of languages it is given, and ours is frozen, so every
second reading failed in the browser though not in unit tests. It now gets a copy, and
a browser test covers it.

## Still wrong

- A point lost altogether (৭.২০ read as ৭২০) cannot be told from a real 720.
- Not every wrong number is on the "Check words" list: about 12 of the 1,284 numbers here
  were wrong and not on it, most of them at 120 DPI (১৫,৬৫৬ as ৬৫,৬৫৬), and one at 200 DPI
  (৭.০৮ as ৭০৮). Amounts that matter have to be compared with the scan.
- At 120 DPI a third of the Bangla numbers are still wrong. Scan at 200 DPI or more.
- One made-up form photo lost a space (পিতার নাম as পিতারনাম): 95.8% of its words before,
  93.0% now. The other seven hard pages are the same or better.
- A page read twice takes about twice as long to recognize.
