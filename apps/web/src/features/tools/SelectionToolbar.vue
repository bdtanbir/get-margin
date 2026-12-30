<script setup lang="ts">
import { computed, ref } from 'vue'
import { nanoid } from 'nanoid'
import { useElementSize, useEventListener } from '@vueuse/core'
import {
  Copy, ClipboardCopy, Trash2, BringToFront, SendToBack, Lock, LockOpen,
  Highlighter, Underline, Strikethrough, SquareSlash, Bold, Italic, Link2, Move,
} from 'lucide-vue-next'
import { objectViewRect } from '@/features/overlay/objectViewRect'
import IconButton from '@/ui/IconButton.vue'
import { pageSizePt } from '@margin/transform'
import type { PageState } from '@/stores/document'
import { useDocumentStore } from '@/stores/document'
import { useEditsStore } from '@/stores/edits'
import { mergeQuads, useSelectionStore } from '@/stores/selection'
import { useViewportStore } from '@/stores/viewport'
import { familyForLine } from '@/lib/fontMatch'
import { askForUri, normalizeUri } from '@/lib/linkUrl'
import { sampleBackground } from '@/features/patch/sampleBackground'
import {
  buildLinePatch, documentStyle, isPristine, lineBox, patchOnLine, stripAxes,
} from '@/features/patch/linePatch'
import { asSeen, cannotRedraw } from '@/features/patch/scanLine'
import { deleteOpFor } from '@/features/patch/patchDelete'
import type {
  LineRun, LinkObject, MarkupObject, Quad, RedactionObject, EditObject,
} from '@margin/pdf-core'
import { isBoldWeight, patchRuns } from '@margin/pdf-core'
import { restyleRange, runsIn, textOf, toPatchFields } from '@/features/patch/richLine'
import { fitStyle, hasItalic } from '@/lib/fonts'

const props = defineProps<{ page: PageState; zoom: number }>()
const doc = useDocumentStore()
const edits = useEditsStore()
const selection = useSelectionStore()
const vp = useViewportStore()

/** Between the selection box and the toolbar, in CSS pixels. */
const GAP_PX = 6

/** One row of buttons, until the toolbar has been measured. */
const ROW_PX = 38

/** The least it is squeezed to, on a page zoomed far out: four buttons a row. */
const MIN_WIDTH_PX = 150

const bar = ref<HTMLElement>()
const { height } = useElementSize(bar, undefined, { box: 'border-box' })

/** Offset applied to a duplicate so it does not hide under the original. */
const DUPLICATE_OFFSET_PT = 12

const selected = computed(() => {
  const id = edits.selection[0]
  const o = id ? edits.doc.objects[id] : undefined
  return o && o.pageId === props.page.id ? o : undefined
})

/**
 * Above a box, pulled left as far as it takes to end inside the page: at the
 * right-hand edge the last buttons were out of sight. The percentage is of
 * the toolbar's own width.
 *
 * On a phone the page is narrower than the toolbar, so it wraps. And above
 * the first line of a page there may be no room, where it was cut off with
 * nowhere left to scroll: there it goes below, if the page has room there.
 */
function floatAt(x: number, y: number, bottom: number): Record<string, string> {
  const page = pageSizePt(props.page.geometry)
  const room = page.w * props.zoom - x
  const tall = height.value || ROW_PX
  const above = y - GAP_PX - tall
  const below = bottom + GAP_PX
  // Short by no more than the gap, it touches the box, which beats covering
  // the lines underneath.
  const fits = above >= -2 * GAP_PX || below + tall > page.h * props.zoom
  const top = fits ? Math.max(0, above) : below
  return {
    left: `${x}px`,
    top: `${top}px`,
    maxWidth: `${Math.max(page.w * props.zoom, MIN_WIDTH_PX)}px`,
    transform: `translateX(max(${-x}px, min(0px, calc(${room}px - 100%))))`,
  }
}

const style = computed(() => {
  const o = selected.value
  if (!o) return {}
  const b = objectViewRect(o, props.page.geometry, props.zoom)
  return floatAt(b.x, b.y, b.y + b.h)
})

/** Objects sharing this page, which is what front/back are relative to. */
const siblings = computed(() =>
  Object.values(edits.doc.objects).filter((o) => o.pageId === props.page.id),
)

