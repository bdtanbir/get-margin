<script setup lang="ts">
import { computed, ref, watch, onBeforeUnmount } from 'vue'
import { svgViewBox, svgRootTransform } from '@margin/transform'
import type { PageState } from '@/stores/document'
import { ocrKey } from '@margin/pdf-core'
import type { EditObject, TextPatchObject as TextPatch } from '@margin/pdf-core'
import { isMoved, patchLineIndexes } from '@/features/patch/linePatch'
import { useEditsStore } from '@/stores/edits'
import { useToolsStore } from '@/stores/tools'
import ObjectLayer from './ObjectLayer.vue'
import SelectionChrome from './SelectionChrome.vue'
import TextEditor from './TextEditor.vue'
import InkCanvas from './InkCanvas.vue'
import CropOverlay from '@/features/pages/CropOverlay.vue'
import TextSelectionLayer from './TextSelectionLayer.vue'
import AlignmentGuides from './AlignmentGuides.vue'
import MarkupObject from './objects/MarkupObject.vue'
import RedactionObject from './objects/RedactionObject.vue'
import TextPatchObject from './objects/TextPatchObject.vue'
import PatchedAreaObject from './objects/PatchedAreaObject.vue'
import { isMarkupKind } from './objects/registry'
import { useTextSelection } from './useTextSelection'
import { useSelectionStore } from '@/stores/selection'
import { useViewportStore } from '@/stores/viewport'
import { useDocumentStore } from '@/stores/document'
import { getPdfClient } from '@/workers/pdfClient'
import SelectionToolbar from '@/features/tools/SelectionToolbar.vue'
import { useDrawTool, isDrawable, draftDefaults } from './useDrawTool'
import FieldLayer from '@/features/forms/FieldLayer.vue'
import FindHighlights from '@/features/find/FindHighlights.vue'
import PatchEditor from '@/features/patch/PatchEditor.vue'
import { imageAtPoint, lineAtPoint } from '@/features/patch/editTargets'
import ImageEditor from '@/features/patch/ImageEditor.vue'
import LiftTool from '@/features/patch/LiftTool.vue'

const props = defineProps<{ page: PageState; zoom: number }>()
const edits = useEditsStore()

/**
 * Spec 1.3, Layer 2. The viewBox is the page's DISPLAYED extent in points
 * and the root <g> carries all three of MuPDF's baked-in page-space
 * transforms (CropBox origin to (0,0), y-flip, /Rotate). Both strings come
 * from @margin/transform, which is property-tested against MuPDF's own
 * getTransform() matrices -- this component must never compute either
 * itself. Consequence: objects below render at raw stored PDF coordinates
 * with no per-object maths, and zoom never touches this markup.
 */
const viewBox = computed(() => svgViewBox(props.page.geometry))
const rootTransform = computed(() => svgRootTransform(props.page.geometry))

// Kinds whose geometry is MuPDF PAGE space rather than raw PDF space, so
// they render OUTSIDE the y-flipped root <g>. Redaction joins the markup
// three because its quads come from the same buildQuadIndex, and textPatch
// joins them because its rect is derived from that index's character quads
// (see PatchEditor's `box`). The list lives beside the renderer table so
// the two can be checked against the format's own list of kinds.
const isMarkup = isMarkupKind

/**
 * The lines of this page's own text that are being replaced. The export
 * takes all of them off the page, so each patch's preview is drawn from a
 * page without any of them -- otherwise two neighbouring patches would each
 * show the other's old text in their margins.
 */
const patchedLines = computed(() =>
  Object.values(edits.doc.objects)
    .filter((o): o is TextPatch => o.pageId === props.page.id && o.kind === 'textPatch')
    .flatMap((o) => patchLineIndexes(o))
    .sort((a, b) => a - b),
)

/** Where text patches put their picture of the page without its edited lines. */
const underlay = ref<SVGGElement | null>(null)

