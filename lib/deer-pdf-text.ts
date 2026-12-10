const MAX_PDF_BYTES = 20 * 1024 * 1024
const DEFAULT_MAX_PAGES = 20
const DEFAULT_MAX_CHARACTERS = 100_000
const DEFAULT_TIMEOUT_MS = 3_000

type TextOptions = { maxPages?: number; maxCharacters?: number; timeoutMs?: number }

// Text only: no rendering, OCR, network request, or persisted copy of the PDF.
// Incomplete extraction is discarded so it cannot produce a misleading dossier match.
export async function extractDeerPdfSelectableText(content: Buffer, options: TextOptions = {}): Promise<string> {
  if (content.length < 100 || content.length > MAX_PDF_BYTES || content.subarray(0, 5).toString() !== '%PDF-') return ''
  const maxPages = Math.min(DEFAULT_MAX_PAGES, Math.max(1, options.maxPages || DEFAULT_MAX_PAGES))
  const maxCharacters = Math.min(DEFAULT_MAX_CHARACTERS, Math.max(1, options.maxCharacters || DEFAULT_MAX_CHARACTERS))
  const timeoutMs = Math.min(DEFAULT_TIMEOUT_MS, Math.max(1, options.timeoutMs || DEFAULT_TIMEOUT_MS))
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs').catch(() => null)
  if (!pdfjs) return ''
  let timedOut = false
  let loadingTask: ReturnType<typeof pdfjs.getDocument> | undefined
  let timer: ReturnType<typeof setTimeout> | undefined

  const extract = async () => {
    try {
      loadingTask = pdfjs.getDocument({
        data: new Uint8Array(content),
        disableFontFace: true,
        useSystemFonts: false,
        useWasm: false,
        enableXfa: false,
        stopAtErrors: true,
        verbosity: 0,
      })
      const pdf = await loadingTask.promise
      if (timedOut || pdf.numPages > maxPages) return ''
      let text = ''
      for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
        if (timedOut) return ''
        const page = await pdf.getPage(pageNumber)
        const reader = page.streamTextContent().getReader()
        while (true) {
          const chunk = await reader.read()
          if (timedOut) return ''
          if (chunk.done) break
          for (const item of chunk.value.items) {
            if (!('str' in item) || typeof item.str !== 'string') continue
            const part = item.str.replace(/\u0000/g, '').replace(/\u00a0/g, ' ')
            if (text.length + part.length + 1 > maxCharacters) return ''
            text += part + (item.hasEOL ? '\n' : ' ')
          }
        }
        if (text.length + 1 > maxCharacters) return ''
        text += '\n'
      }
      return text.trim()
    } catch {
      return ''
    }
  }

  try {
    return await Promise.race([
      extract(),
      new Promise<string>((resolve) => {
        timer = setTimeout(() => {
          timedOut = true
          resolve('')
        }, timeoutMs)
      }),
    ])
  } finally {
    if (timer) clearTimeout(timer)
    void loadingTask?.destroy().catch(() => undefined)
  }
}
