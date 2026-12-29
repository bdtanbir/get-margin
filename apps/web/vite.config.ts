import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'
import { fileURLToPath } from 'node:url'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { OCR_ENGINE_VERSION, OCR_LANGUAGES } from './src/features/ocr/languages'
import type { Plugin } from 'vite'
import { TOOL_PAGES, toolPageForPath } from './src/seo/pages'
import { renderHome, renderTool, renderSitemap } from './src/seo/render'

/**
 * Crawlable HTML for the homepage and one `/<slug>.html` per tool page,
 * plus `public/sitemap.xml`, all from the single list in `src/seo/pages.ts`.
 *
 * Every page is the SAME app shell -- same bundle, same working editor --
 * with its own <head>, <h1> and explanatory text written in as static
 * HTML, so search engines read it without running JavaScript. Vercel's
 * `rewrites` in vercel.json serves `/merge-pdf` from `merge-pdf.html` (a rewrite, not
 * `cleanUrls`, so real .html files such as Google's verification file are
 * served as-is instead of being redirected).
 *
 * The sitemap is generated from the same list, so it can never name a page
 * that was not built.
 */
function seoPages(): Plugin {
  return {
    name: 'margin:seo-pages',
    enforce: 'post',
    transformIndexHtml(html, ctx) {
      // In dev, render the tool page for the URL being served, so
      // `/merge-pdf` can be checked without a build.
      const page = ctx.originalUrl ? toolPageForPath(ctx.originalUrl.split('?')[0]) : undefined
      const rendered = page ? renderTool(html, page) : renderHome(html)
      // In dev the styles arrive with the scripts, after the page's text has
      // been drawn without them. A build links the stylesheet by itself.
      return ctx.server
        ? rendered.replace('</head>', '<link rel="stylesheet" href="/src/app/styles/tokens.css"></head>')
        : rendered
    },
    generateBundle(_options, bundle) {
      const index = bundle['index.html']
      if (!index || index.type !== 'asset') throw new Error('seo: index.html missing from bundle')
      const html = String(index.source)
      for (const page of TOOL_PAGES) {
        this.emitFile({ type: 'asset', fileName: `${page.slug}.html`, source: renderTool(html, page) })
      }
    },
    /**
     * `public/sitemap.xml` is committed so it is visible in the repo, and
     * rewritten here on every build so it cannot drift from the page list.
     * `test/seo/pages.test.ts` fails if the committed copy is stale.
     */
    buildStart() {
      const file = fileURLToPath(new URL('./public/sitemap.xml', import.meta.url))
      const xml = renderSitemap()
      if (!existsSync(file) || readFileSync(file, 'utf8') !== xml) writeFileSync(file, xml)
    },
  }
}

/**
 * The OCR engine and its language data, served from our own origin.
 *
 * The library's defaults fetch all of it from a public CDN, which would
 * tell a third party whenever somebody reads a scan. Copied out of
 * node_modules rather than committed, and outside `assets/`: nothing here
 * is loaded until the user asks for text to be recognised.
 */
function ocrAssets(): Plugin {
  const here = createRequire(import.meta.url)
  const engine = dirname(here.resolve('tesseract.js/package.json'))
  const core = dirname(createRequire(join(engine, 'package.json')).resolve('tesseract.js-core/package.json'))
  const files = new Map<string, string>([['worker.min.js', join(engine, 'dist/worker.min.js')]])
  for (const kind of ['', '-simd', '-relaxedsimd']) {
    const name = `tesseract-core${kind}-lstm.wasm.js`
    files.set(name, join(core, name))
  }
  for (const { code } of OCR_LANGUAGES) {
    const root = dirname(here.resolve(`@tesseract.js-data/${code}/package.json`))
    files.set(`${code}.traineddata.gz`, join(root, `4.0.0_best_int/${code}.traineddata.gz`))
  }
  const base = `ocr/${OCR_ENGINE_VERSION}/`
  return {
    name: 'margin:ocr-assets',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = (req.url ?? '').split('?')[0]!
        const file = path.startsWith(`/${base}`) ? files.get(path.slice(base.length + 1)) : undefined
        if (!file) return next()
        res.setHeader('Content-Type', file.endsWith('.js') ? 'text/javascript' : 'application/gzip')
        res.end(readFileSync(file))
      })
    },
    generateBundle() {
      for (const [name, file] of files) {
        this.emitFile({ type: 'asset', fileName: base + name, source: readFileSync(file) })
      }
    },
  }
}

/**
 * Brand colours for the manifest, as hex.
 *
 * The tokens in `src/app/styles/tokens.css` are authored in oklch, which
 * the manifest spec does not guarantee a consumer understands -- an Android
 * launcher that cannot parse the splash colour falls back to white, which
 * is exactly the flash `background_color` exists to prevent. These are the
 * sRGB values of `--color-accent` (light) and `--color-canvas` (light).
 */
const THEME_COLOR = '#3c5cdd'
const BACKGROUND_COLOR = '#f4f4f6'

