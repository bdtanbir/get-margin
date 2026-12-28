import { watch } from 'vue'
import { useAutosaveStore } from '@/stores/autosave'
import { useDocumentStore } from '@/stores/document'
import { useEditsStore } from '@/stores/edits'
import { useDialogsStore } from '@/stores/dialogs'
import { useToolsStore } from '@/stores/tools'
import { toolPageForPath } from './pages'

/**
 * Two things the static SEO content needs from the running app.
 *
 * 1. `data-doc-open` on <html> while a document is open. The explanatory
 *    text after #app is hidden by it, and the page stops scrolling, so the
 *    editor looks exactly as it did before that content existed
 *    (tokens.css). Set with `flush: 'sync'` so it lands before the shell's
 *    first render rather than one frame after.
 *
 * 2. The landing page's action, run ONCE on the first open: someone who
 *    arrived on /compress-pdf gets the compress panel, /sign-pdf the
 *    signature tool, and so on. Only once, so closing that panel and
 *    opening another file does not keep pushing it back at them.
 *
 *    Reading a scan waits for the restore question. It changes the document,
 *    and the save that follows would replace the earlier work before anybody
 *    had said whether they wanted it.
 */
export function useLandingPage(): void {
  const doc = useDocumentStore()
  const dialogs = useDialogsStore()
  const tools = useToolsStore()
  const autosave = useAutosaveStore()
  const edits = useEditsStore()
  let action = toolPageForPath(location.pathname)?.landing

  watch(
    () => doc.isReady,
    (ready) => {
      document.documentElement.toggleAttribute('data-doc-open', ready)
      if (!ready || !action || (action.kind === 'dialog' && action.id === 'ocr')) return
      const a = action
      action = undefined
      if (a.kind === 'dialog') dialogs.show(a.id)
      else tools.setTool(a.id)
    },
    { immediate: true, flush: 'sync' },
  )

  // NOT sync: the document is ready a moment before the look for earlier
  // work begins, and this must see both.
  watch(() => doc.isReady && !autosave.unsettled, (free) => {
    if (!free || !action) return
    action = undefined
    if (Object.keys(edits.doc.ocr ?? {}).length === 0) dialogs.show('ocr')
  })
}
