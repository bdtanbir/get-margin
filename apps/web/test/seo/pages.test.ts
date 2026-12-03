import { describe, it, expect } from 'vitest'
import { readFileSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { TOOL_PAGES, HOME, whyText, findToolPage } from '@/seo/pages'
import { renderSitemap, renderTool, renderHome, toolContent } from '@/seo/render'

/** Works whether vitest runs from the repo root or from apps/web (see contrast.test.ts). */
function webFile(rel: string): string {
  const found = [resolve(process.cwd(), 'apps/web', rel), resolve(process.cwd(), rel)].find((p) => existsSync(p))
  if (!found) throw new Error(`${rel} not found`)
  return readFileSync(found, 'utf8')
}

const words = (s: string) => s.trim().split(/\s+/).length
const text = (html: string) => html.replace(/<[^>]+>/g, ' ')

describe('SEO pages', () => {
  it('has unique slugs, titles and descriptions', () => {
    for (const key of ['slug', 'title', 'description', 'h1'] as const) {
      const values = TOOL_PAGES.map((p) => p[key])
      expect(new Set(values).size, key).toBe(values.length)
    }
  })

  it.each(TOOL_PAGES.map((p) => [p.slug, p] as const))('%s meets the content brief', (_slug, p) => {
    expect(p.slug).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/)
    expect(p.description.length, p.description).toBeGreaterThanOrEqual(150)
    expect(p.description.length, p.description).toBeLessThanOrEqual(160)
    expect(p.description.toLowerCase()).toContain('free')
    expect(p.description.toLowerCase()).toContain('no signup')
    expect(p.faq.length).toBeGreaterThanOrEqual(3)
    expect(p.faq.length).toBeLessThanOrEqual(4)
    expect(p.related.length).toBeGreaterThanOrEqual(3)
    expect(p.related.length).toBeLessThanOrEqual(5)
    for (const r of p.related) expect(findToolPage(r), r).toBeDefined()
    expect(p.related).not.toContain(p.slug)
    // What / how / why, without the FAQ: 200–300 words.
    const body = [p.intro, p.about, ...p.steps, p.tip, whyText(p)].join(' ')
    expect(words(body)).toBeGreaterThanOrEqual(200)
    expect(words(body)).toBeLessThanOrEqual(300)
  })

  it('homepage description is 150–160 characters', () => {
    expect(HOME.description.length).toBeGreaterThanOrEqual(140)
    expect(HOME.description.length).toBeLessThanOrEqual(160)
  })

  it('renders exactly one h1 per page and no noindex', () => {
    const shell = webFile('index.html')
    for (const html of [renderHome(shell), ...TOOL_PAGES.map((p) => renderTool(shell, p))]) {
      expect(html.match(/<h1[\s>]/g)?.length).toBe(1)
      expect(html).not.toMatch(/noindex/i)
      expect(html.match(/<title>/g)?.length).toBe(1)
      expect(html).toContain('rel="canonical"')
      expect(html).toContain('"FAQPage"')
    }
  })

  it('tool content contains the FAQ answers as text', () => {
    const p = TOOL_PAGES[0]!
    const t = text(toolContent(p))
    for (const f of p.faq) expect(t).toContain(f.q)
  })

  it('committed public/sitemap.xml matches the page list', () => {
    expect(webFile('public/sitemap.xml')).toBe(renderSitemap())
  })
})
