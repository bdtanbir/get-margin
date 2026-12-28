import { inColumns } from '@/features/ocr/columns'
import { isOddNumber, needsBangla, tidyNumber, withBangla } from '@/features/ocr/numbers'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'
import type { OcrPage } from '@margin/pdf-core'
import OcrDialog from '@/features/ocr/OcrDialog.vue'
import OcrBar from '@/features/ocr/OcrBar.vue'
import { useOcrStore } from '@/features/ocr/ocrStore'
import { hasGaps, inCells, linesOf } from '@/features/ocr/tables'
import { toOcrPage } from '@/features/ocr/toOcrPage'
import { readPage } from '@/features/ocr/readPage'
import { doubtfulWords, withAnswers } from '@/features/ocr/doubtful'
import OcrReview from '@/features/ocr/OcrReview.vue'
import { useEditsStore } from '@/stores/edits'
import { useDocumentStore } from '@/stores/document'

const page = (text: string): OcrPage => ({
  languages: ['eng'],
  lines: [{
    words: [{ text, box: [0, 0, 10, 10], confidence: 90 }],
    baseline: { x: 0, y: 10 }, dir: { x: 1, y: 0 }, size: 10,
  }],
})

const sure = (p: OcrPage) => ({ page: p, certainty: 95, missedBangla: 0 })

const client = {
  render: vi.fn(async () => null),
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
  read.mockImplementation(async (image: { index: number }) => sure(page(`word${image.index}`)))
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
    read.mockImplementationOnce(async () => sure(page('first')))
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

  it('offers to read a page again with Bangla, but not one edited since', async () => {
    localStorage.clear()
    const edits = useEditsStore(), ocr = useOcrStore()
    const missed = async () => ({ ...sure(page('nonsense')), missedBangla: 5 })
    read.mockImplementationOnce(missed)
    await ocr.run([target(0), target(2)], ['eng'])
    expect(ocr.missedBangla.map((t) => t.sourceIndex)).toEqual([0])
    startOcrEngine.mockClear()
    await ocr.addBangla()
    expect(startOcrEngine.mock.calls[0]![0]).toEqual(['eng', 'ben'])
    expect(ocr.summary).toMatchObject({ read: 1, missedBangla: [] })
    expect(localStorage.getItem('margin.ocr.languages')).toBe('eng+ben')

    read.mockImplementationOnce(missed)
    await ocr.run([target(0)], ['eng'])
    const pageId = edits.doc.pageOrder[0]!
    edits.applyOp({ type: 'addObject', object: { id: 'edit', pageId, kind: 'textPatch' } as never }, 'Edit')
    expect(ocr.missedBangla).toEqual([])
  })

  it('takes a word or two for Bangla only beside a page full of it', async () => {
    const ocr = useOcrStore()
    const found = (n: number) => read.mockImplementationOnce(async () => ({ ...sure(page('x')), missedBangla: n }))
    found(2); found(0)
    await ocr.run([target(0), target(2)], ['eng'])
    expect(ocr.missedBangla).toEqual([])
    found(2); found(9)
    await ocr.run([target(0), target(2)], ['eng'])
    expect(ocr.missedBangla.map((t) => t.sourceIndex)).toEqual([0, 2])
  })

  it('writes nothing into the next document when this one is closed', async () => {
    const edits = useEditsStore(), ocr = useOcrStore()
    read.mockImplementationOnce(async () => { ocr.cancel(); return sure(page('late')) })
    await ocr.run([target(0)], ['eng'])
    expect(edits.doc.ocr).toBeUndefined()
    expect(ocr.summary).toBeNull()
  })
})