const onPage = computed(() =>
  Object.values(edits.doc.objects)
    .filter((o) => o.pageId === props.page.id)
    .sort((a, b) => a.z - b.z),
)

/**
 * Everything on the page, in z order, cut into runs of ONE coordinate
 * space.
 *
 * Markup, redaction and text patches carry MuPDF PAGE space (top-down),
 * unlike every other object's raw bottom-up rect, so they must render
 * OUTSIDE the y-flipped root <g> -- inside it they land at the mirror
 * image of what they mark, which is the bug the export path's
 * markup.test.ts pins from the other side.
 *
 * That used to be expressed as two lists rendered one after the other, and
 * the cost was hidden in the word "after": PAINTING ORDER WAS DECIDED BY
 * COORDINATE SPACE, and `z` only sorted within each pile. Every patch sat
 * above every drawn object no matter what either one's z said, and Bring
 * to front could not help because nothing consulted z across the two.
 *
 * Invisible while a patch could only sit on the line it replaced -- there
 * was never anything else there. The moment a patch could be MOVED it
 * became: drag a line somewhere, put a text box in the same spot, and the
 * text box is behind it.
 *
 * So the list is walked ONCE in z order and cut wherever the space
 * changes. A page whose objects are all one space is still a single group,
 * which is the ordinary case; interleaving costs one <g> per run and buys
 * a painting order that matches the z the rest of the app talks about.
 *
 * A text object under the caret is left out entirely: TextEditor draws it
 * as a real contenteditable in the DOM, and leaving the SVG copy up as
 * well drew the same string twice a couple of pixels apart -- which reads
 * exactly like a drop shadow and vanished the moment the editor closed.
 */
type Band = { space: 'pdf' | 'page'; objects: EditObject[] }

const bands = computed<Band[]>(() => {
  const out: Band[] = []
  for (const o of onPage.value) {
    if (o.id === tools.editingId) continue
    const space = isMarkup(o.kind) ? 'page' : 'pdf'
    const last = out[out.length - 1]
    if (last && last.space === space) last.objects.push(o)
    else out.push({ space, objects: [o] })
  }
  return out
})

const tools = useToolsStore()
const docStore = useDocumentStore()
const draw = useDrawTool(() => props.page, () => props.zoom)

const selection = useSelectionStore()
const vp = useViewportStore()

/** This page's position in display order, for the anchor comparison above. */
const pageIndex = computed(() => docStore.pageOrder.indexOf(props.page.id))
const svgEl = ref<SVGSVGElement | null>(null)

/**
 * Text selection is available under the select tool and under the three
 * markup tools, which is exactly when the user is pointing at TEXT rather
 * than drawing over it.
 */
// The patch tool needs the quad index too -- it edits the lines that
// index describes -- so it counts as a text-selecting mode for the
// purpose of fetching one, even though it does not select.
const SELECTING_TOOLS = ['select', 'highlight', 'underline', 'strikeout', 'redact', 'patch'] as const
const selecting = computed(() =>
  (SELECTING_TOOLS as readonly string[]).includes(tools.active),
)

/**
 * The quad index is fetched lazily, once per page, and only when the user
 * is actually in a text-selecting mode -- extracting every glyph on a page
 * the user is merely scrolling past would be pure waste.
 */
const quadIndex = ref<Awaited<ReturnType<ReturnType<typeof getPdfClient>['quadIndex']>> | undefined>(undefined)
let requested = false
let fetchToken = 0

async function ensureIndex(): Promise<void> {
  if (requested || !selecting.value) return
  requested = true
  const mine = ++fetchToken
  try {
    // BOTH halves of the identity: which file, and which page of it.
    // Passing only `sourceIndex` meant page two of a merge asked for "page
    // 0" and was handed page one of the first file.
    const index = await getPdfClient().quadIndex(props.page.sourceId, props.page.sourceIndex)
    if (mine === fetchToken) quadIndex.value = index
  } catch {
    // Text extraction failing is not a reason to break the overlay: the
    // page still renders and every drawing tool still works.
    requested = false
  }
}

