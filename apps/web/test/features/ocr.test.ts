import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'
import type { OcrPage } from '@margin/pdf-core'
import OcrDialog from '@/features/ocr/OcrDialog.vue'
import OcrBar from '@/features/ocr/OcrBar.vue'
import { useOcrStore } from '@/features/ocr/ocrStore'
import { toOcrPage } from '@/features/ocr/toOcrPage'
import { useEditsStore } from '@/stores/edits'
import { useDocumentStore } from '@/stores/document'

const page = (text: string): OcrPage => ({
  languages: ['eng'],
  lines: [{
    words: [{ text, box: [0, 0, 10, 10], confidence: 90 }],
    baseline: { x: 0, y: 10 }, dir: { x: 1, y: 0 }, size: 10,
  }],
})

const client = {
  setOcrPages: vi.fn(async () => {}),
  ocrImage: vi.fn(async (_s: string, index: number) => ({ index })),
  scanInfo: vi.fn(async (_s: string, index: number) => (
    index === 1 ? { hasText: true, scanned: false } : { hasText: false, scanned: true })),
}
vi.mock('@/workers/pdfClient', () => ({ getPdfClient: () => client, closeSharedDocument: vi.fn() }))

const read = vi.fn()
const startOcrEngine = vi.fn(async (_langs: string[], _signal: AbortSignal) => ({ read, close: vi.fn() }))
vi.mock('@/features/ocr/engine', () => ({
  startOcrEngine: (l: string[], s: AbortSignal) => startOcrEngine(l, s),
}))

const target = (sourceIndex: number) => ({ sourceId: 'src-0', sourceIndex, rotation: 0 })

beforeEach(() => {
  localStorage.clear()
  setActivePinia(createPinia())
  vi.clearAllMocks()
  read.mockImplementation(async (image: { index: number }) => page(`word${image.index}`))
  const doc = useDocumentStore()
  doc.addSource({
    id: 'src-0', name: 'scan.pdf', size: 1, hash: 'h',
    geometries: [0, 1, 2].map(() => ({ cropBox: [0, 0, 100, 100], rotate: 0 as const })),
  })
  doc.status = 'ready'
})

describe('reading pages', () => {
  it('stores each page and undoes the whole run in one step', async () => {
    const edits = useEditsStore(), ocr = useOcrStore()
    await ocr.run([target(0), target(2)], ['eng'])
    expect(Object.keys(edits.doc.ocr!)).toEqual(['src-0:0', 'src-0:2'])
    expect(ocr.summary).toMatchObject({ read: 2, words: 2, failed: 0, stopped: false })
    edits.undo()
    expect(Object.keys(edits.doc.ocr ?? {})).toEqual([])
    expect(edits.canUndo).toBe(false)
    edits.redo()
    expect(Object.keys(edits.doc.ocr!)).toHaveLength(2)
  })

  it('keeps finished pages when stopped', async () => {
    const edits = useEditsStore(), ocr = useOcrStore()
    read.mockImplementationOnce(async () => page('first'))
    read.mockImplementationOnce(async () => { ocr.stop(); throw new Error('stopped') })
    await ocr.run([target(0), target(2)], ['eng'])
    expect(Object.keys(edits.doc.ocr!)).toEqual(['src-0:0'])
    expect(ocr.summary).toMatchObject({ read: 1, stopped: true })
    expect(ocr.running).toBe(false)
  })

  it('goes on past a page that cannot be read, with a new engine', async () => {
    const ocr = useOcrStore()
    read.mockRejectedValueOnce(new Error('too long'))
    await ocr.run([target(0), target(2)], ['eng'])
    expect(ocr.summary).toMatchObject({ read: 1, failed: 1, error: '' })
    expect(startOcrEngine).toHaveBeenCalledTimes(2)
  })

  it('says so when the engine cannot be loaded', async () => {
    startOcrEngine.mockRejectedValueOnce(new Error('network'))
    const ocr = useOcrStore()
    await ocr.run([target(0)], ['eng'])
    expect(ocr.summary?.error).toMatch(/could not be loaded/)
    expect(ocr.running).toBe(false)
  })

  it('writes nothing into the next document when this one is closed', async () => {
    const edits = useEditsStore(), ocr = useOcrStore()
    read.mockImplementationOnce(async () => { ocr.cancel(); return page('late') })
    await ocr.run([target(0)], ['eng'])
    expect(edits.doc.ocr).toBeUndefined()
    expect(ocr.summary).toBeNull()
  })
})

