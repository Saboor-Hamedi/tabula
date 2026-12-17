/**
 * Fast, accurate, in-browser parser and semantic chunker for PDF, DOCX, and DOC files.
 *
 * - PDF (.pdf): Powered by pdfjs-dist with Web Worker support, Y-coordinate line
 *   reconstruction (keeps tables and columns intact), and event-loop yielding for
 *   large documents.
 * - Word (.docx): Powered by JSZip + OOXML parsing that preserves headings,
 *   paragraphs, lists, AND converts Word tables (<w:tbl>) into clean Markdown tables.
 * - Legacy Word (.doc): Robust binary text-run extractor (UTF-16LE + Latin-1)
 *   so older .doc files work cleanly without crashing.
 */

import type { DocumentFileKind } from '../types'

export interface ParsedPage {
  page: number
  text: string
  headings: string[]
}

export interface ParsedDocumentChunk {
  chunkIndex: number
  page: number
  heading?: string
  text: string
  charCount: number
  wordCount: number
}

export interface ParsedDocument {
  fileName: string
  fileType: DocumentFileKind
  pageCount: number
  wordCount: number
  charCount: number
  tableCount: number
  headings: string[]
  preview: string
  chunks: ParsedDocumentChunk[]
}

const TARGET_CHUNK_CHARS = 850
const MAX_CHUNK_CHARS = 1150
const CHUNK_OVERLAP_CHARS = 120

function countWords(text: string): number {
  const trimmed = text.trim()
  if (!trimmed) return 0
  return trimmed.split(/\s+/).length
}

