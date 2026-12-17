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
import { ocrScannedPdfPages } from './ocrFallback'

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
  keyTerms: string[]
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

const KEY_TERM_STOPWORDS = new Set([
  'about', 'above', 'after', 'again', 'against', 'all', 'also', 'and', 'any', 'are',
  'because', 'been', 'before', 'being', 'below', 'between', 'both', 'but', 'can',
  'could', 'did', 'does', 'doing', 'down', 'during', 'each', 'few', 'for', 'from',
  'further', 'had', 'has', 'have', 'having', 'her', 'here', 'hers', 'herself', 'him',
  'himself', 'his', 'how', 'into', 'its', 'itself', 'just', 'more', 'most', 'not',
  'now', 'off', 'once', 'only', 'other', 'our', 'ours', 'out', 'over', 'own', 'page',
  'same', 'she', 'should', 'some', 'such', 'than', 'that', 'the', 'their', 'theirs',
  'them', 'themselves', 'then', 'there', 'these', 'they', 'this', 'those', 'through',
  'too', 'under', 'until', 'very', 'was', 'were', 'what', 'when', 'where', 'which',
  'while', 'who', 'whom', 'why', 'will', 'with', 'would', 'you', 'your', 'yours',
])

export function extractTopKeyTerms(text: string, limit = 12): string[] {
  const tokens = (text || '').toLowerCase().match(/[\p{L}][\p{L}\p{N}-]{2,}/gu) ?? []
  const counts = new Map<string, number>()
  for (const tok of tokens) {
    if (tok.length < 3 || KEY_TERM_STOPWORDS.has(tok) || /^\d+$/.test(tok)) continue
    counts.set(tok, (counts.get(tok) ?? 0) + 1)
  }
  return Array.from(counts.entries())
    .filter(([, count]) => count >= 2)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([term]) => term)
}

/** Heals words split across PDF lines by soft trailing hyphens (e.g. "improv-\ning"). */
export function healPdfHyphenation(text: string): string {
  return text.replace(/([a-zA-Z]{2,})-\n([a-z]{2,})/g, '$1$2')
}

function normalizeChromeSignature(line: string): string {
  return line.trim().toLowerCase().replace(/\d+/g, '#').replace(/\s+/g, ' ')
}

function isStandalonePageNumber(line: string): boolean {
  const t = line.trim()
  return /^(?:page\s*)?\d+(?:\s*(?:of|\/)\s*\d+)?$/i.test(t) || /^[-–—]\s*\d+\s*[-–—]$/.test(t)
}

/**
 * Strips repeating running headers/footers and standalone page numbers across
 * multi-page PDFs so they never pollute chunks or embeddings.
 */
export function stripRepeatingPageChrome(rawPages: Array<{ page: number; lines: string[]; headings: string[] }>): Array<{ page: number; lines: string[]; headings: string[] }> {
  if (rawPages.length < 3) return rawPages
  const topCounts = new Map<string, number>()
  const bottomCounts = new Map<string, number>()

  for (const p of rawPages) {
    const nonEmpty = p.lines.filter((l) => l.trim().length > 0)
    if (nonEmpty.length === 0) continue
    const topSig = normalizeChromeSignature(nonEmpty[0])
    const botSig = normalizeChromeSignature(nonEmpty[nonEmpty.length - 1])
    if (topSig) topCounts.set(topSig, (topCounts.get(topSig) ?? 0) + 1)
    if (botSig) bottomCounts.set(botSig, (bottomCounts.get(botSig) ?? 0) + 1)
  }

  const threshold = Math.ceil(rawPages.length * 0.6)
  const repeatedTop = new Set(
    Array.from(topCounts.entries())
      .filter(([, count]) => count >= threshold)
      .map(([sig]) => sig),
  )
  const repeatedBottom = new Set(
    Array.from(bottomCounts.entries())
      .filter(([, count]) => count >= threshold)
      .map(([sig]) => sig),
  )

  return rawPages.map((p) => {
    const lines = [...p.lines]
    while (lines.length > 0 && !lines[0].trim()) lines.shift()
    if (lines.length > 0) {
      const first = lines[0]
      if (isStandalonePageNumber(first) || repeatedTop.has(normalizeChromeSignature(first))) {
        lines.shift()
      }
    }
    while (lines.length > 0 && !lines[lines.length - 1].trim()) lines.pop()
    if (lines.length > 0) {
      const last = lines[lines.length - 1]
      if (isStandalonePageNumber(last) || repeatedBottom.has(normalizeChromeSignature(last))) {
        lines.pop()
      }
    }
    return { ...p, lines }
  })
}