describe('OcrDialog', () => {
  it('reads scanned pages only, and skips one that has text', async () => {
    const run = vi.spyOn(useOcrStore(), 'run').mockResolvedValue()
    const w = mount(OcrDialog)
    await flushPromises()
    expect(w.get('[data-ocr-note]').text()).toContain('2 pages will be read')
    await w.get('[data-ocr-lang="ben"]').setValue(true)
    await w.get('[data-ocr-start]').trigger('click')
    expect(run).toHaveBeenCalledWith([target(0), target(2)], ['eng', 'ben'])
  })

  it('offers to read again when every scan has been read, as after a wrong language', async () => {
    const edits = useEditsStore()
    edits.applyOp({ type: 'setOcrPages', pages: { 'src-0:0': page('a') } }, 'x')
    let w = mount(OcrDialog)
    await flushPromises()
    expect(w.get('[data-ocr-note]').text()).toBe('1 page will be read.')
    w.unmount()
    edits.applyOp({ type: 'setOcrPages', pages: { 'src-0:2': page('b') } }, 'x')
    w = mount(OcrDialog)
    await flushPromises()
    expect(w.get('[data-ocr-note]').text()).toContain('2 pages will be read again')
  })

  it('explains why a page in the range is skipped', async () => {
    const w = mount(OcrDialog)
    await flushPromises()
    await w.get('[data-ocr-scope="range"]').setValue(true)
    await w.get('[data-ocr-range]').setValue('1-2')
    expect(w.get('[data-ocr-note]').text()).toBe('1 page will be read. 1 page skipped: the text is already there.')
  })
})

describe('OcrBar', () => {
  it('offers on a scan and never starts by itself', async () => {
    const w = mount(OcrBar)
    await flushPromises()
    expect(w.find('[data-ocr-bar="offer"]').exists()).toBe(true)
    expect(startOcrEngine).not.toHaveBeenCalled()
    await w.get('[data-ocr-dismiss]').trigger('click')
    expect(w.find('[data-ocr-bar]').exists()).toBe(false)
  })

  it('says nothing on an ordinary document', async () => {
    client.scanInfo.mockResolvedValue({ hasText: true, scanned: false })
    const w = mount(OcrBar)
    await flushPromises()
    expect(w.find('[data-ocr-bar]').exists()).toBe(false)
  })

  it('tells the PDF worker what was added, and what undo took away', () => {
    const edits = useEditsStore()
    mount(OcrBar)
    const p = page('x')
    edits.applyOp({ type: 'setOcrPages', pages: { 'src-0:0': p } }, 'Recognize text')
    expect(client.setOcrPages).toHaveBeenLastCalledWith({ 'src-0:0': p })
    edits.undo()
    expect(client.setOcrPages).toHaveBeenLastCalledWith({ 'src-0:0': null })
    // Another edit does not send it all again.
    edits.applyOp({ type: 'setStripMetadata', strip: true }, 'x')
    expect(client.setOcrPages).toHaveBeenCalledTimes(2)
  })
})

describe('toOcrPage', () => {
  const word = (text: string, confidence: number) => ({ text, confidence, bbox: { x0: 0, y0: 0, x1: 40, y1: 20 } })
  const result = (words: unknown[]) => ({ blocks: [{ paragraphs: [{ lines: [{
    words, baseline: { x0: 0, y0: 20, x1: 100, y1: 20 }, rowAttributes: { rowHeight: 40 },
  }] }] }] }) as never
  const image = { scale: 4, toPage: [0.25, 0, 0, 0.25, 0, 0] as [number, number, number, number, number, number] }

  it('converts pixels to points and drops the noise', () => {
    const out = toOcrPage(result([word('Hello', 95), word('zq', 10), word('|', 50)]), image, ['eng'])
    expect(out.lines).toHaveLength(1)
    expect(out.lines[0]).toMatchObject({ size: 10, baseline: { x: 0, y: 5 }, dir: { x: 1, y: 0 } })
    expect(out.lines[0]!.words).toEqual([{ text: 'Hello', box: [0, 0, 10, 5], confidence: 95 }])
  })

  it('takes the size from how wide the words are, not how tall the row is', () => {
    // 40 px at 4 px a point is 10 pt across, for text 0.8 wide at size 1.
    const size = (measure: (t: string) => number, text = 'Hello') =>
      toOcrPage(result([word(text, 95)]), image, ['eng'], measure).lines[0]!.size
    expect(size(() => 0.8)).toBeCloseTo(12.5)
    // Nothing like the face it is measured with, or not one it can draw.
    expect(size(() => 0.2)).toBe(10)
    expect(size(() => 0.8, 'সভা')).toBe(10)
  })

  it('leaves out a line that was all noise', () => {
    expect(toOcrPage(result([word('~', 20)]), image, ['eng']).lines).toEqual([])
  })
})