function normalizeWhitespace(text: string): string {
  return text
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function looksLikeHeading(line: string): boolean {
  const trimmed = line.trim()
  if (!trimmed || trimmed.length < 3 || trimmed.length > 96) return false
  if (trimmed.startsWith('|') || trimmed.startsWith('http')) return false
  if (/^#{1,6}\s+/.test(trimmed)) return true
  if (/^(?:chapter|section|part|appendix)\s+[\divx]+/i.test(trimmed)) return true
  if (/^\d+(?:\.\d+){0,2}\s+[A-Z]/.test(trimmed) && !/[.;,]$/.test(trimmed)) return true
  // Short ALL-CAPS heading
  if (
    trimmed.length >= 4 &&
    trimmed.length <= 64 &&
    trimmed === trimmed.toUpperCase() &&
    /[A-Z]{3,}/.test(trimmed) &&
    !/[.;,]$/.test(trimmed)
  ) {
    return true
  }
  return false
}

function cleanHeadingLabel(line: string): string {
  return line.replace(/^#{1,6}\s+/, '').replace(/\s+/g, ' ').trim()
}

/**
 * Splits extracted pages into overlapping semantic chunks that respect paragraph
 * and heading boundaries.
 */
export function chunkParsedPages(pages: ParsedPage[]): ParsedDocumentChunk[] {
  const chunks: ParsedDocumentChunk[] = []
  let activeHeading: string | undefined
  let chunkIndex = 0

  const pushChunk = (page: number, heading: string | undefined, text: string) => {
    const clean = text.trim()
    if (!clean) return
    chunks.push({
      chunkIndex: chunkIndex++,
      page,
      heading,
      text: clean,
      charCount: clean.length,
      wordCount: countWords(clean),
    })
  }

  for (const pageObj of pages) {
    const normalized = normalizeWhitespace(pageObj.text)
    if (!normalized) continue
    const paragraphs = normalized
      .split(/\n{2,}/)
      .map((p) => p.trim())
      .filter(Boolean)

    let buffer = ''

    for (const para of paragraphs) {
      const firstLine = para.split('\n')[0] ?? ''
      if (looksLikeHeading(firstLine) && para.length <= 120) {
        if (buffer.length >= 240) {
          pushChunk(pageObj.page, activeHeading, buffer)
          buffer = ''
        }
        activeHeading = cleanHeadingLabel(firstLine)
      }

      // If a single paragraph is very long, split by sentences or fixed slices
      if (para.length > MAX_CHUNK_CHARS) {
        if (buffer.trim()) {
          pushChunk(pageObj.page, activeHeading, buffer)
          buffer = ''
        }
        const sentences = para.split(/(?<=[.!?])\s+(?=[A-Z0-9"'(])/)
        let sub = ''
        for (const sent of sentences) {
          if (sent.length > MAX_CHUNK_CHARS) {
            if (sub.trim()) {
              pushChunk(pageObj.page, activeHeading, sub)
              sub = ''
            }
            for (let offset = 0; offset < sent.length; offset += TARGET_CHUNK_CHARS - CHUNK_OVERLAP_CHARS) {
              const slice = sent.slice(offset, offset + TARGET_CHUNK_CHARS)
              pushChunk(pageObj.page, activeHeading, slice)
              if (offset + TARGET_CHUNK_CHARS >= sent.length) break
            }
          } else if (sub.length + sent.length + 1 > TARGET_CHUNK_CHARS && sub.trim()) {
            pushChunk(pageObj.page, activeHeading, sub)
            const tail = sub.slice(-CHUNK_OVERLAP_CHARS).trim()
            sub = tail ? `${tail} ${sent}` : sent
          } else {
            sub = sub ? `${sub} ${sent}` : sent
          }
        }
        if (sub.trim()) {
          buffer = sub
        }
        continue
      }

      if (buffer.length + para.length + 2 > TARGET_CHUNK_CHARS && buffer.trim()) {
        pushChunk(pageObj.page, activeHeading, buffer)
        const overlap = buffer.length > CHUNK_OVERLAP_CHARS
          ? buffer.slice(-CHUNK_OVERLAP_CHARS).replace(/^\S*\s+/, '').trim()
          : ''
        buffer = overlap ? `${overlap}\n\n${para}` : para
      } else {
        buffer = buffer ? `${buffer}\n\n${para}` : para
      }
    }

    if (buffer.trim()) {
      pushChunk(pageObj.page, activeHeading, buffer)
    }
  }

  return chunks
}

let pdfWorkerConfigured = false

async function parsePdfBuffer(
  buffer: ArrayBuffer,
  onProgress?: (message: string) => void,
): Promise<{ pages: ParsedPage[]; tableCount: number }> {
  const pdfjs = await import('pdfjs-dist')
  if (!pdfWorkerConfigured) {
    try {
      const workerModule = await import('pdfjs-dist/build/pdf.worker.min.mjs?url')
      if (workerModule?.default) {
        pdfjs.GlobalWorkerOptions.workerSrc = workerModule.default
      }
    } catch {
      // Fallback: pdfjs runs without explicit worker URL in non-Vite test environments
    }
    pdfWorkerConfigured = true
  }

  const loadingTask = pdfjs.getDocument({
    data: new Uint8Array(buffer),
    useSystemFonts: true,
  })
  const doc = await loadingTask.promise
  const totalPages = doc.numPages
  const pages: ParsedPage[] = []

  try {
    for (let pageNum = 1; pageNum <= totalPages; pageNum++) {
      if (pageNum === 1 || pageNum % 10 === 0 || pageNum === totalPages) {
        onProgress?.(`Reading PDF page ${pageNum} of ${totalPages}…`)
      }
      const page = await doc.getPage(pageNum)
      const textContent = await page.getTextContent()

      // Group text items by Y-coordinate line so tables and columns stay readable
      const lines: Array<{ y: number; items: Array<{ x: number; str: string }> }> = []
      const yTolerance = 2.5

      for (const rawItem of textContent.items) {
        if (!('str' in rawItem) || typeof rawItem.str !== 'string') continue
        const str = rawItem.str
        if (!str) continue
        const transform = Array.isArray(rawItem.transform) ? rawItem.transform : [1, 0, 0, 1, 0, 0]
        const x = Number(transform[4]) || 0
        const y = Number(transform[5]) || 0

        let targetLine = lines.find((l) => Math.abs(l.y - y) <= yTolerance)
        if (!targetLine) {
          targetLine = { y, items: [] }
          lines.push(targetLine)
        }
        targetLine.items.push({ x, str })
      }

      // Sort top-to-bottom (higher Y first in PDF coordinates), left-to-right within line
      lines.sort((a, b) => b.y - a.y)
      const pageLines: string[] = []
      let prevY: number | null = null

      for (const line of lines) {
        line.items.sort((a, b) => a.x - b.x)
        const text = line.items
          .map((it) => it.str)
          .join(' ')
          .replace(/\s{2,}/g, ' ')
          .trim()
        if (!text) continue
        if (prevY !== null && prevY - line.y > 18) {
          pageLines.push('')
        }
        pageLines.push(text)
        prevY = line.y
      }

      const pageText = normalizeWhitespace(pageLines.join('\n'))
      const headings = pageLines
        .filter((l) => looksLikeHeading(l))
        .map(cleanHeadingLabel)
        .slice(0, 6)

      if (pageText) {
        pages.push({ page: pageNum, text: pageText, headings })
      }
      page.cleanup()

      // Yield to event loop periodically so large PDFs never block UI rendering
      if (pageNum % 15 === 0) {
        await new Promise((resolve) => setTimeout(resolve, 0))
      }
    }
  } finally {
    await loadingTask.destroy()
  }

  return { pages, tableCount: 0 }
}

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, code) => String.fromCharCode(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => String.fromCharCode(parseInt(hex, 16)))
}

function escapeMdCell(value: string): string {
  return value.replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim() || '—'
}

/**
 * Parses Word OOXML (`word/document.xml`) preserving headings, paragraphs,
 * page breaks, and structured tables as Markdown tables.
 */
export function extractDocxXmlToPages(xml: string): { pages: ParsedPage[]; tableCount: number } {
  const pages: ParsedPage[] = []
  let currentParts: string[] = []
  let currentHeadings: string[] = []
  let pageNum = 1
  let tableCount = 0

  const flushPage = () => {
    const joined = normalizeWhitespace(currentParts.join('\n\n'))
    if (joined) {
      pages.push({ page: pageNum++, text: joined, headings: currentHeadings.slice(0, 8) })
    }
    currentParts = []
    currentHeadings = []
  }

  if (typeof DOMParser !== 'undefined') {
    const parser = new DOMParser()
    const doc = parser.parseFromString(xml, 'application/xml')
    const body = doc.getElementsByTagNameNS('*', 'body')[0] ?? doc.documentElement

    const readNodeText = (node: Element): string => {
      const chunks: string[] = []
      const walk = (el: Node) => {
        if (el.nodeType === 1) {
          const local = (el as Element).localName
          if (local === 't') {
            chunks.push(el.textContent ?? '')
            return
          }
          if (local === 'tab') {
            chunks.push('\t')
            return
          }
          if (local === 'br' || local === 'cr') {
            chunks.push('\n')
            return
          }
          for (let i = 0; i < el.childNodes.length; i++) {
            walk(el.childNodes[i])
          }
        }
      }
      walk(node)
      return chunks.join('').replace(/[ \t]+/g, ' ').trim()
    }

    const children = body ? Array.from(body.childNodes) : []
    for (const child of children) {
      if (child.nodeType !== 1) continue
      const el = child as Element
      const local = el.localName

      if (local === 'p') {
        const hasPageBreak =
          Array.from(el.getElementsByTagNameNS('*', 'br')).some(
            (br) => br.getAttribute('w:type') === 'page' || br.getAttribute('type') === 'page',
          ) || el.getElementsByTagNameNS('*', 'lastRenderedPageBreak').length > 0

        const styleEl = el.getElementsByTagNameNS('*', 'pStyle')[0]
        const styleVal = (styleEl?.getAttribute('w:val') ?? styleEl?.getAttribute('val') ?? '').toLowerCase()
        const text = readNodeText(el)

        if (text) {
          const headingMatch = /^heading(\d)$/.exec(styleVal)
          if (headingMatch || styleVal === 'title' || styleVal === 'subtitle') {
            const level = headingMatch ? Math.min(6, Number(headingMatch[1])) : styleVal === 'title' ? 1 : 2
            currentParts.push(`${'#'.repeat(level)} ${text}`)
            currentHeadings.push(text)
          } else {
            currentParts.push(text)
          }
        }

        if (hasPageBreak && currentParts.length > 0) {
          flushPage()
        }
      } else if (local === 'tbl') {
        const trs = Array.from(el.childNodes).filter(
          (n): n is Element => n.nodeType === 1 && (n as Element).localName === 'tr',
        )
        const matrix: string[][] = []
        for (const tr of trs) {
          const tcs = Array.from(tr.childNodes).filter(
            (n): n is Element => n.nodeType === 1 && (n as Element).localName === 'tc',
          )
          const rowCells = tcs.map((tc) => {
            const ps = Array.from(tc.getElementsByTagNameNS('*', 'p'))
            const cellText = ps.map(readNodeText).filter(Boolean).join(' ')
            return escapeMdCell(cellText)
          })
          if (rowCells.some((c) => c !== '—')) {
            matrix.push(rowCells)
          }
        }
        if (matrix.length > 0) {
          tableCount += 1
          const colCount = Math.max(...matrix.map((r) => r.length))
          const padRow = (r: string[]) =>
            Array.from({ length: colCount }, (_, idx) => r[idx] ?? '—')
          const header = padRow(matrix[0])
          const sep = header.map(() => '---')
          const bodyRows = matrix.slice(1).map(padRow)
          const mdTable = [
            `| ${header.join(' | ')} |`,
            `| ${sep.join(' | ')} |`,
            ...bodyRows.map((r) => `| ${r.join(' | ')} |`),
          ].join('\n')
          currentParts.push(mdTable)
        }
      }
    }
    flushPage()
  } else {
    // Pure-regex fallback for non-DOM environments (e.g. Node unit tests)
    const paraMatches = xml.match(/<w:p\b[\s\S]*?<\/w:p>/g) ?? []
    for (const pXml of paraMatches) {
      const textParts = Array.from(pXml.matchAll(/<w:t\b[^>]*>([\s\S]*?)<\/w:t>/g)).map((m) =>
        decodeXmlEntities(m[1]),
      )
      const text = textParts.join('').replace(/\s+/g, ' ').trim()
      if (!text) continue
      const styleMatch = /<w:pStyle\b[^>]*w:val="([^"]+)"/i.exec(pXml)
      const styleVal = (styleMatch?.[1] ?? '').toLowerCase()
      if (/^heading\d$/i.test(styleVal) || styleVal === 'title') {
        currentParts.push(`## ${text}`)
        currentHeadings.push(text)
      } else {
        currentParts.push(text)
      }
    }
    flushPage()
  }

  // If the DOCX had no explicit page breaks and is long, split into ~450-word virtual pages
  if (pages.length === 1 && countWords(pages[0].text) > 650) {
    const allParas = pages[0].text.split(/\n{2,}/)
    const virtualPages: ParsedPage[] = []
    let buf: string[] = []
    let words = 0
    let vPage = 1
    for (const p of allParas) {
      const w = countWords(p)
      if (words + w > 450 && buf.length > 0) {
        const text = buf.join('\n\n')
        virtualPages.push({
          page: vPage++,
          text,
          headings: buf.filter(looksLikeHeading).map(cleanHeadingLabel).slice(0, 6),
        })
        buf = [p]
        words = w
      } else {
        buf.push(p)
        words += w
      }
    }
    if (buf.length > 0) {
      const text = buf.join('\n\n')
      virtualPages.push({
        page: vPage,
        text,
        headings: buf.filter(looksLikeHeading).map(cleanHeadingLabel).slice(0, 6),
      })
    }
    return { pages: virtualPages, tableCount }
  }

  return { pages, tableCount }
}

async function parseDocxBuffer(
  buffer: ArrayBuffer,
  onProgress?: (message: string) => void,
): Promise<{ pages: ParsedPage[]; tableCount: number }> {
  onProgress?.('Reading Word document…')
  const JSZipModule = await import('jszip')
  const JSZip = JSZipModule.default ?? JSZipModule
  const zip = await JSZip.loadAsync(buffer)
  const docFile = zip.file('word/document.xml')
  if (!docFile) {
    throw new Error('This .docx file does not contain a readable word/document.xml body.')
  }
  const xml = await docFile.async('string')
  const result = extractDocxXmlToPages(xml)

  // Also include footnotes if present
  const footnotesFile = zip.file('word/footnotes.xml')
  if (footnotesFile) {
    try {
      const fnXml = await footnotesFile.async('string')
      const fnParsed = extractDocxXmlToPages(fnXml)
      if (fnParsed.pages.length > 0) {
        const nextPage = result.pages.length + 1
        result.pages.push({
          page: nextPage,
          text: `## Footnotes\n\n${fnParsed.pages.map((p) => p.text).join('\n\n')}`,
          headings: ['Footnotes'],
        })
      }
    } catch {
      // Footnotes are optional
    }
  }

  return result
}

/**
 * Extracts readable text runs from legacy binary Word (.doc) or plain text files.
 */
function parseLegacyDocBuffer(buffer: ArrayBuffer): { pages: ParsedPage[]; tableCount: number } {
  const bytes = new Uint8Array(buffer)
  // Check if it's actually plain UTF-8 text or RTF saved with .doc extension
  const asciiDecoder = new TextDecoder('latin1')
  const rawLatin = asciiDecoder.decode(bytes)

  // Extract UTF-16LE readable runs (Word 97-2003 stores Unicode body text in UTF-16LE)
  const utf16Runs: string[] = []
  let current = ''
  for (let i = 0; i + 1 < bytes.length; i += 2) {
    const code = bytes[i] | (bytes[i + 1] << 8)
    const isPrintable =
      (code >= 0x20 && code <= 0x7e) ||
      (code >= 0xa0 && code <= 0x024f) ||
      code === 0x0a ||
      code === 0x0d ||
      code === 0x09
    if (isPrintable) {
      current += code === 0x0d ? '\n' : String.fromCharCode(code)
    } else {
      if (current.trim().length >= 24 && /[a-zA-Z]{3,}/.test(current)) {
        utf16Runs.push(current.trim())
      }
      current = ''
    }
  }
  if (current.trim().length >= 24 && /[a-zA-Z]{3,}/.test(current)) {
    utf16Runs.push(current.trim())
  }

  // Filter out common OLE/Word internal metadata strings
  const noiseRe = /^(?:Root Entry|WordDocument|1Table|0Table|SummaryInformation|DocumentSummaryInformation|CompObj|Microsoft Word|Normal\.dot|Times New Roman|Calibri|Cambria|Arial|Heading \d)$/i
  const cleanRuns = utf16Runs.filter((run) => !noiseRe.test(run.trim()))

  let combined = cleanRuns.join('\n\n')
  if (combined.length < 40) {
    // Fallback to ASCII/Latin-1 text runs
    const asciiRuns = (rawLatin.match(/[\x20-\x7e\r\n\t]{24,}/g) ?? [])
      .map((s) => s.replace(/\r/g, '\n').trim())
      .filter((s) => /[a-zA-Z]{4,}/.test(s) && !noiseRe.test(s))
    combined = asciiRuns.join('\n\n')
  }

  const normalized = normalizeWhitespace(combined)
  if (!normalized) {
    return { pages: [], tableCount: 0 }
  }

  // Split into ~450-word virtual pages
  const paras = normalized.split(/\n{2,}/)
  const pages: ParsedPage[] = []
  let buf: string[] = []
  let words = 0
  let pNum = 1
  for (const para of paras) {
    const w = countWords(para)
    if (words + w > 450 && buf.length > 0) {
      pages.push({ page: pNum++, text: buf.join('\n\n'), headings: [] })
      buf = [para]
      words = w
    } else {
      buf.push(para)
      words += w
    }
  }
  if (buf.length > 0) {
    pages.push({ page: pNum, text: buf.join('\n\n'), headings: [] })
  }

  return { pages, tableCount: 0 }
}

/**
 * Main entry point: parses a PDF, DOCX, or DOC browser File into structured pages and chunks.
 */
export async function parseDocumentFile(
  file: File,
  kind: DocumentFileKind,
  onProgress?: (message: string) => void,
): Promise<ParsedDocument> {
  const buffer = await file.arrayBuffer()
  let parsed: { pages: ParsedPage[]; tableCount: number }

  if (kind === 'pdf') {
    parsed = await parsePdfBuffer(buffer, onProgress)
  } else if (kind === 'docx') {
    parsed = await parseDocxBuffer(buffer, onProgress)
  } else {
    onProgress?.('Extracting text from Word document…')
    // Some .doc files are actually ZIP/DOCX renamed to .doc — detect PK header
    const header = new Uint8Array(buffer.slice(0, 4))
    if (header[0] === 0x50 && header[1] === 0x4b && header[2] === 0x03 && header[3] === 0x04) {
      parsed = await parseDocxBuffer(buffer, onProgress)
    } else {
      parsed = parseLegacyDocBuffer(buffer)
    }
  }

  if (parsed.pages.length === 0) {
    throw new Error(
      kind === 'pdf'
        ? 'No selectable text was found in this PDF (it may be a scanned image-only PDF).'
        : 'No readable text could be extracted from this document.',
    )
  }

  onProgress?.('Chunking document sections…')
  const chunks = chunkParsedPages(parsed.pages)
  if (chunks.length === 0) {
    throw new Error('This document did not contain readable text passages.')
  }

  const allText = parsed.pages.map((p) => p.text).join('\n\n')
  const headings = Array.from(
    new Set(
      parsed.pages
        .flatMap((p) => p.headings)
        .map((h) => h.trim())
        .filter((h) => h.length >= 2 && h.length <= 100),
    ),
  ).slice(0, 20)

  const preview = allText.replace(/\s+/g, ' ').trim().slice(0, 650)

  return {
    fileName: file.name,
    fileType: kind,
    pageCount: parsed.pages.length,
    wordCount: countWords(allText),
    charCount: allText.length,
    tableCount: parsed.tableCount,
    headings,
    preview,
    chunks,
  }
}
