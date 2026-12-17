import { jsPDF } from 'jspdf'
import { stripLeadingPreamble } from '../agent/runAgentTurn'
import { parseMessageContent } from '../parsing/parseMessage'
import type { PythonExecutionResult } from '../python/types'
import type { ChartData, ChatMessage, Session } from '../types'
import { svgToPngBlob } from '../utils/image'
import { buildDocxReport } from './docxExport'
import { renderMermaidPngBatch } from './mermaidExport'

/** 2 cm print margin on all 4 sides (top, right, bottom, left) in PDF points. */
const PAGE_MARGIN_PT = Math.round((2 / 2.54) * 72 * 10) / 10 // ~56.7 pt

export function cleanReportTitle(raw: string): string {
  return (raw || '')
    .replace(/\.(csv|xlsx|xls|tsv|parquet|pdf|docx|doc)\b/gi, '')
    .replace(/([_-]merged)+/gi, ' ')
    .replace(/[_-]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim()
}

export function getSuggestedPdfFileName(fileName: string): string {
  const base = getBaseFileName(fileName)
  const dateStamp = new Date().toISOString().slice(0, 10)
  return `${base}_Report_${dateStamp}.pdf`
}

/**
 * Sanitizes Unicode characters unsupported by jsPDF's built-in WinAnsi fonts
 * so arrows, math operators, smart quotes, dashes, and emojis never render as garbled glyphs.
 */
export function sanitizePdfText(raw: string): string {
  return (raw || '')
    .replace(/\u2192/g, '->')
    .replace(/\u2190/g, '<-')
    .replace(/\u2194/g, '<->')
    .replace(/\u2264/g, '<=')
    .replace(/\u2265/g, '>=')
    .replace(/\u2260/g, '!=')
    .replace(/\u2248/g, '~=')
    .replace(/\u00d7/g, 'x')
    .replace(/\u00f7/g, '/')
    .replace(/\u00b1/g, '+/-')
    .replace(/[\u2018\u2019\u2032]/g, "'")
    .replace(/[\u201c\u201d\u2033]/g, '"')
    .replace(/[\u2013\u2014\u2212]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u00a0/g, ' ')
    .replace(/[\u2022\u25cf\u25aa\u25b8]/g, '-')
    // Strip surrogate pairs (emojis) & control chars outside printable Latin-1
    .replace(/[\uD800-\uDFFF]/g, '')
    .replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF]/g, '')
    .replace(/[ \t]{2,}/g, ' ')
}

export interface PdfSaveFileHandle {
  createWritable: () => Promise<{
    write: (data: Blob) => Promise<void>
    close: () => Promise<void>
  }>
}

type ShowSaveFilePickerFn = (options?: {
  suggestedName?: string
  types?: Array<{
    description?: string
    accept: Record<string, string[]>
  }>
}) => Promise<PdfSaveFileHandle>

export type PdfFilePickerOutcome =
  | { status: 'picked'; handle: PdfSaveFileHandle }
  | { status: 'cancelled' }
  | { status: 'unsupported' }

/**
 * Opens the native OS Save File Picker immediately on user click (must be called
 * before any long async work so the browser preserves user-gesture activation).
 */
export async function openPdfSaveFilePicker(
  suggestedName: string,
): Promise<PdfFilePickerOutcome> {
  const picker = (globalThis as unknown as { showSaveFilePicker?: ShowSaveFilePickerFn })
    .showSaveFilePicker
  if (typeof picker !== 'function') {
    return { status: 'unsupported' }
  }
  try {
    const handle = await picker({
      suggestedName,
      types: [
        {
          description: 'PDF Document',
          accept: { 'application/pdf': ['.pdf'] },
        },
      ],
    })
    return { status: 'picked', handle }
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return { status: 'cancelled' }
    }
    return { status: 'unsupported' }
  }
}

export interface ExportPdfOptions {
  /** Include user prompts, report title block, and page numbers for full-chat reports. */
  includeUserPrompts?: boolean
  /** Optional File System Access API handle opened via openPdfSaveFilePicker(). */
  fileHandle?: PdfSaveFileHandle | null
  /** Optional override filename. */
  suggestedFileName?: string
}

