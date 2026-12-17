import { parseMessageContent } from '../parsing/parseMessage'
import { stripInlineMarkdown } from '../parsing/inlineMarkdown'
import { stripPageCitationsForSlides, type SlideItem } from '../studio/studioUtils'
import { svgToPngBlob } from '../utils/image'

export type PresentationTheme = 'studio' | 'paper' | 'warm' | 'ink'

interface PptxPalette {
  bg: string
  surface: string
  cardBg: string
  title: string
  body: string
  muted: string
  border: string
  accent: string
  accentSoft: string
  tableHeaderBg: string
  tableHeaderText: string
  tableAltBg: string
  isDark: boolean
}

const PALETTES: Record<PresentationTheme, PptxPalette> = {
  studio: {
    bg: 'FFFFFF',
    surface: 'F7F7F9',
    cardBg: 'F8F9FB',
    title: '141416',
    body: '3A3A42',
    muted: '71717A',
    border: 'E4E4E7',
    accent: '18181B',
    accentSoft: 'F4F4F5',
    tableHeaderBg: '18181B',
    tableHeaderText: 'FFFFFF',
    tableAltBg: 'F8F8FA',
    isDark: false,
  },
  paper: {
    bg: 'FFFFFF',
    surface: 'F8FAFC',
    cardBg: 'F8FAFC',
    title: '0F172A',
    body: '334155',
    muted: '64748B',
    border: 'E2E8F0',
    accent: '1E293B',
    accentSoft: 'F1F5F9',
    tableHeaderBg: '0F172A',
    tableHeaderText: 'FFFFFF',
    tableAltBg: 'F8FAFC',
    isDark: false,
  },
  warm: {
    bg: 'FAF8F4',
    surface: 'F2EEE6',
    cardBg: 'F4EFE6',
    title: '1C1917',
    body: '44403C',
    muted: '78716C',
    border: 'E5DFD5',
    accent: '9A3412',
    accentSoft: 'F5EBE0',
    tableHeaderBg: '292524',
    tableHeaderText: 'FAF8F4',
    tableAltBg: 'F4F0E8',
    isDark: false,
  },
  ink: {
    bg: '141518',
    surface: '1C1E23',
    cardBg: '1C1F26',
    title: 'F4F4F5',
    body: 'D4D4D8',
    muted: '9CA3AF',
    border: '2C2F36',
    accent: 'E4E4E7',
    accentSoft: '23262E',
    tableHeaderBg: '272A30',
    tableHeaderText: 'F4F4F5',
    tableAltBg: '1A1C21',
    isDark: true,
  },
}

export interface ParsedProseLine {
  text: string
  isBullet: boolean
  isHeading: boolean
  boldPrefix?: string
}

export function parseProseLines(markdown: string): ParsedProseLine[] {
  const out: ParsedProseLine[] = []
  const rawLines = markdown.replace(/\r\n/g, '\n').split('\n')

  for (const raw of rawLines) {
    const trimmed = raw.trim()
    if (!trimmed) continue
    if (/^[-*_]{3,}$/.test(trimmed) || /^!\[[^\]]*\]\([^)]*\)$/.test(trimmed)) continue

    const headingMatch = /^#{1,4}\s+(.+)$/.exec(trimmed)
    if (headingMatch) {
      out.push({
        text: stripInlineMarkdown(headingMatch[1]).trim(),
        isBullet: false,
        isHeading: true,
      })
      continue
    }

    const bulletMatch = /^(?:[-*•]|\d+[.)])\s+(.+)$/.exec(trimmed)
    const content = bulletMatch ? bulletMatch[1].trim() : trimmed
    const leadBold = /^\*\*([^*]{2,64})\*\*\s*[:—–-]?\s*(.*)$/.exec(content)

    if (leadBold) {
      const rest = stripInlineMarkdown(leadBold[2]).trim()
      out.push({
        text: rest,
        boldPrefix: leadBold[1].trim(),
        isBullet: Boolean(bulletMatch),
        isHeading: false,
      })
    } else {
      out.push({
        text: stripInlineMarkdown(content).trim(),
        isBullet: Boolean(bulletMatch),
        isHeading: false,
      })
    }
  }

  return out
}