watch(selecting, (on) => { if (on) void ensureIndex() }, { immediate: true })

/** Text recognised on this page, or taken off it by undo: the index is out of date. */
watch(
  () => edits.doc.ocr?.[ocrKey(props.page.sourceId, props.page.sourceIndex)],
  () => {
    fetchToken++
    requested = false
    quadIndex.value = undefined
    void ensureIndex()
  },
)

/**
 * The image index, fetched on the same terms as the quad index and for the
 * same reason: walking every image on a page the user is scrolling past is
 * waste, so it is asked for only while the tool that needs it is active.
 *
 * A SEPARATE fetch rather than a field on the quad index. The two are
 * built by different walks -- structured text for glyphs, a device for
 * images -- and folding them together would make every text selection pay
 * for a device run over the page.
 */
const imageIndex = ref<Awaited<ReturnType<ReturnType<typeof getPdfClient>['imageIndex']>> | undefined>(undefined)

const editingImages = computed(() => tools.active === 'editImage')

/**
 * The fetch itself, rather than a "have we asked yet" flag.
 *
 * The flag was enough while the only caller was the watch below, which
 * wants the index to arrive eventually and does not care when. The
 * double-click AWAITS this and then hit-tests what came back, and a flag
 * would have handed it an immediate return with the index still empty --
 * so double-clicking an image while the first fetch was in flight would
 * have found nothing there.
 */
let imagesFetch: Promise<void> | undefined

function ensureImages(): Promise<void> {
  if (!imagesFetch) {
    imagesFetch = (async () => {
      try {
        // BOTH halves of the identity, for the reason quadIndex documents: in
        // a merged document two files' first pages are both sourceIndex 0.
        imageIndex.value =
          await getPdfClient().imageIndex(props.page.sourceId, props.page.sourceIndex)
      } catch {
        // A page whose images cannot be walked still renders and still takes
        // every other edit. Forgotten rather than remembered as failed, so a
        // later double-click may try again.
        imagesFetch = undefined
      }
    })()
  }
  return imagesFetch
}

watch(editingImages, (on) => { if (on) void ensureImages() }, { immediate: true })

/**
 * A client point in the page's own coordinates.
 *
 * getScreenCTM().inverse() -- the browser owns this conversion (spec 1.4).
 * The <svg>'s own user space IS page space, because the viewBox is the
 * page's displayed extent in points; the y-flip lives on the inner <g>,
 * which these quads deliberately sit outside of.
 *
 * Shared by the two things that turn a pointer into a place in the
 * document: dragging a text selection, and the double-click below. A second
 * copy of this would be a second answer to where the pointer is.
 */
function toPageSpace(clientX: number, clientY: number): { x: number; y: number } | undefined {
  const svg = svgEl.value
  const ctm = svg?.getScreenCTM?.()
  if (!svg || !ctm) return undefined
  const point = svg.createSVGPoint()
  point.x = clientX
  point.y = clientY
  const local = point.matrixTransform(ctm.inverse())
  return { x: local.x, y: local.y }
}

const text = useTextSelection(() => props.page.id, () => quadIndex.value, { toPageSpace })

/**
 * Double-click the document's own content to edit it.
 *
 * The shortcut past the rail. Editing what a PDF already says is the thing
 * people come to a PDF editor for, and it was reachable only by finding
 * "Edit text" among twenty tools and then clicking the line -- while every
 * editor anybody has used puts a caret in a word when you double-click it.
 *
 * TEXT WINS over an image where the two overlap, because the text hit test
 * is the tighter of the two: a line's box is the glyphs' own extent, while
 * an image's is a rectangle that may have anything drawn on top of it.
 *
 * Under the SELECT TOOL ONLY, though the surface this hangs off is mounted
 * for the markup tools as well. There a double-click plausibly means
 * "highlight this word", and yanking the user out of the tool they are
 * holding on a gesture they may not have meant is worse than making them
 * press the arrow first.
 */
