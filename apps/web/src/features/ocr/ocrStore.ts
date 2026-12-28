import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { ocrKey } from '@margin/pdf-core'
import { useEditsStore } from '@/stores/edits'
import { getPdfClient } from '@/workers/pdfClient'
import { startOcrEngine, type OcrEngine } from './engine'
import type { OcrLanguage } from './languages'
import { readPage } from './readPage'

export type OcrTarget = { sourceId: string; sourceIndex: number; rotation: number }

export type OcrSummary = { read: number; words: number; failed: number; stopped: boolean; error: string }

let runs = 0

/**
 * How many pages to read at once. Each engine holds a few hundred MB, which
 * a phone does not have to spare.
 */
export function engineCount(pages: number): number {
  const { hardwareConcurrency = 2, deviceMemory = 8 } = navigator as Navigator & { deviceMemory?: number }
  const phone = globalThis.matchMedia?.('(pointer: coarse)').matches ?? false
  // Below four pages the second one is still loading when the first is done.
  return !phone && hardwareConcurrency >= 4 && deviceMemory >= 4 && pages >= 4 ? 2 : 1
}

/** Text recognition in progress, and how the last run went. */
export const useOcrStore = defineStore('ocr', () => {
  const edits = useEditsStore()
  const running = ref(false)
  const loading = ref(false)
  const done = ref(0)
  const total = ref(0)
  /** How far each engine is into its page. */
  const parts = ref<number[]>([])
  const summary = ref<OcrSummary | null>(null)
  let abort: AbortController | undefined

  /**
   * Read the pages, storing each as it finishes: stopping, or a crash, keeps
   * what was already read. They share one undo step.
   */
  async function run(targets: OcrTarget[], languages: OcrLanguage[]): Promise<void> {
    if (running.value || targets.length === 0) return
    const controller = (abort = new AbortController())
    const { signal } = controller
    const undoKey = `ocr-${++runs}`
    const result: OcrSummary = { read: 0, words: 0, failed: 0, stopped: false, error: '' }
    running.value = loading.value = true
    done.value = 0
    parts.value = []
    total.value = targets.length
    summary.value = null

    const queue = [...targets]
    /** One engine, taking the next page whenever it is free. */
    const lane = async (n: number): Promise<void> => {
      const onProgress = (p: number): void => { parts.value[n] = p }
      let engine: OcrEngine | undefined
      try {
        while (queue.length > 0) {
          engine ??= await startOcrEngine(languages, signal)
          loading.value = false
          const target = queue.shift()
          if (!target) return
          const { sourceId, sourceIndex, rotation } = target
          try {
            const page = await readPage(
              (turn) => getPdfClient().ocrImage(sourceId, sourceIndex, rotation + turn), engine, onProgress, signal,
            )
            signal.throwIfAborted()
            edits.applyOp(
              { type: 'setOcrPages', pages: { [ocrKey(sourceId, sourceIndex)]: page } }, 'Recognize text', undoKey,
            )
            result.read++
            result.words += page.lines.reduce((n, l) => n + l.words.length, 0)
          } catch (e) {
            if (signal.aborted) throw e
            // One bad page does not cost the rest: start over with a new engine.
            result.failed++
            engine.close()
            engine = undefined
          }
          done.value++
          onProgress(0)
        }
      } finally {
        engine?.close()
      }
    }

    await Promise.allSettled(Array.from({ length: engineCount(targets.length) }, (_, n) => lane(n)))
    if (signal.aborted) result.stopped = true
    // An engine that could not start leaves its pages to the other one. Pages
    // still waiting mean there was no other one.
    else if (queue.length > 0) {
      result.error = navigator.onLine === false
        ? 'You are offline, and the text recognizer has not been downloaded yet.'
        : 'The text recognizer could not be loaded. Check your connection and try again.'
    }
    // `cancel` may already have handed the store to another document.
    if (abort === controller) {
      abort = undefined
      running.value = loading.value = false
      summary.value = result
    }
  }

  /** Stop after the user asks; finished pages stay. */
  function stop(): void { abort?.abort() }

  /** Stop because the document is going away; there is nobody to report to. */
  function cancel(): void {
    const mine = abort
    abort = undefined
    mine?.abort()
    running.value = loading.value = false
    summary.value = null
  }

  return {
    running, loading, done, total, summary,
    percent: computed(() => {
      const under = parts.value.reduce((a, b) => a + (b || 0), 0)
      return total.value ? Math.min(100, Math.round((100 * (done.value + under)) / total.value)) : 0
    }),
    run, stop, cancel,
    dismiss: (): void => { summary.value = null },
  }
})
