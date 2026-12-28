import { test, expect, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { buildQuadIndex, PdfDocument } from '@margin/pdf-core'

/** Two scanned pages, one English and one Bangla, with no text in the file. */
const SCAN = fileURLToPath(new URL('./fixtures/scan.pdf', import.meta.url))
const ORDINARY = fileURLToPath(
  new URL('../../../packages/pdf-core/test/fixtures/simple-text.pdf', import.meta.url),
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