async function onDoubleClick(e: MouseEvent): Promise<void> {
  if (tools.active !== 'select') return
  const at = toPageSpace(e.clientX, e.clientY)
  if (!at) return

  const objects = Object.values(edits.doc.objects)
  const lines = quadIndex.value
  const line = lines ? lineAtPoint(lines, objects, props.page.id, at.x, at.y) : undefined
  if (line !== undefined) {
    // The caret the first click of the double-click left behind. Entering
    // the editor with a stray selection still drawn under it reads as two
    // things being edited at once.
    selection.clear()
    tools.requestPatch(props.page.id, line)
    return
  }

  // Only now, and only once per page: walking a page's images costs a
  // device run, and paying it for every page the user scrolls past to
  // answer a question nobody asked would be pure waste.
  await ensureImages()
  const index = imageIndex.value
  const image = index ? imageAtPoint(index, objects, props.page.id, at.x, at.y) : undefined
  if (image !== undefined) {
    selection.clear()
    tools.requestImage(props.page.id, image)
  }
}

/**
 * An edited line that still reads as TEXT: its own words, where the
 * document put them -- a line that was only restyled, such as one with a
 * bolded phrase.
 *
 * Reported: after bolding "Please feel free" under the select tool, the
 * line could not be selected again. Its patch is drawn above the text
 * surface and took the press as "select this object", so dragging over it
 * selected nothing and a double-click never reached the surface. Over such
 * a line the press now starts a text selection, as it did before the edit;
 * the extraction's character boxes are still where those words are.
 *
 * NOT for a patch that was retyped or moved: its characters are no longer
 * at the document's character positions, so a text selection there would
 * highlight one thing and style another. Those stay objects, selected by a
 * click as before. Every patch is also reachable from the Layers panel.
 */
function readsAsText(o: EditObject): o is TextPatch {
  if (o.kind !== 'textPatch' || !selecting.value) return false
  const p = o as TextPatch
  return !p.paragraph && p.text === p.originalText && !isMoved(p)
}

function onPatchPointerDown(o: EditObject, e: PointerEvent): void {
  if (readsAsText(o)) {
    // A text selection and an object selection are mutually exclusive.
    edits.select([])
    text.onPointerDown(e)
    return
  }
  edits.select([o.id])
}

/** A double-click on an edited line opens it for editing, as on any other line. */
function onPatchDoubleClick(o: EditObject): void {
  if (o.kind !== 'textPatch' || tools.active !== 'select') return
  selection.clear()
  tools.requestPatch(props.page.id, (o as TextPatch).lineIndex)
}

onBeforeUnmount(() => {
  if (selection.pageId === props.page.id) selection.clear()
})

/**
 * The capture surface exists only while a drawing tool is active. A
 * permanently-mounted pointer-events-auto layer over the page would swallow
 * every click meant for an object beneath it, which is exactly the bug the
 * pointer-events-none default on the <svg> avoids.
 */
const drawing = computed(() => isDrawable(tools.active))

/**
 * The in-flight shape, rendered from the SAME components the committed
 * objects use so the preview cannot drift from the result. Synthesised
 * rather than stored: a draft is not an EditObject and must never reach
 * edit history.
 */
const draft = computed(() => {
  const d = tools.draft
  if (!d || d.pageId !== props.page.id || !isDrawable(tools.active)) return undefined
  return {
    ...draftDefaults(tools.active),
    id: '__draft__',
    pageId: d.pageId,
    kind: tools.active,
    rect: d.rect,
    rotation: 0,
    z: 0,
    locked: false,
    opacity: 1,
  } as EditObject
})
</script>