function isNumericCell(val: string): boolean {
  const clean = val.trim().replace(/^[$€£¥]/, '').replace(/,/g, '')
  return /^-?\d+(?:\.\d+)?%?$/.test(clean)
}

/**
 * Computes proportional column widths (in inches) summing exactly to `totalWidth`,
 * weighted by each column's text length so narrow columns stay compact and wide
 * narrative columns have room to wrap cleanly.
 */
export function computeProportionalColWidths(
  headers: string[],
  rows: string[][],
  totalWidth: number,
): number[] {
  const colCount = headers.length
  if (colCount === 0) return []
  if (colCount === 1) return [Number(totalWidth.toFixed(3))]

  const weights = headers.map((h, cIdx) => {
    const headerLen = stripInlineMarkdown(h).length
    let p90Len = headerLen
    const lengths = rows.map((r) => stripInlineMarkdown(r[cIdx] ?? '').length).sort((a, b) => a - b)
    if (lengths.length > 0) {
      const idx = Math.min(lengths.length - 1, Math.floor(lengths.length * 0.85))
      p90Len = Math.max(headerLen, lengths[idx])
    }
    return Math.max(6, Math.min(48, p90Len))
  })

  const sumWeights = weights.reduce((a, b) => a + b, 0) || colCount
  const minW = Math.min(1.05, totalWidth / (colCount * 1.45))
  const rawWidths = weights.map((w) => Math.max(minW, (w / sumWeights) * totalWidth))
  const rawSum = rawWidths.reduce((a, b) => a + b, 0)

  return rawWidths.map((w) => Number(((w / rawSum) * totalWidth).toFixed(3)))
}

function estimateTableRowHeight(
  cells: string[],
  colWidths: number[],
  fontSizePt: number,
): number {
  const charW = (fontSizePt * 0.56) / 72
  const lineH = (fontSizePt * 1.42) / 72
  let maxLines = 1

  for (let i = 0; i < colWidths.length; i++) {
    const text = stripInlineMarkdown(cells[i] ?? '')
    const usableW = Math.max(0.45, colWidths[i] - 0.24)
    const charsPerLine = Math.max(6, Math.floor(usableW / charW))
    const lines = Math.max(1, Math.ceil(text.length / charsPerLine))
    if (lines > maxLines) maxLines = lines
  }

  return Math.min(1.65, maxLines * lineH + 0.18)
}

/**
 * Splits a long table's rows into slide-sized chunks that fit cleanly within
 * `maxBodyHeight` inches without overflowing into the footer.
 */
export function paginateTableRows(
  headers: string[],
  rows: string[][],
  colWidths: number[],
  fontSizePt: number,
  maxBodyHeight: number,
): string[][][] {
  if (rows.length === 0) return [[]]
  const headerH = estimateTableRowHeight(headers, colWidths, fontSizePt + 0.5) + 0.08
  const availH = Math.max(1.4, maxBodyHeight - headerH)

  const pages: string[][][] = []
  let current: string[][] = []
  let usedH = 0

  for (const row of rows) {
    const rowH = estimateTableRowHeight(row, colWidths, fontSizePt)
    if (current.length > 0 && usedH + rowH > availH) {
      pages.push(current)
      current = [row]
      usedH = rowH
    } else {
      current.push(row)
      usedH += rowH
    }
  }

  if (current.length > 0) {
    pages.push(current)
  }
  return pages
}

/**
 * Splits long prose/bullet lists into slide-sized chunks based on estimated
 * wrapped height so text never overflows off the bottom of a PowerPoint slide.
 */