function getBaseFileName(fileName: string): string {
  const cleaned = cleanReportTitle(fileName).replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_+|_+$/g, '')
  return cleaned || 'Report'
}

function normalizeImageDataUrl(img: string): string {
  const trimmed = (img || '').trim()
  if (!trimmed) return ''
  return trimmed.startsWith('data:image/') ? trimmed : `data:image/png;base64,${trimmed}`
}

function stripInlineFormatting(text: string): string {
  return (text || '')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*\n]+)\*/g, '$1')
    .replace(/~~([^~]+)~~/g, '$1')
    .trim()
}

function cleanHeadingText(text: string): string {
  return cleanReportTitle(stripInlineFormatting(text))
}

function assistantMessageElements(): HTMLElement[] {
  return Array.from(
    globalThis.document.querySelectorAll<HTMLElement>('.chat-column .message.message-assistant'),
  )
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve) => {
    const reader = new FileReader()
    reader.onloadend = () => {
      resolve(typeof reader.result === 'string' ? reader.result : '')
    }
    reader.onerror = () => resolve('')
    reader.readAsDataURL(blob)
  })
}

async function chartSvgToDataUrl(svg: SVGSVGElement | null | undefined): Promise<string> {
  if (!(svg instanceof SVGSVGElement)) return ''
  try {
    return await blobToDataUrl(await svgToPngBlob(svg, 2))
  } catch (err) {
    console.warn('Could not rasterize chart for export:', err)
    return ''
  }
}

function detectPdfImageFormat(dataUrl: string): 'PNG' | 'JPEG' {
  if (/^data:image\/jpe?g;/i.test(dataUrl)) return 'JPEG'
  return 'PNG'
}

function imageDataUrlSize(dataUrl: string): { width: number; height: number } | null {
  try {
    const clean = normalizeImageDataUrl(dataUrl)
    if (detectPdfImageFormat(clean) !== 'PNG') return null
    const base64 = clean.slice(clean.lastIndexOf(',') + 1)
    const binary = atob(base64)
    if (binary.length < 24) return null
    const bytes = new Uint8Array(24)
    for (let index = 0; index < 24; index++) bytes[index] = binary.charCodeAt(index)
    const view = new DataView(bytes.buffer)
    const w = view.getUint32(16)
    const h = view.getUint32(20)
    if (w > 0 && h > 0 && w < 20000 && h < 20000) {
      return { width: w, height: h }
    }
    return null
  } catch {
    return null
  }
}

function collectMessageImages(message: ChatMessage): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  const push = (raw: string) => {
    const norm = normalizeImageDataUrl(raw)
    if (!norm || seen.has(norm)) return
    seen.add(norm)
    out.push(norm)
  }
  if (Array.isArray(message.images)) {
    for (const img of message.images) push(img)
  }
  if (Array.isArray(message.codeSteps)) {
    for (const step of message.codeSteps) {
      if (Array.isArray(step.images)) {
        for (const img of step.images) push(img)
      }
    }
  }
  // Also capture inline markdown data-URL images ![alt](data:image/...)
  if (typeof message.content === 'string') {
    const mdImgRe = /!\[[^\]]*\]\((data:image\/[^)\s]+)\)/g
    for (const match of message.content.matchAll(mdImgRe)) {
      if (match[1]) push(match[1])
    }
  }
  return out
}

interface PreparedPdfEntry {
  message: ChatMessage
  blocks: ReturnType<typeof parseMessageContent>
}

/**
 * Print-ready vector PDF export.
 *
 * - 2 cm margins on top, right, bottom, and left
 * - Scales cleanly to thousands of messages with periodic event-loop yielding
 * - Full-width tables with dynamic font sizing so wide tables never overlap
 * - High-resolution centered figures (Python plots, code-step plots, SVG charts, Mermaid)
 * - Supports writing directly to a native OS Save File Picker handle or fallback download
 */