/**
 * The kinds whose `rect` is the thing they COVER rather than where their
 * own content is drawn. A copy of one is displaced by its offset, never by
 * its rect -- moving the rect would move the cover off the thing it is
 * there to hide.
 */
const COVERING_KINDS = ['imagePatch', 'regionPatch']

function duplicate(): void {
  const o = selected.value
  if (!o) return
  let nudge: Record<string, unknown>
  if (COVERING_KINDS.includes(o.kind)) {
    const from = (o as { offset?: { dx: number; dy: number } }).offset ?? { dx: 0, dy: 0 }
    // Page space is top-down, so BOTH are positive to land down and to the
    // right -- unlike the rect below, which is bottom-up PDF space and
    // subtracts to go down.
    nudge = {
      offset: { dx: from.dx + DUPLICATE_OFFSET_PT, dy: from.dy + DUPLICATE_OFFSET_PT },
    }
  } else {
    nudge = {
      rect: { ...o.rect, x: o.rect.x + DUPLICATE_OFFSET_PT, y: o.rect.y - DUPLICATE_OFFSET_PT },
    }
  }
  const copy = { ...o, id: nanoid(10), ...nudge, z: edits.nextZ() } as typeof o
  edits.applyOp({ type: 'addObject', object: copy }, 'Duplicate')
  edits.select([copy.id])
}

function remove(): void {
  const o = selected.value
  if (!o) return
  // Not always `deleteObject`: a patch carrying a copy loses the copy and
  // keeps the cover, or the logo the user just asked to delete comes
  // straight back. See `deleteOpFor`.
  const op = deleteOpFor(o)
  edits.applyOp(op, 'Delete')
  // The object survives a peeled copy, so it stays selected -- pressing
  // Delete again removes the edit itself.
  if (op.type === 'deleteObject') edits.clearSelection()
}

function bringToFront(): void {
  const o = selected.value
  if (!o) return
  const top = Math.max(...siblings.value.map((s) => s.z))
  edits.applyOp({ type: 'reorder', id: o.id, z: top + 1 }, 'Bring to front')
}

function sendToBack(): void {
  const o = selected.value
  if (!o) return
  const bottom = Math.min(...siblings.value.map((s) => s.z))
  // reorder() also advances nextZ when z is high, which a negative z never
  // triggers -- back is genuinely below everything, not a wrapped-around top.
  edits.applyOp({ type: 'reorder', id: o.id, z: bottom - 1 }, 'Send to back')
}

/**
 * Markup actions appear when TEXT is selected rather than an object, which
 * is a different toolbar with a different anchor: it follows the selected
 * text, not an object's box.
 */
const textSelected = computed(
  () => selection.pageId === props.page.id && selection.hasSelection,
)

/**
 * Copy the selected text. The selection is drawn by the app, so the browser
 * has nothing selected and would copy nothing.
 *
 * Left alone when the browser does have a selection of its own, or the
 * cursor is in a text box: the user means that one.
 */
useEventListener(document, 'copy', (e: ClipboardEvent) => {
  if (!textSelected.value || !e.clipboardData) return
  const el = document.activeElement
  if (el?.closest('input, textarea, [contenteditable]:not([contenteditable="false"])')) return
  if (window.getSelection()?.toString()) return
  e.clipboardData.setData('text/plain', selection.text)
  e.preventDefault()
})

async function copyText(): Promise<void> {
  try {
    await navigator.clipboard.writeText(selection.text)
    selection.clear()
  } catch {
    doc.error = 'The text could not be copied. Your browser may be blocking the clipboard.'
  }
}

const MARKUP_COLOURS = {
  highlight: [1, 0.9, 0.2] as [number, number, number],
  underline: [0, 0.35, 0.9] as [number, number, number],
  strikeout: [0.85, 0.1, 0.1] as [number, number, number],
}

/** Where the text-markup toolbar floats: just above the first selected quad, or below the last. */
const textStyle = computed(() => {
  const q = selection.selectedQuads[0]
  if (!q) return {}
  // Quads are in page space (points, top-down), and the overlay's box is the
  // page at `zoom` scale, so view pixels are points * zoom directly.
  const left = Math.min(q[0], q[4]) * props.zoom
  const top = Math.min(q[1], q[3]) * props.zoom
  const bottom = Math.max(...selection.selectedQuads.flatMap((s) => [s[1], s[3], s[5], s[7]])) * props.zoom
  return floatAt(left, top, bottom)
})

