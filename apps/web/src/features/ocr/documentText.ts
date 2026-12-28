import { useEditsStore } from '@/stores/edits'
import { useDocumentStore } from '@/stores/document'
import { getPdfClient } from '@/workers/pdfClient'
import { downloadBytes } from '@/lib/exportFile'

/** Every page's text, in document order, as a plain text file. */
export async function downloadDocumentText(): Promise<void> {
  const edits = useEditsStore()
  const doc = useDocumentStore()
  const pages: string[] = []
  for (const id of doc.pageOrder) {
    const page = edits.doc.pages[id]
    if (!page) continue
    const { lines } = await getPdfClient().quadIndex(page.sourceId, page.sourceIndex)
    pages.push(lines.map((l) => l.text.trimEnd()).filter((t) => t !== '').join('\n'))
  }
  const base = doc.fileName.replace(/\.pdf$/i, '') || 'document'
  // The mark at the front is what makes Notepad and Excel read Bangla.
  downloadBytes(new TextEncoder().encode(`\uFEFF${pages.join('\n\n')}\n`), `${base}.txt`, 'text/plain')
}
