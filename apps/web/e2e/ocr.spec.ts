import { test, expect, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { buildQuadIndex, PdfDocument } from '@margin/pdf-core'

/** Two scanned pages, one English and one Bangla, with no text in the file. */
const SCAN = fileURLToPath(new URL('./fixtures/scan.pdf', import.meta.url))
const ORDINARY = fileURLToPath(
  new URL('../../../packages/pdf-core/test/fixtures/simple-text.pdf', import.meta.url),
)

/** Enough text on the page to say it is there, which ORDINARY has not. */
const WORDY = fileURLToPath(
  new URL('../../../packages/pdf-core/test/fixtures/mixed-fonts.pdf', import.meta.url),
)

// Requests a service worker makes are not all visible to the test, and the
// point of the first test is to see every one.
test.use({ serviceWorkers: 'block' })

async function open(page: Page, file: string): Promise<void> {
  await page.goto('/')
  await page.setInputFiles('input[type=file]', file)
  await expect(page.getByRole('img', { name: 'Page 1' })).toBeVisible()
}

test('a scan is read on the device, and its text can be copied and found', async ({ page, context }) => {
  const elsewhere: string[] = []
  const engine: string[] = []
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url())
    if (url.pathname.startsWith('/ocr/')) engine.push(url.pathname)
    if (/^https?:$/.test(url.protocol) && url.hostname !== 'localhost') {
      elsewhere.push(url.href)
      return route.abort()
    }
    return route.continue()
  })
  await open(page, SCAN)
  await expect(page.locator('[data-ocr-bar="offer"]')).toBeVisible()
  expect(engine, 'the engine was fetched before anybody asked for it').toEqual([])

  await page.locator('[data-ocr-offer]').click()
  await page.locator('[data-ocr-lang="ben"]').check()
  await page.locator('[data-ocr-start]').click()
  await expect(page.locator('[data-ocr-result]')).toContainText('Text found on 2 pages', { timeout: 45_000 })
  await page.locator('[data-ocr-done]').click()

  expect(engine.length).toBeGreaterThanOrEqual(4)
  expect(elsewhere, 'reading a scan contacted another server').toEqual([])

  // Select the heading and copy it.
  await page.getByRole('button', { name: 'Select', exact: true }).first().click()
  const box = (await page.getByRole('img', { name: 'Page 1' }).boundingBox())!
  const at = (x: number, y: number): [number, number] => [box.x + (box.width * x) / 595, box.y + (box.height * y) / 842]
  await page.mouse.move(...at(58, 87))
  await page.mouse.down()
  await page.mouse.move(...at(268, 87), { steps: 8 })
  await page.mouse.up()
  // The browser's own selection would be copied in place of ours.
  expect(await page.evaluate(() => String(window.getSelection()))).toBe('')
  const copied = await page.evaluate(() => new Promise<string>((resolve) => {
    document.addEventListener('copy', (e) => resolve(e.clipboardData!.getData('text/plain')), { once: true })
    document.execCommand('copy')
  }))
  expect(copied).toContain('Annual')

  // One undo takes the whole run away, so the page has no text to edit.
  await page.getByRole('button', { name: 'Edit text' }).first().click()
  await expect(page.getByRole('button', { name: 'Edit line 1', exact: true }).first()).toBeVisible()
  await page.locator('[data-undo]').click()
  await expect(page.getByRole('button', { name: /^Edit line/ })).toHaveCount(0)
})

test('a scan can be edited and redacted, and neither leaves the old words in the file', async ({ page }) => {
  await open(page, SCAN)
  await page.locator('[data-ocr-offer]').click()
  await page.locator('[data-ocr-start]').click()
  await expect(page.locator('[data-ocr-result]')).toContainText('Text found', { timeout: 45_000 })
  await page.locator('[data-ocr-done]').click()

  // The heading is retyped...
  await page.getByRole('button', { name: 'Edit text' }).first().click()
  await page.getByRole('button', { name: 'Edit line 1', exact: true }).first().click()
  await expect(page.locator('[data-patch-input]')).toHaveText('Notice of Annual Meeting')
  await page.keyboard.type('Yearly Gathering')
  await page.keyboard.press('Control+Enter')

  // ...and the first line under it redacted, end to end.
  await page.getByRole('button', { name: 'Redact' }).first().click()
  const box = (await page.getByRole('img', { name: 'Page 1' }).boundingBox())!
  const at = (x: number, y: number): [number, number] => [box.x + (box.width * x) / 595, box.y + (box.height * y) / 842]
  await page.mouse.move(...at(58, 127))
  await page.mouse.down()
  await page.mouse.move(...at(533, 127), { steps: 8 })
  await page.mouse.up()
  await page.locator('[data-redact]').click()

  const waiting = page.waitForEvent('download')
  await page.getByRole('button', { name: /download/i }).first().click()
  const doc = PdfDocument.open(new Uint8Array(readFileSync(await (await waiting).path())))
  const text = buildQuadIndex(doc, 0).lines.map((l) => l.text).join('\n')
  doc.close()
  expect(text).toContain('Yearly Gathering')
  expect(text).not.toMatch(/Notice|Annual Meeting/)
  expect(text).not.toMatch(/14 March|main hall/)
  expect(text).toContain('membership card')
})