/**
 * The box a run of quads covers, in raw bottom-up PDF space.
 *
 * The quads arrive in MuPDF page space (top-down) and every object's `rect`
 * is bottom-up, so this flip is the one conversion the three selection
 * actions all need -- see MarkupObject for why the two spaces coexist.
 */
function boxOf(quads: number[][]): { x: number; y: number; w: number; h: number } {
  const [, y0, , y1] = props.page.geometry.cropBox
  const pageH = y1 - y0
  let minX = Infinity, minTop = Infinity, maxX = -Infinity, maxBottom = -Infinity
  for (const q of quads) {
    for (let i = 0; i < 8; i += 2) {
      minX = Math.min(minX, q[i]!); maxX = Math.max(maxX, q[i]!)
      minTop = Math.min(minTop, q[i + 1]!); maxBottom = Math.max(maxBottom, q[i + 1]!)
    }
  }
  return { x: minX, y: pageH - maxBottom, w: maxX - minX, h: maxBottom - minTop }
}

function markup(kind: 'highlight' | 'underline' | 'strikeout'): void {
  const quads = selection.selectedQuads
  if (quads.length === 0) return

  // The object's `rect` is raw bottom-up PDF space like every other object,
  // while its `quads` stay in MuPDF page space -- see the MarkupObject type
  // and write/objects/markup.ts. The rect is selection geometry only; the
  // exported annotation derives its own box from the quads.
  const object: MarkupObject = {
    id: nanoid(10),
    pageId: props.page.id,
    kind,
    quads: quads.map((q) => [...q]),
    color: MARKUP_COLOURS[kind],
    rect: boxOf(quads),
    rotation: 0,
    z: edits.nextZ(),
    locked: false,
    opacity: 1,
  }
  edits.applyOp({ type: 'addObject', object: object as EditObject }, `Add ${kind}`)
  selection.clear()
  edits.select([object.id])
}

/**
 * The selection, on a scan widened to whole words. Where one letter ends and
 * the next begins is a guess there, and a cut through a word can leave a
 * readable sliver of the letter beside it in the picture.
 */
function quadsToRedact(): Quad[] {
  if (selection.selectedQuads.length === 0) return []
  return touchedLines.value.map(({ line, start, end }) => {
    let from = start, to = end
    if (line.hidden) {
      while (from > 0 && /\S/.test(line.chars[from]!.char) && /\S/.test(line.chars[from - 1]!.char)) from--
      while (to < line.chars.length && /\S/.test(line.chars[to - 1]!.char) && /\S/.test(line.chars[to]!.char)) to++
    }
    return mergeQuads(line.chars.slice(from, to).map((c) => c.quad))
  })
}

/**
 * Remove the selected text from the document.
 *
 * Shares the markup path's geometry exactly -- same quads, same rect
 * derivation -- because it is the same gesture over the same selection. What
 * differs is everything after export: markup annotates, this destroys.
 *
 * No confirmation dialog. The action is undoable in the editor like any
 * other op, and the destruction happens at export; a modal here would train
 * people to dismiss modals rather than tell them anything true. What DOES
 * belong in front of them is the distinction from whiteout, which the tool
 * label and the whiteout notice both carry.
 */
function redact(): void {
  const quads = quadsToRedact()
  if (quads.length === 0) return

  const object: RedactionObject = {
    id: nanoid(10),
    pageId: props.page.id,
    kind: 'redaction',
    quads: quads.map((q) => [...q]),
    // A mark by default: a redaction nobody can see is one nobody can
    // check, including the person who made it.
    blackBox: true,
    rect: boxOf(quads),
    rotation: 0,
    z: edits.nextZ(),
    locked: false,
    opacity: 1,
  }
  edits.applyOp({ type: 'addObject', object: object as EditObject }, 'Redact')
  selection.clear()
  edits.select([object.id])
}