<template>
  <!--
    pointer-events-none on the <svg> with pointer-events-auto per object
    (see ObjectLayer): the overlay covers the whole page, so a
    pointer-transparent default is what keeps text selection, scrolling, and
    the page canvas beneath it reachable. Individual objects opt back in.

    No width/height attributes: the element is stretched by `inset-0
    size-full` to exactly the canvas box PageCanvas established from the
    same geometry, so the two can never disagree about size.
  -->
  <div class="pointer-events-none absolute inset-0">
    <!--
      BELOW the <svg> in the stack, deliberately. Objects inside the svg are
      pointer-events-auto over a pointer-events-none svg, so a click on an
      object reaches the object and a click on bare page falls through to
      this. Placing it above would make every object unselectable under the
      select tool. Mounted only in text-selecting modes, so a drawing tool's
      drag is never intercepted by it either.
    -->
    <div
      v-if="selecting"
      data-text-surface
      class="pointer-events-auto absolute inset-0 cursor-text"
      @pointerdown="text.onPointerDown"
      @dblclick="onDoubleClick"
    />
    <!--
      AFTER the text surface and BEFORE the <svg>, and both halves matter.

      Before the svg, so the user's own objects paint and hit-test above the
      form: an annotation drawn over a field is reachable, which is what
      drawing it on top meant.

      After the text surface, because that surface is pointer-events-auto
      and covers the whole page whenever the select tool is active. Mounted
      earlier, FieldLayer sat UNDERNEATH it and every field became
      unclickable -- a checkbox could not be ticked at all. It looked fine
      in unit tests, which dispatch events at elements directly, and in any
      e2e step using fill(), which focuses rather than clicks. Only a real
      click found it.
    -->
    <FieldLayer :page="props.page" :zoom="props.zoom" />
    <svg
      ref="svgEl"
      class="pointer-events-none absolute inset-0 size-full"
      :viewBox="viewBox"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <!--
        One group per RUN of same-space objects, in z order across the whole
        page -- see `bands`. Rendering all of one space and then all of the
        other made painting order a property of the coordinate system
        instead of a property of z.
      -->
      <!--
        The page as it looks with its edited lines taken off, for every
        text patch -- BELOW every object, because that is where the export
        puts it: removing a line changes the page itself, under everything
        drawn on it. Painted per patch in z order instead, a later patch's
        picture of the page covered an earlier paragraph's extra lines,
        which the download shows perfectly well. See TextPatchObject.
      -->
      <g ref="underlay" data-patch-underlay />
      <template v-for="(band, i) in bands" :key="i">
        <!--
          Raw PDF space, so it goes inside the page transform.

          Hit-testing lives here rather than on the <svg>: ObjectLayer's <g>
          is pointer-events-auto inside a pointer-events-none <svg>, so a
          pointerdown that reaches this handler landed on an object's own
          painted geometry. Everywhere else stays transparent to the canvas,
          text selection, and scrolling beneath.
        -->
        <g v-if="band.space === 'pdf'" :transform="rootTransform">
          <ObjectLayer
            v-for="o in band.objects"
            :key="o.id"
            :object="o"
            @pointerdown="edits.select([o.id])"
            @dblclick="o.kind === 'text' && tools.startEditing(o.id)"
          />
        </g>
        <!--
          MuPDF page space, which is what the viewBox already describes, so
          NO page transform: applying it would put these at the mirror image
          of the text they mark.
        -->
        <g
          v-for="o in band.objects"
          v-else
          :key="o.id"
          :data-object-id="o.id"
          :opacity="o.opacity"
          class="pointer-events-auto"
          :class="readsAsText(o) ? 'cursor-text' : undefined"
          @pointerdown="onPatchPointerDown(o, $event)"
          @dblclick="onPatchDoubleClick(o)"
        >
          <RedactionObject v-if="o.kind === 'redaction'" :object="(o as never)" />
          <TextPatchObject
            v-else-if="o.kind === 'textPatch'"
            :object="(o as never)"
            :source-id="page.sourceId"
            :source-index="page.sourceIndex"
            :lines="patchedLines"
            :underlay="underlay"
          />
          <PatchedAreaObject
            v-else-if="o.kind === 'imagePatch' || o.kind === 'regionPatch'"
            :object="(o as never)"
          />
          <MarkupObject v-else :object="(o as never)" />
        </g>
      </template>
      <!--
        The in-flight shape, above everything committed. It is what the
        pointer is doing right now, and nothing already on the page should
        hide it.
      -->
      <g v-if="draft" :transform="rootTransform">
        <ObjectLayer :object="draft" />
      </g>
      <TextSelectionLayer :page="props.page" />
      <!--
        Above the patches, so a rail is not hidden under the line it is
        there to help align, and outside the root <g> because its
        coordinates come from the extraction like theirs do. Draws nothing
        unless a line on THIS page is mid-drag.
      -->
      <AlignmentGuides :page="props.page" :index="quadIndex" />
      <!--
        Above the text selection layer and below the objects: a search
        result is a thing the DOCUMENT contains, so it should not obscure
        what the user has drawn on top of it.
      -->
      <FindHighlights :page="props.page" />
    </svg>

    <!--
      Mounted only while a drawing tool is active, and AFTER the <svg> so it
      sits above the objects: while drawing, a pointerdown belongs to the new
      shape, not to whatever happens to be underneath.
    -->
    <!--
      `touch-none` is what makes drawing work with a finger.

      PageList's scroller declares `touch-action: pan-x pan-y`, and the
      effective value is the INTERSECTION down the ancestor chain -- so
      without an override here the browser is entitled to read a one-finger
      drag that starts on this surface as a pan. It then scrolls the
      document under the finger while the draft rectangle is being sized
      against a moving origin, and may take the gesture away outright with
      a `pointercancel`. `none` is the only value that overrides `pan-x
      pan-y` completely; `manipulation` still permits panning.

      This surface only exists while a drawing tool is active, so opting
      out of panning here costs nothing: with the select tool the surface
      is unmounted and one-finger scrolling over the page is unaffected.
    -->
    <div
      v-if="drawing"
      data-draw-surface
      class="pointer-events-auto absolute inset-0 cursor-crosshair touch-none"
      @pointerdown="draw.onPointerDown"
    />
    <!--
      Layer 3 sits OUTSIDE the <svg> (spec 1.3) and positions against this
      same box, so its DOM handles get ordinary Tailwind, focus, and mobile
      keyboard behaviour.
    -->
    <SelectionChrome :page="props.page" :zoom="props.zoom" :index="quadIndex" />
    <SelectionToolbar :page="props.page" :zoom="props.zoom" />
    <TextEditor :page="props.page" :zoom="props.zoom" />
    <InkCanvas :page="props.page" :zoom="props.zoom" />
    <!--
      Only while the tool is active: a layer of per-line click targets over
      every page would swallow every other interaction.
    -->
    <PatchEditor
      v-if="tools.active === 'patch'"
      :page="props.page"
      :zoom="props.zoom"
      :index="quadIndex"
    />
    <!--
      The same bargain as PatchEditor above: a layer of per-image click
      targets exists only while its tool is active.
    -->
    <ImageEditor
      v-if="editingImages"
      :page="props.page"
      :zoom="props.zoom"
      :index="imageIndex"
    />
    <!--
      Above the objects and mounted only while its tool is active: while
      drawing a lift box, a pointerdown belongs to the box and not to
      whatever happens to sit underneath it.
    -->
    <LiftTool v-if="tools.active === 'lift'" :page="props.page" :zoom="props.zoom" />
    <!--
      Only on the anchor page: cropping is a page action and showing a
      dimmed crop surface on every mounted page at once would be noise.
    -->
    <CropOverlay
      v-if="tools.active === 'crop' && vp.anchorIndex === pageIndex"
      :page="props.page"
      :zoom="props.zoom"
    />
  </div>
</template>
