import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { ocrKey } from '@margin/pdf-core'
import { useEditsStore } from '@/stores/edits'
import { getPdfClient } from '@/workers/pdfClient'
import { startOcrEngine, type OcrEngine } from './engine'
import type { OcrLanguage } from './languages'

export type OcrTarget = { sourceId: string; sourceIndex: number; rotation: number }

export type OcrSummary = { read: number; words: number; failed: number; stopped: boolean; error: string }

let runs = 0

/** Text recognition in progress, and how the last run went. */
export const useOcrStore = defineStore('ocr', () => {
  const edits = useEditsStore()
  const running = ref(false)
  const loading = ref(false)
  const done = ref(0)
  const total = ref(0)
  const part = ref(0)
  const summary = ref<OcrSummary | null>(null)
  let abort: AbortController | undefined

  /**
   * Read the pages one at a time, storing each as it finishes: stopping, or
   * a crash, keeps what was already read. They share one undo step.
   */
  async function run(targets: OcrTarget[], languages: OcrLanguage[]): Promise<void> {
    if (running.value || targets.length === 0) return
    const controller = (abort = new AbortController())
    const { signal } = controller
    const undoKey = `ocr-${++runs}`
    const result: OcrSummary = { read: 0, words: 0, failed: 0, stopped: false, error: '' }
    running.value = loading.value = true
    done.value = part.value = 0
    total.value = targets.length
    summary.value = null

    let engine: OcrEngine | undefined
    try {
      for (const { sourceId, sourceIndex, rotation } of targets) {
        engine ??= await startOcrEngine(languages, signal)
        loading.value = false
        try {
          const image = await getPdfClient().ocrImage(sourceId, sourceIndex, rotation)
          signal.throwIfAborted()
          const page = await engine.read(image, (p) => { part.value = p })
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
        part.value = 0
      }
    } catch (e) {
      if (signal.aborted) result.stopped = true
      else {
        result.error = navigator.onLine === false
          ? 'You are offline, and the text recognizer has not been downloaded yet.'
          : 'The text recognizer could not be loaded. Check your connection and try again.'
      }
    } finally {
      engine?.close()
      // `cancel` may already have handed the store to another document.
      if (abort === controller) {
        abort = undefined
        running.value = loading.value = false
        summary.value = result
      }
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
    percent: computed(() => total.value ? Math.round((100 * (done.value + part.value)) / total.value) : 0),
    run, stop, cancel,
    dismiss: (): void => { summary.value = null },
  }
})