export function paginateProseLines(
  lines: ParsedProseLine[],
  boxWidth: number,
  fontSizePt: number,
  maxHeight: number,
): ParsedProseLine[][] {
  if (lines.length === 0) return []
  const charW = (fontSizePt * 0.54) / 72
  const lineH = (fontSizePt * 1.44) / 72
  const usableW = Math.max(2.5, boxWidth - 0.38)
  const charsPerLine = Math.max(22, Math.floor(usableW / charW))

  const pages: ParsedProseLine[][] = []
  let current: ParsedProseLine[] = []
  let usedH = 0

  for (const line of lines) {
    const totalLen = (line.boldPrefix?.length ?? 0) + line.text.length + 2
    const wrappedLines = Math.max(1, Math.ceil(totalLen / charsPerLine))
    const itemH = wrappedLines * lineH + (line.isHeading ? 0.18 : 0.14)

    if (current.length > 0 && usedH + itemH > maxHeight) {
      pages.push(current)
      current = [line]
      usedH = itemH
    } else {
      current.push(line)
      usedH += itemH
    }
  }

  if (current.length > 0) {
    pages.push(current)
  }
  return pages
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () =>
      typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('Invalid blob'))
    reader.onerror = () => reject(reader.error ?? new Error('Blob read failed'))
    reader.readAsDataURL(blob)
  })
}

function readPngDimensions(dataUrl: string): { width: number; height: number } | null {
  try {
    if (!/^data:image\/png;base64,/i.test(dataUrl)) return null
    const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1)
    const bin = atob(base64.slice(0, 48))
    if (bin.length < 24) return null
    const bytes = new Uint8Array(24)
    for (let i = 0; i < 24; i++) bytes[i] = bin.charCodeAt(i)
    const view = new DataView(bytes.buffer)
    const width = view.getUint32(16)
    const height = view.getUint32(20)
    if (width > 0 && height > 0 && width < 25000 && height < 25000) {
      return { width, height }
    }
    return null
  } catch {
    return null
  }
}

async function getImageDimensions(
  dataUrl: string,
): Promise<{ width: number; height: number } | null> {
  const pngDims = readPngDimensions(dataUrl)
  if (pngDims) return pngDims
  if (typeof Image === 'undefined') return null
  return new Promise((resolve) => {
    const img = new Image()
    img.onload = () =>
      resolve(
        img.naturalWidth > 0 && img.naturalHeight > 0
          ? { width: img.naturalWidth, height: img.naturalHeight }
          : null,
      )
    img.onerror = () => resolve(null)
    img.src = dataUrl
  })
}

/**
 * Computes an exact aspect-ratio-preserving rectangle centered inside a target box
 * so PowerPoint NEVER stretches narrow vertical flowcharts or wide charts.
 */
export function fitImageBoxInInches(
  imgWidthPx: number,
  imgHeightPx: number,
  boxX: number,
  boxY: number,
  boxW: number,
  boxH: number,
): { x: number; y: number; w: number; h: number } {
  if (imgWidthPx <= 0 || imgHeightPx <= 0) {
    return { x: boxX, y: boxY, w: boxW, h: boxH }
  }
  const ratio = imgWidthPx / imgHeightPx
  let w = boxW
  let h = w / ratio
  if (h > boxH) {
    h = boxH
    w = h * ratio
  }
  const x = boxX + (boxW - w) / 2
  const y = boxY + (boxH - h) / 2
  return {
    x: Number(x.toFixed(3)),
    y: Number(y.toFixed(3)),
    w: Number(w.toFixed(3)),
    h: Number(h.toFixed(3)),
  }
}

/**
 * Renders a Mermaid diagram silently offscreen into a razor-sharp 3× HD PNG
 * (240–300 DPI quality) so it embeds cleanly into PowerPoint with exact aspect ratio.
 */
