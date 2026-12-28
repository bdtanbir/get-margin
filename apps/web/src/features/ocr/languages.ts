/** In the assets' path, so a new engine is never served from an old cache. */
export const OCR_ENGINE_VERSION = '7.0.0'

export type OcrLanguage = 'eng' | 'ben'

/** What can be recognised. `mb` is the download, for telling the user. */
export const OCR_LANGUAGES: Array<{ code: OcrLanguage; label: string; mb: number }> = [
  { code: 'eng', label: 'English', mb: 3 },
  { code: 'ben', label: 'বাংলা (Bangla)', mb: 1.4 },
]
export const OCR_ENGINE_MB = 1.5
