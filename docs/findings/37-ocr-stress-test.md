# 37. The user's stress test: currency signs, faint print, a form

Three pages in Bangla and English, made to be hard. Read with both languages.

| Fault | Cause | Fix |
|---|---|---|
| ৳1,500.00 read as $1,500.00, ৳9,751.50 as ¥9,751.50, two amounts missing, and ৳১,২৫০ as ৮১,২৫০ with certainty | The engine does not know the taka sign | `packages/pdf-core/src/ocr/taka.ts` finds the sign by its shape, takes it out of the copy that is read, and `features/ocr/taka.ts` puts it back in front of the amount |
| A line of pale grey text missing | One brightness separates ink from paper on the whole page | `faint.ts` darkens faint print. Not on a photograph with shadows: there it cost a form a third of its words |
| The frames of form fields read as "\|" and "O" | They were in the picture | The picture is drawn without the fields; they can still be filled in |
| Words missing without a word about it | Anything under 30% certainty was dropped | Kept in a line that is otherwise read well, and put on the "Check words" list |
| ঋতু read as খতু, স্ত্রী as স্তী | Look-alikes | Put right where what was read is no word |

The taka sign was measured on eight typefaces at five sizes, clean, blurred and at
half the resolution: about nine in ten are found, and none of 18,000 other letters
and digits was taken for one. ৮ is not close. A sign that ends up inside a word was a
letter: it is put back and the page is read again.

All ten amounts with ৳ on the pages are right, and so are the two signs by themselves. The hard
scans, the number pages and the earlier sample score as before.

## Still so

- ₹, ₩, ₽, ₺ and ₿ are misread, as are rows of symbols (√ ∞ ≠ ½ → ★), and 0O 1lI.
- Some conjuncts standing alone (ঞ্চ, ধ্ব) are wrong or missing. শ্রদ্ধা came out as শুদ্ধ.
- Text at a slant on a level page, such as a stamp, is not read.
- Whether a printed box is ticked is not told.

## Bangla on a page read in English

With English alone chosen, Bangla comes out as nonsense, and editing such a line covers
only part of it. The app now says so after reading, and offers to read those pages again
with both languages (and remembers both for next time).

It goes by two things together (`packages/pdf-core/src/ocr/headlines.ts`,
`features/ocr/bangla.ts`): words that hang from a line along their top, and nothing read
there with certainty. Three such words on a page are enough, and then one or two on the
other pages count as well. In the seven test files every page with Bangla text was
noticed, and no English one. A page whose only Bangla is the taka sign needs no second
reading. Hindi looks the same to it, and Bangla chosen alone for an English page is not
noticed.
