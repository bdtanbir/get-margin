/**
 * The HTML that crawlers (and visitors without JavaScript) see.
 *
 * Plain string building, run at build time by the `seoPages` plugin in
 * `vite.config.ts`. No framework renderer: the content is static text, and
 * pulling in Vue's SSR to print paragraphs would cost a build dependency
 * for nothing.
 *
 * Three blocks per page, each between comment markers so the plugin can
 * swap them per page in the built `index.html`:
 *
 *  - head: title, description, canonical, Open Graph, JSON-LD
 *  - hero: a static copy of the drop zone card with the page's <h1>,
 *    placed INSIDE #app so Vue replaces it on mount with the real, working
 *    drop zone (which renders the same <h1>, see DropZone.vue)
 *  - content: the explanatory text, FAQ and links, placed AFTER #app and
 *    hidden once a document is open (see tokens.css, `data-doc-open`)
 *
 * Class names here are Tailwind utilities over the app's own tokens, so the
 * section matches the design system; Tailwind scans this file like any
 * other source file.
 */
import {
  HOME, SITE_NAME, TOOL_PAGES, findToolPage, pageUrl, whyText,
  type Faq, type ToolPage,
} from './pages'

export const MARK = {
  head: ['<!--seo:head-->', '<!--/seo:head-->'],
  hero: ['<!--seo:hero-->', '<!--/seo:hero-->'],
  content: ['<!--seo:content-->', '<!--/seo:content-->'],
} as const

function esc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/** JSON-LD inside <script>: `<` escaped so text can never close the tag. */
function jsonLd(data: unknown): string {
  return `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`
}

function faqLd(faq: Faq[]): unknown {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: faq.map((f) => ({
      '@type': 'Question',
      name: f.q,
      acceptedAnswer: { '@type': 'Answer', text: f.a },
    })),
  }
}

type HeadInput = { title: string; description: string; ogDescription: string; url: string; ld: unknown[] }