/**
 * Turn the selected text into a link hotspot.
 *
 * ONE OBJECT PER LINE, unlike the markup actions above. A markup annotation
 * carries /QuadPoints and can describe a ragged multi-line run exactly; a
 * link cannot -- fz_link is a single rect (see write/objects/link.ts). A
 * selection ending mid-line would therefore become a box covering the rest
 * of that line too, making text nobody selected clickable. Per line, the
 * hotspot hugs what was selected.
 *
 * The URL is TYPED, never derived from the page, and it is asked for and
 * validated BEFORE any object exists -- so a rejected or cancelled link
 * leaves nothing behind to clean up. Same order the draw tool uses, and
 * what keeps a `javascript:` URL unrepresentable rather than merely refused
 * at export.
 */
function addLink(): void {
  const quads = selection.selectedQuads
  if (quads.length === 0) return

  // ALWAYS an empty box. Offering the selected text as the URL reads like a
  // kindness -- most documents that print an address mean it -- but a guess
  // that is usually right is the wrong trade here: a wrong one is a working
  // link to somewhere nobody chose, and it looks exactly like a right one
  // until someone clicks it. The URL is the user's to state.
  const answer = askForUri('')
  if (answer === null) return

  let uri: string
  try {
    uri = normalizeUri(answer)
  } catch (e) {
    doc.error = e instanceof Error ? e.message : 'That link is not valid.'
    return
  }

  const ids: string[] = []
  edits.withTransaction('Add link', () => {
    for (const quad of quads) {
      const object: LinkObject = {
        id: nanoid(10),
        pageId: props.page.id,
        kind: 'link',
        uri,
        rect: boxOf([quad]),
        rotation: 0,
        z: edits.nextZ(),
        locked: false,
        opacity: 1,
      }
      ids.push(object.id)
      edits.applyOp({ type: 'addObject', object: object as EditObject }, 'Add link')
    }
  })
  selection.clear()
  // Straight to the object selection, which puts the Inspector's URL field
  // in front of the user -- where a mistyped URL gets fixed.
  edits.select(ids)
}

/**
 * The lines the selection touches, with their indices -- and, on each, the
 * characters selected, as [start, end) offsets into the line's text.
 *
 * Bold and Italic apply to THOSE characters: selecting "November 2026."
 * and pressing Bold bolds those words, not the sentence they sit in. A
 * patch still covers and redraws its whole line, but it now carries styled
 * pieces (`TextPatchObject.spans`), so the rest of the line is redrawn as
 * it was.
 */
const touchedLines = computed<Array<{ index: number; line: LineRun; start: number; end: number }>>(() => {
  const r = selection.range
  const idx = selection.index
  if (!r || !idx || !textSelected.value) return []
  const out: Array<{ index: number; line: LineRun; start: number; end: number }> = []
  for (let i = r.from.line; i <= r.to.line; i++) {
    const line = idx.lines[i]
    if (!line || line.chars.length === 0) continue
    const start = i === r.from.line ? r.from.char : 0
    // The range's `to` is the last selected character, inclusive.
    const end = i === r.to.line ? r.to.char + 1 : line.chars.length
    out.push({
      index: i, line: asSeen(line, vp.bitmapFor(props.page.id)), start, end: Math.min(end, line.chars.length),
    })
  }
  return out
})

/**
 * A line as styled runs -- its patch's, or the document's own -- and the
 * part of it the selection covers.
 *
 * `start`/`end` index the document's characters. A patch whose text was
 * RETYPED no longer has those characters at those offsets, so for it the
 * range is the whole line: restyling "characters 6 to 11" of a sentence
 * the user rewrote would land on whatever words are there now.
 */
function selectedRuns(index: number, line: LineRun, start: number, end: number) {
  const patch = patchOnLine(Object.values(edits.doc.objects), props.page.id, index)
  const family = patch?.fontFamily ?? familyForLine(line.font, line.text)
  const runs = patchRuns(patch ?? buildLinePatch({
    pageId: props.page.id, lineIndex: index, line, fontFamily: family,
    style: documentStyle(line, family), background: undefined, z: 0,
  }))
  const length = [...textOf(runs)].length
  const ranged = !patch || patch.text === line.text
  return {
    patch, family, runs,
    start: ranged ? start : 0,
    end: ranged ? end : length,
    whole: !ranged || (start === 0 && end >= length),
  }
}

