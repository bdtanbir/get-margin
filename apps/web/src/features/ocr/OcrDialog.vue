<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { ocrKey } from '@margin/pdf-core'
import Button from '@/ui/Button.vue'
import { useFocusTrap } from '@/lib/useFocusTrap'
import { parseRanges } from '@/lib/pageRanges'
import { useDialogsStore } from '@/stores/dialogs'
import { useDocumentStore } from '@/stores/document'
import { useEditsStore } from '@/stores/edits'
import { useViewportStore } from '@/stores/viewport'
import { getPdfClient } from '@/workers/pdfClient'
import { OCR_ENGINE_MB, OCR_LANGUAGES, type OcrLanguage } from './languages'
import { useOcrStore, type OcrTarget } from './ocrStore'
import { downloadDocumentText } from './documentText'
import { doubtfulWords } from './doubtful'

const emit = defineEmits<{ close: [] }>()
const dialogs = useDialogsStore()
const doc = useDocumentStore()
const edits = useEditsStore()
const vp = useViewportStore()
const ocr = useOcrStore()
const surface = ref<HTMLElement | null>(null)
useFocusTrap(surface, { onEscape: () => emit('close') })

type Scope = 'scanned' | 'current' | 'range'
const LAST_LANGUAGES = 'margin.ocr.languages'

/** What was chosen last time; first time, English and the reader's own language. */
function startingLanguages(): OcrLanguage[] {
  const known = OCR_LANGUAGES.map((l) => l.code)
  try {
    const last = (localStorage.getItem(LAST_LANGUAGES) ?? '').split('+')
    const kept = known.filter((c) => last.includes(c))
    if (kept.length > 0) return kept
  } catch { /* Storage can be switched off. */ }
  return navigator.languages?.some((l) => l.toLowerCase().startsWith('bn')) ? ['eng', 'ben'] : ['eng']
}
const languages = ref<OcrLanguage[]>(startingLanguages())
const scope = ref<Scope>('scanned')
const range = ref('')
const error = ref('')

type Row = OcrTarget & { hasText: boolean; scanned: boolean; edited: boolean; read: boolean }
/** By position in the document; filled in as the pages are looked at. */
const rows = ref<Row[]>([])
const looking = ref(true)
let gone = false

onMounted(async () => {
  // Pages whose lines have been edited are left alone: reading one again
  // would renumber the lines those edits belong to.
  const edited = new Set(
    Object.values(edits.doc.objects).filter((o) => o.kind === 'textPatch').map((o) => o.pageId),
  )
  try {
    for (const id of [...doc.pageOrder]) {
      const page = edits.doc.pages[id]
      if (!page) continue
      const info = await getPdfClient().scanInfo(page.sourceId, page.sourceIndex)
      if (gone) return
      rows.value.push({
        sourceId: page.sourceId, sourceIndex: page.sourceIndex, rotation: page.rotation, ...info,
        edited: edited.has(id), read: !!edits.doc.ocr?.[ocrKey(page.sourceId, page.sourceIndex)],
      })
    }
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'These pages could not be checked.'
  } finally {
    looking.value = false
  }
})
const close = (): void => { gone = true; emit('close') }

const rangeError = computed(() => {
  if (scope.value !== 'range') return ''
  try { parseRanges(range.value, doc.pageCount); return '' } catch (e) {
    return e instanceof Error ? e.message : 'That is not a page range.'
  }
})

const chosen = computed<Row[]>(() => {
  if (scope.value === 'scanned') {
    // Pages not read yet -- or, once all have been, all of them again:
    // that is somebody who picked the wrong language the first time.
    const scans = rows.value.filter((r) => r.scanned)
    const unread = scans.filter((r) => !r.read)
    return unread.length > 0 ? unread : scans
  }
  if (scope.value === 'current') return rows.value.slice(vp.anchorIndex, vp.anchorIndex + 1)
  if (rangeError.value) return []
  return parseRanges(range.value, doc.pageCount).flat().flatMap((i) => rows.value[i] ?? [])
})
/** One entry per source page: a page listed twice is read once. */
const targets = computed<OcrTarget[]>(() => {
  const seen = new Map<string, OcrTarget>()
  for (const { hasText, edited, sourceId, sourceIndex, rotation } of chosen.value) {
    if (!hasText && !edited) seen.set(ocrKey(sourceId, sourceIndex), { sourceId, sourceIndex, rotation })
  }
  return [...seen.values()]
})

