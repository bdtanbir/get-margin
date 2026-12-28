import { withSignsBack, type OcrImage, type OcrPage } from '@margin/pdf-core'
import type { Page, PSM, RecognizeOptions } from 'tesseract.js'
import { OCR_ENGINE_VERSION, type OcrLanguage } from './languages'
import { familyToWrite, loadFont, measureText } from '@/lib/fonts'
import { familyForLine } from '@/lib/fontMatch'
import { countBangla } from './bangla'
import { inColumns } from './columns'
import { needsBangla, withBangla } from './numbers'
import { hasGaps, inCells, linesOf, unsureButLikely, type TableReading } from './tables'
import { withTaka } from './taka'
import { certainty, toOcrPage } from './toOcrPage'

/** Most pages take a second or two. This is a page that will never finish. */
const PAGE_TIMEOUT_MS = 90_000
const START_TIMEOUT_MS = 120_000

/** The face a scanned line is redrawn in, by the name its text goes by. Bangla has its own. */
const FACE = familyForLine('GlyphLessFont')

/** `missedBangla`: how many Bangla words seem to be on the page, if that was not among the languages. */
export type OcrReading = { page: OcrPage; certainty: number; missedBangla: number }

export type OcrEngine = {
  /** Rejects if the page cannot be read in time; the engine is then unusable. */
  read(image: OcrImage, onProgress: (part: number) => void): Promise<OcrReading>
  close(): void
}

/**
 * Start the OCR engine, in a worker of its own.
 *
 * Every path is ours: left out, the library fetches its worker, engine and
 * languages from a public CDN.
 */
export async function startOcrEngine(languages: OcrLanguage[], signal: AbortSignal): Promise<OcrEngine> {
  const { createWorker, PSM: Mode } = await import('tesseract.js')
  signal.throwIfAborted()
  const base = new URL(`/ocr/${OCR_ENGINE_VERSION}`, location.origin).href
  let onProgress: (part: number) => void = () => {}

  // Everything the engine is asked races against this. The library's own
  // promise stays pending for ever if a language fails to download, or
  // once the worker is terminated.
  let fail: (e: Error) => void = () => {}
  const failed = new Promise<never>((_, reject) => { fail = reject })
  failed.catch(() => {})

  // A copy: the library adds to the list it is given, and ours may be frozen.
  const starting = createWorker([...languages], 1, {
    workerPath: `${base}/worker.min.js`,
    corePath: base,
    langPath: base,
    workerBlobURL: false,
    // The service worker already keeps the language files.
    cacheMethod: 'none',
    logger: (m) => { if (m.status === 'recognizing text') onProgress(m.progress) },
    errorHandler: (e: unknown) => fail(new Error(String(e))),
  })
  // If starting was given up on, whatever arrives late is shut down.
  let closed = false
  const close = (): void => {
    closed = true
    void starting.then((w) => w.terminate(), () => {})
  }
  starting.then((w) => { if (closed) void w.terminate() }, (e) => fail(new Error(String(e))))
  const stop = (): void => { fail(new DOMException('Stopped', 'AbortError') as unknown as Error); close() }
  signal.addEventListener('abort', stop, { once: true })

  const within = async <T>(work: Promise<T>, ms: number, message: string): Promise<T> => {
    const timer = setTimeout(() => fail(new Error(message)), ms)
    try {
      return await Promise.race([work, failed])
    } catch (e) {
      close()
      throw e
    } finally {
      clearTimeout(timer)
    }
  }

  // Before anything is measured with it. Without it a page still reads.
  await Promise.all([FACE, ...(languages.includes('ben') ? [familyToWrite('ক', FACE)] : [])]
    .map((family) => loadFont(family).catch(() => {})))
  const worker = await within(starting, START_TIMEOUT_MS, 'The text recognizer took too long to load.')
  const layout = (mode: PSM): Promise<unknown> => within(
    worker.setParameters({ tessedit_pageseg_mode: mode }), START_TIMEOUT_MS, 'The text recognizer did not start.',
  )
  const recognize = async (picture: Blob, options: Partial<RecognizeOptions> = {}): Promise<Page> =>
    (await within(worker.recognize(picture, options, { text: false, blocks: true }), PAGE_TIMEOUT_MS, 'This page took too long to read.')).data
  const speak = async (which: OcrLanguage[]): Promise<void> => {
    await within(worker.reinitialize(which.join('+')), START_TIMEOUT_MS, 'The text recognizer did not start.')
    await layout(Mode.SINGLE_COLUMN)
  }
  // Straight across the page: it can look for columns itself, but then it
  // overlooks narrow ones. See `inColumns`. Left alone, the library takes a
  // page for one even block, and makes nonsense of a table.
  await layout(Mode.SINGLE_COLUMN)
  const read = async (image: OcrImage, progress: (part: number) => void): Promise<OcrReading> => {
    onProgress = progress
    const picture = new Blob([image.bytes as BlobPart], { type: 'image/x-portable-graymap' })
    const data = await recognize(picture)
    // Anything read again is a small part of the work, and starts from 0.
    onProgress = () => {}
    let lines = linesOf(data)
    if (languages.length > 1 && languages.includes('ben') && needsBangla(lines)) {
      await speak(['ben'])
      lines = withBangla(lines, linesOf(await recognize(picture)))
      await speak(languages)
    }
    const signed = withTaka(lines, image.taka)
    // Something was taken for a taka sign and was a letter: put it back, and read that.
    if (signed.wrong.length > 0) return read(withSignsBack(image, signed.wrong), progress)
    lines = signed.lines
    const likely = unsureButLikely(lines)
    const tables: TableReading[] = []
    for (const table of image.tables) {
      const reading: TableReading = { table, lines: [] }
      tables.push(reading)
      if (!hasGaps(lines, table)) continue
      const { xs, ys } = table
      const rectangle = { left: xs[0]!, top: ys[0]!, width: xs.at(-1)! - xs[0]!, height: ys.at(-1)! - ys[0]! }
      await layout(Mode.SINGLE_BLOCK)
      reading.lines = withTaka(linesOf(await recognize(picture, { rectangle })), image.taka.filter((s) =>
        s.x0 > rectangle.left && s.x1 < rectangle.left + rectangle.width && s.y0 > rectangle.top && s.y1 < rectangle.top + rectangle.height)).lines
      await layout(Mode.SINGLE_COLUMN)
    }
    return {
      page: toOcrPage(
        inCells(inColumns(lines, image.tables), tables), image, languages,
        (text) => measureText(text, familyToWrite(text, FACE), 100) / 100, likely,
      ),
      certainty: certainty(data),
      missedBangla: languages.includes('ben') ? 0 : countBangla(image.headlines, lines),
    }
  }
  return {
    read,
    close() {
      signal.removeEventListener('abort', stop)
      close()
    },
  }
}