/**
 * Whether every touched line already carries the style, which is both the
 * button's pressed state and what decides the direction of the toggle.
 *
 * EVERY, not some: selecting a bold heading together with the regular
 * paragraph under it and pressing Bold should make the whole selection
 * bold, not un-bold the half that already was.
 */
function allHave(axis: 'bold' | 'italic'): boolean {
  const lines = touchedLines.value
  return lines.length > 0 && lines.every(({ index, line, start, end }) => {
    // Every SELECTED piece, not the line's first: "This letter is to
    // confirm that **Arafat**..." is not bold because its name is, and
    // selecting the name in it is. Pieces that are only spaces are left out
    // -- nobody can see whether a space is bold, and a document often sets
    // them in the neighbour's face.
    const sel = selectedRuns(index, line, start, end)
    const pieces = runsIn(sel.runs, sel.start, sel.end)
    const visible = pieces.filter((p) => p.text.trim() !== '')
    return (visible.length > 0 ? visible : pieces).every((p) =>
      axis === 'bold' ? isBoldWeight(p.weight) : p.italic)
  })
}

/**
 * What one press of the button stores. Bold is a SWITCH between the two
 * weights the word means, 700 and 400; the other six are in the
 * inspector's select, where a list belongs.
 */
function change(axis: 'bold' | 'italic', next: boolean): { weight: number } | { italic: boolean } {
  return axis === 'bold' ? { weight: next ? 700 : 400 } : { italic: next }
}

const allBold = computed(() => allHave('bold'))
const allItalic = computed(() => allHave('italic'))

/**
 * Set or clear one style axis across every line the selection touches.
 *
 * ONE undo step for the whole gesture: pressing Bold over a paragraph is
 * one thing the user did, and making it eight is making Ctrl+Z lie.
 *
 * A patch that ends up drawing exactly what the document already draws is
 * DELETED rather than kept. Toggling Bold on and off again would otherwise
 * leave a cover painted over the line and redrawn identically -- invisible
 * on white, a visible scar anywhere the background is not flat, and a row
 * in the layers list for an edit that is not one.
 */
function toggleStyle(axis: 'bold' | 'italic'): void {
  const lines = touchedLines.value
  if (lines.length === 0) return
  const next = !allHave(axis)
  const label = `${next ? '' : 'Remove '}${axis === 'bold' ? 'Bold' : 'Italic'}`

  edits.withTransaction(label, () => {
    for (const { index, line, start, end } of lines) {
      const sel = selectedRuns(index, line, start, end)
      if (!sel.whole) {
        restyleSelection(index, line, sel, axis, next, label)
        continue
      }
      const existing = sel.patch

      if (existing) {
        // A whole-line change: the pieces' own overrides for this axis go.
        const patch = {
          ...change(axis, next),
          ...(existing.spans
            ? { spans: stripAxes(existing.spans, [axis === 'bold' ? 'weight' : 'italic']) }
            : {}),
        }
        const updated = { ...existing, ...patch }
        if (isPristine(updated, line)) {
          edits.applyOp({ type: 'deleteObject', id: existing.id }, label)
        } else {
          edits.applyOp({ type: 'updateObject', id: existing.id, patch }, label)
        }
        continue
      }

      const bitmap = vp.bitmapFor(props.page.id)
      const object = buildLinePatch({
        pageId: props.page.id,
        lineIndex: index,
        line,
        fontFamily: familyForLine(line.font, line.text),
        style: { ...documentStyle(line), ...change(axis, next) },
        background: sampleBackground(bitmap, lineBox(line), bitmap ? bitmap.scale : 1),
        z: edits.nextZ(),
      })
      // A line already set the way the button asks for needs no patch at
      // all -- the document is drawing it correctly.
      if (isPristine(object, line)) continue
      edits.applyOp({ type: 'addObject', object: object as EditObject }, label)
    }
  })
}

/**
 * Bold or Italic over PART of a line: the selected characters change and
 * the rest of the line is redrawn exactly as it was.
 */