function head(h: HeadInput): string {
  return [
    `<title>${esc(h.title)}</title>`,
    `<meta name="description" content="${esc(h.description)}" />`,
    `<link rel="canonical" href="${h.url}" />`,
    `<meta name="robots" content="index, follow" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="${esc(SITE_NAME)}" />`,
    `<meta property="og:title" content="${esc(h.title)}" />`,
    `<meta property="og:description" content="${esc(h.ogDescription)}" />`,
    `<meta property="og:url" content="${h.url}" />`,
    `<meta property="og:image" content="${pageUrl(null)}og-image.png" />`,
    `<meta property="og:image:width" content="1200" />`,
    `<meta property="og:image:height" content="630" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    ...h.ld.map(jsonLd),
  ].join('\n    ')
}

export function homeHead(): string {
  return head({
    title: HOME.title,
    description: HOME.description,
    ogDescription: HOME.ogDescription,
    url: pageUrl(null),
    ld: [
      {
        '@context': 'https://schema.org',
        '@type': 'SoftwareApplication',
        name: SITE_NAME,
        url: pageUrl(null),
        description: HOME.description,
        applicationCategory: 'UtilitiesApplication',
        operatingSystem: 'Any',
        offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
      },
      faqLd(HOME.faq),
    ],
  })
}

export function toolHead(page: ToolPage): string {
  return head({
    title: page.title,
    description: page.description,
    ogDescription: page.description,
    url: pageUrl(page.slug),
    ld: [
      faqLd(page.faq),
      {
        '@context': 'https://schema.org',
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'PDF Tools', item: pageUrl(null) },
          { '@type': 'ListItem', position: 2, name: page.name, item: pageUrl(page.slug) },
        ],
      },
    ],
  })
}

/**
 * Mirrors DropZone.vue's outer box and card, so the swap from this static
 * copy to the mounted component does not move anything on screen.
 */
export function hero(h1: string, tagline: string): string {
  return `<div class="flex h-dvh w-full flex-col items-center justify-center gap-5 bg-canvas p-6">
        <div class="flex w-full max-w-md flex-col items-center gap-4 rounded-sheet border-2 border-dashed border-border bg-surface px-7 py-10 text-center shadow-low">
          <div class="space-y-1.5">
            <h1 class="text-xl font-semibold tracking-tight">${esc(h1)}</h1>
            <p class="text-[13px] text-text-muted">${esc(tagline)}</p>
          </div>
          <noscript><p class="text-[13px] text-text-muted">This editor needs JavaScript to open your PDF. Please enable it and reload.</p></noscript>
        </div>
      </div>`
}

const SECTION = 'mx-auto w-full max-w-3xl px-6 py-10'
const H2 = 'text-lg font-semibold tracking-tight'
const P = 'text-[14px] leading-relaxed text-text-muted'
const CARD = 'rounded-panel border border-border bg-surface p-4 shadow-low'
const LINK = 'text-accent underline underline-offset-2 hover:text-accent-hover'

function faqSection(faq: Faq[]): string {
  return `<section class="${SECTION}" aria-labelledby="faq">
          <h2 id="faq" class="${H2}">Frequently asked questions</h2>
          <div class="mt-4 space-y-3">
            ${faq.map((f) => `<details class="${CARD}">
              <summary class="cursor-pointer text-[14px] font-medium">${esc(f.q)}</summary>
              <p class="mt-2 ${P}">${esc(f.a)}</p>
            </details>`).join('\n            ')}
          </div>
        </section>`
}

function toolCards(pages: ToolPage[]): string {
  return `<ul class="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3">
            ${pages.map((p) => `<li><a href="/${p.slug}" class="block h-full ${CARD} transition-colors duration-base hover:border-border-strong">
              <span class="block text-[14px] font-medium text-text">${esc(p.name)}</span>
              <span class="mt-1 block text-[13px] text-text-muted">${esc(p.blurb)}</span>
            </a></li>`).join('\n            ')}
          </ul>`
}

function wrap(inner: string): string {
  return `<main id="seo-content" class="border-t border-border bg-canvas pb-10 text-text">
        ${inner}
        <footer class="${SECTION} pt-0 text-[12px] text-text-subtle">
          <p>${esc(SITE_NAME)} — free online PDF tools that run in your browser. <a href="/" class="${LINK}">All PDF tools</a></p>
        </footer>
      </main>`
}

export function homeContent(): string {
  return wrap(`<section class="${SECTION}" aria-labelledby="tools">
          <h2 id="tools" class="${H2}">All PDF tools</h2>
          <p class="mt-2 ${P}">Every tool is free and works on the file in your browser. Pick one to get started, or simply open a PDF above to use them all.</p>
          ${toolCards(TOOL_PAGES)}
        </section>
        <section class="${SECTION}" aria-labelledby="how">
          <h2 id="how" class="${H2}">How it works</h2>
          <ol class="mt-4 grid gap-3 md:grid-cols-3">
            ${HOME.steps.map((s, i) => `<li class="${CARD}">
              <span class="text-[13px] font-medium text-accent">Step ${i + 1}</span>
              <h3 class="mt-1 text-[14px] font-medium">${esc(s.title)}</h3>
              <p class="mt-1 ${P}">${esc(s.text)}</p>
            </li>`).join('\n            ')}
          </ol>
        </section>
        <section class="${SECTION}" aria-labelledby="why">
          <h2 id="why" class="${H2}">Why use this PDF editor</h2>
          <div class="mt-4 grid gap-3 sm:grid-cols-2">
            ${HOME.why.map((w) => `<div class="${CARD}">
              <h3 class="text-[14px] font-medium">${esc(w.title)}</h3>
              <p class="mt-1 ${P}">${esc(w.text)}</p>
            </div>`).join('\n            ')}
          </div>
        </section>
        ${faqSection(HOME.faq)}`)
}

export function toolContent(page: ToolPage): string {
  const related = page.related.map((slug) => {
    const r = findToolPage(slug)
    if (!r) throw new Error(`seo: ${page.slug} links to unknown tool page "${slug}"`)
    return r
  })
  return wrap(`<section class="${SECTION}" aria-labelledby="about">
          <h2 id="about" class="${H2}">About ${esc(page.name)}</h2>
          <p class="mt-2 ${P}">${esc(page.intro)}</p>
          <p class="mt-3 ${P}">${esc(page.about)}</p>
        </section>
        <section class="${SECTION} pt-0" aria-labelledby="how">
          <h2 id="how" class="${H2}">How to ${esc(page.task)}</h2>
          <ol class="mt-3 list-decimal space-y-1.5 pl-5 ${P}">
            ${page.steps.map((s) => `<li>${esc(s)}</li>`).join('\n            ')}
          </ol>
          <p class="mt-3 ${P}">${esc(page.tip)}</p>
        </section>
        <section class="${SECTION} pt-0" aria-labelledby="why">
          <h2 id="why" class="${H2}">Why use this tool</h2>
          <p class="mt-2 ${P}">${esc(whyText(page))}</p>
        </section>
        ${faqSection(page.faq)}
        <section class="${SECTION} pt-0" aria-labelledby="related">
          <h2 id="related" class="${H2}">Related tools</h2>
          ${toolCards(related)}
        </section>`)
}

/** Replace the block between a marker pair. Throws if the markers are missing. */
export function replaceBlock(html: string, [open, close]: readonly [string, string], inner: string): string {
  const a = html.indexOf(open)
  const b = html.indexOf(close)
  if (a < 0 || b < a) throw new Error(`seo: marker ${open} not found in index.html`)
  return html.slice(0, a + open.length) + inner + html.slice(b)
}

export function renderHome(html: string): string {
  let out = replaceBlock(html, MARK.head, homeHead())
  out = replaceBlock(out, MARK.hero, hero(HOME.h1, HOME.tagline))
  return replaceBlock(out, MARK.content, homeContent())
}

export function renderTool(html: string, page: ToolPage): string {
  let out = replaceBlock(html, MARK.head, toolHead(page))
  out = replaceBlock(out, MARK.hero, hero(page.h1, page.tagline))
  return replaceBlock(out, MARK.content, toolContent(page))
}

/**
 * No <lastmod>: a date that changed on every build would be a lie (the
 * pages did not change) and would dirty the committed copy each time.
 */
export function renderSitemap(): string {
  const urls = [
    { loc: pageUrl(null), changefreq: 'weekly', priority: 1.0 },
    ...TOOL_PAGES.map((p) => ({ loc: pageUrl(p.slug), changefreq: 'monthly', priority: p.priority })),
  ]
  return `<?xml version="1.0" encoding="UTF-8"?>
<!-- Generated at build time from apps/web/src/seo/pages.ts. Do not edit by hand. -->
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((u) => `  <url>
    <loc>${u.loc}</loc>
    <changefreq>${u.changefreq}</changefreq>
    <priority>${u.priority.toFixed(1)}</priority>
  </url>`).join('\n')}
</urlset>
`
}
