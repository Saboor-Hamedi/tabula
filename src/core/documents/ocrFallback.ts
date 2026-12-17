/**
 * Lazy in-browser OCR fallback for scanned / image-only PDFs powered by tesseract.js.
 *
 * Only dynamically imported when a PDF has virtually no selectable text, so normal
 * text-based PDFs pay zero bundle or runtime cost.
 */

import type { PDFDocumentProxy } from 'pdfjs-dist'
import type { ParsedPage } from './parseDocument'

const MAX_OCR_PAGES = 30
const OCR_RENDER_SCALE = 1.65

/**
 * Renders scanned PDF pages onto an offscreen canvas and extracts text via Tesseract OCR.
 */
export async function ocrScannedPdfPages(
  doc: PDFDocumentProxy,
  onProgress?: (message: string) => void,
): Promise<ParsedPage[]> {
  if (typeof globalThis.document === 'undefined') {
    return []
  }

  const pageLimit = Math.min(doc.numPages, MAX_OCR_PAGES)
  onProgress?.('Preparing scanned PDF reader…')

  const tesseract = await import('tesseract.js')
  const worker = await tesseract.createWorker('eng')
  const pages: ParsedPage[] = []

  try {
    for (let pageNum = 1; pageNum <= pageLimit; pageNum++) {
      onProgress?.(`Reading scanned PDF page ${pageNum} of ${pageLimit}…`)
      const page = await doc.getPage(pageNum)
      const viewport = page.getViewport({ scale: OCR_RENDER_SCALE })
      const canvas = globalThis.document.createElement('canvas')
      canvas.width = Math.max(1, Math.floor(viewport.width))
      canvas.height = Math.max(1, Math.floor(viewport.height))
      const ctx = canvas.getContext('2d')

      if (ctx) {
        try {
          await page.render({ canvasContext: ctx, viewport, canvas }).promise
          const result = await worker.recognize(canvas)
          const rawText = (result?.data?.text ?? '')
            .replace(/\r\n/g, '\n')
            .replace(/\n{3,}/g, '\n\n')
            .trim()
          if (rawText) {
            pages.push({ page: pageNum, text: rawText, headings: [] })
          }
        } catch {
          // Continue OCR on remaining pages if one page fails
        } finally {
          canvas.width = 0
          canvas.height = 0
        }
      }

      try {
        page.cleanup?.()
      } catch {
        // Ignore cleanup errors
      }
    }
  } finally {
    try {
      await worker.terminate()
    } catch {
      // Ignore worker teardown errors
    }
  }

  return pages
}