/** Converts consecutive pipe-delimited PDF table lines into clean Markdown tables. */
export function formatDetectedPdfTables(lines: string[]): { text: string; tableCount: number } {
  const out: string[] = []
  let tableCount = 0
  let i = 0

  while (i < lines.length) {
    const line = lines[i]
    if (line.includes(' | ')) {
      const tableRun: string[][] = []
      let j = i
      while (j < lines.length && lines[j].includes(' | ')) {
        const cells = lines[j].split(' | ').map((c) => escapeMdCell(c))
        if (cells.length >= 2) {
          tableRun.push(cells)
        } else {
          break
        }
        j += 1
      }
      if (tableRun.length >= 2) {
        tableCount += 1
        const colCount = Math.max(...tableRun.map((r) => r.length))
        const padRow = (r: string[]) =>
          Array.from({ length: colCount }, (_, idx) => r[idx] ?? '—')
        const header = padRow(tableRun[0])
        const sep = header.map(() => '---')
        out.push('')
        out.push(`| ${header.join(' | ')} |`)
        out.push(`| ${sep.join(' | ')} |`)
        for (const bodyRow of tableRun.slice(1)) {
          out.push(`| ${padRow(bodyRow).join(' | ')} |`)
        }
        out.push('')
        i = j
        continue
      }
    }
    out.push(line)
    i += 1
  }

  return { text: out.join('\n'), tableCount }
}

interface PdfTextRun {
  x: number
  width: number
  fontSize: number
  str: string
}

