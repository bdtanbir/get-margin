<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { ScanText } from 'lucide-vue-next'
import type { OcrPage } from '@margin/pdf-core'
import Button from '@/ui/Button.vue'
import { useAutosaveStore } from '@/stores/autosave'
import { useDialogsStore } from '@/stores/dialogs'
import { useDocumentStore } from '@/stores/document'
import { useEditsStore } from '@/stores/edits'
import { useFindStore } from '@/stores/find'
import { getPdfClient } from '@/workers/pdfClient'
import { useOcrStore } from './ocrStore'
import { downloadDocumentText } from './documentText'
import { doubtfulWords } from './doubtful'

const autosave = useAutosaveStore()
const dialogs = useDialogsStore()
const doc = useDocumentStore()
const edits = useEditsStore()
const find = useFindStore()
const ocr = useOcrStore()

/**
 * Keep the PDF worker's copy of the recognised text equal to the edit
 * document's -- after a run, an undo, a redo or a restore.
 *
 * `sync`, so this message is posted before any the page overlays send in
 * answer to the same change: messages are handled in order, and an overlay
 * asking first would be told about the old text.
 */
let sent: Record<string, OcrPage> = {}
watch(() => edits.doc.ocr, (now = {}) => {
  const changed: Record<string, OcrPage | null> = {}
  for (const key of Object.keys(sent)) if (!now[key]) changed[key] = null
  for (const [key, page] of Object.entries(now)) if (sent[key] !== page) changed[key] = page
  sent = now
  if (Object.keys(changed).length === 0) return
  getPdfClient().setOcrPages(changed).catch((e: unknown) => {
    doc.error = e instanceof Error ? e.message : 'The recognized text could not be added to the page.'
  })
  if (find.query) void find.search(true)
}, { immediate: true, flush: 'sync' })
onBeforeUnmount(() => ocr.cancel())

/** Offer once, when the document opens as a scan. Never starts by itself. */
const offer = ref(false)
void (async () => {
  try {
    // The first few pages are enough to tell, and a long document should
    // not be read through for the sake of a suggestion.
    for (const id of doc.pageOrder.slice(0, 3)) {
      const page = edits.doc.pages[id]
      if (page && (await getPdfClient().scanInfo(page.sourceId, page.sourceIndex)).scanned) {
        offer.value = true
        return
      }
    }
  } catch { /* A suggestion that cannot be made is not made. */ }
})()

const anyRead = computed(() => Object.keys(edits.doc.ocr ?? {}).length > 0)
const state = computed(() => {
  if (ocr.running) return 'running'
  if (ocr.summary) return 'done'
  // One card at a time: unsaved work is the more urgent question.
  return offer.value && !anyRead.value && !autosave.offered && !dialogs.open ? 'offer' : ''
})

/** Only asked for once a run is over: it looks at every word. */
const doubtful = computed(() => state.value === 'done' ? doubtfulWords(edits.doc).length : 0)

/** Pages to be read again: while there are any, the words are not worth checking. */
const missed = computed(() => state.value === 'done' ? ocr.missedBangla.length : 0)

const pages = (n: number): string => `${n} ${n === 1 ? 'page' : 'pages'}`
const message = computed(() => {
  const s = ocr.summary
  if (!s) return ''
  const failed = s.failed > 0 ? ` ${pages(s.failed)} could not be read.` : ''
  if (s.error) return s.error
  if (s.read === 0) return s.stopped ? 'Stopped. No pages were read.' : failed.trim()
  if (missed.value > 0) {
    const found = s.words > 0 ? `Text found on ${pages(s.read)}.` : `No text was found on ${pages(s.read)}.`
    return `${s.stopped ? 'Stopped. ' : ''}${found} But ${pages(missed.value)} ${missed.value === 1 ? 'seems' : 'seem'} to have `
      + `Bangla (বাংলা), and only English was read: the Bangla text is missing or wrong.${failed}`
  }
  if (s.words === 0) return `No text was found on ${pages(s.read)}.${failed}`
  return `${s.stopped ? 'Stopped. ' : ''}Text found on ${pages(s.read)}. You can now search, copy and edit it.${failed}`
    + (doubtful.value > 0 ? ` ${doubtful.value} ${doubtful.value === 1 ? 'word' : 'words'} may be wrong.` : '')
})

function open(): void {
  ocr.dismiss()
  dialogs.show('ocr')
}
async function text(): Promise<void> {
  try { await downloadDocumentText() } catch (e) {
    doc.error = e instanceof Error ? e.message : 'The text could not be saved.'
  }
}
</script>

<template>
  <div
    v-if="state" :data-ocr-bar="state" role="status"
    class="fixed inset-x-3 top-16 z-40 mx-auto flex max-w-md items-start gap-3 rounded-panel
           border border-border bg-surface-raised p-3 shadow-high"
  >
    <ScanText :size="18" :stroke-width="1.5" class="mt-0.5 shrink-0 text-accent" />
    <div class="flex min-w-0 flex-1 flex-col gap-2 text-[13px] text-text">
      <template v-if="state === 'offer'">
        <p>This looks like a scan. Recognize its text to search, copy and edit it.</p>
        <div class="flex gap-2">
          <Button size="sm" variant="primary" data-ocr-offer @click="open">Recognize text</Button>
          <Button size="sm" variant="ghost" data-ocr-dismiss @click="offer = false">Not now</Button>
        </div>
      </template>
      <template v-else-if="state === 'running'">
        <p data-ocr-progress>
          {{ ocr.loading ? 'Loading the text recognizer…' : `Reading page ${Math.min(ocr.done + 1, ocr.total)} of ${ocr.total}…` }}
        </p>
        <div
          class="h-1.5 w-full overflow-hidden rounded-full bg-surface-sunken" role="progressbar"
          aria-label="Recognizing text" aria-valuemin="0" aria-valuemax="100" :aria-valuenow="ocr.percent"
        >
          <div class="h-full rounded-full bg-accent transition-[width] duration-fast" :style="{ width: `${ocr.percent}%` }" />
        </div>
        <div><Button size="sm" data-ocr-stop @click="ocr.stop()">Stop</Button></div>
      </template>
      <template v-else>
        <p data-ocr-result>{{ message }}</p>
        <div class="flex flex-wrap gap-2">
          <Button v-if="missed > 0" size="sm" variant="primary" data-ocr-add-bangla @click="ocr.addBangla()">
            Read again with বাংলা
          </Button>
          <Button
            v-else-if="doubtful > 0" size="sm" variant="primary" data-ocr-review
            @click="ocr.dismiss(); dialogs.show('ocr-review')"
          >
            Check words
          </Button>
          <Button v-if="(ocr.summary?.words ?? 0) > 0" size="sm" data-ocr-text @click="text">Download text</Button>
          <Button v-else size="sm" data-ocr-again @click="open">Try again</Button>
          <Button size="sm" variant="ghost" data-ocr-done @click="ocr.dismiss(); offer = false">Close</Button>
        </div>
      </template>
    </div>
  </div>
</template>
