/**
 * The crawlable pages: one per real tool, plus the homepage.
 *
 * PURE DATA, no Vue and no stores. It is imported twice: by `vite.config.ts`
 * at build time, to write `/<slug>.html` and `sitemap.xml`, and by the app at
 * run time, so the drop zone's heading and the action taken once a file is
 * open match the page the visitor landed on. One list means the sitemap, the
 * prerendered pages and the running app cannot disagree about which tool
 * pages exist.
 *
 * Every page here is backed by a feature the editor really has. There is no
 * PDF-to-Word, Word-to-PDF or JPG-to-PDF page because the app does not do
 * those, and a page promising them would be a lie to the visitor.
 *
 * Copy rule: "files never leave your device" is TRUE -- documents are
 * processed by MuPDF compiled to WebAssembly inside a Web Worker, and the
 * only optional upload path (the conversion API) is unconfigured and not
 * mounted in the UI. If that ever changes, the privacy copy must too.
 */

export const SITE_URL = 'https://pdf.tanbirahmod.com'
export const SITE_NAME = 'PDF Tools by Tanbir'

/** What the app does once a file is open, when it arrived on a tool page. */
export type LandingAction =
  | { kind: 'dialog'; id: 'compress' | 'images' | 'protect' | 'stamp' | 'ocr' }
  | { kind: 'tool'; id: 'signature' | 'redact' | 'crop' | 'highlight' | 'patch' | 'field' }

export type Faq = { q: string; a: string }

export type ToolPage = {
  slug: string
  /** Short name, used in the tools grid and related links. */
  name: string
  /** "merge PDF files": completes "free to …" and "use this site to …". */
  task: string
  /** The <h1>, also shown as the drop zone heading. */
  h1: string
  /** One line under the drop zone heading. */
  tagline: string
  title: string
  /** 150–160 characters, checked by test/seo/pages.test.ts. */
  description: string
  /** One sentence for the tools grid on the homepage. */
  blurb: string
  intro: string
  about: string
  /** One practical tip, shown under the steps. */
  tip: string
  steps: string[]
  faq: Faq[]
  related: string[]
  priority: number
  landing?: LandingAction
}

/** The limits, as the editor enforces them in `lib/limits.ts`. */
const LIMITS = 'up to 150 MB and 800 pages per file'

const PRIVACY_FAQ: Faq = {
  q: 'Are my files uploaded to a server?',
  a: 'No. The PDF is opened and processed inside your browser tab by a PDF engine that runs on your own device. Nothing is sent to a server, so the file never leaves your computer or phone.',
}

const LIMIT_FAQ: Faq = {
  q: 'Is there a file size limit?',
  a: `The editor handles PDFs ${LIMITS}. Because the work happens on your device, very large files are limited mostly by your device’s memory.`,
}

function freeFaq(what: string): Faq {
  return {
    q: `Is it really free to ${what}?`,
    a: `Yes. It is completely free, with no signup, no account, no watermark on the result and no daily limit on how many files you work with.`,
  }
}

function why(task: string): string {
  return `Why use this site to ${task}? It is free, there is nothing to sign up for, and no watermark is added to your file. Your document is processed entirely in your browser, so it is never uploaded anywhere — a real advantage for contracts, IDs and anything else you would rather keep to yourself. It works on Windows, Mac, Linux, Android and iPhone without installing anything.`
}

