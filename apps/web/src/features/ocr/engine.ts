import type { OcrImage, OcrPage } from '@margin/pdf-core'
import { OCR_ENGINE_VERSION, type OcrLanguage } from './languages'
import { familyToWrite, loadFont, measureText } from '@/lib/fonts'
import { familyForLine } from '@/lib/fontMatch'
import { certainty, toOcrPage } from './toOcrPage'

/** Most pages take a second or two. This is a page that will never finish. */
const PAGE_TIMEOUT_MS = 90_000
const START_TIMEOUT_MS = 120_000

/** The face a scanned line is redrawn in, by the name its text goes by. Bangla has its own. */
const FACE = familyForLine('GlyphLessFont')

export type OcrReading = { page: OcrPage; certainty: number }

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
  const { createWorker } = await import('tesseract.js')
  signal.throwIfAborted()
  const base = new URL(`/ocr/${OCR_ENGINE_VERSION}`, location.origin).href
  let onProgress: (part: number) => void = () => {}

  // Everything the engine is asked races against this. The library's own
  // promise stays pending for ever if a language fails to download, or
  // once the worker is terminated.
  let fail: (e: Error) => void = () => {}
  const failed = new Promise<never>((_, reject) => { fail = reject })
  failed.catch(() => {})

  const starting = createWorker(languages, 1, {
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
  return {
    async read(image, progress) {
      onProgress = progress
      const picture = new Blob([image.bytes as BlobPart], { type: 'image/x-portable-graymap' })
      const { data } = await within(
        worker.recognize(picture, {}, { text: false, blocks: true }), PAGE_TIMEOUT_MS, 'This page took too long to read.',
      )
      return {
        page: toOcrPage(data, image, languages, (text) => measureText(text, familyToWrite(text, FACE), 100) / 100),
        certainty: certainty(data),
      }
    },
    close() {
      signal.removeEventListener('abort', stop)
      close()
    },
  }
}
