<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import Button from '@/ui/Button.vue'
import { useFocusTrap } from '@/lib/useFocusTrap'
import { useEditsStore } from '@/stores/edits'
import { getPdfClient } from '@/workers/pdfClient'
import { doubtfulWords, withAnswers, type Answer } from './doubtful'

const emit = defineEmits<{ close: [] }>()
const edits = useEditsStore()
const surface = ref<HTMLElement | null>(null)
const input = ref<HTMLInputElement | null>(null)
const canvas = ref<HTMLCanvasElement | null>(null)
useFocusTrap(surface, { onEscape: () => emit('close') })

/**
 * As they were when the review began. Answers are always put into THESE
 * pages, all of them each time: taking a word out would move the ones after
 * it, and the next answer would land on the wrong word.
 */
const words = doubtfulWords(edits.doc)
const before = edits.doc.ocr ?? {}
const answers = new Map<string, Map<string, Answer>>()
const unsaved = new Set<string>()
const undoKey = `ocr-review-${Date.now()}`

const at = ref(0)
const text = ref('')
const answered = ref(0)
const current = computed(() => words[at.value])

/** Page by page, because each change makes the PDF worker reopen the file. */
function save(): void {
  if (unsaved.size === 0) return
  const pages = Object.fromEntries([...unsaved].map((key) => [
    key, withAnswers(before[key]!, [...answers.get(key)!.values()]),
  ]))
  unsaved.clear()
  edits.applyOp({ type: 'setOcrPages', pages }, 'Check words', undoKey)
}
onBeforeUnmount(save)

function answer(value: string): void {
  const { key, line, index } = current.value!
  const page = answers.get(key) ?? new Map<string, Answer>()
  answers.set(key, page.set(`${line}:${index}`, { line, index, text: value }))
  unsaved.add(key)
  answered.value = [...answers.values()].reduce((n, p) => n + p.size, 0)
  go(1)
}
function go(by: number): void {
  const from = current.value?.key
  at.value = Math.max(0, Math.min(words.length, at.value + by))
  if (current.value?.key !== from) save()
}

type Picture = { image: HTMLCanvasElement; scale: number }
let drawn: { key: string; picture: Promise<Picture | null> } | undefined

function pictureOf(key: string, sourceId: string, sourceIndex: number): Promise<Picture | null> {
  if (drawn?.key !== key) {
    drawn = { key, picture: getPdfClient().render(sourceIndex, 2, sourceId).then((page) => {
      if (!page) return null
      const image = document.createElement('canvas')
      image.width = page.width
      image.height = page.height
      image.getContext('2d')?.putImageData(
        new ImageData(new Uint8ClampedArray(page.rgba), page.width, page.height), 0, 0,
      )
      return { image, scale: page.scale }
    }).catch(() => null) }
  }
  return drawn.picture
}

/** The word in its line, the right way up, however the page lies. */
async function show(): Promise<void> {
  const item = current.value, target = canvas.value
  if (!item || !target) return
  const picture = await pictureOf(item.key, item.sourceId, item.sourceIndex)
  const ctx = target.getContext('2d')
  if (item !== current.value || !ctx) return
  const dpr = window.devicePixelRatio || 1
  const width = target.clientWidth, height = target.clientHeight
  target.width = width * dpr
  target.height = height * dpr
  if (!picture) return

  const { dir, size } = before[item.key]!.lines[item.line]!
  const [x0, y0, x1, y1] = item.word.box
  const along = Math.abs((x1 - x0) * dir.x) + Math.abs((y1 - y0) * dir.y)
  const zoom = Math.min(26 / size, (width * 0.7) / Math.max(1, along))
  ctx.setTransform(dpr, 0, 0, dpr, (width / 2) * dpr, (height / 2) * dpr)
  ctx.scale(zoom, zoom)
  ctx.rotate(-Math.atan2(dir.y, dir.x))
  ctx.translate(-(x0 + x1) / 2, -(y0 + y1) / 2)
  ctx.drawImage(picture.image, 0, 0, picture.image.width / picture.scale, picture.image.height / picture.scale)
  // Over the picture, so the ink shows through.
  ctx.translate((x0 + x1) / 2, (y0 + y1) / 2)
  ctx.rotate(Math.atan2(dir.y, dir.x))
  ctx.globalCompositeOperation = 'multiply'
  ctx.fillStyle = 'rgb(254, 240, 138)'
  ctx.fillRect(-along / 2 - size * 0.1, -size * 0.7, along + size * 0.2, size * 1.4)
}

watch(at, async () => {
  text.value = current.value?.word.text ?? ''
  await nextTick()
  input.value?.focus()
  input.value?.select()
  await show()
})
onMounted(async () => {
  text.value = current.value?.word.text ?? ''
  await nextTick()
  input.value?.focus()
  input.value?.select()
  await show()
})
</script>

<template>
  <div
    class="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4"
    role="dialog" aria-modal="true" aria-label="Check words" data-ocr-review-dialog
    @click.self="emit('close')"
  >
    <div
      ref="surface" tabindex="-1"
      class="my-8 flex w-full max-w-md flex-col gap-4 rounded-panel bg-surface p-5 shadow-high"
    >
      <div class="flex flex-col gap-1">
        <h2 class="text-[17px] font-medium">Check words</h2>
        <p v-if="current" class="text-[13px] text-text-muted" role="status" data-ocr-review-place>
          Word {{ at + 1 }} of {{ words.length }}, on page {{ current.pageIndex + 1 }}. Type what the picture says.
        </p>
      </div>

      <form v-if="current" class="flex flex-col gap-3" @submit.prevent="answer(text)">
        <canvas
          ref="canvas" class="h-20 w-full rounded-control border border-border bg-white"
          role="img" aria-label="The word as it appears in the scan"
        />
        <input
          ref="input" v-model="text" type="text" data-ocr-review-input aria-label="The word"
          autocomplete="off" autocapitalize="off" spellcheck="false"
          class="rounded-control border border-border bg-surface px-3 py-2 text-[16px]"
        >
        <div class="flex flex-wrap items-center gap-2">
          <Button type="button" variant="ghost" data-ocr-review-back :disabled="at === 0" @click="go(-1)">Back</Button>
          <Button type="button" variant="ghost" data-ocr-review-skip @click="go(1)">Skip</Button>
          <Button type="button" variant="ghost" data-ocr-review-remove @click="answer('')">Not a word</Button>
          <Button type="submit" variant="primary" class="ml-auto" data-ocr-review-save :disabled="text.trim() === ''">
            {{ text.trim() === current.word.text ? 'Correct' : 'Save' }}
          </Button>
        </div>
      </form>
      <p v-else class="text-[13px]" role="status" data-ocr-review-done>
        {{ words.length === 0 ? 'There are no doubtful words.' : `That was the last one. ${answered} checked.` }}
        Words not listed here can still be wrong, so check anything important.
      </p>

      <div class="flex justify-end">
        <Button :variant="current ? 'ghost' : 'primary'" data-ocr-review-close @click="emit('close')">
          {{ current ? 'Stop checking' : 'Done' }}
        </Button>
      </div>
    </div>
  </div>
</template>