export async function exportAnalysisAsPdf(
  session: Session,
  messages: ChatMessage[],
  pythonResult?: PythonExecutionResult | null,
  onProgress?: (status: string) => void,
  options?: ExportPdfOptions,
): Promise<void> {
  onProgress?.('Preparing report…')
  const includeUserPrompts = Boolean(options?.includeUserPrompts)
  const baseName = getBaseFileName(session.fileName)
  const targetFileName = options?.suggestedFileName || `${baseName}_Report.pdf`
  const validMessages = messages.filter(
    (message) =>
      (typeof message.content === 'string' && message.content.trim().length > 0) ||
      (Array.isArray(message.images) && message.images.length > 0) ||
      (Array.isArray(message.codeSteps) && message.codeSteps.length > 0),
  )

  const prepared: PreparedPdfEntry[] = validMessages.map((message) => ({
    message,
    blocks:
      message.role === 'assistant'
        ? parseMessageContent(stripLeadingPreamble(message.content || ''))
        : [],
  }))

  const mermaidCodes = prepared.flatMap((entry) =>
    entry.blocks.filter((block) => block.type === 'mermaid').map((block) => block.code),
  )

  let mermaidImages: string[] = []
  if (mermaidCodes.length > 0) {
    onProgress?.(
      `Rendering ${mermaidCodes.length} diagram${mermaidCodes.length === 1 ? '' : 's'}…`,
    )
    try {
      mermaidImages = await renderMermaidPngBatch(mermaidCodes, (done, total) => {
        if (done < total) onProgress?.(`Rendering diagrams… ${done}/${total}`)
      })
    } catch {
      mermaidImages = []
    }
  }

  const pdf = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4', compress: true })
  const pageWidth = pdf.internal.pageSize.getWidth()
  const pageHeight = pdf.internal.pageSize.getHeight()
  const margin = PAGE_MARGIN_PT
  const contentWidth = pageWidth - margin * 2
  const bottomLimit = pageHeight - margin - (includeUserPrompts ? 14 : 0)
  let y = margin + 12

  const ensureSpace = (neededHeight: number) => {
    if (y + neededHeight > bottomLimit) {
      pdf.addPage()
      y = margin + 12
    }
  }

  // Clean executive title block for full-chat reports
  if (includeUserPrompts) {
    const reportTitle = sanitizePdfText(cleanReportTitle(session.fileName) || 'Analysis Report')
    pdf.setFont('times', 'bold')
    pdf.setFontSize(18)
    pdf.setTextColor(15, 23, 42)
    const titleLines = pdf.splitTextToSize(reportTitle, contentWidth) as string[]
    for (const line of titleLines) {
      pdf.text(line.trim(), margin, y)
      y += 22
    }

    const userFiles = [
      ...new Set(
        (session.tables ?? [])
          .filter((t) => !t.generated)
          .map((t) => t.sourceFile || t.name),
      ),
      ...(session.documents ?? []).map((d) => d.fileName),
    ]
    const metaParts = [
      `Generated ${new Date().toLocaleString()}`,
      `${validMessages.length} message${validMessages.length === 1 ? '' : 's'}`,
    ]
    if (userFiles.length > 0) {
      metaParts.push(`Sources: ${userFiles.slice(0, 6).join(', ')}${userFiles.length > 6 ? ` (+${userFiles.length - 6} more)` : ''}`)
    }
    pdf.setFont('times', 'normal')
    pdf.setFontSize(9.5)
    pdf.setTextColor(100, 116, 139)
    const metaLines = pdf.splitTextToSize(sanitizePdfText(metaParts.join(' | ')), contentWidth) as string[]
    for (const line of metaLines) {
      pdf.text(line.trim(), margin, y)
      y += 13
    }

    y += 4
    pdf.setDrawColor(203, 213, 225)
    pdf.setLineWidth(0.8)
    pdf.line(margin, y, margin + contentWidth, y)
    y += 18
  }

  /**
   * Draws a single line of text either flush-left (last line of a paragraph)
   * or full-width justified between `xLeft` and `xLeft + maxWidth`.
   */
  const drawJustifiedLine = (
    line: string,
    xLeft: number,
    maxWidth: number,
    isLastLine: boolean,
  ) => {
    const trimmed = sanitizePdfText(line).trim()
    if (!trimmed) return
    if (isLastLine) {
      pdf.text(trimmed, xLeft, y)
      return
    }
    const words = trimmed.split(/\s+/)
    if (words.length <= 1) {
      pdf.text(trimmed, xLeft, y)
      return
    }
    const wordsWidth = words.reduce((sum, w) => sum + pdf.getTextWidth(w), 0)
    if (wordsWidth < maxWidth * 0.62 || wordsWidth > maxWidth) {
      pdf.text(trimmed, xLeft, y)
      return
    }
    const gap = (maxWidth - wordsWidth) / (words.length - 1)
    let curX = xLeft
    for (const word of words) {
      pdf.text(word, curX, y)
      curX += pdf.getTextWidth(word) + gap
    }
  }

  const drawFigure = (rawDataUrl: string) => {
    const dataUrl = normalizeImageDataUrl(rawDataUrl)
    if (!dataUrl) return
    const format = detectPdfImageFormat(dataUrl)
    const size = imageDataUrlSize(dataUrl)
    const maxW = contentWidth
    const maxH = 290
    let width = maxW
    let height = size && size.width > 0 ? (width * size.height) / size.width : 210
    if (height > maxH) {
      height = maxH
      width = size && size.height > 0 ? (height * size.width) / size.height : maxW
    }

    ensureSpace(height + 18)
    try {
      const x = margin + (contentWidth - width) / 2
      pdf.addImage(dataUrl, format, x, y, width, height, undefined, 'FAST')
      y += height + 18
    } catch {
      // Ignore malformed image data URL so the rest of the report still saves cleanly
    }
  }

  const drawTable = (headers: string[], rows: string[][]) => {
    if (headers.length === 0) return
    const maxCols = 12
    const slicedHeaders = headers.slice(0, maxCols)
    const colCount = slicedHeaders.length
    const cleanHeaders = slicedHeaders.map((h) =>
      sanitizePdfText(cleanReportTitle(stripInlineFormatting(h))),
    )
    const cleanRows = rows.map((row) =>
      slicedHeaders.map((_h, idx) => sanitizePdfText(stripInlineFormatting(row[idx] ?? ''))),
    )

    const tableWidth = contentWidth
    const tableX = margin

    const weights = cleanHeaders.map((header, colIdx) => {
      let maxLen = Math.max(header.length, 5)
      for (let r = 0; r < Math.min(cleanRows.length, 40); r++) {
        const cellLen = (cleanRows[r]?.[colIdx] ?? '').length
        if (cellLen > maxLen) maxLen = cellLen
      }
      return Math.min(Math.max(maxLen, 5), 32)
    })
    const totalWeight = weights.reduce((a, b) => a + b, 0) || 1
    const colWidths = weights.map((w) => (w / totalWeight) * tableWidth)

    // Dynamically scale table typography so wide tables never crush into 1-char vertical columns
    const tableFontSize =
      colCount <= 4 ? 10.5 : colCount <= 6 ? 9.5 : colCount <= 9 ? 8.5 : 7.5
    const lineHeight = Math.round(tableFontSize * 1.32)
    const cellPadX = colCount <= 6 ? 5 : 3
    const cellPadY = colCount <= 6 ? 8 : 6

    pdf.setFont('times', 'bold')
    pdf.setFontSize(tableFontSize)
    const headerCellLines = cleanHeaders.map((h, i) =>
      pdf.splitTextToSize(h || ' ', Math.max(16, colWidths[i] - cellPadX * 2)) as string[],
    )
    const maxHeaderLines = Math.max(1, ...headerCellLines.map((l) => l.length))
    const headerHeight = maxHeaderLines * lineHeight + cellPadY

    const computeRowLines = (row: string[]) => {
      pdf.setFont('times', 'normal')
      pdf.setFontSize(tableFontSize)
      return cleanHeaders.map((_h, cIdx) =>
        pdf.splitTextToSize(row[cIdx] ?? '', Math.max(16, colWidths[cIdx] - cellPadX * 2)) as string[],
      )
    }

    const firstRowHeight =
      cleanRows.length > 0
        ? Math.max(1, ...computeRowLines(cleanRows[0]).map((l) => l.length)) * lineHeight + cellPadY
        : 0

    const renderTableHeader = () => {
      pdf.setFont('times', 'bold')
      pdf.setFontSize(tableFontSize)
      let x = tableX
      for (let i = 0; i < colCount; i++) {
        const colW = colWidths[i]
        pdf.setFillColor(241, 245, 249)
        pdf.setDrawColor(203, 213, 225)
        pdf.setLineWidth(0.55)
        pdf.rect(x, y, colW, headerHeight, 'FD')

        pdf.setTextColor(15, 23, 42)
        const lines = headerCellLines[i]
        const textBlockH = lines.length * lineHeight
        const startY = y + (headerHeight - textBlockH) / 2 + tableFontSize * 0.88
        lines.forEach((line, lineIdx) => {
          pdf.text(line.trim(), x + colW / 2, startY + lineIdx * lineHeight, {
            align: 'center',
          })
        })
        x += colW
      }
      y += headerHeight
    }

    y += 4
    // Keep table header together with at least the first data row so header never orphans
    ensureSpace(headerHeight + firstRowHeight + 4)
    renderTableHeader()

    for (let rIdx = 0; rIdx < cleanRows.length; rIdx++) {
      const row = cleanRows[rIdx]
      const rowCellLines = computeRowLines(row)
      const maxLines = Math.max(1, ...rowCellLines.map((l) => l.length))
      const rowHeight = maxLines * lineHeight + cellPadY

      if (y + rowHeight > bottomLimit) {
        pdf.addPage()
        y = margin + 12
        renderTableHeader()
      }

      let x = tableX
      for (let cIdx = 0; cIdx < colCount; cIdx++) {
        const colW = colWidths[cIdx]
        pdf.setDrawColor(203, 213, 225)
        pdf.setLineWidth(0.45)
        if (rIdx % 2 === 1) {
          pdf.setFillColor(248, 250, 252)
          pdf.rect(x, y, colW, rowHeight, 'FD')
        } else {
          pdf.rect(x, y, colW, rowHeight, 'S')
        }

        pdf.setFont('times', 'normal')
        pdf.setFontSize(tableFontSize)
        pdf.setTextColor(30, 41, 59)
        const lines = rowCellLines[cIdx]
        const textBlockH = lines.length * lineHeight
        const startY = y + (rowHeight - textBlockH) / 2 + tableFontSize * 0.88
        lines.forEach((line, lineIdx) => {
          pdf.text(line.trim(), x + colW / 2, startY + lineIdx * lineHeight, {
            align: 'center',
          })
        })
        x += colW
      }
      y += rowHeight
    }

    y += 12
  }

  const drawChartFallbackTable = (chart: ChartData) => {
    const headers = [chart.xLabel || 'Category', chart.yLabel || 'Value']
    const rows =
      chart.type === 'elbow'
        ? chart.points.map((p) => [String(p.x), String(p.y)])
        : chart.points.map((p) => [p.label, String(p.value)])
    drawTable(headers, rows)
  }

  const drawUserPrompt = (promptText: string, turnNumber: number) => {
    const clean = sanitizePdfText(promptText).trim()
    if (!clean) return
    pdf.setFont('times', 'bold')
    pdf.setFontSize(11)
    const padX = 10
    const padY = 8
    const lineStep = 15
    const wrapped = pdf.splitTextToSize(`Q${turnNumber}: ${clean}`, contentWidth - padX * 2) as string[]
    const boxHeight = wrapped.length * lineStep + padY * 2 - 3

    ensureSpace(boxHeight + 18)
    pdf.setFillColor(248, 250, 252)
    pdf.setDrawColor(226, 232, 240)
    pdf.setLineWidth(0.6)
    pdf.rect(margin, y, contentWidth, boxHeight, 'FD')
    // Left accent stripe
    pdf.setFillColor(51, 65, 85)
    pdf.rect(margin, y, 3, boxHeight, 'F')

    pdf.setTextColor(15, 23, 42)
    let textY = y + padY + 9
    for (const line of wrapped) {
      pdf.text(line.trim(), margin + padX, textY)
      textY += lineStep
    }
    y += boxHeight + 14
  }

  const bodyFontSize = 11.5
  const bodyLineStep = bodyFontSize * 1.48

  const drawMarkdown = (markdown: string) => {
    if (!markdown.trim()) return
    const withoutCode = markdown
      .replace(/```[\w+-]*[ \t]*\r?\n[\s\S]*?```/g, '')
      .replace(/!\[[^\]]*\]\(data:image\/[^)\s]+\)/g, '')
      .trim()
    if (!withoutCode) return

    const lines = withoutCode.split('\n')
    let paragraphBuffer: string[] = []

    const flushParagraph = () => {
      if (paragraphBuffer.length === 0) return
      const joined = sanitizePdfText(cleanReportTitle(stripInlineFormatting(paragraphBuffer.join(' '))))
      paragraphBuffer = []
      if (!joined) return

      pdf.setFont('times', 'normal')
      pdf.setFontSize(bodyFontSize)
      pdf.setTextColor(30, 41, 59)
      const wrapped = pdf.splitTextToSize(joined, contentWidth) as string[]
      for (let i = 0; i < wrapped.length; i++) {
        ensureSpace(bodyLineStep)
        drawJustifiedLine(wrapped[i], margin, contentWidth, i === wrapped.length - 1)
        y += bodyLineStep
      }
      y += 6
    }

    for (const rawLine of lines) {
      const trimmed = rawLine.trim()
      if (!trimmed) {
        flushParagraph()
        continue
      }

      if (/^---+$/.test(trimmed)) {
        flushParagraph()
        continue
      }

      const headingMatch = /^(#{1,6})\s+(.*)$/.exec(trimmed)
      if (headingMatch) {
        flushParagraph()
        const level = headingMatch[1].length
        const headingText = sanitizePdfText(cleanHeadingText(headingMatch[2]))
        if (!headingText) continue
        const fontSize = level === 1 ? 14 : 12
        const lineStep = fontSize * 1.45
        y += level === 1 ? 10 : 6
        pdf.setFont('times', 'bold')
        pdf.setFontSize(fontSize)
        pdf.setTextColor(15, 23, 42)
        const wrapped = pdf.splitTextToSize(headingText, contentWidth) as string[]
        ensureSpace(wrapped.length * lineStep + 18)
        for (const wLine of wrapped) {
          pdf.text(wLine.trim(), margin, y)
          y += lineStep
        }
        y += 4
        continue
      }

      const quoteMatch = /^>\s?(.*)$/.exec(trimmed)
      if (quoteMatch) {
        flushParagraph()
        const quoteText = sanitizePdfText(cleanReportTitle(stripInlineFormatting(quoteMatch[1])))
        if (!quoteText) continue
        pdf.setFont('times', 'italic')
        pdf.setFontSize(bodyFontSize)
        pdf.setTextColor(51, 65, 85)
        const wrapped = pdf.splitTextToSize(quoteText, contentWidth - 10) as string[]
        for (let i = 0; i < wrapped.length; i++) {
          ensureSpace(bodyLineStep)
          drawJustifiedLine(wrapped[i], margin + 10, contentWidth - 10, i === wrapped.length - 1)
          y += bodyLineStep
        }
        y += 6
        continue
      }

      const listMatch = /^(?:([-*+])|(\d+[.)]))\s+(.*)$/.exec(trimmed)
      if (listMatch) {
        flushParagraph()
        const bullet = listMatch[2] ? listMatch[2] : '-'
        const itemText = sanitizePdfText(cleanReportTitle(stripInlineFormatting(listMatch[3])))
        if (!itemText) continue
        const indent = 16
        pdf.setFont('times', 'normal')
        pdf.setFontSize(bodyFontSize)
        pdf.setTextColor(30, 41, 59)
        const wrapped = pdf.splitTextToSize(itemText, contentWidth - indent) as string[]
        ensureSpace(bodyLineStep)
        pdf.setFont('times', 'bold')
        pdf.text(bullet, margin, y)
        pdf.setFont('times', 'normal')
        for (let i = 0; i < wrapped.length; i++) {
          ensureSpace(bodyLineStep)
          drawJustifiedLine(
            wrapped[i],
            margin + indent,
            contentWidth - indent,
            i === wrapped.length - 1,
          )
          y += bodyLineStep
        }
        y += 3
        continue
      }

      paragraphBuffer.push(trimmed)
    }

    flushParagraph()
  }

  const domMessages = typeof globalThis.document !== 'undefined' ? assistantMessageElements() : []
  const embeddedImages = new Set<string>()
  let assistantIndex = 0
  let userTurnIndex = 0
  let mermaidIndex = 0

  for (let index = 0; index < prepared.length; index++) {
    // Yield periodically so exporting hundreds or thousands of chat messages never freezes the UI
    if (index > 0 && index % 20 === 0) {
      onProgress?.(`Building PDF… ${index}/${prepared.length} messages`)
      await new Promise((resolve) => setTimeout(resolve, 0))
    }

    const { message, blocks } = prepared[index]

    if (message.role === 'user') {
      if (includeUserPrompts) {
        userTurnIndex += 1
        drawUserPrompt(message.content, userTurnIndex)
      }
      continue
    }

    const dom =
      typeof globalThis.document !== 'undefined'
        ? (globalThis.document.querySelector<HTMLElement>(
            `.message-assistant[data-message-id="${message.id}"]`,
          ) ?? domMessages[assistantIndex])
        : undefined
    assistantIndex += 1

    const chartSvgs = dom?.querySelectorAll<SVGSVGElement>(
      '.figure .elbow-chart svg, .figure .series-chart svg',
    )
    const mermaidWrappers = dom?.querySelectorAll<HTMLElement>('.mermaid-wrapper')
    let chartIndex = 0
    let localMermaidIdx = 0

    const msgImages = collectMessageImages(message)
    const hasInlineCharts = blocks.some((b) => b.type === 'mermaid' || b.type === 'chart')
    const shouldInterleaveImages = msgImages.length > 0 && !hasInlineCharts
    const hasTables = blocks.some((b) => b.type === 'table')
    let nextImageIdx = 0

    for (let blockIdx = 0; blockIdx < blocks.length; blockIdx++) {
      const block = blocks[blockIdx]

      if (block.type === 'mermaid') {
        const wrapper = mermaidWrappers?.[localMermaidIdx++]
        const switchedSvg = wrapper?.querySelector<SVGSVGElement>('.series-chart svg')
        const switchedDataUrl = switchedSvg ? await chartSvgToDataUrl(switchedSvg) : ''
        const image = switchedDataUrl || mermaidImages[mermaidIndex]
        mermaidIndex += 1
        if (image) {
          drawFigure(image)
        }
        continue
      }

      if (block.type === 'chart') {
        const dataUrl = await chartSvgToDataUrl(chartSvgs?.[chartIndex])
        chartIndex += 1
        if (dataUrl) {
          drawFigure(dataUrl)
        } else {
          drawChartFallbackTable(block.chart)
        }
        continue
      }

      if (block.type === 'table') {
        drawTable(block.headers, block.rows)
      } else {
        drawMarkdown(block.content)
      }

      const placeAfterThisBlock =
        shouldInterleaveImages &&
        nextImageIdx < msgImages.length &&
        (hasTables
          ? block.type === 'table'
          : block.type === 'markdown' && blockIdx < blocks.length - 1)
      if (placeAfterThisBlock) {
        const imgUrl = msgImages[nextImageIdx++]
        embeddedImages.add(imgUrl)
        drawFigure(imgUrl)
      }
    }

    // Include executed SQL/Python tables if the assistant prose did not already render inline tables
    if (!hasTables && Array.isArray(message.codeSteps)) {
      for (const step of message.codeSteps) {
        if (step.table && step.table.headers.length > 0 && step.table.rows.length > 0) {
          drawTable(step.table.headers, step.table.rows.slice(0, 60))
        }
      }
    }

    // Draw any remaining images from this message (including when inline charts also existed)
    const remainingMsgImages = shouldInterleaveImages
      ? msgImages.slice(nextImageIdx)
      : msgImages.filter((img) => !embeddedImages.has(img))
    for (const imgUrl of remainingMsgImages) {
      embeddedImages.add(imgUrl)
      drawFigure(imgUrl)
    }

    if (index < prepared.length - 1) {
      y += 10
    }
  }

  const remainingPyImages = (pythonResult?.images ?? [])
    .map(normalizeImageDataUrl)
    .filter((img) => img && !embeddedImages.has(img))

  if (remainingPyImages.length > 0) {
    for (const imgUrl of remainingPyImages) {
      drawFigure(imgUrl)
    }
  }

  // Add subtle page numbers on full-chat reports
  if (includeUserPrompts) {
    const totalPages = pdf.getNumberOfPages()
    pdf.setFont('times', 'normal')
    pdf.setFontSize(9)
    pdf.setTextColor(148, 163, 184)
    for (let p = 1; p <= totalPages; p++) {
      pdf.setPage(p)
      pdf.text(`Page ${p} of ${totalPages}`, pageWidth - margin, pageHeight - 24, {
        align: 'right',
      })
    }
  }

  onProgress?.('Saving PDF file…')
  if (options?.fileHandle) {
    const blob = pdf.output('blob')
    const writable = await options.fileHandle.createWritable()
    await writable.write(blob)
    await writable.close()
    return
  }

  pdf.save(targetFileName)
}

