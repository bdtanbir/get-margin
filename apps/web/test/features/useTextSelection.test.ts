import { describe, it, expect, beforeEach } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { charAt, useTextSelection } from '@/features/overlay/useTextSelection'
import { useSelectionStore, mergeQuads } from '@/stores/selection'
import type { Color, PageQuadIndex, Quad } from '@margin/pdf-core'

/**
 * Three lines of four characters, 10pt tall, stacked top-down in MuPDF page
 * space: line 0 at y 0..10, line 1 at 20..30, line 2 at 40..50. Character n
 * of each line spans x 10n..10n+10.
 */
function stubIndex(): PageQuadIndex {
  const line = (l: number, text: string) => {
    const top = l * 20
    const bottom = top + 10
    return {
      bbox: [0, top, text.length * 10, bottom] as [number, number, number, number],
      text,
      font: 'Helvetica',
      weight: 400,
      italic: false,
      color: [0, 0, 0] as Color,
      size: 10,
      baseline: 116,
      chars: [...text].map((char, i) => ({
        char,
        quad: [i * 10, top, i * 10 + 10, top, i * 10, bottom, i * 10 + 10, bottom] as Quad,
      })),
    }
  }
  return { lines: [line(0, 'abcd'), line(1, 'efgh'), line(2, 'ijkl')] }
}

/** Client coords map 1:1 onto page space for these tests. */
const surface = { toPageSpace: (x: number, y: number) => ({ x, y }) }

function down(x: number, y: number): PointerEvent {
  const e = new Event('pointerdown', { bubbles: true }) as PointerEvent
  Object.assign(e, { clientX: x, clientY: y, pointerId: 1 })
  Object.defineProperty(e, 'currentTarget', {
    value: document.createElement('div'), configurable: true,
  })
  return e
}
function move(x: number, y: number): void {
  const e = new Event('pointermove', { bubbles: true }) as PointerEvent
  Object.assign(e, { clientX: x, clientY: y, pointerId: 1 })
  window.dispatchEvent(e)
}
function up(): void {
  window.dispatchEvent(new Event('pointerup', { bubbles: true }))
}

describe('charAt', () => {
  const index = stubIndex()

  it('finds the character under the point', () => {
    expect(charAt(index, 15, 5)).toEqual({ line: 0, char: 1 })
    expect(charAt(index, 35, 45)).toEqual({ line: 2, char: 3 })
  })

  // Without slack, a pointer in the leading between lines resolves to
  // nothing and the selection visibly stutters as the cursor crosses it.
  it('snaps to the nearest line from the gap between two lines', () => {
    expect(charAt(index, 5, 11)).toEqual({ line: 0, char: 0 })
  })

  it('snaps to the end of a line from past its right edge', () => {
    expect(charAt(index, 500, 5)).toEqual({ line: 0, char: 3 })
  })

  // Vertical distance must dominate: a point below a line belongs to the
  // line beneath it, not the far end of the one above.
  it('prefers the vertically nearer line over the horizontally nearer glyph', () => {
    expect(charAt(index, 500, 25)).toEqual({ line: 1, char: 3 })
  })

  it('stays on a tilted line, though the boxes of its neighbours cover the point', () => {
    // Three lines of forty letters, 14 apart, falling 1 in 10.
    const r = Math.atan(0.1), ux = Math.cos(r), uy = Math.sin(r)
    const at = (s: number, t: number): [number, number] => [s * ux - t * uy, s * uy + t * ux]
    const lines = [0, 1, 2].map((l) => {
      const chars = Array.from({ length: 40 }, (_, i) => {
        const s = i * 5, t = l * 14
        return { char: 'a', quad: [...at(s, t), ...at(s + 5, t), ...at(s, t + 10), ...at(s + 5, t + 10)] as Quad }
      })
      const xs = chars.flatMap((c) => [0, 2, 4, 6].map((k) => c.quad[k]!)), ys = chars.flatMap((c) => [1, 3, 5, 7].map((k) => c.quad[k]!))
      return {
        ...index.lines[0]!, chars, text: 'a'.repeat(40),
        bbox: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] as [number, number, number, number],
      }
    })
    for (const l of [0, 1, 2]) {
      for (const i of [0, 20, 39]) expect(charAt({ lines }, ...at(i * 5 + 2.5, l * 14 + 5))).toEqual({ line: l, char: i })
    }
  })

  it('reads along a line that runs down the page', () => {
    const chars = [...'abcd'].map((char, i) => ({ char, quad: [10, i * 10, 10, i * 10 + 10, 0, i * 10, 0, i * 10 + 10] as Quad }))
    const lines = [{ ...index.lines[0]!, chars, bbox: [0, 0, 10, 40] as [number, number, number, number] }]
    expect(charAt({ lines }, 5, 25)).toEqual({ line: 0, char: 2 })
  })

  it('returns undefined for an empty index', () => {
    expect(charAt({ lines: [] }, 0, 0)).toBeUndefined()
  })
})