async function renderMermaidOffscreenToPng(
  code: string,
  isDark: boolean,
): Promise<string | null> {
  if (typeof document === 'undefined' || !code.trim()) return null
  const host = document.createElement('div')
  host.style.position = 'fixed'
  host.style.left = '-9999px'
  host.style.top = '0'
  host.style.width = '1200px'
  host.style.pointerEvents = 'none'
  host.style.opacity = '0'
  document.body.appendChild(host)

  try {
    const mermaidMod = await import('mermaid')
    const mermaid = mermaidMod.default
    mermaid.initialize({
      startOnLoad: false,
      theme: isDark ? 'dark' : 'neutral',
      securityLevel: 'strict',
      htmlLabels: false,
      fontFamily: 'Calibri, Segoe UI, Arial, sans-serif',
      themeVariables: {
        fontSize: '14px',
      },
      flowchart: {
        curve: 'basis',
        padding: 16,
        nodeSpacing: 36,
        rankSpacing: 38,
        useMaxWidth: false,
      },
    })
    const id = `pptx_mmd_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`
    const { svg } = await mermaid.render(id, code.trim())
    host.innerHTML = svg
    const svgEl = host.querySelector('svg')
    if (!(svgEl instanceof SVGSVGElement)) return null
    const pngBlob = await svgToPngBlob(svgEl, 3, false)
    return await blobToDataUrl(pngBlob)
  } catch {
    return null
  } finally {
    host.remove()
  }
}

interface ExpandedSlide {
  title: string
  isCover: boolean
  lines: ParsedProseLine[]
  table?: { headers: string[]; rows: string[][] }
  imageSrc?: string
  imageSize?: { width: number; height: number } | null
  speakerNotes?: string
}

function padNum(n: number): string {
  return String(n).padStart(2, '0')
}