test('says so when the engine cannot be downloaded', async ({ page, context }) => {
  await context.route('**/ocr/**', (route) => route.abort())
  await open(page, SCAN)
  await page.locator('[data-ocr-offer]').click()
  await page.locator('[data-ocr-start]').click()
  await expect(page.locator('[data-ocr-result]')).toContainText('could not be loaded', { timeout: 20_000 })
  await expect(page.locator('[data-ocr-again]')).toBeVisible()
})

test('says so when only a language cannot be downloaded', async ({ page, context }) => {
  await context.route('**/*.traineddata.gz', (route) => route.abort())
  await open(page, SCAN)
  await page.locator('[data-ocr-offer]').click()
  await page.locator('[data-ocr-start]').click()
  await expect(page.locator('[data-ocr-result]')).toContainText('could not be loaded', { timeout: 20_000 })
})

test('an ordinary document is not offered OCR', async ({ page }) => {
  await open(page, ORDINARY)
  await page.waitForTimeout(1000)
  await expect(page.locator('[data-ocr-bar]')).toHaveCount(0)
})

test('the /ocr-pdf page asks what to read as soon as a scan is open', async ({ page }) => {
  await page.goto('/ocr-pdf')
  await expect(page.locator('h1')).toHaveText('OCR PDF online, free')
  await page.setInputFiles('input[type=file]', SCAN)
  await expect(page.locator('[data-ocr-dialog]')).toBeVisible()
  await expect(page.locator('[data-ocr-note]')).toContainText('2 pages will be read')
  await page.locator('[data-ocr-start]').click()
  await expect(page.locator('[data-ocr-result]')).toContainText('Text found on 2 pages', { timeout: 45_000 })
})

test('the /ocr-pdf page asks about earlier work first, and does not read over it', async ({ page }) => {
  const open = async (): Promise<void> => {
    await page.goto('/ocr-pdf')
    await page.setInputFiles('input[type=file]', SCAN)
  }
  await open()
  await page.locator('[data-ocr-start]').click()
  await expect(page.locator('[data-ocr-result]')).toContainText('Text found', { timeout: 45_000 })
  await expect(page.locator('[data-autosave-state="saved"]')).toBeAttached()

  await open()
  await expect(page.locator('[data-restore-dismiss]')).toBeVisible()
  await expect(page.locator('[data-ocr-dialog]')).toHaveCount(0)
  await page.getByRole('button', { name: 'Restore them' }).click()
  await expect(page.getByRole('button', { name: 'Edit line 1', exact: true }).first()).toBeVisible()
  await expect(page.locator('[data-ocr-dialog]')).toHaveCount(0)

  await open()
  await page.locator('[data-restore-dismiss]').click()
  await expect(page.locator('[data-ocr-dialog]')).toBeVisible()
})

test('the /ocr-pdf page says so when a PDF has its text already', async ({ page }) => {
  await page.goto('/ocr-pdf')
  await page.setInputFiles('input[type=file]', WORDY)
  await expect(page.locator('[data-ocr-note]')).toContainText('can already be searched and copied')
  await expect(page.locator('[data-ocr-start]')).toBeDisabled()
})

test('what is in a ruled table is read, not taken for a drawing', async ({ page }) => {
  await open(page, fileURLToPath(new URL('./fixtures/scan-table.pdf', import.meta.url)))
  await page.locator('[data-ocr-offer]').click()
  await page.locator('[data-ocr-start]').click()
  await expect(page.locator('[data-ocr-result]')).toContainText('Text found', { timeout: 45_000 })
  const download = page.waitForEvent('download')
  await page.locator('[data-ocr-text]').first().click()
  const text = readFileSync(await (await download).path(), 'utf8')
  for (const cell of ['Description', 'Stapler, heavy duty', '4,050.00', 'Whiteboard markers', '32.75', '1,179.00']) {
    expect(text).toContain(cell)
  }

  // Row by row, though the engine goes down the columns.
  expect(text.replace(/\s+/g, ' ')).toContain('3 Stapler, heavy duty 6 675.00 4,050.00 4 Box files, black 40')

  // One cell is edited, not the column it is in.
  await page.locator('[data-ocr-done]').click()
  await page.getByRole('button', { name: 'Edit text' }).first().click()
  const box = (await page.getByRole('img', { name: 'Page 1' }).boundingBox())!
  await page.mouse.click(box.x + (box.width * 459) / 595, box.y + (box.height * 230) / 842)
  await expect(page.locator('[contenteditable="true"]')).toHaveText('4,050.00')
  await page.keyboard.press('Escape')

  // The last column is at the edge of the page, and its toolbar still on it.
  await page.getByRole('button', { name: 'Redact' }).first().click()
  const at = (x: number): [number, number] => [box.x + (box.width * x) / 595, box.y + (box.height * 230) / 842]
  await page.mouse.move(...at(440))
  await page.mouse.down()
  await page.mouse.move(...at(500), { steps: 6 })
  await page.mouse.up()
  const bar = (await page.locator('[data-markup-toolbar]').boundingBox())!
  expect(bar.x + bar.width).toBeLessThanOrEqual(box.x + box.width + 1)
  await page.locator('[data-redact]').click()
})