/**
 * One-click full-conversation PDF report saver.
 * Opens the native OS Save File Picker immediately inside the click gesture,
 * then generates and writes a clean PDF of the entire chat (all prompts, answers,
 * tables, charts, Mermaid diagrams, and Python images).
 */
export async function saveFullChatReportPdf(
  session: Session,
  messages: ChatMessage[],
  pythonResult?: PythonExecutionResult | null,
  onProgress?: (status: string) => void,
): Promise<{ saved: boolean; cancelled: boolean }> {
  const suggestedFileName = getSuggestedPdfFileName(session.fileName)
  const picked = await openPdfSaveFilePicker(suggestedFileName)
  if (picked.status === 'cancelled') {
    return { saved: false, cancelled: true }
  }

  await exportAnalysisAsPdf(session, messages, pythonResult, onProgress, {
    includeUserPrompts: true,
    fileHandle: picked.status === 'picked' ? picked.handle : null,
    suggestedFileName,
  })
  return { saved: true, cancelled: false }
}

/**
 * Word document export (.docx).
 */
export async function exportAnalysisAsDoc(
  session: Session,
  messages: ChatMessage[],
  pythonResult?: PythonExecutionResult | null,
  onProgress?: (status: string) => void,
): Promise<void> {
  onProgress?.('Formatting Word document & visual assets…')
  const { blob, fileName } = await buildDocxReport(session, messages, pythonResult, onProgress)

  onProgress?.('Saving Word file (.docx)…')
  const url = URL.createObjectURL(blob)
  const link = globalThis.document.createElement('a')
  link.href = url
  link.download = fileName
  globalThis.document.body.appendChild(link)
  link.click()
  globalThis.document.body.removeChild(link)
  URL.revokeObjectURL(url)
}