export const TOOL_PAGES: ToolPage[] = [
  {
    slug: 'edit-pdf',
    name: 'Edit PDF',
    task: 'edit a PDF',
    h1: 'Edit PDF online, free',
    tagline: 'Change the text a PDF already has, add your own, and export.',
    title: 'Edit PDF Online Free – Change Text in a PDF | PDF Tools',
    description: 'Edit PDF text online for free. Rewrite existing lines in their original font, add text, images and shapes. No signup, no watermark, files stay on your device.',
    blurb: 'Rewrite existing text in its own font, or add text, images and shapes.',
    intro: 'This free PDF editor lets you change the words a PDF already contains, not just type over the top of them.',
    about: 'Click any line of the document’s own text and it becomes editable, keeping its font, weight, size and colour, with the background behind it matched so the change does not show. You can also add new text boxes, images, rectangles, lines, arrows and freehand drawing, then download an ordinary PDF that opens in any reader.',
    tip: 'Tip: double-click any line while using the Select tool to jump straight into editing it, with the words already highlighted so you can simply type over them. Every change can be undone until you download.',
    steps: [
      'Choose a PDF from your device, or drag it onto the page.',
      'Pick the Edit text tool and click the line you want to change.',
      'Type the new wording, or adjust the font, size and colour in the inspector.',
      'Click Download to save the edited PDF.',
    ],
    faq: [
      freeFaq('edit a PDF'),
      { q: 'Can I change text that is already in the PDF?', a: 'Yes. The Edit text tool rewrites a line in place and keeps its original font where the file allows it. To add a new line that was never there, use the Text tool instead.' },
      PRIVACY_FAQ,
      { q: 'Does it work on scanned PDFs?', a: 'Yes, for scans in English or Bangla. Choose Recognize text first: it reads the words in the picture on your own device. You can then search and copy them, and rewrite any line that is level.' },
    ],
    related: ['ocr-pdf', 'sign-pdf', 'annotate-pdf', 'redact-pdf', 'fill-pdf-form'],
    priority: 0.9,
    landing: { kind: 'tool', id: 'patch' },
  },
  {
    slug: 'merge-pdf',
    name: 'Merge PDF',
    task: 'merge PDF files',
    h1: 'Merge PDF files online, free',
    tagline: 'Combine several PDFs into one file, in the order you choose.',
    title: 'Merge PDF Online Free – Combine PDF Files | PDF Tools',
    description: 'Merge PDF files online for free. Combine several PDFs into one document and drag pages into the right order. No signup, no watermark, files never uploaded.',
    blurb: 'Combine several PDFs into one and put the pages in order.',
    intro: 'Merging PDFs here takes a few clicks: open one file, add the others, arrange the pages and download a single combined PDF.',
    about: 'Every page of every file you add appears in the page panel, where you can drag pages into the order you want, rotate the ones that are sideways and delete the ones you do not need before saving. Text, links and form fields from each file are carried into the merged document rather than flattened into pictures.',
    tip: 'Tip: open the file you want at the front first, then add the rest. You can still drag any page anywhere afterwards, and number the merged pages from the stamp panel before saving.',
    steps: [
      'Choose the first PDF from your device.',
      'In the page panel, click “Add PDF” to append each of the other files.',
      'Drag pages to reorder them, and remove any you do not want.',
      'Click Download to save one merged PDF.',
    ],
    faq: [
      freeFaq('merge PDF files'),
      { q: 'How many PDFs can I merge at once?', a: 'As many as you like, up to a combined 300 MB of source files. Each individual file can be up to 150 MB and 800 pages.' },
      PRIVACY_FAQ,
      { q: 'Can I change the page order after merging?', a: 'Yes. Drag pages in the page panel to reorder them before you download. You can also rotate or delete individual pages.' },
    ],
    related: ['split-pdf', 'organize-pdf', 'compress-pdf', 'rotate-pdf', 'add-page-numbers'],
    priority: 0.9,
  },
  {
    slug: 'split-pdf',
    name: 'Split PDF',
    task: 'split a PDF',
    h1: 'Split PDF online, free',
    tagline: 'Split a PDF into several files, or extract just the pages you need.',
    title: 'Split PDF Online Free – Extract Pages from PDF | PDF Tools',
    description: 'Split a PDF online for free. Extract a page range or break one document into several smaller PDFs right in your browser. No signup, no watermark, no upload.',
    blurb: 'Break a PDF into parts, or extract a range of pages.',
    intro: 'Split a long PDF into separate files, or pull out only the pages you need, without installing anything.',
    about: 'Type the page ranges you want — for example 1-3, 5, 8-10 — and the splitter writes each range as its own PDF. When several files are produced they are bundled into one ZIP download, so you get everything in one go. The original document is left untouched, and the extracted pages keep their text, links and quality.',
    tip: 'Tip: every comma-separated range becomes its own file, so 1-3, 4-6 gives you two PDFs. To pull just one section out of a long document, enter a single range such as 4-9.',
    steps: [
      'Choose the PDF you want to split.',
      'Click the scissors button (Split or extract) at the top of the page panel.',
      'Enter the page ranges to extract, one file per range.',
      'Download the new PDF, or a ZIP of all the parts.',
    ],
    faq: [
      freeFaq('split a PDF'),
      { q: 'Can I extract a single page from a PDF?', a: 'Yes. Enter just that page number as the range and you get a one-page PDF.' },
      PRIVACY_FAQ,
      LIMIT_FAQ,
    ],
    related: ['merge-pdf', 'organize-pdf', 'delete-pdf-pages', 'pdf-to-jpg', 'compress-pdf'],
    priority: 0.9,
  },
  {
    slug: 'compress-pdf',
    name: 'Compress PDF',
    task: 'compress a PDF',
    h1: 'Compress PDF online, free',
    tagline: 'Make a PDF smaller for email and uploads.',
    title: 'Compress PDF Online Free – Reduce PDF File Size | PDF Tools',
    description: 'Compress PDF files online for free. Reduce PDF size for email and upload forms with three quality levels. No signup, no watermark, and no file upload.',
    blurb: 'Reduce file size for email and upload forms.',
    intro: 'A PDF that is too big to email or attach to a form can usually be made much smaller without visibly changing it.',
    about: 'The compressor re-encodes the photographs inside your PDF at a lower quality. Choose Light for a barely visible change, Balanced for files you plan to share or email, or Smallest when size matters more than photo sharpness. Text stays crisp and searchable because only pictures are recompressed, and you see the new size before you download.',
    tip: 'Tip: start with Balanced. Scanned documents and files full of photos shrink the most, while a PDF that is mostly plain text is usually small already and may change very little.',
    steps: [
      'Choose the PDF you want to make smaller.',
      'The compression panel opens: pick Light, Balanced or Smallest.',
      'Wait a moment while the file is compressed on your device.',
      'Download the smaller PDF.',
    ],
    faq: [
      freeFaq('compress a PDF'),
      { q: 'Will compression make my text blurry?', a: 'No. Text and vector graphics are kept as they are; only the images inside the PDF are recompressed. The Smallest setting can visibly soften photos.' },
      PRIVACY_FAQ,
      LIMIT_FAQ,
    ],
    related: ['merge-pdf', 'split-pdf', 'pdf-to-jpg', 'protect-pdf', 'edit-pdf'],
    priority: 0.9,
    landing: { kind: 'dialog', id: 'compress' },
  },
  {
    slug: 'ocr-pdf',
    name: 'OCR PDF',
    task: 'OCR a PDF',
    h1: 'OCR PDF online, free',
    tagline: 'Turn a scanned PDF into text you can search, copy and edit.',
    title: 'OCR PDF Online Free – Make a Scanned PDF Searchable | PDF Tools',
    description: 'OCR scanned PDFs online for free, in English and Bangla. Search, copy and edit the text, or save a searchable PDF. No signup, no watermark, no file upload.',
    blurb: 'Read the text in a scan so you can search, copy and edit it.',
    intro: 'A scanned PDF is a set of pictures, so you cannot search it or copy from it. OCR reads the words in those pictures and turns them into real text.',
    about: 'The page looks the same afterwards, with the text placed invisibly over the scan. English, Bangla and pages that mix the two are supported, and tilted or sideways pages are straightened for reading. You can then find a word, copy a paragraph, rewrite a level line, redact a name, or save everything as a plain text file.',
    tip: 'Tip: recognition is never perfect. Words it was unsure of are offered to you one by one beside the picture, but it can also be wrong without knowing, so check names, dates and amounts yourself.',
    steps: [
      'Choose a scanned PDF from your device.',
      'Pick the language in the scan and the pages to read, then click Recognize.',
      'Search, copy or edit the text, and check any doubtful words.',
      'Click Download to save a searchable PDF.',
    ],
    faq: [
      freeFaq('OCR a PDF'),
      { q: 'Is my scan uploaded to be read?', a: 'No. The text recognizer runs on your own device. The first time you use it, your browser downloads the recognizer itself, about 6 MB for English and Bangla. Your PDF is not sent anywhere.' },
      { q: 'How accurate is it?', a: 'It depends on the scan. Clean, sharp print reads best; faint, blurred or low-resolution pages contain more mistakes. It is made for printed text, not handwriting.' },
      { q: 'Can I edit the text in a scanned PDF?', a: 'Yes, on lines that are level. The new words are drawn over the old ones in the picture, which stay in the file underneath. To remove something private, use Redact instead: it erases that part of the scan.' },
    ],
    related: ['edit-pdf', 'redact-pdf', 'rotate-pdf', 'pdf-to-jpg', 'compress-pdf'],
    priority: 0.8,
    landing: { kind: 'dialog', id: 'ocr' },
  },
  {
    slug: 'pdf-to-jpg',
    name: 'PDF to JPG',
    task: 'convert a PDF to JPG',
    h1: 'Convert PDF to JPG online, free',
    tagline: 'Save every page of a PDF as a JPG or PNG image.',
    title: 'PDF to JPG Online Free – Convert PDF Pages to Images | PDF Tools',
    description: 'Convert PDF to JPG online for free. Save pages as JPG or PNG images at the quality you choose, right in your browser. No signup, no watermark, no file upload.',
    blurb: 'Save PDF pages as JPG or PNG images.',
    intro: 'Turn the pages of a PDF into images you can post, paste into a slide or send in a chat.',
    about: 'Pick JPEG for smaller files that suit photos and sharing, or PNG for larger files with sharper text. Choose the image quality and which pages to export, and each page is rendered to its own image. Several pages download together as one ZIP file, so you do not have to save them one by one.',
    tip: 'Tip: pick a higher quality setting when you need to print the images or zoom in on small text, and a lower one when the pictures are only going into a chat, an email or a web page.',
    steps: [
      'Choose the PDF you want to convert.',
      'The export panel opens: choose JPEG or PNG and the quality.',
      'Pick which pages to export, or keep all of them.',
      'Download the image, or a ZIP of every page.',
    ],
    faq: [
      freeFaq('convert a PDF to JPG'),
      { q: 'Can I convert to PNG instead of JPG?', a: 'Yes. Choose PNG in the export panel. PNG files are larger but keep text sharper, which suits documents and screenshots.' },
      PRIVACY_FAQ,
      { q: 'Can I convert only some pages?', a: 'Yes. Enter the pages you want in the export panel, for example 1-3 or 2, 5, 9.' },
    ],
    related: ['compress-pdf', 'split-pdf', 'crop-pdf', 'rotate-pdf', 'edit-pdf'],
    priority: 0.8,
    landing: { kind: 'dialog', id: 'images' },
  },
  {
    slug: 'rotate-pdf',
    name: 'Rotate PDF',
    task: 'rotate a PDF',
    h1: 'Rotate PDF pages online, free',
    tagline: 'Turn sideways or upside-down pages the right way round.',
    title: 'Rotate PDF Online Free – Turn PDF Pages | PDF Tools',
    description: 'Rotate PDF pages online for free. Turn one page or many left or right and save the PDF the right way up. No signup, no watermark, works fully in your browser.',
    blurb: 'Turn sideways or upside-down pages the right way round.',
    intro: 'Scanned a page sideways, or received a document with one landscape page upside down? Fix it in seconds.',
    about: 'Select one page, a few pages or all of them in the page panel and rotate them left or right in 90-degree steps. The rotation is saved into the PDF itself, so the pages open the right way in every viewer, on every device, and stay that way when you print or share the file. Undo is always one click away if you turn the wrong page.',
    tip: 'Tip: to fix a whole scanned document at once, select every page before rotating. Pages that were already upright can be turned back individually afterwards, and nothing is saved until you download.',
    steps: [
      'Choose the PDF with the pages you want to turn.',
      'In the page panel, select the pages to rotate.',
      'Click Rotate left or Rotate right until they are upright.',
      'Download the corrected PDF.',
    ],
    faq: [
      freeFaq('rotate a PDF'),
      { q: 'Can I rotate just one page?', a: 'Yes. Select only that page in the page panel and rotate it; the rest of the document stays as it is.' },
      PRIVACY_FAQ,
      LIMIT_FAQ,
    ],
    related: ['organize-pdf', 'delete-pdf-pages', 'merge-pdf', 'crop-pdf', 'split-pdf'],
    priority: 0.8,
  },
  {
    slug: 'organize-pdf',
    name: 'Organize PDF',
    task: 'reorder PDF pages',
    h1: 'Organize PDF pages online, free',
    tagline: 'Reorder, rotate and remove pages, then save.',
    title: 'Organize PDF Online Free – Reorder PDF Pages | PDF Tools',
    description: 'Organize PDF pages online for free. Drag pages into a new order, rotate or delete them, and save the rearranged PDF. No signup, no watermark, no upload needed.',
    blurb: 'Drag pages into a new order, rotate or remove them.',
    intro: 'Put the pages of a PDF in the order you need by dragging their thumbnails.',
    about: 'The page panel shows a thumbnail of every page. Drag a page to move it, select several to move them together, and rotate or delete pages as you go. You can also add pages from another PDF and slot them in wherever they belong. When the order is right, download the rearranged document as a normal PDF with its text and links intact.',
    tip: 'Tip: hold Shift or Ctrl/Cmd while clicking thumbnails to select several pages, then drag them together. This is the quickest way to move a whole chapter or section of a long document.',
    steps: [
      'Choose the PDF you want to rearrange.',
      'Drag page thumbnails in the page panel into the new order.',
      'Rotate or delete any pages that need it.',
      'Download the reorganized PDF.',
    ],
    faq: [
      freeFaq('reorder PDF pages'),
      { q: 'Can I undo a change?', a: 'Yes. Every move, rotation and deletion can be undone with the Undo button or Ctrl/Cmd+Z until you close the file.' },
      PRIVACY_FAQ,
      LIMIT_FAQ,
    ],
    related: ['merge-pdf', 'rotate-pdf', 'delete-pdf-pages', 'split-pdf', 'add-page-numbers'],
    priority: 0.8,
  },
  {
    slug: 'delete-pdf-pages',
    name: 'Delete PDF pages',
    task: 'delete pages from a PDF',
    h1: 'Delete pages from a PDF, free',
    tagline: 'Remove blank, duplicate or unwanted pages.',
    title: 'Delete PDF Pages Online Free – Remove Pages | PDF Tools',
    description: 'Delete pages from a PDF online for free. Remove blank, duplicate or unwanted pages and save a clean copy in seconds. No signup, no watermark, no upload.',
    blurb: 'Remove blank, duplicate or unwanted pages.',
    intro: 'Remove the pages you do not need — a blank scan, a duplicate, a cover sheet — and keep the rest.',
    about: 'Select pages in the page panel and delete them, one at a time or many at once. The thumbnails make it easy to see exactly what you are removing, and deleting a page by mistake can be undone instantly. When you download, the deleted pages are genuinely gone from the new file rather than hidden, and the remaining pages keep their text and quality.',
    tip: 'Tip: if you only want to keep a few pages from a very long document, it can be quicker to use Split PDF and extract the pages you need instead of deleting all the others.',
    steps: [
      'Choose the PDF you want to trim.',
      'Select the unwanted pages in the page panel.',
      'Click Delete to remove them.',
      'Download the PDF without those pages.',
    ],
    faq: [
      freeFaq('delete pages from a PDF'),
      { q: 'Can I delete several pages at once?', a: 'Yes. Select all the pages you want to remove in the page panel and delete them in one step.' },
      PRIVACY_FAQ,
      LIMIT_FAQ,
    ],
    related: ['organize-pdf', 'split-pdf', 'rotate-pdf', 'merge-pdf', 'compress-pdf'],
    priority: 0.7,
  },
  {
    slug: 'sign-pdf',
    name: 'Sign PDF',
    task: 'sign a PDF',
    h1: 'Sign PDF online, free',
    tagline: 'Draw, type or upload your signature and place it on the page.',
    title: 'Sign PDF Online Free – Add Signature to PDF | PDF Tools',
    description: 'Sign a PDF online for free. Draw, type or upload your signature and place it anywhere on the document. No signup, no watermark, and the file is never uploaded.',
    blurb: 'Draw, type or upload a signature and place it on the page.',
    intro: 'Add your signature to a contract, form or letter without printing and scanning it.',
    about: 'Draw your signature with a mouse, trackpad or finger, type your name in a handwriting font, or upload a photo of your signature — the background is removed automatically. Place it on the page, resize it, and add the date or your initials with the text tool. Your signature is only kept on this device if you tick the box that says so.',
    tip: 'Tip: if you upload a photo of a signature written on paper, use dark ink on plain white paper in good light. The background is then removed cleanly and the signature looks natural on the page.',
    steps: [
      'Choose the PDF you need to sign.',
      'The Signature tool opens: draw, type or upload your signature.',
      'Place it on the page and drag a corner to resize it.',
      'Download the signed PDF.',
    ],
    faq: [
      freeFaq('sign a PDF'),
      { q: 'Is my signature saved?', a: 'Only if you choose to. By default a signature is not kept on the device, so signing on a borrowed computer does not leave it behind.' },
      PRIVACY_FAQ,
      { q: 'Is this a certified digital signature?', a: 'No. It places an image of your signature, which is what most everyday forms ask for. It is not a cryptographic certificate-based signature.' },
    ],
    related: ['fill-pdf-form', 'edit-pdf', 'annotate-pdf', 'protect-pdf', 'merge-pdf'],
    priority: 0.8,
    landing: { kind: 'tool', id: 'signature' },
  },
  {
    slug: 'fill-pdf-form',
    name: 'Fill PDF form',
    task: 'fill in a PDF form',
    h1: 'Fill PDF forms online, free',
    tagline: 'Type into fillable forms, or add your own fields.',
    title: 'Fill PDF Form Online Free – Fillable PDF Editor | PDF Tools',
    description: 'Fill in PDF forms online for free. Type into fillable fields, tick checkboxes or add new form fields to any PDF. No signup, no watermark, no file upload.',
    blurb: 'Type into fillable fields, or add new form fields.',
    intro: 'Fill in an application, tax form or registration PDF right in your browser.',
    about: 'Fillable PDFs open with their fields ready to type into — text boxes, checkboxes, radio buttons, dropdowns and lists. For a form without fields, add your own with the Form field tool, or simply place text on the page. Turn on “Lock form answers” to flatten your answers into the page when you export, so they cannot be changed afterwards.',
    tip: 'Tip: press Tab to move from one field to the next, just as in a web form. If the form asks for a signature, the Signature tool lets you draw, type or upload one in the same session.',
    steps: [
      'Choose the PDF form.',
      'Click into each field and type your answers.',
      'Add a signature or extra text where it is needed.',
      'Download the completed form.',
    ],
    faq: [
      freeFaq('fill in a PDF form'),
      { q: 'What if my PDF has no fillable fields?', a: 'Use the Form field tool to add fields, or the Text tool to type directly onto the page wherever an answer goes.' },
      PRIVACY_FAQ,
      LIMIT_FAQ,
    ],
    related: ['sign-pdf', 'edit-pdf', 'protect-pdf', 'annotate-pdf', 'merge-pdf'],
    priority: 0.8,
    landing: { kind: 'tool', id: 'field' },
  },
  {
    slug: 'annotate-pdf',
    name: 'Annotate PDF',
    task: 'annotate a PDF',
    h1: 'Annotate and highlight PDF online, free',
    tagline: 'Highlight, underline, strike out, draw and comment.',
    title: 'Annotate PDF Online Free – Highlight & Mark Up PDF | PDF Tools',
    description: 'Annotate PDFs online for free. Highlight, underline and strike out text, draw freehand, add arrows, shapes and notes. No signup, no watermark, no file upload.',
    blurb: 'Highlight, underline, strike out, draw and add notes.',
    intro: 'Mark up a PDF the way you would on paper — then share a clean digital copy.',
    about: 'Drag across the document’s own words to highlight, underline or strike them out, in the colour you choose. Draw freehand ticks and circles, point at things with arrows, box them with rectangles and ellipses, and add text notes in the margin. Every mark is its own object, so you can move, restyle or delete it later without touching the rest.',
    tip: 'Tip: change the highlight colour in the inspector before you drag across the text, and use different colours for different kinds of comments so a reader can tell them apart at a glance.',
    steps: [
      'Choose the PDF you want to mark up.',
      'Pick Highlight, Underline, Strikeout, Draw or a shape from the toolbar.',
      'Drag across text or on the page to add each mark.',
      'Download the annotated PDF.',
    ],
    faq: [
      freeFaq('annotate a PDF'),
      { q: 'Will other PDF readers show my highlights?', a: 'Yes. The exported file is a standard PDF, so highlights and drawings appear in Acrobat, Preview, browsers and phone viewers.' },
      PRIVACY_FAQ,
      LIMIT_FAQ,
    ],
    related: ['edit-pdf', 'sign-pdf', 'redact-pdf', 'watermark-pdf', 'crop-pdf'],
    priority: 0.7,
    landing: { kind: 'tool', id: 'highlight' },
  },
  {
    slug: 'redact-pdf',
    name: 'Redact PDF',
    task: 'redact a PDF',
    h1: 'Redact PDF online, free',
    tagline: 'Permanently remove sensitive text from a PDF.',
    title: 'Redact PDF Online Free – Remove Sensitive Text | PDF Tools',
    description: 'Redact PDFs online for free. Permanently remove names, numbers and other sensitive text, not just cover them up. No signup, no watermark, files never uploaded.',
    blurb: 'Permanently remove sensitive text, not just cover it.',
    intro: 'Black boxes drawn over text often hide nothing — the words are still in the file. Real redaction removes them.',
    about: 'Drag across the text you want gone and it is marked for redaction. When you download, those words are deleted from the PDF itself, so they cannot be copied, searched or extracted from the new file. On a scanned page, choose Recognize text first; redacting a word then erases that part of the scan as well. Redaction works on words, so it does not remove faces or other parts of a photograph.',
    tip: 'Tip: before sending a redacted file, open the downloaded copy and use your reader’s search to look for a name or number you removed. Finding nothing confirms the text is really gone.',
    steps: [
      'Choose the PDF containing sensitive information.',
      'The Redact tool opens: drag across each piece of text to remove.',
      'Check the marked areas on every page.',
      'Download the redacted PDF.',
    ],
    faq: [
      freeFaq('redact a PDF'),
      { q: 'Is the redacted text really gone?', a: 'Yes. The words are removed from the exported file, not covered. On a scanned page that was read with Recognize text, the same part of the picture is erased too. Text recognition can miss words, so check every scanned page yourself.' },
      PRIVACY_FAQ,
      { q: 'What is the difference between redact and whiteout?', a: 'Whiteout only covers content with a block, and the text underneath stays in the file. Redact removes the text itself.' },
    ],
    related: ['edit-pdf', 'protect-pdf', 'ocr-pdf', 'annotate-pdf', 'sign-pdf'],
    priority: 0.7,
    landing: { kind: 'tool', id: 'redact' },
  },
  {
    slug: 'crop-pdf',
    name: 'Crop PDF',
    task: 'crop a PDF',
    h1: 'Crop PDF pages online, free',
    tagline: 'Trim margins and keep just the part of the page you want.',
    title: 'Crop PDF Online Free – Trim PDF Margins | PDF Tools',
    description: 'Crop PDF pages online for free. Trim white margins or cut a page down to the area you need, on one page or all of them. No signup, no watermark, no upload.',
    blurb: 'Trim margins off one page or every page.',
    intro: 'Cut away wide margins, scanner borders or everything except the part of a page you care about.',
    about: 'Drag out the area you want to keep and apply the crop. You can crop a single page, or apply the same crop box to every page at once — handy for a scanned book or a set of slides. The page’s frame is changed in the PDF itself, so the result displays and prints at the new size in any viewer, and the crop can be undone before you download.',
    tip: 'Tip: scanned pages are often slightly crooked, so rotate them upright first and then crop. Cropping a page down does not reduce the file size; use Compress PDF for that.',
    steps: [
      'Choose the PDF you want to crop.',
      'The Crop tool opens: drag out the area to keep.',
      'Apply it to this page, or to every page.',
      'Download the cropped PDF.',
    ],
    faq: [
      freeFaq('crop a PDF'),
      { q: 'Can I crop all pages the same way?', a: 'Yes. After drawing the crop area, choose to apply it to every page in the document.' },
      PRIVACY_FAQ,
      LIMIT_FAQ,
    ],
    related: ['rotate-pdf', 'pdf-to-jpg', 'organize-pdf', 'edit-pdf', 'compress-pdf'],
    priority: 0.6,
    landing: { kind: 'tool', id: 'crop' },
  },
  {
    slug: 'watermark-pdf',
    name: 'Watermark PDF',
    task: 'watermark a PDF',
    h1: 'Add a watermark to PDF online, free',
    tagline: 'Stamp text like DRAFT or CONFIDENTIAL across every page.',
    title: 'Watermark PDF Online Free – Add Text Watermark | PDF Tools',
    description: 'Add a watermark to PDF online for free. Stamp DRAFT, CONFIDENTIAL or your own text across pages, plus headers and footers. No signup and no file upload.',
    blurb: 'Stamp DRAFT, CONFIDENTIAL or your own text on every page.',
    intro: 'Mark a document as a draft, confidential or a copy before you send it.',
    about: 'Type the watermark text and choose its font, size, colour, opacity and angle, then apply it to all pages or a range. The same panel adds headers, footers, page numbers and Bates numbering, so you can label a document completely in one place. The watermark becomes part of the page in the exported PDF.',
    tip: 'Tip: a light grey watermark at about 30% opacity, set at an angle across the page, is clearly visible without making the text underneath hard to read or print. Try it on a draft copy first if you are unsure.',
    steps: [
      'Choose the PDF to watermark.',
      'The stamp panel opens: pick Watermark and type your text.',
      'Adjust size, colour, opacity and which pages it goes on.',
      'Download the watermarked PDF.',
    ],
    faq: [
      freeFaq('watermark a PDF'),
      { q: 'Will this site add its own watermark?', a: 'Never. The only watermark in your file is the one you add yourself.' },
      PRIVACY_FAQ,
      LIMIT_FAQ,
    ],
    related: ['add-page-numbers', 'protect-pdf', 'edit-pdf', 'annotate-pdf', 'merge-pdf'],
    priority: 0.6,
    landing: { kind: 'dialog', id: 'stamp' },
  },
  {
    slug: 'add-page-numbers',
    name: 'Add page numbers',
    task: 'add page numbers to a PDF',
    h1: 'Add page numbers to PDF online, free',
    tagline: 'Number the pages of a PDF, with headers and footers too.',
    title: 'Add Page Numbers to PDF Online Free | PDF Tools',
    description: 'Add page numbers to a PDF online for free. Choose the position, font and which pages to number, and add headers or footers. No signup, no watermark, no upload.',
    blurb: 'Number pages, and add headers and footers.',
    intro: 'Number the pages of a report, thesis or merged bundle so readers can find their way around.',
    about: 'Choose where the numbers go, their font and size, the wording — a plain number or “3 of 12” — and which pages get one, which is useful when a cover page should stay clean. The same panel adds headers and footers with your own text, and Bates numbering for legal documents. Numbers are written into the pages, so they print and display in every PDF reader.',
    tip: 'Tip: merge and reorder your files before adding page numbers, so the numbers run in the final order. Page numbers and a footer with your own text can be applied to the same document together.',
    steps: [
      'Choose the PDF to number.',
      'The stamp panel opens: pick Page numbers.',
      'Set the position, font, size and the pages to number.',
      'Download the numbered PDF.',
    ],
    faq: [
      freeFaq('add page numbers to a PDF'),
      { q: 'Can I skip the cover page?', a: 'Yes. Enter the pages to number, for example 2-12, and the cover is left without one. Numbers always match the page’s real position in the document.' },
      PRIVACY_FAQ,
      LIMIT_FAQ,
    ],
    related: ['watermark-pdf', 'merge-pdf', 'organize-pdf', 'edit-pdf', 'split-pdf'],
    priority: 0.6,
    landing: { kind: 'dialog', id: 'stamp' },
  },
  {
    slug: 'protect-pdf',
    name: 'Protect PDF',
    task: 'password protect a PDF',
    h1: 'Password protect PDF online, free',
    tagline: 'Lock a PDF with a password and choose what readers may do.',
    title: 'Protect PDF Online Free – Add a Password to PDF | PDF Tools',
    description: 'Password protect a PDF online for free. Encrypt the file and control printing, copying and editing. No signup, no watermark, and the PDF is never uploaded.',
    blurb: 'Encrypt a PDF with a password and set permissions.',
    intro: 'Lock a PDF so only people with the password can open it.',
    about: 'Set an open password and the document is encrypted; anyone without it sees nothing. You can also restrict what readers are allowed to do — print, copy text, change the document, add comments or fill in forms. Because encryption happens in your browser, the unprotected file and the password are never sent across the internet, and the protected copy opens in Acrobat, Preview and every other standard PDF reader.',
    tip: 'Tip: share the password through a different channel from the file itself — for example, email the PDF and send the password by text message — so intercepting one is not enough to open it.',
    steps: [
      'Choose the PDF you want to protect.',
      'The protection panel opens: enter a password.',
      'Choose which permissions to allow.',
      'Download the password-protected PDF.',
    ],
    faq: [
      freeFaq('password protect a PDF'),
      { q: 'What if I forget the password?', a: 'It cannot be recovered — the password is never stored or sent anywhere. Keep the unprotected original somewhere safe.' },
      PRIVACY_FAQ,
      LIMIT_FAQ,
    ],
    related: ['unlock-pdf', 'redact-pdf', 'sign-pdf', 'watermark-pdf', 'compress-pdf'],
    priority: 0.7,
    landing: { kind: 'dialog', id: 'protect' },
  },
  {
    slug: 'unlock-pdf',
    name: 'Unlock PDF',
    task: 'unlock a PDF',
    h1: 'Unlock PDF online, free',
    tagline: 'Remove the password from a PDF you can open.',
    title: 'Unlock PDF Online Free – Remove PDF Password | PDF Tools',
    description: 'Unlock a PDF online for free. Enter the password once and download a copy without it, so it opens freely next time. No signup, no watermark, no file upload.',
    blurb: 'Remove the password from a PDF you are allowed to open.',
    intro: 'Tired of typing the same password every time you open a PDF? Save a copy without it.',
    about: 'Open the protected PDF and the editor asks for its password. Enter it and choose to download an unlocked copy, and you get the same document with the password removed. This is not a password cracker: you must know the correct password, which keeps the tool useful for your own files and useless for someone else’s. The unlocked document also stays open for editing.',
    tip: 'Tip: keep the protected original if it was sent to you that way, and only share the unlocked copy with people who should be able to read it. You can protect it again at any time with Protect PDF.',
    steps: [
      'Choose the password-protected PDF.',
      'Enter its password when asked.',
      'Choose to download an unlocked copy.',
      'Save the PDF, which now opens without a password.',
    ],
    faq: [
      freeFaq('unlock a PDF'),
      { q: 'Can it open a PDF if I do not know the password?', a: 'No. You need the correct password. The tool removes protection from files you are allowed to open; it does not break encryption.' },
      PRIVACY_FAQ,
      LIMIT_FAQ,
    ],
    related: ['protect-pdf', 'edit-pdf', 'merge-pdf', 'compress-pdf', 'split-pdf'],
    priority: 0.6,
  },
]

