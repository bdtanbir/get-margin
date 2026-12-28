import { ocrKey, type EditDocument, type OcrPage, type OcrWord, type SourceId } from '@margin/pdf-core'

/**
 * A word the engine was less sure of than this is worth a look. On the test
 * pages nearly half of these were wrong, and one in four hundred above it.
 */
export const DOUBTFUL = 85

export type DoubtfulWord = {
  /** Where its page's text is stored. */
  key: string
  sourceId: SourceId
  sourceIndex: number
  /** Position of the page in the document. */
  pageIndex: number
  line: number
  index: number
  word: OcrWord
}

/** What the reader said a word is. Empty: it is not a word at all. */
export type Answer = { line: number; index: number; text: string }

/**
 * Words that may have been misread, in reading order. A page whose lines
 * have been edited is left out: an edit goes by its line's number, and
 * taking a line away would hand it to the next one.
 */
export function doubtfulWords(doc: EditDocument): DoubtfulWord[] {
  if (!doc.ocr) return []
  const edited = new Set<string>()
  for (const object of Object.values(doc.objects)) {
    const page = object.kind === 'textPatch' ? doc.pages[object.pageId] : undefined
    if (page) edited.add(ocrKey(page.sourceId, page.sourceIndex))
  }
  const found: DoubtfulWord[] = []
  // A page listed twice is one scan, asked about once.
  const seen = edited
  doc.pageOrder.forEach((id, pageIndex) => {
    const page = doc.pages[id]
    if (!page) return
    const { sourceId, sourceIndex } = page
    const key = ocrKey(sourceId, sourceIndex)
    if (seen.has(key)) return
    seen.add(key)
    doc.ocr?.[key]?.lines.forEach(({ words }, line) => words.forEach((word, index) => {
      if (word.confidence < DOUBTFUL) found.push({ key, sourceId, sourceIndex, pageIndex, line, index, word })
    }))
  })
  return found
}

/** The page with those words as the reader gave them, and not asked about again. */
export function withAnswers(page: OcrPage, answers: Answer[]): OcrPage {
  const given = new Map(answers.map((a) => [`${a.line}:${a.index}`, a.text.normalize('NFC').trim()]))
  return {
    ...page,
    lines: page.lines.map((line, l) => ({
      ...line,
      words: line.words.flatMap((word, w) => {
        const text = given.get(`${l}:${w}`)
        if (text === undefined) return [word]
        return text === '' ? [] : [{ ...word, text, confidence: 100 }]
      }),
    })).filter((line) => line.words.length > 0),
  }
}