function cleanMarkdownForText(markdown: string): string {
  return cleanReportTitle(
    markdown
      .replace(/```[a-z]*\r?\n([\s\S]*?)```/g, '$1')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/\*\*([^*]+)\*\*/g, '$1')
      .replace(/\*([^*]+)\*/g, '$1')
      .replace(/^#+\s+/gm, '')
      .replace(/<[^>]*>/g, '')
      .trim(),
  )
}

/** Plain Text (.txt) Export. */
export function exportAnalysisAsText(
  session: Session,
  messages: ChatMessage[],
  pythonResult?: PythonExecutionResult | null,
  onProgress?: (status: string) => void,
): void {
  onProgress?.('Compiling plain-text summary…')
  const baseName = getBaseFileName(session.fileName)
  const filtered = messages.filter(
    (message) => message.role === 'assistant' && message.content && message.content.trim(),
  )

  let content = filtered.map((message) => cleanMarkdownForText(message.content)).join('\n\n')

  if (pythonResult?.stdout) {
    content += `\n\n${pythonResult.stdout.trim()}\n`
  }

  const blob = new Blob([content.trim() + '\n'], { type: 'text/plain;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = globalThis.document.createElement('a')
  link.href = url
  link.download = `${baseName}_Report.txt`
  globalThis.document.body.appendChild(link)
  link.click()
  globalThis.document.body.removeChild(link)
  URL.revokeObjectURL(url)
}