describe('a long scan', () => {
  const targets = Array.from({ length: 12 }, (_, i) => target(i))
  const desktop = (cores: number, touch: boolean) => {
    vi.stubGlobal('matchMedia', () => ({ matches: touch, addEventListener() {}, removeEventListener() {} }))
    vi.spyOn(navigator, 'hardwareConcurrency', 'get').mockReturnValue(cores)
  }
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

  it('is read by two engines on a computer, each page once', async () => {
    desktop(8, false)
    const ocr = useOcrStore()
    await ocr.run(targets, ['eng'])
    expect(startOcrEngine).toHaveBeenCalledTimes(2)
    expect(client.ocrImage.mock.calls.map((c) => c[1]).sort((a, b) => a - b)).toEqual(targets.map((t) => t.sourceIndex))
    expect(ocr.summary).toMatchObject({ read: 12, failed: 0, error: '' })
    useEditsStore().undo()
    expect(Object.keys(useEditsStore().doc.ocr ?? {})).toEqual([])
  })

  it('is read by one on a phone', async () => {
    desktop(8, true)
    await useOcrStore().run(targets, ['eng'])
    expect(startOcrEngine).toHaveBeenCalledTimes(1)
  })

  it('is finished by one engine when the other cannot start', async () => {
    desktop(8, false)
    startOcrEngine.mockRejectedValueOnce(new Error('out of memory'))
    const ocr = useOcrStore()
    await ocr.run(targets, ['eng'])
    expect(ocr.summary).toMatchObject({ read: 12, error: '' })
  })

  it('keeps nothing running after a stop', async () => {
    desktop(8, false)
    const ocr = useOcrStore()
    read.mockImplementation(async (image: { index: number }) => {
      if (image.index === 5) ocr.stop()
      return sure(page('x'))
    })
    await ocr.run(targets, ['eng'])
    expect(ocr.summary?.stopped).toBe(true)
    expect(ocr.summary!.read).toBeLessThan(8)
    expect(Object.keys(useEditsStore().doc.ocr!)).toHaveLength(ocr.summary!.read)
  })
})

describe('which way up a page lies', () => {
  /** An engine that can only read the page at one turn. */
  const lying = (right: number, sideways: boolean) => {
    const turns: number[] = []
    const draw = async (turn: number) => ({ turn, sideways: turn % 180 === 0 ? sideways : !sideways }) as never
    const engine = { read: async (image: { turn: number }) => {
      turns.push(image.turn)
      return { page: page(`at ${image.turn}`), certainty: image.turn === right ? 94 : 35, missedBangla: 0 }
    } } as never
    return { turns, read: () => readPage(draw, engine, () => {}, new AbortController().signal) }
  }

  it.each([
    [0, false, [0]], [180, false, [0, 180]], [270, true, [270]], [90, true, [270, 90]],
    // The picture misled: the other two are tried as well.
    [0, true, [270, 90, 0]],
  ])('finds the turn %i', async (right, sideways, tried) => {
    const p = lying(right, sideways)
    expect((await p.read()).page.lines[0]!.words[0]!.text).toBe(`at ${right}`)
    expect(p.turns).toEqual(tried)
  })
})