/** Joins PDF text runs on a single visual line using X-geometry to preserve words & columns. */
export function joinPdfLineRuns(runs: PdfTextRun[]): { text: string; maxFontSize: number } {
  if (runs.length === 0) return { text: '', maxFontSize: 10 }
  const sorted = [...runs].sort((a, b) => a.x - b.x)
  let out = ''
  let maxFontSize = 0
  let prevEnd: number | null = null
  let prevFontSize = 10

  for (const run of sorted) {
    if (run.fontSize > maxFontSize) maxFontSize = run.fontSize
    const s = run.str
    if (!s) continue
    if (prevEnd === null) {
      out = s
    } else {
      const refSize = Math.max(6, Math.min(prevFontSize, run.fontSize) || 10)
      const gap = run.x - prevEnd
      const alreadySpaced = out.endsWith(' ') || s.startsWith(' ')
      if (gap > refSize * 1.95 && out.trim().length > 0 && s.trim().length > 0) {
        out = `${out.trimEnd()} | ${s.trimStart()}`
      } else if (!alreadySpaced && gap >= refSize * 0.16) {
        out += ` ${s}`
      } else {
        out += s
      }
    }
    const approxWidth = run.width > 0 ? run.width : s.length * (run.fontSize * 0.48)
    prevEnd = run.x + approxWidth
    prevFontSize = run.fontSize || prevFontSize
  }

  return {
    text: out.replace(/[ \t]{2,}/g, ' ').trim(),
    maxFontSize: maxFontSize || 10,
  }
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
  const rawPages: Array<{
    page: number
    entries: Array<{ text: string; fontSize: number; blankBefore: boolean }>
  }> = []
  const allFontSizes: number[] = []

  try {
    for (let pageNum = 1; pageNum <= totalPages; pageNum++) {
      if (pageNum === 1 || pageNum % 10 === 0 || pageNum === totalPages) {
        onProgress?.(`Reading PDF page ${pageNum} of ${totalPages}…`)
      }
      const page = await doc.getPage(pageNum)
      const textContent = await page.getTextContent()

      // Group text items by Y-coordinate line with adaptive font-size tolerance
      const lines: Array<{ y: number; runs: PdfTextRun[] }> = []

      for (const rawItem of textContent.items) {
        if (!('str' in rawItem) || typeof rawItem.str !== 'string') continue
        const str = rawItem.str
        if (!str) continue
        const transform = Array.isArray(rawItem.transform) ? rawItem.transform : [10, 0, 0, 10, 0, 0]
        const x = Number(transform[4]) || 0
        const y = Number(transform[5]) || 0
        const fontSize = Math.max(
          6,
          Math.round((Math.hypot(Number(transform[0]) || 0, Number(transform[1]) || 0) || Math.abs(Number(transform[3]) || 10)) * 10) / 10,
        )
        const width = typeof rawItem.width === 'number' && Number.isFinite(rawItem.width) ? rawItem.width : 0
        const yTolerance = Math.max(2.2, fontSize * 0.32)

        let targetLine = lines.find((l) => Math.abs(l.y - y) <= yTolerance)
        if (!targetLine) {
          targetLine = { y, runs: [] }
          lines.push(targetLine)
        }
        targetLine.runs.push({ x, width, fontSize, str })
      }

      lines.sort((a, b) => b.y - a.y)
      const entries: Array<{ text: string; fontSize: number; blankBefore: boolean }> = []
      let prevY: number | null = null
      let prevSize = 10

      for (const line of lines) {
        const joined = joinPdfLineRuns(line.runs)
        if (!joined.text) continue
        const blankBefore =
          prevY !== null && prevY - line.y > Math.max(15, prevSize * 1.55)
        entries.push({ text: joined.text, fontSize: joined.maxFontSize, blankBefore })
        allFontSizes.push(joined.maxFontSize)
        prevY = line.y
        prevSize = joined.maxFontSize
      }

      rawPages.push({ page: pageNum, entries })
      try {
        page.cleanup?.()
      } catch {
        // Ignore page cleanup errors
      }

      if (pageNum % 15 === 0) {
        await new Promise((resolve) => setTimeout(resolve, 0))
      }
    }

    // Check if the PDF is scanned / image-only (< 40 selectable characters total)
    const totalSelectableChars = rawPages.reduce(
      (sum, rp) => sum + rp.entries.reduce((s, e) => s + e.text.length, 0),
      0,
    )
    if (totalSelectableChars < 40 && totalPages > 0) {
      const ocrPages = await ocrScannedPdfPages(doc, onProgress)
      if (ocrPages.length > 0) {
        return { pages: ocrPages, tableCount: 0 }
      }
    }
  } finally {
    try {
      await loadingTask?.destroy?.()
    } catch {
      // Ignore worker teardown errors
    }
  }

  // Compute median body font size so larger font lines are recognized as true headings
  let medianFontSize = 10.5
  if (allFontSizes.length > 0) {
    const sortedSizes = [...allFontSizes].sort((a, b) => a - b)
    medianFontSize = sortedSizes[Math.floor(sortedSizes.length / 2)] || 10.5
  }
  const headingSizeThreshold = medianFontSize * 1.22

  const preparedPages = rawPages.map((rp) => {
    const lines: string[] = []
    const headings: string[] = []
    for (const entry of rp.entries) {
      if (entry.blankBefore) lines.push('')
      const isLargeHeading =
        entry.fontSize >= headingSizeThreshold &&
        entry.text.length >= 3 &&
        entry.text.length <= 96 &&
        !entry.text.includes(' | ')
      if (isLargeHeading || looksLikeHeading(entry.text)) {
        const clean = cleanHeadingLabel(entry.text)
        headings.push(clean)
        lines.push(`## ${clean}`)
      } else {
        lines.push(entry.text)
      }
    }
    return { page: rp.page, lines, headings }
  })

  const cleanedChrome = stripRepeatingPageChrome(preparedPages)
  const pages: ParsedPage[] = []
  let totalTables = 0

  for (const p of cleanedChrome) {
    const formatted = formatDetectedPdfTables(p.lines)
    totalTables += formatted.tableCount
    const healed = healPdfHyphenation(formatted.text)
    const pageText = normalizeWhitespace(healed)
    if (pageText) {
      pages.push({
        page: p.page,
        text: pageText,
        headings: Array.from(new Set(p.headings)).slice(0, 8),
      })
    }
  }

  return { pages, tableCount: totalTables }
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

export async function parseDocumentPagesOnly(
  file: File,
  kind: DocumentFileKind,
  onProgress?: (message: string) => void,
): Promise<{ pages: ParsedPage[]; tableCount: number }> {
  const buffer = await file.arrayBuffer()
  return parseDocumentBufferPages(buffer, kind, onProgress)
}

export async function parseDocumentBufferPages(
  buffer: ArrayBuffer,
  kind: DocumentFileKind,
  onProgress?: (message: string) => void,
): Promise<{ pages: ParsedPage[]; tableCount: number }> {
  if (kind === 'pdf') {
    return parsePdfBuffer(buffer, onProgress)
  }
  if (kind === 'docx') {
    return parseDocxBuffer(buffer, onProgress)
  }
  onProgress?.('Reading Word document…')
  // Some .doc files are actually ZIP/DOCX renamed to .doc — detect PK header
  const header = new Uint8Array(buffer.slice(0, 4))
  if (header[0] === 0x50 && header[1] === 0x4b && header[2] === 0x03 && header[3] === 0x04) {
    return parseDocxBuffer(buffer, onProgress)
  }
  return parseLegacyDocBuffer(buffer)
}

export function buildParsedDocumentFromPages(
  fileName: string,
  kind: DocumentFileKind,
  parsed: { pages: ParsedPage[]; tableCount: number },
): ParsedDocument {
  if (parsed.pages.length === 0) {
    throw new Error(
      kind === 'pdf'
        ? 'No readable text was found in this PDF.'
        : 'No readable text could be extracted from this document.',
    )
  }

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
  const keyTerms = extractTopKeyTerms(allText, 12)

  return {
    fileName,
    fileType: kind,
    pageCount: parsed.pages.length,
    wordCount: countWords(allText),
    charCount: allText.length,
    tableCount: parsed.tableCount,
    headings,
    keyTerms,
    preview,
    chunks,
  }
}

/**
 * Main entry point: parses a PDF, DOCX, or DOC browser File into structured pages and chunks.
 */
export async function parseDocumentFile(
  file: File,
  kind: DocumentFileKind,
  onProgress?: (message: string) => void,
): Promise<ParsedDocument> {
  const parsed = await parseDocumentPagesOnly(file, kind, onProgress)
  onProgress?.('Organizing document sections…')
  return buildParsedDocumentFromPages(file.name, kind, parsed)
}
