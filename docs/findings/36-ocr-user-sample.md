# 36. A two-page sample from the user: a notice and an invoice

A clean 2-page scan in English, given for testing. The notice was read without a wrong
word (an en dash comes out as a hyphen). The invoice was not:

| Fault | Cause | Fix |
|---|---|---|
| 420.00 read as 1420.00, 89.00 as 189.00 | The file has an empty box where its font lacked the taka sign, and the engine reads the box as a digit | `packages/pdf-core/src/ocr/boxes.ts` takes boxes with square corners out of the copy that is read |
| Tick boxes read as "Wi" and "[]" | The same | The same; a tick is not reported |
| Totals listed after the end of the page | `columns.ts` took the table and what is below it for the columns of an article | Ruled tables end a column, and numbers do not count as running text |
| The Redact button was off the page for text at its right edge | The toolbar never looked at the edge; the Copy button made it wider | It is pulled back onto the page |
| Small edited text came out grey | Ink colour was taken from too many soft-edged pixels | The strongest fiftieth instead of a tenth |

Words to check on the two pages: 12 before, 1 now. All amounts are right, with English
alone and with both languages. In the downloaded file the replaced and the redacted
words are gone from the text. The hard scans and number pages score as before.

Also fixed: `pnpm dev` stopped on harfbuzzjs, which must not be pre-bundled, and drew
the page's text without styles on every reload. The second is as old as the tool pages
and never happened in a build. Loading times are the same as on master.

## Still so

- A real ৳ is read as "b". The amount beside it is right.
- On a screen that is not high-density, small edited text is still a little light.
- Clicking exactly between two lines of a paragraph does not open it.