describe('checking words', () => {
  const shaky = (...words: Array<[string, number]>): OcrPage => ({
    languages: ['eng'],
    lines: words.map(([text, confidence], i) => ({
      words: [{ text, confidence, box: [0, i * 20, 40, i * 20 + 10] as [number, number, number, number] }],
      baseline: { x: 0, y: i * 20 + 10 }, dir: { x: 1, y: 0 }, size: 10,
    })),
  })
  const seed = (p: OcrPage, q?: OcrPage) => useEditsStore().applyOp(
    { type: 'setOcrPages', pages: { 'src-0:0': p, ...(q ? { 'src-0:2': q } : {}) } }, 'x')
  const texts = (key = 'src-0:0') => useEditsStore().doc.ocr![key]!.lines.map((l) => l.words.map((w) => w.text).join(' '))

  it('lists only the unsure ones, and none from a page with edited lines', () => {
    const edits = useEditsStore()
    seed(shaky(['Notice', 96], ['0f', 40]), shaky(['mectlng', 60]))
    expect(doubtfulWords(edits.doc).map((d) => [d.word.text, d.pageIndex])).toEqual([['0f', 0], ['mectlng', 2]])
    edits.applyOp({ type: 'addObject', object: { id: 't', kind: 'textPatch', pageId: edits.doc.pageOrder[0]! } as never }, 'x')
    expect(doubtfulWords(edits.doc).map((d) => d.word.text)).toEqual(['mectlng'])
  })

  it('drops a line whose only word was not one', () => {
    const p = shaky(['a', 50], ['|~', 40], ['c', 50])
    expect(withAnswers(p, [{ line: 1, index: 0, text: ' ' }]).lines).toHaveLength(2)
  })

  it('puts each answer on its own word, and undoes them together', async () => {
    seed(shaky(['one', 50], ['junk', 40], ['thrce', 50], ['four', 99]), shaky(['fivc', 70]))
    const w = mount(OcrReview, { attachTo: document.body })
    await flushPromises()
    const input = () => w.get('[data-ocr-review-input]')
    expect((input().element as HTMLInputElement).value).toBe('one')
    expect(w.get('[data-ocr-review-save]').text()).toBe('Correct')
    await w.get('form').trigger('submit')
    await w.get('[data-ocr-review-remove]').trigger('click')
    await input().setValue('three')
    expect(w.get('[data-ocr-review-save]').text()).toBe('Save')
    await w.get('form').trigger('submit')
    // The page is finished, so it is stored before the last word is answered.
    expect(texts()).toEqual(['one', 'three', 'four'])
    await input().setValue('five')
    await w.get('form').trigger('submit')
    expect(w.get('[data-ocr-review-done]').text()).toContain('4 checked')
    expect(texts('src-0:2')).toEqual(['five'])
    expect(doubtfulWords(useEditsStore().doc)).toEqual([])
    w.unmount()
    useEditsStore().undo()
    expect(texts()).toEqual(['one', 'junk', 'thrce', 'four'])
    expect(texts('src-0:2')).toEqual(['fivc'])
  })

  it('keeps what was answered when closed half way', async () => {
    seed(shaky(['onc', 50], ['twc', 50]))
    const w = mount(OcrReview)
    await flushPromises()
    await w.get('[data-ocr-review-input]').setValue('one')
    await w.get('form').trigger('submit')
    w.unmount()
    expect(texts()).toEqual(['one', 'twc'])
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
    const out = toOcrPage(linesOf(result([word('Hello', 95), word('zq', 10), word('|', 50)])), image, ['eng'])
    expect(out.lines).toHaveLength(1)
    expect(out.lines[0]).toMatchObject({ size: 10, baseline: { x: 0, y: 5 }, dir: { x: 1, y: 0 } })
    expect(out.lines[0]!.words).toEqual([{ text: 'Hello', box: [0, 0, 10, 5], confidence: 95 }])
  })

  it('takes the size from how wide the words are, not how tall the row is', () => {
    // 40 px at 4 px a point is 10 pt across, for text 0.8 wide at size 1.
    const size = (measure: (t: string) => number, text = 'Hello') =>
      toOcrPage(linesOf(result([word(text, 95)])), image, ['eng'], measure).lines[0]!.size
    expect(size(() => 0.8)).toBeCloseTo(12.5)
    // Nothing like the face it is measured with, or not one it can draw.
    expect(size(() => 0.2)).toBe(10)
    // A Bangla row is taller than its type, so less of it is within reason.
    expect(size(() => 1.6, 'সভা')).toBeCloseTo(6.25)
    expect(size(() => 1.6)).toBe(10)
    expect(size(() => 0.2, 'সভা')).toBe(7.5)
    expect(size(() => 0.8, 'سنة')).toBe(10)
  })

  it('leaves out a line that was all noise', () => {
    expect(toOcrPage(linesOf(result([word('~', 20)])), image, ['eng']).lines).toEqual([])
  })
})