function safeFileName(title: string): string {
  const clean = title
    .replace(/[<>:"/\\|?*]+/g, '')
    .replace(/\s+/g, '_')
    .slice(0, 60)
    .replace(/^_+|_+$/g, '')
  return `${clean || 'Presentation'}.pptx`
}

export interface SaveFileHandle {
  createWritable: () => Promise<{
    write: (data: Blob) => Promise<void>
    close: () => Promise<void>
  }>
}

/**
 * Prompts the browser's native Save File Picker immediately while user gesture
 * activation is fresh. Returns the handle, `'aborted'` if cancelled, or `null`
 * if the browser doesn't support `showSaveFilePicker` (caller falls back to download).
 */
export async function pickPptxSaveHandle(
  deckTitle: string,
): Promise<SaveFileHandle | 'aborted' | null> {
  const win = window as unknown as {
    showSaveFilePicker?: (opts: {
      suggestedName?: string
      types?: Array<{ description: string; accept: Record<string, string[]> }>
    }) => Promise<SaveFileHandle>
  }
  if (typeof win.showSaveFilePicker !== 'function') return null
  try {
    return await win.showSaveFilePicker({
      suggestedName: safeFileName(deckTitle),
      types: [
        {
          description: 'PowerPoint Presentation',
          accept: {
            'application/vnd.openxmlformats-officedocument.presentationml.presentation': ['.pptx'],
          },
        },
      ],
    })
  } catch (err) {
    if ((err as { name?: string })?.name === 'AbortError') return 'aborted'
    return null
  }
}

async function writePptxBlob(
  deckTitle: string,
  blob: Blob,
  prePickedHandle?: SaveFileHandle | null,
): Promise<boolean> {
  if (prePickedHandle) {
    const writable = await prePickedHandle.createWritable()
    await writable.write(blob)
    await writable.close()
    return true
  }

  const handle = await pickPptxSaveHandle(deckTitle)
  if (handle === 'aborted') return false
  if (handle) {
    const writable = await handle.createWritable()
    await writable.write(blob)
    await writable.close()
    return true
  }

  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = safeFileName(deckTitle)
  a.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1500)
  return true
}

/**
 * Generates ONE clean, 100% native editable 16:9 PowerPoint (.pptx) presentation
 * silently in the background (zero UI slide-by-slide flashing):
 * - Real editable text boxes, executive takeaway cards, and cover slide
 * - Real editable native PowerPoint tables with proportional columns & auto-pagination
 * - Offscreen-rendered Mermaid diagrams & attached chart images embedded crisply
 * - Real Speaker Notes in PowerPoint Presenter View
 */
export async function exportSlidesAsPptx(
  deckTitle: string,
  slides: SlideItem[],
  theme: PresentationTheme = 'studio',
  prePickedHandle?: SaveFileHandle | null,
): Promise<boolean> {
  if (!slides || slides.length === 0) return false

  const mod = await import('pptxgenjs')
  const PptxGenJS = mod.default ?? (mod as unknown as typeof import('pptxgenjs').default)
  const pptx = new PptxGenJS()

  pptx.layout = 'LAYOUT_WIDE' // 13.333" x 7.5" widescreen 16:9
  pptx.title = deckTitle
  pptx.author = 'Lumina Tabula'
  pptx.subject = deckTitle

  const palette = PALETTES[theme] ?? PALETTES.studio
  const FONT = 'Calibri'

  // Step 1: Parse each slide, render any Mermaid diagram offscreen to PNG, and paginate cleanly
  const expanded: ExpandedSlide[] = []
  const MAX_BODY_H = 4.45

  for (let idx = 0; idx < slides.length; idx++) {
    const item = slides[idx]
    const cleanTitle = stripPageCitationsForSlides(item.title)
    const cleanBody = stripPageCitationsForSlides(item.bodyMarkdown || '')
    const blocks = parseMessageContent(cleanBody)
    const tables = blocks.filter((b) => b.type === 'table')
    const mermaidBlock = blocks.find((b) => b.type === 'mermaid')
    const proseMd = blocks
      .filter((b) => b.type === 'markdown')
      .map((b) => b.content)
      .join('\n\n')
    const lines = parseProseLines(proseMd)

    let visualImage: string | undefined =
      item.imageSrc && /^data:image\//i.test(item.imageSrc) ? item.imageSrc : undefined

    if (!visualImage && mermaidBlock && mermaidBlock.type === 'mermaid') {
      const rendered = await renderMermaidOffscreenToPng(mermaidBlock.code, palette.isDark)
      if (rendered) visualImage = rendered
    }
    const visualSize = visualImage ? await getImageDimensions(visualImage) : null

    const isCover =
      idx === 0 &&
      slides.length > 1 &&
      tables.length === 0 &&
      !visualImage &&
      lines.length <= 4 &&
      cleanBody.length < 360

    if (isCover) {
      expanded.push({
        title: cleanTitle,
        isCover: true,
        lines,
        speakerNotes: item.speakerNotes,
      })
      continue
    }

    // Case A: Slide has tables
    if (tables.length > 0) {
      const firstTable = tables[0]
      const colCount = firstTable.headers.length
      const tableFont = colCount <= 4 ? 10.5 : colCount <= 6 ? 9.5 : 8.5

      const canSideBySide =
        lines.length > 0 &&
        lines.length <= 5 &&
        colCount <= 4 &&
        firstTable.rows.length <= 6 &&
        !visualImage

      if (canSideBySide) {
        expanded.push({
          title: cleanTitle,
          isCover: false,
          lines,
          table: { headers: firstTable.headers, rows: firstTable.rows },
          speakerNotes: item.speakerNotes,
        })
      } else {
        if (lines.length > 0 || visualImage) {
          const prosePages =
            lines.length > 0
              ? paginateProseLines(lines, visualImage ? 5.3 : 11.73, visualImage ? 13 : 14, MAX_BODY_H)
              : [[]]
          prosePages.forEach((chunk, pIdx) => {
            expanded.push({
              title: pIdx === 0 ? cleanTitle : `${cleanTitle} (cont.)`,
              isCover: false,
              lines: chunk,
              imageSrc: pIdx === 0 ? visualImage : undefined,
              imageSize: pIdx === 0 ? visualSize : undefined,
              speakerNotes: pIdx === 0 ? item.speakerNotes : undefined,
            })
          })
        }

        const fullTableW = 11.73
        const colWidths = computeProportionalColWidths(firstTable.headers, firstTable.rows, fullTableW)
        const tablePages = paginateTableRows(
          firstTable.headers,
          firstTable.rows,
          colWidths,
          tableFont,
          MAX_BODY_H,
        )
        tablePages.forEach((rowChunk, tIdx) => {
          const isFirstOfSlide = lines.length === 0 && !visualImage && tIdx === 0
          expanded.push({
            title: isFirstOfSlide
              ? cleanTitle
              : `${cleanTitle}${tablePages.length > 1 ? ` (${tIdx + 1}/${tablePages.length})` : ' — Data'}`,
            isCover: false,
            lines: [],
            table: { headers: firstTable.headers, rows: rowChunk },
            speakerNotes: isFirstOfSlide ? item.speakerNotes : undefined,
          })
        })
      }

      for (let extraIdx = 1; extraIdx < tables.length; extraIdx++) {
        const extraTbl = tables[extraIdx]
        const extraFont = extraTbl.headers.length <= 4 ? 10.5 : extraTbl.headers.length <= 6 ? 9.5 : 8.5
        const extraColW = computeProportionalColWidths(extraTbl.headers, extraTbl.rows, 11.73)
        const extraPages = paginateTableRows(
          extraTbl.headers,
          extraTbl.rows,
          extraColW,
          extraFont,
          MAX_BODY_H,
        )
        extraPages.forEach((rowChunk, tIdx) => {
          expanded.push({
            title: `${cleanTitle} — Table ${extraIdx + 1}${extraPages.length > 1 ? ` (${tIdx + 1}/${extraPages.length})` : ''}`,
            isCover: false,
            lines: [],
            table: { headers: extraTbl.headers, rows: rowChunk },
          })
        })
      }
      continue
    }

    // Case B: Prose + optional diagram/chart image
    if (lines.length > 0) {
      const boxW = visualImage ? 5.3 : 11.73
      const fontSize = visualImage ? 13 : 14
      const prosePages = paginateProseLines(lines, boxW, fontSize, MAX_BODY_H)
      prosePages.forEach((chunk, pIdx) => {
        expanded.push({
          title: pIdx === 0 ? cleanTitle : `${cleanTitle} (cont.)`,
          isCover: false,
          lines: chunk,
          imageSrc: pIdx === 0 ? visualImage : undefined,
          imageSize: pIdx === 0 ? visualSize : undefined,
          speakerNotes: pIdx === 0 ? item.speakerNotes : undefined,
        })
      })
    } else if (visualImage) {
      expanded.push({
        title: cleanTitle,
        isCover: false,
        lines: [],
        imageSrc: visualImage,
        imageSize: visualSize,
        speakerNotes: item.speakerNotes,
      })
    } else {
      expanded.push({
        title: cleanTitle,
        isCover: false,
        lines: [],
        speakerNotes: item.speakerNotes,
      })
    }
  }

  // Step 2: Render every expanded slide with clean, native editable PowerPoint shapes & text
  const total = expanded.length

  expanded.forEach((item, idx) => {
    const slide = pptx.addSlide()
    slide.background = { color: palette.bg }

    if (item.isCover) {
      // Crisp editorial cover slide
      slide.addShape(pptx.ShapeType.rect, {
        x: 0.85,
        y: 1.8,
        w: 0.08,
        h: 3.15,
        fill: { color: palette.accent },
        line: { color: palette.accent, width: 0 },
      })

      slide.addText(deckTitle.toUpperCase(), {
        x: 1.2,
        y: 1.8,
        w: 10.8,
        h: 0.35,
        fontFace: FONT,
        fontSize: 10,
        bold: true,
        color: palette.muted,
        charSpacing: 3,
        wrap: true,
      })

      slide.addText(item.title, {
        x: 1.2,
        y: 2.25,
        w: 10.8,
        h: 1.65,
        fontFace: FONT,
        fontSize: item.title.length > 60 ? 28 : 34,
        bold: true,
        color: palette.title,
        valign: 'top',
        wrap: true,
      })

      if (item.lines.length > 0) {
        const subtitle = item.lines
          .map((l) => (l.boldPrefix ? `${l.boldPrefix}: ${l.text}` : l.text))
          .join('\n')
        slide.addText(subtitle, {
          x: 1.2,
          y: 4.0,
          w: 10.2,
          h: 1.8,
          fontFace: FONT,
          fontSize: 14.5,
          color: palette.body,
          lineSpacingMultiple: 1.32,
          valign: 'top',
          wrap: true,
        })
      }

      slide.addShape(pptx.ShapeType.line, {
        x: 0.85,
        y: 6.78,
        w: 11.63,
        h: 0,
        line: { color: palette.border, width: 0.75 },
      })
      slide.addText(`${padNum(idx + 1)} / ${padNum(total)}`, {
        x: 10.5,
        y: 6.88,
        w: 1.98,
        h: 0.3,
        fontFace: FONT,
        fontSize: 9.5,
        color: palette.muted,
        align: 'right',
      })
    } else {
      // Top kicker + title + hairline divider
      slide.addText(`SLIDE ${padNum(idx + 1)}`, {
        x: 0.8,
        y: 0.38,
        w: 4,
        h: 0.24,
        fontFace: FONT,
        fontSize: 9,
        bold: true,
        color: palette.muted,
        charSpacing: 2.5,
      })

      const titleSize = item.title.length > 80 ? 18 : item.title.length > 52 ? 20.5 : 23
      slide.addText(item.title, {
        x: 0.8,
        y: 0.66,
        w: 11.73,
        h: 0.72,
        fontFace: FONT,
        fontSize: titleSize,
        bold: true,
        color: palette.title,
        valign: 'middle',
        wrap: true,
      })

      slide.addShape(pptx.ShapeType.line, {
        x: 0.8,
        y: 1.46,
        w: 11.73,
        h: 0,
        line: { color: palette.border, width: 0.75 },
      })

      const hasRightVisual = Boolean(item.table || item.imageSrc)
      const hasBoth = item.lines.length > 0 && hasRightVisual

      if (item.lines.length > 0) {
        // Single valid OOXML paragraph per line (never split bullet/non-bullet across runs)
        const bodyFont = hasBoth ? 13 : 14.5
        const textRuns: Array<{
          text: string
          options?: {
            bold?: boolean
            fontSize?: number
            color?: string
            bullet?: boolean
            breakLine?: boolean
            paraSpaceAfter?: number
          }
        }> = []

        item.lines.forEach((line) => {
          if (line.isHeading) {
            textRuns.push({
              text: line.text,
              options: {
                bold: true,
                fontSize: bodyFont + 1.5,
                color: palette.title,
                breakLine: true,
                paraSpaceAfter: 6,
              },
            })
            return
          }

          const combined = line.boldPrefix
            ? line.text
              ? `${line.boldPrefix} — ${line.text}`
              : line.boldPrefix
            : line.text

          textRuns.push({
            text: combined,
            options: {
              bold: Boolean(line.boldPrefix && !line.text),
              fontSize: bodyFont,
              color: palette.body,
              bullet: line.isBullet ? true : undefined,
              breakLine: true,
              paraSpaceAfter: 9,
            },
          })
        })

        slide.addText(textRuns, {
          x: 0.8,
          y: 1.68,
          w: hasBoth ? 5.3 : 11.73,
          h: 4.85,
          fontFace: FONT,
          valign: 'top',
          lineSpacingMultiple: 1.24,
          wrap: true,
          margin: [2, 4, 2, 4],
        })
      }

      // Clean native editable PowerPoint table with editorial horizontal rules
      if (item.table) {
        const { headers, rows } = item.table
        const tableW = hasBoth ? 6.13 : 11.73
        const tableX = hasBoth ? 6.4 : 0.8
        const colW = computeProportionalColWidths(headers, rows, tableW)
        const cellFont =
          headers.length <= 4 ? (hasBoth ? 10 : 10.5) : headers.length <= 6 ? 9.5 : 8.5
        const pad =
          headers.length <= 5
            ? ([5, 7, 5, 7] as [number, number, number, number])
            : ([3, 5, 3, 5] as [number, number, number, number])

        const cellBorder: [
          { pt: number; color: string },
          { pt: number; color: string },
          { pt: number; color: string },
          { pt: number; color: string },
        ] = [
          { pt: 0, color: palette.bg },
          { pt: 0, color: palette.bg },
          { pt: 0.5, color: palette.border },
          { pt: 0, color: palette.bg },
        ]

        const tableRows = [
          headers.map((h) => ({
            text: stripInlineMarkdown(h),
            options: {
              bold: true,
              fontSize: cellFont + 0.5,
              color: palette.tableHeaderText,
              fill: { color: palette.tableHeaderBg },
              margin: pad,
              valign: 'middle' as const,
              align: 'left' as const,
              border: cellBorder,
            },
          })),
          ...rows.map((r, rIdx) =>
            headers.map((_, cIdx) => {
              const cellText = stripInlineMarkdown(r[cIdx] ?? '')
              const numeric = isNumericCell(cellText)
              return {
                text: cellText,
                options: {
                  bold: cIdx === 0 && !numeric && headers.length >= 3,
                  fontSize: cellFont,
                  color: cIdx === 0 ? palette.title : palette.body,
                  fill: { color: rIdx % 2 === 1 ? palette.tableAltBg : palette.bg },
                  margin: pad,
                  valign: 'middle' as const,
                  align: (numeric ? 'right' : 'left') as 'left' | 'right',
                  border: cellBorder,
                },
              }
            }),
          ),
        ]

        slide.addTable(tableRows, {
          x: tableX,
          y: 1.7,
          colW,
          fontFace: FONT,
          autoPage: false,
        })
      } else if (item.imageSrc) {
        // Compute exact aspect-ratio-preserving box (guaranteed fallback via PNG header)
        const boxX = hasBoth ? 6.4 : 1.1
        const boxW = hasBoth ? 6.13 : 11.13
        const boxY = 1.66
        const boxH = 4.9
        const resolvedSize = item.imageSize ?? readPngDimensions(item.imageSrc)

        const fitted = resolvedSize
          ? fitImageBoxInInches(
              resolvedSize.width,
              resolvedSize.height,
              boxX,
              boxY,
              boxW,
              boxH,
            )
          : { x: boxX, y: boxY, w: boxW, h: boxH }

        slide.addImage({
          data: item.imageSrc,
          x: fitted.x,
          y: fitted.y,
          w: fitted.w,
          h: fitted.h,
        })
      }

      // Footer hairline + folio
      slide.addShape(pptx.ShapeType.line, {
        x: 0.8,
        y: 6.82,
        w: 11.73,
        h: 0,
        line: { color: palette.border, width: 0.5 },
      })
      slide.addText(deckTitle, {
        x: 0.8,
        y: 6.9,
        w: 8.5,
        h: 0.3,
        fontFace: FONT,
        fontSize: 9.5,
        color: palette.muted,
        wrap: true,
      })
      slide.addText(`${padNum(idx + 1)} / ${padNum(total)}`, {
        x: 10.5,
        y: 6.9,
        w: 2.03,
        h: 0.3,
        fontFace: FONT,
        fontSize: 9.5,
        color: palette.muted,
        align: 'right',
      })
    }

    if (item.speakerNotes && item.speakerNotes.trim().length > 0) {
      slide.addNotes(item.speakerNotes.trim())
    }
  })

  const arrayBuffer = (await pptx.write({ outputType: 'arraybuffer' })) as ArrayBuffer
  const blob = new Blob([arrayBuffer], {
    type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  })

  return writePptxBlob(deckTitle, blob, prePickedHandle)
}
