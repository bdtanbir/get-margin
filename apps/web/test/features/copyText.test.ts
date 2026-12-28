import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'
import type { LineRun, Quad } from '@margin/pdf-core'
import SelectionToolbar from '@/features/tools/SelectionToolbar.vue'
import { useSelectionStore } from '@/stores/selection'
import type { PageState } from '@/stores/document'

const page: PageState = {
  id: 'p1', sourceId: 'src-0', sourceIndex: 0, geometry: { cropBox: [0, 0, 612, 792], rotate: 0 },
}
const line = (text: string, y: number): LineRun => ({
  bbox: [0, y, text.length * 10, y + 10], text, font: 'F', weight: 400, italic: false,
  color: [0, 0, 0], size: 10, baseline: y + 8,
  chars: [...text].map((char, i) => ({
    char, quad: [i * 10, y, i * 10 + 10, y, i * 10, y + 10, i * 10 + 10, y + 10] as Quad,
  })),
})

function press(): { data: Record<string, string>; prevented: boolean } {
  const data: Record<string, string> = {}
  const e = new Event('copy', { bubbles: true, cancelable: true })
  Object.assign(e, { clipboardData: { setData: (t: string, v: string) => { data[t] = v } } })
  document.body.dispatchEvent(e)
  return { data, prevented: e.defaultPrevented }
}

describe('copying selected text', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    const selection = useSelectionStore()
    selection.begin('p1', { lines: [line('hello world', 0), line('second', 20)] }, { line: 0, char: 6 })
    selection.extend({ line: 1, char: 2 })
  })

  it('answers the browser’s copy with the selected words', () => {
    mount(SelectionToolbar, { props: { page, zoom: 1 } })
    expect(press()).toEqual({ data: { 'text/plain': 'world\nsec' }, prevented: true })
  })

  it('stays out of the way with nothing selected, or in a text box', () => {
    mount(SelectionToolbar, { props: { page, zoom: 1 } })
    const box = document.body.appendChild(document.createElement('input'))
    box.focus()
    expect(press().prevented).toBe(false)
    box.remove()
    useSelectionStore().clear()
    expect(press().prevented).toBe(false)
  })

  it('has a button for people with no keyboard', async () => {
    const writeText = vi.fn(async () => {})
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } })
    const w = mount(SelectionToolbar, { props: { page, zoom: 1 } })
    await w.get('[data-copy-text]').trigger('click')
    expect(writeText).toHaveBeenCalledWith('world\nsec')
    vi.unstubAllGlobals()
  })
})