describe('mergeQuads', () => {
  it('produces one bounding quad in MuPDF corner order', () => {
    expect(mergeQuads([
      [0, 0, 10, 0, 0, 10, 10, 10],
      [10, 0, 20, 0, 10, 10, 20, 10],
    ])).toEqual([0, 0, 20, 0, 0, 10, 20, 10])
  })

  it('follows a tilted run, instead of boxing in the lines around it', () => {
    // Forty letters 5 wide and 10 tall, on a line falling 1 in 10.
    const r = Math.atan(0.1), ux = Math.cos(r), uy = Math.sin(r)
    const at = (s: number, t: number): [number, number] => [s * ux - t * uy, s * uy + t * ux]
    const letters = Array.from({ length: 40 }, (_, i) =>
      [...at(i * 5, 0), ...at(i * 5 + 5, 0), ...at(i * 5, 10), ...at(i * 5 + 5, 10)] as never)
    const q = mergeQuads(letters)
    const whole = [...at(0, 0), ...at(200, 0), ...at(0, 10), ...at(200, 10)]
    q.forEach((v, i) => expect(v).toBeCloseTo(whole[i]!, 1))
  })
})

describe('useTextSelection', () => {
  let selection: ReturnType<typeof useSelectionStore>
  const index = stubIndex()

  beforeEach(() => {
    setActivePinia(createPinia())
    selection = useSelectionStore()
  })

  function drag(from: [number, number], to: [number, number], page = 'p1', idx = index): void {
    const { onPointerDown } = useTextSelection(() => page, () => idx, surface)
    onPointerDown(down(from[0], from[1]))
    move(to[0], to[1])
    up()
  }

  it('selects every character between the two anchors, including whole middle lines', () => {
    // From 'b' (line 0, char 1) to 'k' (line 2, char 2).
    drag([15, 5], [25, 45])
    expect(selection.text).toBe('bcd\nefgh\nijk')
  })

  it('selects the same range dragged right-to-left', () => {
    drag([25, 45], [15, 5])
    expect(selection.text).toBe('bcd\nefgh\nijk')
  })

  it('selects nothing for a click with no drag', () => {
    const { onPointerDown } = useTextSelection(() => 'p1', () => index, surface)
    onPointerDown(down(15, 5))
    up()
    expect(selection.selectedQuads).toEqual([])
    expect(selection.hasSelection).toBe(false)
  })

  // One polygon per character would put thousands of nodes in the DOM for a
  // paragraph and show hairline seams where their edges meet; setQuadPoints
  // wants one quad per contiguous run too.
  it('merges contiguous quads per line rather than one per character', () => {
    drag([15, 5], [25, 45])
    expect(selection.selectedQuads).toHaveLength(3)
    // Line 0 covers characters 1..3, i.e. x 10..40.
    expect(selection.selectedQuads[0]).toEqual([10, 0, 40, 0, 10, 10, 40, 10])
  })

  it('selects within a single line', () => {
    drag([5, 5], [25, 5])
    expect(selection.text).toBe('abc')
    expect(selection.selectedQuads).toHaveLength(1)
  })

  it('clear() drops the selection', () => {
    drag([15, 5], [25, 45])
    selection.clear()
    expect(selection.hasSelection).toBe(false)
    expect(selection.text).toBe('')
  })

  // A selection belongs to ONE page. Every mounted page fetches its own
  // quad index, and the fetches resolve in whatever order the worker
  // answers them -- so the page the pointer is on, not the page that
  // registered an index last, decides which index the refs address.
  it('selects on the page under the pointer, not the page whose index registered last', () => {
    const other: PageQuadIndex = { lines: [] }
    for (const l of stubIndex().lines) {
      other.lines.push({ ...l, text: l.text.toUpperCase(),
        chars: l.chars.map((c) => ({ ...c, char: c.char.toUpperCase() })) })
    }
    // Page two dragged (and so bound its own index) most recently.
    drag([15, 5], [25, 45], 'p2', other)
    drag([15, 5], [25, 45], 'p1', index)
    expect(selection.pageId).toBe('p1')
    expect(selection.text).toBe('bcd\nefgh\nijk')
  })

  // Starting a selection on another page must not leave the old page's
  // character refs pointing into the new page's index.
  it('drops the previous page selection when a new page begins one', () => {
    drag([15, 5], [25, 45])
    drag([5, 5], [5, 5], 'p2', stubIndex())
    expect(selection.pageId).toBe('p2')
    expect(selection.hasSelection).toBe(false)
  })
})
