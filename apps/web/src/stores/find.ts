import { defineStore } from 'pinia'
import { ref, computed, shallowRef } from 'vue'
import { ocrKey, type Match, type SourceId } from '@margin/pdf-core'
import { useEditsStore } from '@/stores/edits'
import { getPdfClient } from '@/workers/pdfClient'

/** `page` is the page's place in its own file, `sourceId` says which file. */
export type PageMatch = { page: number; sourceId?: SourceId } & Match

export function isOnPage(match: Pick<PageMatch, 'page' | 'sourceId'>, page: { sourceId: SourceId; sourceIndex: number }): boolean {
  return match.page === page.sourceIndex && (match.sourceId === undefined || match.sourceId === page.sourceId)
}

/** The same words in the same place, whichever search found them. */
export const placeOf = (m: PageMatch): string => `${m.sourceId ?? ''}:${m.page}:${m.lineIndex}:${m.start}`

/**
 * Find state: the query, its matches, and which one is current.
 *
 * Separate from the text-selection store because these are different
 * things: a selection is something the user made with a pointer and can
 * act on, while a match is something the document contains. Conflating
 * them would make "next match" quietly change what a markup tool would
 * annotate.
 */
export const useFindStore = defineStore('find', () => {
  const query = ref('')
  const caseSensitive = ref(false)
  const wholeWord = ref(false)
  // shallowRef: the matches are plain frozen data from the worker and
  // deep-wrapping every quad of every match would cost more than it buys.
  const matches = shallowRef<PageMatch[]>([])
  const current = ref(0)
  const searching = ref(false)
  const capped = ref(false)

  const count = computed(() => matches.value.length)
  const active = computed<PageMatch | undefined>(() => matches.value[current.value])

  /** Matches on one page, for the highlight layer. */
  function onPage(page: { sourceId: SourceId; sourceIndex: number }): PageMatch[] {
    return matches.value.filter((m) => isOnPage(m, page))
  }

  /** The document's pages in order, each once: a page listed twice is searched once. */
  function pages(): Array<{ sourceId: SourceId; sourceIndex: number }> {
    const { pageOrder, pages } = useEditsStore().doc
    const list = new Map<string, { sourceId: SourceId; sourceIndex: number }>()
    for (const id of pageOrder) {
      const page = pages[id]
      if (page) list.set(ocrKey(page.sourceId, page.sourceIndex), { sourceId: page.sourceId, sourceIndex: page.sourceIndex })
    }
    return [...list.values()]
  }

  let token = 0

  /**
   * `keepPlace` is for a document that changed under a search already made:
   * whoever is on match 7 stays on it.
   */
  async function search(keepPlace = false): Promise<void> {
    const mine = ++token
    const q = query.value
    if (q === '') {
      matches.value = []
      current.value = 0
      capped.value = false
      return
    }

    searching.value = true
    try {
      const result = await getPdfClient().find(q, {
        caseSensitive: caseSensitive.value,
        wholeWord: wholeWord.value,
      }, undefined, pages())
      // A slower earlier search must not overwrite a faster later one --
      // typing produces overlapping requests, and the last query typed is
      // the one the user is looking at.
      if (mine !== token) return
      const place = keepPlace && active.value ? placeOf(active.value) : undefined
      matches.value = result.matches
      capped.value = result.capped
      current.value = place ? Math.max(0, result.matches.findIndex((m) => placeOf(m) === place)) : 0
    } catch {
      if (mine !== token) return
      matches.value = []
      capped.value = false
    } finally {
      if (mine === token) searching.value = false
    }
  }

  /** Wrap around: the end of the document is not the end of the search. */
  function next(): void {
    if (matches.value.length === 0) return
    current.value = (current.value + 1) % matches.value.length
  }

  function previous(): void {
    if (matches.value.length === 0) return
    current.value = (current.value - 1 + matches.value.length) % matches.value.length
  }

  function clear(): void {
    token++
    query.value = ''
    matches.value = []
    current.value = 0
    capped.value = false
    searching.value = false
  }

  return {
    query,
    caseSensitive,
    wholeWord,
    matches: computed(() => matches.value),
    current: computed(() => current.value),
    count,
    active,
    searching: computed(() => searching.value),
    capped: computed(() => capped.value),
    onPage,
    search,
    next,
    previous,
    clear,
  }
})