function restyleSelection(
  index: number,
  line: LineRun,
  sel: ReturnType<typeof selectedRuns>,
  axis: 'bold' | 'italic',
  next: boolean,
  label: string,
): void {
  const runs = restyleRange(sel.runs, sel.start, sel.end, (r) => {
    if (axis === 'italic') return { italic: next && hasItalic(sel.family) }
    const target = next ? 700 : 400
    return { weight: fitStyle(sel.family, { weight: target, italic: r.italic }).weight ?? target }
  })
  const base = documentStyle(line, sel.family)
  const fields = toPatchFields(runs, base)
  const existing = sel.patch
  if (existing) {
    const patch = {
      weight: fields.weight, italic: fields.italic, color: fields.color, spans: fields.spans,
    }
    const updated = { ...existing, ...patch }
    if (isPristine(updated, line)) {
      edits.applyOp({ type: 'deleteObject', id: existing.id }, label)
    } else {
      edits.applyOp({ type: 'updateObject', id: existing.id, patch }, label)
    }
    return
  }
  const bitmap = vp.bitmapFor(props.page.id)
  const object = buildLinePatch({
    pageId: props.page.id,
    lineIndex: index,
    line,
    fontFamily: sel.family,
    style: { ...base, weight: fields.weight, italic: fields.italic, color: fields.color },
    background: sampleBackground(bitmap, lineBox(line), bitmap ? bitmap.scale : 1),
    z: edits.nextZ(),
    spans: fields.spans ?? [],
  })
  if (isPristine(object, line)) return
  edits.applyOp({ type: 'addObject', object: object as EditObject }, label)
}

/**
 * Arm a move on a line the document itself drew.
 *
 * The drag lives in `SelectionChrome` and needs an OBJECT. An unedited line
 * is not one -- it is glyphs in the page bitmap, addressable but not
 * draggable -- so this makes the line into a patch and hands it over. The
 * patch it creates is a pure carrier: same words, same style, no offset
 * yet. Only the drag that follows changes anything visible.
 *
 * ONE LINE ONLY, which is why the button hides over a multi-line selection:
 * a patch covers exactly one line and the chrome drags exactly one object,
 * so a group move is something neither the format nor the gesture can
 * express, and offering it would be a promise this cannot keep.
 *
 * Reuses the line's existing patch when it has one. Two patches on a line
 * each cover the other and the second silently discards the first -- see
 * `patchOnLine`.
 */
/** Bold, Italic and Move all draw the line again, which some scans do not allow. */
const redrawable = computed(() => !touchedLines.value.some(({ line }) => cannotRedraw(line)))
const movableLine = computed(() => (redrawable.value && touchedLines.value.length === 1 ? touchedLines.value[0] : undefined))

function moveLine(): void {
  const target = movableLine.value
  if (!target) return
  const { index, line } = target

  edits.withTransaction('Move line', () => {
    const existing = patchOnLine(Object.values(edits.doc.objects), props.page.id, index)
    if (existing) {
      edits.select([existing.id])
    } else {
      const bitmap = vp.bitmapFor(props.page.id)
      const object = buildLinePatch({
        pageId: props.page.id,
        lineIndex: index,
        line,
        fontFamily: familyForLine(line.font, line.text),
        style: documentStyle(line),
        background: sampleBackground(bitmap, lineBox(line), bitmap ? bitmap.scale : 1),
        z: edits.nextZ(),
        // A moved patch is drawn outside the box it was fitted to, so
        // fitting to that box would cut text to a constraint that has
        // stopped applying. The writer enforces this too; matching here
        // keeps the stored object honest about what it will do.
        fit: 'overflow',
      })
      edits.applyOp({ type: 'addObject', object: object as EditObject }, 'Move line')
      edits.select([object.id])
    }
    // The two selections are mutually exclusive: the markup toolbar anchors
    // to selected text and the chrome to a selected object. Leaving the
    // text selected would show both toolbars and drag neither.
    selection.clear()
  })
}

function toggleLock(): void {
  const o = selected.value
  if (!o) return
  edits.applyOp(
    { type: 'updateObject', id: o.id, patch: { locked: !o.locked } },
    o.locked ? 'Unlock' : 'Lock',
  )
}
</script>