export default defineConfig({
  plugins: [
    vue(),
    tailwindcss(),
    seoPages(),
    ocrAssets(),
    VitePWA({
      /**
       * `prompt`, not `autoUpdate`: `autoUpdate` reloads the moment a new
       * worker is ready, under whatever document is open. The app takes
       * the update itself instead, when no document is open -- see
       * `src/features/pwa/AutoUpdate.vue`.
       */
      registerType: 'prompt',
      /**
       * The registration is written by hand in `src/main.ts` rather than
       * injected into index.html, so it goes through the same bundle, the
       * same error handling and the same tests as everything else.
       */
      injectRegister: false,
      /** Not matched by `globPatterns` below, but still needed offline. */
      includeAssets: ['favicon.svg', 'icons/apple-touch-icon-180.png'],
      manifest: {
        name: 'get-margin — PDF editor',
        short_name: 'get-margin',
        description:
          'Read, annotate, reorder and export PDFs. Files are processed in your browser and never uploaded.',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'any',
        theme_color: THEME_COLOR,
        background_color: BACKGROUND_COLOR,
        categories: ['productivity', 'utilities'],
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          /**
           * Android crops icons to a device-chosen shape and only the
           * middle 80% is guaranteed to survive. Without this entry it
           * crops the square one and takes the corners off the mark.
           */
          {
            src: 'icons/maskable-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
        /**
         * What makes the OS offer this app in "Open with" for a PDF.
         * Chromium desktop only today; other browsers ignore the field.
         * The handoff is consumed in `src/lib/pwa/launchQueue.ts`.
         */
        file_handlers: [
          {
            action: '/',
            accept: { 'application/pdf': ['.pdf'] },
          },
        ],
        /**
         * Reuse the window that is already open rather than starting a
         * second copy: two tabs of this editor on the same file would keep
         * two independent edit histories and two autosave writers racing
         * for the same IndexedDB record.
         */
        launch_handler: { client_mode: 'navigate-existing' },
      },
      workbox: {
        /**
         * THE SHELL ONLY -- about 800 KB gzipped of JS, CSS and HTML.
         *
         * The precache is downloaded in full before the app works offline,
         * so its contents are a budget rather than a preference. MuPDF's
         * wasm is 10 MB and the bundled fonts are another 1.6 MB; putting
         * either here would turn every first visit into a multi-megabyte
         * download for capability the visitor has not asked for yet. Both
         * are cached at runtime instead, on first use, when the user is
         * already paying that cost. `e2e/pwa.spec.ts` holds this line.
         */
        globPatterns: ['**/*.{js,css,html}'],
        /** The OCR engine is megabytes of .js most visitors never use. */
        globIgnores: ['ocr/**'],
        /**
         * Take control of the page that just registered us, instead of
         * waiting for the next navigation.
         *
         * Safe precisely because `skipWaiting` stays false: this claims
         * clients that no service worker was controlling, which only ever
         * happens on a FIRST visit -- there is no older version to swap
         * out from under anyone. Without it the app is not actually
         * available offline until the user happens to reload once, and
         * "install it, then close your laptop, then find it doesn't open"
         * is the failure this whole feature exists to prevent.
         */
        clientsClaim: true,
        /**
         * Offline navigation for a single-page app: any URL the user
         * reloads must resolve to the cached shell, because there is no
         * server to route it when the network is gone.
         */
        navigateFallback: 'index.html',
        runtimeCaching: [
          {
            // The OCR engine and languages: the version is in the path.
            // Its own cache, so it cannot push MuPDF out of the one below.
            urlPattern: ({ url }) => url.pathname.startsWith('/ocr/'),
            handler: 'CacheFirst',
            options: {
              cacheName: 'margin-ocr',
              expiration: { maxEntries: 8 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            // MuPDF. Immutable and content-hashed, so once it is cached
            // there is never a reason to revalidate it over the network.
            urlPattern: ({ url }) => url.pathname.endsWith('.wasm'),
            handler: 'CacheFirst',
            options: {
              cacheName: 'margin-wasm',
              // Two: a build deployed while a tab is open leaves the old
              // hash in use until that tab reloads.
              expiration: { maxEntries: 2 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            // The bundled TrueType faces, fetched by `lib/fonts.ts` only
            // when a document actually uses one.
            urlPattern: ({ url }) => url.pathname.startsWith('/fonts/'),
            handler: 'CacheFirst',
            options: {
              cacheName: 'margin-fonts',
              expiration: { maxEntries: 40, maxAgeSeconds: 60 * 60 * 24 * 365 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
      /**
       * No service worker in `vite dev`. A cache sitting in front of the
       * dev server serves yesterday's module to today's edit, and the time
       * lost to that is never spent debugging the thing you were debugging.
       * Verify the PWA against `pnpm build && pnpm preview`, which is what
       * `e2e/pwa.spec.ts` does.
       */
      devOptions: { enabled: false },
    }),
  ],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  worker: { format: 'es' },
  optimizeDeps: {
    // A WASM package must not be pre-bundled — esbuild mangles its loader.
    exclude: ['mupdf'],
  },
  build: {
    target: 'es2022',
    // About 13 KB less, gzipped, than the default. It takes a few seconds more.
    minify: 'terser',
    rollupOptions: {
      treeshake: {
        // MuPDF runs in the worker. The page uses small helpers that stand in
        // the same files as code that needs it, and importing MuPDF is enough
        // to load all 10 MB, unless told that an unused import may go.
        moduleSideEffects: (id) => !id.includes('/node_modules/mupdf/'),
      },
    },
  },
})