test('Bangla numbers are not taken for English ones when both languages are read', async ({ page }) => {
  await open(page, fileURLToPath(new URL('./fixtures/scan-bangla-numbers.pdf', import.meta.url)))
  await page.locator('[data-ocr-offer]').click()
  await page.locator('[data-ocr-lang="eng"]').check()
  await page.locator('[data-ocr-lang="ben"]').check()
  await page.locator('[data-ocr-start]').click()
  await expect(page.locator('[data-ocr-result]')).toContainText('Text found on 1 page', { timeout: 45_000 })
  const download = page.waitForEvent('download')
  await page.locator('[data-ocr-text]').first().click()
  const text = readFileSync(await (await download).path(), 'utf8')
  for (const number of ['৪০.০০', '৩০.৪০', '৪,১৯৭.৯৯', '৩,৩৬৩.৮৫', '৯২০']) expect(text).toContain(number)
  expect(text).not.toMatch(/[0-9]/)
})

test('says so when a page has Bangla and only English was read, and reads it again', async ({ page }) => {
  await open(page, fileURLToPath(new URL('./fixtures/scan-bangla-numbers.pdf', import.meta.url)))
  await page.locator('[data-ocr-offer]').click()
  await page.locator('[data-ocr-lang="ben"]').uncheck()
  await page.locator('[data-ocr-start]').click()
  await expect(page.locator('[data-ocr-result]')).toContainText('seems to have Bangla', { timeout: 45_000 })
  await page.locator('[data-ocr-add-bangla]').click()
  await expect(page.locator('[data-ocr-result]')).toContainText('Text found on 1 page', { timeout: 45_000 })
  await expect(page.locator('[data-ocr-add-bangla]')).toHaveCount(0)
  const download = page.waitForEvent('download')
  await page.locator('[data-ocr-text]').first().click()
  expect(readFileSync(await (await download).path(), 'utf8')).toContain('৪০.০০')
})

test('the taka sign is read as one, in front of its amount', async ({ page }) => {
  await open(page, fileURLToPath(new URL('./fixtures/scan-taka.pdf', import.meta.url)))
  await page.locator('[data-ocr-offer]').click()
  await page.locator('[data-ocr-lang="ben"]').check()
  await page.locator('[data-ocr-start]').click()
  await expect(page.locator('[data-ocr-result]')).toContainText('Text found on 1 page', { timeout: 45_000 })
  const download = page.waitForEvent('download')
  await page.locator('[data-ocr-text]').first().click()
  const text = readFileSync(await (await download).path(), 'utf8')
  for (const amount of ['8.00', '960.00', '35.00', '420.00', '150.00', '300.00', '1,680.00', '84.00']) expect(text).toContain(`৳${amount}`)
})

test.describe('offline', () => {
  test.use({ serviceWorkers: 'allow' })
  test('a scan is read with the network cut, once one has been read before', async ({ page, context }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'service workers are only drivable in Playwright Chromium')
    test.setTimeout(90_000)
    const read = async (again = false): Promise<void> => {
      await page.setInputFiles('input[type=file]', SCAN)
      if (again) await page.locator('[data-restore-discard]').click()
      await page.locator('[data-ocr-start]').click()
      await expect(page.locator('[data-ocr-result]')).toContainText('Text found on 2 pages', { timeout: 45_000 })
    }
    await page.goto('/ocr-pdf')
    await page.waitForFunction(async () => {
      await navigator.serviceWorker.ready
      return navigator.serviceWorker.controller !== null
    })
    await page.reload()
    await read()
    await expect(page.locator('[data-autosave-state="saved"]')).toBeAttached()
    await context.setOffline(true)
    await page.reload()
    await read(true)
    await context.setOffline(false)
  })
})