<template>
  <!--
    Deliberately NOT disabled on a locked object: lock guards dragging and
    resizing, not the controls that unlock, delete, or reorder it. A toolbar
    that locks itself out is a trap with no exit.
  -->
  <!--
    The text-markup toolbar, shown while TEXT is selected. Separate from the
    object toolbar below because it anchors to the selected text rather than
    to an object's box, and the two selections are mutually exclusive.
  -->
  <div
    v-if="textSelected"
    ref="bar"
    data-markup-toolbar
    class="pointer-events-auto absolute z-30 flex w-max flex-wrap items-center gap-0.5 rounded-control
           border border-border bg-surface-raised px-1 py-0.5 shadow-high"
    :style="textStyle"
    @pointerdown.stop
  >
    <IconButton size="sm" label="Copy text" data-copy-text @click="copyText()">
      <ClipboardCopy :size="16" :stroke-width="1.5" />
    </IconButton>
    <span class="mx-0.5 h-4 w-px bg-border" aria-hidden="true" />
    <!--
      Bold and Italic act on the SELECTED characters -- see touchedLines.
    -->
    <IconButton
      v-if="redrawable"
      size="sm"
      label="Bold"
      data-style-bold
      :active="allBold"
      @click="toggleStyle('bold')"
    >
      <Bold :size="16" :stroke-width="1.5" />
    </IconButton>
    <IconButton
      v-if="redrawable"
      size="sm"
      label="Italic"
      data-style-italic
      :active="allItalic"
      @click="toggleStyle('italic')"
    >
      <Italic :size="16" :stroke-width="1.5" />
    </IconButton>
    <span v-if="redrawable" class="mx-0.5 h-4 w-px bg-border" aria-hidden="true" />
    <IconButton size="sm" label="Highlight" @click="markup('highlight')">
      <Highlighter :size="16" :stroke-width="1.5" />
    </IconButton>
    <IconButton size="sm" label="Underline" @click="markup('underline')">
      <Underline :size="16" :stroke-width="1.5" />
    </IconButton>
    <IconButton size="sm" label="Strikeout" @click="markup('strikeout')">
      <Strikethrough :size="16" :stroke-width="1.5" />
    </IconButton>
    <IconButton size="sm" label="Link" data-link @click="addLink()">
      <Link2 :size="16" :stroke-width="1.5" />
    </IconButton>
    <!--
      Hidden rather than disabled over a multi-line selection. A disabled
      control says "not now"; this one is never available for a paragraph,
      because a patch is one line and the chrome drags one object.
    -->
    <IconButton
      v-if="movableLine"
      size="sm"
      label="Move line"
      data-move-line
      @click="moveLine()"
    >
      <Move :size="16" :stroke-width="1.5" />
    </IconButton>
    <!--
      Separated and coloured, because it is the one control here that
      destroys rather than annotates. Sitting flush with the markup buttons
      would make it look like a fourth way of colouring text.
    -->
    <span class="mx-0.5 h-4 w-px bg-border" aria-hidden="true" />
    <IconButton size="sm" label="Redact" data-redact class="text-danger" @click="redact()">
      <SquareSlash :size="16" :stroke-width="1.5" />
    </IconButton>
  </div>

  <div
    v-if="selected"
    ref="bar"
    data-selection-toolbar
    class="pointer-events-auto absolute z-30 flex w-max flex-wrap items-center gap-0.5 rounded-control
           border border-border bg-surface-raised px-1 py-0.5 shadow-high"
    :style="style"
    @pointerdown.stop
  >
    <IconButton size="sm" label="Duplicate" @click="duplicate">
      <Copy :size="16" :stroke-width="1.5" />
    </IconButton>
    <IconButton size="sm" label="Bring to front" @click="bringToFront">
      <BringToFront :size="16" :stroke-width="1.5" />
    </IconButton>
    <IconButton size="sm" label="Send to back" @click="sendToBack">
      <SendToBack :size="16" :stroke-width="1.5" />
    </IconButton>
    <IconButton
      size="sm"
      :label="selected.locked ? 'Unlock' : 'Lock'"
      :active="selected.locked"
      @click="toggleLock"
    >
      <LockOpen v-if="selected.locked" :size="16" :stroke-width="1.5" />
      <Lock v-else :size="16" :stroke-width="1.5" />
    </IconButton>
    <IconButton size="sm" label="Delete" @click="remove">
      <Trash2 :size="16" :stroke-width="1.5" />
    </IconButton>
  </div>
</template>
