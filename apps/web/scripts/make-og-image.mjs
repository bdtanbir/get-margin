/**
 * Generate `public/og-image.png`, the 1200x630 card shown when a link to
 * the site is shared (Open Graph / Twitter).
 *
 * Committed, not built, for the same reason as the icons (make-icons.mjs):
 * a reproducible provenance for a binary in the repo, rendered by the same
 * Chromium that understands the oklch() design tokens.
 *
 * Usage: node scripts/make-og-image.mjs
 */
import { writeFile, readFile } from 'node:fs/promises'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const ACCENT = 'oklch(0.53 0.2 268)'
const ACCENT_DEEP = 'oklch(0.42 0.19 272)'
const TOOLS = ['Edit', 'Merge', 'Split', 'Compress', 'Sign', 'PDF to JPG', 'Protect']

const favicon = await readFile(join(ROOT, 'public', 'favicon.svg'), 'utf8')

const html = `<!doctype html><html><head><style>
  html,body{margin:0;width:1200px;height:630px;font-family:Inter,ui-sans-serif,system-ui,-apple-system,'Segoe UI',sans-serif}
  body{background:linear-gradient(135deg,${ACCENT},${ACCENT_DEEP});color:#fff;display:flex;align-items:center}
  .wrap{padding:0 88px;display:flex;flex-direction:column;gap:28px}
  .brand{display:flex;align-items:center;gap:18px;font-size:30px;font-weight:600;opacity:.95}
  .brand svg{width:64px;height:64px;filter:drop-shadow(0 4px 10px rgba(0,0,0,.2))}
  h1{margin:0;font-size:88px;line-height:1.02;font-weight:750;letter-spacing:-2px}
  p{margin:0;font-size:32px;opacity:.9}
  ul{list-style:none;margin:8px 0 0;padding:0;display:flex;flex-wrap:wrap;gap:12px;max-width:1000px}
  li{background:rgba(255,255,255,.16);border:1px solid rgba(255,255,255,.28);border-radius:999px;padding:10px 22px;font-size:26px;font-weight:500}
</style></head><body><div class="wrap">
  <div class="brand">${favicon}<span>PDF Tools by Tanbir</span></div>
  <h1>Free PDF Editor</h1>
  <p>No signup · No watermark · Files never leave your device</p>
  <ul>${TOOLS.map((t) => `<li>${t}</li>`).join('')}</ul>
</div></body></html>`

const browser = await chromium.launch()
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 } })
  await page.setContent(html)
  const png = await page.screenshot()
  await writeFile(join(ROOT, 'public', 'og-image.png'), png)
  console.log(`wrote public/og-image.png (1200x630, ${png.length} bytes)`)
} finally {
  await browser.close()
}
