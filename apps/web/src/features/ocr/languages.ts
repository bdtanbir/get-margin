/** In the assets' path, so a new engine is never served from an old cache. */
export const OCR_ENGINE_VERSION = '7.0.0'

export type OcrLanguage = 'eng' | 'ben'

/** What can be recognised. `mb` is the download, for telling the user. */
export const OCR_LANGUAGES: Array<{ code: OcrLanguage; label: string; mb: number }> = [
  { code: 'eng', label: 'English', mb: 3 },
  { code: 'ben', label: 'বাংলা (Bangla)', mb: 1.4 },
]
export const OCR_ENGINE_MB = 1.5

const LAST_LANGUAGES = 'margin.ocr.languages'

/** What was chosen last time; first time, English and the reader's own language. */
export function startingLanguages(): OcrLanguage[] {
  const known = OCR_LANGUAGES.map((l) => l.code)
  try {
    const last = (localStorage.getItem(LAST_LANGUAGES) ?? '').split('+')
    const kept = known.filter((c) => last.includes(c))
    if (kept.length > 0) return kept
  } catch { /* Storage can be switched off. */ }
  return navigator.languages?.some((l) => l.toLowerCase().startsWith('bn')) ? ['eng', 'ben'] : ['eng']
}

export function rememberLanguages(languages: OcrLanguage[]): void {
  try { localStorage.setItem(LAST_LANGUAGES, languages.join('+')) } catch { /* As above. */ }
}