describe('a ruled table', () => {
  const table = { xs: [0, 100, 200], ys: [0, 50, 100] }
  const lineAt = (y: number, ...words: Array<[text: string, x: number, confidence?: number]>) => ({
    words: words.map(([text, x, confidence = 95]) => ({ text, confidence, bbox: { x0: x, y0: y, x1: x + 20, y1: y + 10 } })),
  })
  const pageOf = (...lines: unknown[]) => lines as never
  const texts = (lines: ReturnType<typeof inCells>) => lines.map((l) => l.words.map((w) => w.text).join(' '))

  it('is put row by row where it stands, with a missed cell filled in', () => {
    // Down the columns, one line across two cells, and "7" overlooked.
    const page = pageOf(lineAt(-40, ['before', 10]), lineAt(10, ['pens', 10]), lineAt(60, ['box', 10], ['9', 110]), lineAt(140, ['after', 10]))
    expect(hasGaps(page, table)).toBe(true)
    const again = [lineAt(10, ['pans', 10], ['7', 110])] as never
    expect(texts(inCells(page, [{ table, lines: again }]))).toEqual(['before', 'pens', '7', 'box', '9', 'after'])
  })

  it('is not read twice when every cell has something in it', () => {
    expect(hasGaps(pageOf(lineAt(10, ['a', 10], ['b', 110]), lineAt(60, ['c', 10], ['d', 110])), table)).toBe(false)
    expect(hasGaps(pageOf(lineAt(10, ['a', 10], ['b', 110]), lineAt(60, ['c', 10], ['d', 110, 3])), table)).toBe(true)
  })
})

describe('columns', () => {
  /** Words 40 wide, from each start. */
  const row = (y: number, ...starts: number[]) => ({
    words: starts.map((x) => ({ text: `w${x}`, confidence: 95, bbox: { x0: x, y0: y, x1: x + 40, y1: y + 10 } })),
    rowAttributes: { rowHeight: 12 },
    bbox: { x0: starts[0], y0: y, x1: starts.at(-1)! + 40, y1: y + 10 },
  })
  const order = (...lines: unknown[]) => inColumns(lines as never).map((l) => `${l.words[0]!.bbox.y0}:${l.words.map((w) => w.text.slice(1)).join(' ')}`)
  const left = [0, 45, 90, 135], right = [220, 265, 310, 355]

  it('puts the columns of an article one after the other', () => {
    expect(order(row(0, 100, 145, 190, 235), row(20, ...left, ...right), row(40, ...left, ...right), row(60, ...left), row(80, ...left, ...right)))
      .toEqual(['0:100 145 190 235', '20:0 45 90 135', '40:0 45 90 135', '60:0 45 90 135', '80:0 45 90 135',
        '20:220 265 310 355', '40:220 265 310 355', '80:220 265 310 355'])
  })

  it('takes three columns apart', () => {
    const third = [440, 485, 530, 575]
    expect(order(...[0, 20, 40].map((y) => row(y, ...left, ...right, ...third))).map((l) => l.split(' ')[0]))
      .toEqual(['0:0', '20:0', '40:0', '0:220', '20:220', '40:220', '0:440', '20:440', '40:440'])
  })

  it('leaves the rows of a table, and ordinary lines, as they are', () => {
    const table = [0, 20, 40, 60].map((y) => row(y, 0, 45, 90, 300, 420))
    expect(inColumns(table as never)).toEqual(table)
    const text = [0, 20, 40].map((y) => row(y, ...left))
    expect(inColumns(text as never)).toEqual(text)
  })

  it('does not take a table for columns, nor go past a ruled one', () => {
    const rows = [0, 20, 40].map((y) => row(y, ...left, ...right))
    const numbers = rows.map((l) => ({ ...l, words: l.words.map((w, i) => (i > 4 ? { ...w, text: '9.00' } : w)) }))
    expect(inColumns(numbers as never)).toEqual(numbers)
    const below = [60, 80].map((y) => row(y, ...left, ...right))
    expect(inColumns([...rows, ...below] as never, [{ xs: [0, 200, 400], ys: [-5, 15, 55] }])).toEqual([...rows, ...below])
  })
})

