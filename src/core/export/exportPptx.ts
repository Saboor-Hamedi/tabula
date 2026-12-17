import { parseMessageContent } from '../parsing/parseMessage'
import { stripInlineMarkdown } from '../parsing/inlineMarkdown'
import { analyzeSlideLayout, type ResolvedSlideLayout } from '../studio/slideLayouts'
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
    surface: 'F7F8FA',
    cardBg: 'F8FAFC',
    title: '0F172A',
    body: '334155',
    muted: '64748B',
    border: 'E2E8F0',
    accent: '2563EB',
    accentSoft: 'EFF6FF',
    tableHeaderBg: '0F172A',
    tableHeaderText: 'FFFFFF',
    tableAltBg: 'F8FAFC',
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
    accent: '1D4ED8',
    accentSoft: 'EFF6FF',
    tableHeaderBg: '0F172A',
    tableHeaderText: 'FFFFFF',
    tableAltBg: 'F8FAFC',
    isDark: false,
  },
  warm: {
    bg: 'FAF7F2',
    surface: 'F3EDE3',
    cardBg: 'F4EEE4',
    title: '1C1917',
    body: '44403C',
    muted: '78716C',
    border: 'E5DDD2',
    accent: '9A3412',
    accentSoft: 'F5EBE0',
    tableHeaderBg: '292524',
    tableHeaderText: 'FAF7F2',
    tableAltBg: 'F4EFE6',
    isDark: false,
  },
  ink: {
    bg: '111318',
    surface: '191D26',
    cardBg: '191D26',
    title: 'F4F4F6',
    body: 'CBD5E1',
    muted: '94A3B8',
    border: '262B36',
    accent: '60A5FA',
    accentSoft: '1E293B',
    tableHeaderBg: '1E2430',
    tableHeaderText: 'F4F4F6',
    tableAltBg: '161922',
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
  layout?: ResolvedSlideLayout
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

  let prevLayoutKind: ResolvedSlideLayout['kind'] | null = null

  for (let idx = 0; idx < slides.length; idx++) {
    const item = slides[idx]
    const resolvedLayout = analyzeSlideLayout(item, idx, slides.length, prevLayoutKind)
    prevLayoutKind = resolvedLayout.kind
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

    // Case B: Prose + optional diagram/chart image (or smart structured layout)
    if (
      !visualImage &&
      (resolvedLayout.kind === 'kpi-grid' ||
        resolvedLayout.kind === 'big-stat' ||
        resolvedLayout.kind === 'timeline' ||
        resolvedLayout.kind === 'comparison' ||
        resolvedLayout.kind === 'quote' ||
        resolvedLayout.kind === 'section-divider' ||
        resolvedLayout.kind === 'cards-grid')
    ) {
      expanded.push({
        title: cleanTitle,
        isCover: false,
        lines,
        layout: resolvedLayout,
        speakerNotes: item.speakerNotes,
      })
    } else if (lines.length > 0) {
      const boxW = visualImage ? 5.3 : 11.73
      const fontSize = visualImage ? 13 : 14
      const prosePages = paginateProseLines(lines, boxW, fontSize, MAX_BODY_H)
      prosePages.forEach((chunk, pIdx) => {
        expanded.push({
          title: pIdx === 0 ? cleanTitle : `${cleanTitle} (cont.)`,
          isCover: false,
          lines: chunk,
          layout: pIdx === 0 ? resolvedLayout : undefined,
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
        layout: resolvedLayout,
        imageSrc: visualImage,
        imageSize: visualSize,
        speakerNotes: item.speakerNotes,
      })
    } else {
      expanded.push({
        title: cleanTitle,
        isCover: false,
        lines: [],
        layout: resolvedLayout,
        speakerNotes: item.speakerNotes,
      })
    }
  }

  // Step 2: Render every expanded slide with clean, native editable PowerPoint shapes & text
  const total = expanded.length

  expanded.forEach((item, idx) => {
    const slide = pptx.addSlide()
    slide.background = {
      color: item.layout?.kind === 'section-divider' ? palette.accentSoft : palette.bg,
    }

    // Subtle top editorial accent strip (matches web 1280×720 canvas)
    slide.addShape(pptx.ShapeType.rect, {
      x: 0,
      y: 0,
      w: 13.333,
      h: 0.055,
      fill: { color: palette.accent },
      line: { color: palette.accent, width: 0 },
    })

    if (item.isCover || item.layout?.kind === 'section-divider') {
      // Subtle giant architectural slide number watermark in bottom-right
      slide.addText(padNum(idx + 1), {
        x: 9.2,
        y: 4.35,
        w: 3.6,
        h: 2.35,
        fontFace: FONT,
        fontSize: 120,
        bold: true,
        color: palette.isDark ? '222733' : 'E8ECF2',
        align: 'right',
        valign: 'bottom',
      })

      // Crisp editorial cover / section divider slide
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
      // Top kicker + title + two-tone hairline divider
      slide.addText(`SLIDE ${padNum(idx + 1)}`, {
        x: 0.8,
        y: 0.38,
        w: 4,
        h: 0.24,
        fontFace: FONT,
        fontSize: 9,
        bold: true,
        color: palette.accent,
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
      slide.addShape(pptx.ShapeType.rect, {
        x: 0.8,
        y: 1.445,
        w: 0.68,
        h: 0.032,
        fill: { color: palette.accent },
        line: { color: palette.accent, width: 0 },
      })

      const hasRightVisual = Boolean(item.table || item.imageSrc)
      const hasBoth = item.lines.length > 0 && hasRightVisual
      const smart = item.layout
      const isVisualLeft = smart?.kind === 'split-visual-left' && Boolean(item.imageSrc) && hasBoth

      // Smart Layout 1: KPI Metric Grid (single native shape per KPI card — no stacked layers)
      if (!hasRightVisual && smart?.kind === 'kpi-grid' && smart.kpis.length >= 2) {
        const count = smart.kpis.length
        const gap = 0.28
        const cardW = (11.73 - gap * (count - 1)) / count
        const startY = smart.introText ? 2.15 : 1.85
        const cardH = smart.introText ? 4.2 : 4.5

        if (smart.introText) {
          slide.addText(smart.introText, {
            x: 0.8,
            y: 1.58,
            w: 11.73,
            h: 0.45,
            fontFace: FONT,
            fontSize: 13,
            color: palette.muted,
            wrap: true,
          })
        }

        smart.kpis.forEach((kpi, kIdx) => {
          const cx = 0.8 + kIdx * (cardW + gap)
          slide.addText(
            [
              {
                text: kpi.value,
                options: { fontSize: 32, bold: true, color: palette.title, breakLine: true, paraSpaceAfter: 8 },
              },
              {
                text: kpi.label,
                options: { fontSize: 13.5, bold: true, color: palette.accent, breakLine: true, paraSpaceAfter: 8 },
              },
              ...(kpi.detail
                ? [{ text: kpi.detail, options: { fontSize: 11.5, color: palette.body, breakLine: false } }]
                : []),
            ],
            {
              shape: pptx.ShapeType.roundRect,
              rectRadius: 0.08,
              x: cx,
              y: startY,
              w: cardW,
              h: cardH,
              fill: { color: palette.cardBg },
              line: { color: palette.border, width: 0.75 },
              fontFace: FONT,
              valign: 'top',
              margin: [18, 16, 16, 16],
              wrap: true,
            },
          )
        })
      } else if (!hasRightVisual && smart?.kind === 'big-stat' && smart.bigStat) {
        // Smart Layout 1B: Hero Big Stat + Supporting Bullets
        const st = smart.bigStat
        slide.addText(
          [
            {
              text: 'KEY METRIC',
              options: { fontSize: 9.5, bold: true, color: palette.accent, breakLine: true, paraSpaceAfter: 10 },
            },
            {
              text: st.value,
              options: { fontSize: 44, bold: true, color: palette.title, breakLine: true, paraSpaceAfter: 10 },
            },
            {
              text: st.label,
              options: { fontSize: 15, bold: true, color: palette.body, breakLine: false },
            },
          ],
          {
            shape: pptx.ShapeType.roundRect,
            rectRadius: 0.1,
            x: 0.8,
            y: 1.85,
            w: 4.5,
            h: 4.45,
            fill: { color: palette.accentSoft },
            line: { color: palette.border, width: 0.75 },
            fontFace: FONT,
            valign: 'middle',
            margin: [22, 22, 22, 22],
            wrap: true,
          },
        )

        if (st.bullets.length > 0) {
          slide.addText(
            st.bullets.map((pt) => ({
              text: pt,
              options: {
                fontSize: 14,
                color: palette.body,
                bullet: true,
                breakLine: true,
                paraSpaceAfter: 12,
              },
            })),
            {
              x: 5.65,
              y: 1.95,
              w: 6.88,
              h: 4.35,
              fontFace: FONT,
              valign: 'middle',
              lineSpacingMultiple: 1.28,
              wrap: true,
            },
          )
        }
      } else if (!hasRightVisual && smart?.kind === 'quote' && smart.quote) {
        // Smart Layout 1C: Editorial Pull Quote
        const q = smart.quote
        slide.addText(
          [
            {
              text: `“${q.quote}”`,
              options: { fontSize: 22, bold: false, color: palette.title, breakLine: true, paraSpaceAfter: 16 },
            },
            ...(q.attribution
              ? [
                  {
                    text: `— ${q.attribution.toUpperCase()}`,
                    options: { fontSize: 11.5, bold: true, color: palette.accent, breakLine: false },
                  },
                ]
              : []),
          ],
          {
            shape: pptx.ShapeType.roundRect,
            rectRadius: 0.08,
            x: 1.1,
            y: 1.95,
            w: 11.13,
            h: 4.1,
            fill: { color: palette.accentSoft },
            line: { color: palette.accent, width: 1.2 },
            fontFace: FONT,
            valign: 'middle',
            margin: [28, 34, 28, 34],
            wrap: true,
          },
        )
      } else if (!hasRightVisual && smart?.kind === 'timeline' && smart.steps.length >= 3) {
        // Smart Layout 2: Horizontal Milestone Timeline
        const count = smart.steps.length
        const gap = 0.22
        const colW = (11.73 - gap * (count - 1)) / count
        const trackY = 2.38

        slide.addShape(pptx.ShapeType.line, {
          x: 0.8 + colW / 2,
          y: trackY,
          w: 11.73 - colW,
          h: 0,
          line: { color: palette.border, width: 1.5 },
        })

        smart.steps.forEach((st, sIdx) => {
          const cx = 0.8 + sIdx * (colW + gap)
          slide.addText(st.step, {
            shape: pptx.ShapeType.ellipse,
            x: cx + colW / 2 - 0.28,
            y: trackY - 0.28,
            w: 0.56,
            h: 0.56,
            fill: { color: palette.accent },
            line: { color: palette.accent, width: 0 },
            fontFace: FONT,
            fontSize: 12,
            bold: true,
            color: palette.isDark ? '141518' : 'FFFFFF',
            align: 'center',
            valign: 'middle',
          })

          slide.addText(
            [
              {
                text: st.title,
                options: { fontSize: 13, bold: true, color: palette.title, breakLine: true, paraSpaceAfter: 6 },
              },
              {
                text: st.detail,
                options: { fontSize: 11.5, color: palette.body, breakLine: false },
              },
            ],
            {
              shape: pptx.ShapeType.roundRect,
              rectRadius: 0.08,
              x: cx,
              y: 2.9,
              w: colW,
              h: 3.5,
              fill: { color: palette.cardBg },
              line: { color: palette.border, width: 0.75 },
              fontFace: FONT,
              valign: 'top',
              margin: [14, 12, 12, 12],
              wrap: true,
            },
          )
        })
      } else if (!hasRightVisual && smart?.kind === 'comparison' && smart.comparison) {
        // Smart Layout 3: Side-by-Side Comparison Panels
        const colW = 5.68
        const gap = 0.37
        smart.comparison.forEach((col, cIdx) => {
          const cx = 0.8 + cIdx * (colW + gap)
          slide.addText(
            [
              {
                text: `${cIdx === 0 ? '01' : '02'}  ${col.heading}`,
                options: { fontSize: 15, bold: true, color: palette.title, breakLine: true, paraSpaceAfter: 12 },
              },
              ...col.items.map((pt) => ({
                text: pt,
                options: { fontSize: 12.5, color: palette.body, bullet: true, breakLine: true, paraSpaceAfter: 8 },
              })),
            ],
            {
              shape: pptx.ShapeType.roundRect,
              rectRadius: 0.08,
              x: cx,
              y: 1.75,
              w: colW,
              h: 4.75,
              fill: { color: cIdx === 0 ? palette.cardBg : palette.surface },
              line: { color: palette.border, width: 0.75 },
              fontFace: FONT,
              valign: 'top',
              margin: [18, 18, 16, 18],
              wrap: true,
            },
          )
        })
      } else if (!hasRightVisual && smart?.kind === 'cards-grid' && smart.cards.length >= 2) {
        // Smart Layout 4: Structured Editorial Cards Grid (single native PowerPoint shape per card)
        const count = smart.cards.length
        const cols = count === 3 ? 3 : 2
        const rowsCount = Math.ceil(count / cols)
        const gapX = 0.28
        const gapY = 0.26
        const cardW = (11.73 - gapX * (cols - 1)) / cols
        const cardH = (4.72 - gapY * (rowsCount - 1)) / rowsCount

        smart.cards.forEach((card, cIdx) => {
          const col = cIdx % cols
          const row = Math.floor(cIdx / cols)
          const cx = 0.8 + col * (cardW + gapX)
          const cy = 1.72 + row * (cardH + gapY)

          slide.addText(
            [
              {
                text: card.number,
                options: { fontSize: 10, bold: true, color: palette.muted, breakLine: true, paraSpaceAfter: 6 },
              },
              {
                text: card.heading,
                options: { fontSize: 14, bold: true, color: palette.title, breakLine: true, paraSpaceAfter: 8 },
              },
              ...(card.body
                ? [{ text: card.body, options: { fontSize: 12, color: palette.body, breakLine: false } }]
                : []),
            ],
            {
              shape: pptx.ShapeType.roundRect,
              rectRadius: 0.08,
              x: cx,
              y: cy,
              w: cardW,
              h: cardH,
              fill: { color: palette.cardBg },
              line: { color: palette.border, width: 0.75 },
              fontFace: FONT,
              valign: 'top',
              margin: [16, 16, 14, 16],
              wrap: true,
            },
          )
        })
      } else if (item.lines.length > 0) {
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
          x: isVisualLeft ? 7.23 : 0.8,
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
        const boxX = hasBoth ? (isVisualLeft ? 0.8 : 6.4) : 1.1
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