const pages = (n: number): string => `${n} ${n === 1 ? 'page' : 'pages'}`
const note = computed(() => {
  if (looking.value) return `Checking pages… ${rows.value.length} of ${doc.pageCount}`
  if (rangeError.value) return ''
  const text = chosen.value.filter((r) => r.hasText).length
  const edited = chosen.value.filter((r) => !r.hasText && r.edited).length
  const again = chosen.value.filter((r) => !r.hasText && !r.edited && r.read).length
  // Nothing to do, and that is good news: say so to whoever came for OCR.
  const ready = scope.value === 'scanned' && targets.value.length === 0 && rows.value.some((r) => r.hasText)
  return [
    targets.value.length > 0 ? `${pages(targets.value.length)} will be read.`
      : scope.value === 'scanned' ? 'No scanned pages were found.' : 'There is nothing to read here.',
    ready ? 'The text in this PDF can already be searched and copied.' : '',
    again > 0 ? `${pages(again)} will be read again, replacing the text found before.` : '',
    text > 0 ? `${pages(text)} skipped: the text is already there.` : '',
    edited > 0 ? `${pages(edited)} skipped: you have edited the text there.` : '',
  ].filter(Boolean).join(' ')
})
const size = computed(() => Math.ceil(OCR_ENGINE_MB
  + OCR_LANGUAGES.reduce((n, l) => n + (languages.value.includes(l.code) ? l.mb : 0), 0)))
const anyRead = computed(() => Object.keys(edits.doc.ocr ?? {}).length > 0)
const doubtful = computed(() => doubtfulWords(edits.doc).length)

function start(): void {
  try { localStorage.setItem(LAST_LANGUAGES, languages.value.join('+')) } catch { /* As above. */ }
  void ocr.run(targets.value.map((t) => ({ ...t })), [...languages.value])
  close()
}
async function text(): Promise<void> {
  try { await downloadDocumentText() } catch (e) {
    error.value = e instanceof Error ? e.message : 'The text could not be saved.'
  }
}
</script>

<template>
  <div
    class="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4"
    role="dialog" aria-modal="true" aria-label="Recognize text" data-ocr-dialog
    @click.self="close"
  >
    <div
      ref="surface" tabindex="-1"
      class="my-8 flex w-full max-w-md flex-col gap-4 rounded-panel bg-surface p-5 shadow-high"
    >
      <div class="flex flex-col gap-1">
        <h2 class="text-[17px] font-medium">Recognize text</h2>
        <p class="text-[13px] text-text-muted">
          Reads the words in a scanned page so you can search, copy, edit and redact them. The page looks the same.
        </p>
      </div>

      <fieldset class="flex flex-col gap-1">
        <legend class="mb-1 text-[13px] font-medium">Language in the scan</legend>
        <label
          v-for="l in OCR_LANGUAGES" :key="l.code"
          class="flex min-h-9 items-center gap-2 rounded-control border p-2 text-[13px]"
          :class="languages.includes(l.code) ? 'border-accent bg-accent/5' : 'border-border'"
        >
          <input v-model="languages" type="checkbox" class="accent-accent" :value="l.code" :data-ocr-lang="l.code">
          {{ l.label }}
        </label>
        <p class="text-[12px] text-text-subtle">Choose every language on the pages. A missing one is read as nonsense.</p>
      </fieldset>

      <fieldset class="flex flex-col gap-1">
        <legend class="mb-1 text-[13px] font-medium">Pages</legend>
        <label
          v-for="s in [
            { id: 'scanned' as const, label: 'All scanned pages' },
            { id: 'current' as const, label: `This page (${vp.anchorIndex + 1})` },
            { id: 'range' as const, label: 'Some pages' },
          ]" :key="s.id"
          class="flex min-h-9 items-center gap-2 text-[13px]"
        >
          <input v-model="scope" type="radio" name="ocr-scope" class="accent-accent" :value="s.id" :data-ocr-scope="s.id">
          {{ s.label }}
        </label>
        <input
          v-if="scope === 'range'" v-model="range" type="text" data-ocr-range
          aria-label="Page range" placeholder="1-3, 5"
          class="rounded-control border border-border bg-surface px-2 py-1.5 text-[13px]"
        >
      </fieldset>

      <p v-if="rangeError && range" class="text-[12px] text-danger">{{ rangeError }}</p>
      <p v-if="error" role="alert" class="text-[12px] text-danger">{{ error }}</p>
      <p v-if="note" data-ocr-note role="status" class="text-[12px] text-text-subtle">{{ note }}</p>
      <p class="text-[12px] text-text-muted">
        This happens on your device and your file is not uploaded. The first time, about {{ size }} MB is
        downloaded. Recognized text can contain mistakes.
      </p>

      <div v-if="anyRead && !ocr.running" class="flex flex-wrap gap-2 border-t border-border pt-3">
        <Button size="sm" data-ocr-text @click="text">Download text</Button>
        <Button v-if="doubtful > 0" size="sm" data-ocr-review @click="gone = true; dialogs.show('ocr-review')">
          Check {{ doubtful }} doubtful {{ doubtful === 1 ? 'word' : 'words' }}
        </Button>
      </div>

      <div class="flex flex-wrap justify-end gap-2">
        <Button variant="ghost" @click="close">Cancel</Button>
        <Button
          variant="primary" data-ocr-start
          :disabled="looking || languages.length === 0 || targets.length === 0 || ocr.running" @click="start"
        >
          Recognize
        </Button>
      </div>
    </div>
  </div>
</template>