describe('Bangla numbers', () => {
  const lineOf = (y: number, ...words: Array<[text: string, confidence?: number]>) => ({
    words: words.map(([text, confidence = 95], i) => ({ text, confidence, bbox: { x0: i * 50, y0: y, x1: i * 50 + 40, y1: y + 10 } })),
  })
  const text = (lines: ReturnType<typeof withBangla>) => lines.map((l) => l.words.map((w) => w.text).join(' '))

  it('are taken from the Bangla reading where they came out as English', () => {
    const both = [lineOf(0, ['৪'], ['মিটার'], ['80.00'], ['৪০.৫০']), lineOf(20, ['q']), lineOf(40, ['৬'], ['৭'])] as never
    const alone = [lineOf(0, ['৪'], ['মিটার'], ['৪০.০০', 73], ['৪০.৫০']), lineOf(20, ['৭']), lineOf(40, ['৬'], ['৭'])] as never
    expect(needsBangla(both)).toBe(true)
    const fixed = withBangla(both, alone)
    expect(text(fixed)).toEqual(['৪ মিটার ৪০.০০ ৪০.৫০', '৭', '৬ ৭'])
    expect(fixed[0]!.words[2]!.confidence).toBe(73)
  })

  it('are found even where most of their row was misread, by the rows about it', () => {
    const row = (y: number) => lineOf(y, ['১'], ['৮৬.৪০'], ['৮৬.৪০'])
    const both = [row(0), lineOf(20, ['৪'], ['3'], ['80.00']), row(40)] as never
    const alone = [row(0), lineOf(20, ['৪'], ['১'], ['8০.০০', 73]), row(40)] as never
    expect(text(withBangla(both, alone))[1]).toBe('৪ ১ 8০.০০')
    expect(tidyNumber('8০.০০')).toBe('৪০.০০')
  })

  it('keep the surer of two Bangla readings', () => {
    const both = [lineOf(0, ['১৭২৮.০০', 69], ['৭২০', 81])] as never
    const alone = [lineOf(0, ['১,৭২৮.০০', 90], ['৭২', 67])] as never
    expect(text(withBangla(both, alone))).toEqual(['১,৭২৮.০০ ৭২০'])
  })

  it('leave English numbers alone, among English ones or read as English again', () => {
    expect(needsBangla([lineOf(0, ['Rate'], ['80.00'], ['12.50'])] as never)).toBe(false)
    const phone = [lineOf(0, ['ফোন'], ['01711'], ['৫'], ['জন'])] as never
    expect(text(withBangla(phone, phone))).toEqual(['ফোন 01711 ৫ জন'])
  })

  it('are put right where the slip is plain, and nothing else is touched', () => {
    const cases = {
      '8৪২,৫৪৮': '৪২,৫৪৮', '8৫,৯৩১': '৪৫,৯৩১', '৪37': '837', '৩,৩৬৩,.৮৫': '৩,৩৬৩.৮৫', '৩,৩৬৩.,৮৫': '৩,৩৬৩.৮৫', '৪,৩৬৮,৮৫': '৪,৩৬৮.৮৫', '৭৮:৮০': '৭৮.৮০', '৯:৮২': '৯.৮২',
      '১০:৩০': '১০:৩০', '৯:৪৫': '৯:৪৫', '১,২৩,৪৫৬': '১,২৩,৪৫৬', '১২,১৩': '১২,১৩', '21/08/2025': '21/08/2025', '৪র্থ': '৪র্থ', 'A4': 'A4', '10:75': '10:75',
    }
    expect(Object.keys(cases).map(tidyNumber)).toEqual(Object.values(cases))
    expect(isOddNumber('৭৮:৮০', '৭৮.৮০')).toBe(true)
    expect(isOddNumber('৮৪,২০', '৮৪,২০')).toBe(true)
    expect(isOddNumber('৪,৩৬৮.৮৫', '৪,৩৬৮.৮৫')).toBe(false)
  })
})