export const HOME = {
  title: 'Free PDF Editor Online – Merge, Split, Compress & Edit PDF',
  description: 'Edit PDF online for free. Merge, split, compress, rotate, sign and convert PDF to JPG. No signup, no watermark, and your files never leave your device.',
  ogDescription: 'All the PDF tools you need, completely free. No signup, no watermark, files never uploaded.',
  h1: 'Free PDF editor',
  tagline: 'Edit, merge, annotate, sign and export — all in this browser tab. Nothing is uploaded.',
  steps: [
    { title: 'Open your PDF', text: 'Choose a file from your device or drag it onto the page. It opens right here in your browser — nothing is uploaded.' },
    { title: 'Edit it', text: 'Change text, add pages, sign, highlight, compress or protect it with the tools in the toolbar and page panel.' },
    { title: 'Download', text: 'Save the finished PDF straight back to your device, with no watermark added.' },
  ],
  why: [
    { title: 'Completely free', text: 'Every tool is free to use, with no trial, no premium tier and no limit on how many files you work with.' },
    { title: 'No signup', text: 'There is no account to create and no email to hand over. Open the page and start working.' },
    { title: 'No watermark', text: 'Your documents come out exactly as you made them — the site never stamps its name on your files.' },
    { title: 'Private by design', text: 'PDFs are processed by an engine running inside your browser, so your files never leave your device. That makes it safe for contracts, IDs and bank statements.' },
  ],
  faq: [
    { q: 'Is this PDF editor really free?', a: 'Yes. All the tools are free, with no signup, no watermark and no usage limit.' },
    PRIVACY_FAQ,
    LIMIT_FAQ,
    { q: 'Do I need to install anything?', a: 'No. It runs in any modern browser on Windows, Mac, Linux, Android and iPhone. You can optionally install it as an app, and it then works offline too.' },
    { q: 'Can I edit the existing text in a PDF?', a: 'Yes. The Edit text tool rewrites lines the document already contains, keeping their original font where the file allows it.' },
  ] as Faq[],
}

export function pageUrl(slug: string | null): string {
  return slug ? `${SITE_URL}/${slug}` : `${SITE_URL}/`
}

export function findToolPage(slug: string): ToolPage | undefined {
  return TOOL_PAGES.find((p) => p.slug === slug)
}

/** The tool page for a URL path such as `/merge-pdf`, ignoring a trailing slash. */
export function toolPageForPath(pathname: string): ToolPage | undefined {
  return findToolPage(pathname.replace(/^\/+|\/+$/g, ''))
}

export function whyText(page: ToolPage): string {
  return why(page.task)
}
