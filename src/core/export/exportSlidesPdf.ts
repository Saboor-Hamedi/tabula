import { jsPDF } from 'jspdf'
import { stripInlineMarkdown } from '../parsing/inlineMarkdown'
import { parseMessageContent } from '../parsing/parseMessage'
import { analyzeSlideLayout, type ResolvedSlideLayout } from '../studio/slideLayouts'
import { isSafeSlideImageSrc } from '../studio/slideSecurity'
import { stripPageCitationsForSlides, type SlideItem } from '../studio/studioUtils'
import { svgToPngBlob } from '../utils/image'
import { sanitizePdfText } from './exportFormats'
import {
  fitImageBoxInInches,
  parseProseLines,
  type PresentationTheme,
} from './exportPptx'

interface PdfPalette {
  bg: [number, number, number]
  surface: [number, number, number]
  accentSoft: [number, number, number]
  title: [number, number, number]
  body: [number, number, number]
  muted: [number, number, number]
  border: [number, number, number]
  accent: [number, number, number]
  accentText: [number, number, number]
  isDark: boolean
}

const PDF_PALETTES: Record<PresentationTheme, PdfPalette> = {
  studio: {
    bg: [255, 255, 255],
    surface: [248, 250, 252],
    accentSoft: [239, 246, 255],
    title: [15, 23, 42],
    body: [51, 65, 85],
    muted: [100, 116, 139],
    border: [226, 232, 240],
    accent: [37, 99, 235],
    accentText: [255, 255, 255],
    isDark: false,
  },
  paper: {
    bg: [255, 255, 255],
    surface: [248, 250, 252],
    accentSoft: [239, 246, 255],
    title: [15, 23, 42],
    body: [51, 65, 85],
    muted: [100, 116, 139],
    border: [226, 232, 240],
    accent: [29, 78, 216],
    accentText: [255, 255, 255],
    isDark: false,
  },
  warm: {
    bg: [250, 247, 242],
    surface: [244, 238, 228],
    accentSoft: [245, 235, 224],
    title: [28, 25, 23],
    body: [68, 64, 60],
    muted: [120, 113, 108],
    border: [229, 221, 210],
    accent: [154, 52, 18],
    accentText: [250, 247, 242],
    isDark: false,
  },
  ink: {
    bg: [17, 19, 24],
    surface: [25, 29, 38],
    accentSoft: [30, 41, 59],
    title: [244, 244, 246],
    body: [203, 213, 225],
    muted: [148, 163, 184],
    border: [38, 43, 54],
    accent: [96, 165, 250],
    accentText: [15, 23, 42],
    isDark: true,
  },
}

function padNum(n: number): string {
  return String(n).padStart(2, '0')
}

function cleanFileName(title: string): string {
  const safe = (title || 'Presentation')
    .replace(/[^a-zA-Z0-9_\- ]+/g, '')
    .trim()
    .replace(/\s+/g, '_')
    .slice(0, 52)
  const stamp = new Date().toISOString().slice(0, 10)
  return `${safe || 'Presentation'}_Slides_${stamp}.pdf`
}

interface SavePickerWindow extends Window {
  showSaveFilePicker?: (opts: {
    suggestedName?: string
    types?: Array<{ description?: string; accept: Record<string, string[]> }>
  }) => Promise<FileSystemFileHandle>
}

export async function pickSlidesPdfSaveHandle(
  deckTitle: string,
): Promise<FileSystemFileHandle | null | 'aborted'> {
  const win = window as SavePickerWindow
  if (typeof win.showSaveFilePicker !== 'function') return null
  try {
    return await win.showSaveFilePicker({
      suggestedName: cleanFileName(deckTitle),
      types: [
        {
          description: 'PDF Presentation',
          accept: { 'application/pdf': ['.pdf'] },
        },
      ],
    })
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') return 'aborted'
    return null
  }
}

async function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () =>
      typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('Invalid blob'))
    reader.onerror = () => reject(reader.error ?? new Error('Blob read failed'))
    reader.readAsDataURL(blob)
  })
}

async function getImgSize(dataUrl: string): Promise<{ width: number; height: number } | null> {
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

async function renderMermaidForPdf(
  code: string,
  isDark: boolean,
): Promise<{ dataUrl: string; width: number; height: number } | null> {
  if (typeof document === 'undefined' || !code.trim()) return null
  try {
    const { default: mermaid } = await import('mermaid')
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: 'strict',
      theme: isDark ? 'dark' : 'default',
      flowchart: { htmlLabels: false, useMaxWidth: false, curve: 'basis' },
      sequence: { useMaxWidth: false },
      themeVariables: {
        fontFamily: 'Helvetica, Arial, sans-serif',
        fontSize: '15px',
      },
    })
    const id = `pdf-mmd-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
    const { svg } = await mermaid.render(id, code.trim())
    const host = document.createElement('div')
    host.style.cssText = 'position:fixed;left:-10000px;top:-10000px;pointer-events:none;opacity:0;'
    host.innerHTML = svg
    document.body.appendChild(host)
    try {
      const svgEl = host.querySelector('svg')
      if (!svgEl) return null
      const blob = await svgToPngBlob(svgEl, 3, false)
      const dataUrl = await blobToDataUrl(blob)
      const dims = await getImgSize(dataUrl)
      return { dataUrl, width: dims?.width ?? 1200, height: dims?.height ?? 800 }
    } finally {
      host.remove()
    }
  } catch {
    return null
  }
}

/**
 * Exports the entire slide deck as a crisp 16:9 widescreen PDF (960 × 540 pt)
 * matching the active presentation theme, templates, and aspect-ratio-safe visuals.
 */
export async function exportSlidesAsPdf(
  deckTitle: string,
  slides: SlideItem[],
  theme: PresentationTheme,
  prePickedHandle?: FileSystemFileHandle | null,
): Promise<boolean> {
  if (slides.length === 0) return false

  const palette = PDF_PALETTES[theme] ?? PDF_PALETTES.studio
  const W = 960
  const H = 540
  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'pt',
    format: [W, H],
    compress: true,
  })

  // Pre-resolve layouts and visuals
  const resolved: Array<{
    slide: SlideItem
    layout: ResolvedSlideLayout
    visual: { dataUrl: string; width: number; height: number } | null
  }> = []

  for (let i = 0; i < slides.length; i++) {
    const s = slides[i]
    const prevKind = i > 0 ? resolved[i - 1].layout.kind : null
    const layout = analyzeSlideLayout(s, i, slides.length, prevKind)
    const cleanBody = stripPageCitationsForSlides(s.bodyMarkdown || '')
    const blocks = parseMessageContent(cleanBody)

    let visual: { dataUrl: string; width: number; height: number } | null = null
    const mmd = blocks.find((b) => b.type === 'mermaid')
    if (mmd && mmd.type === 'mermaid') {
      visual = await renderMermaidForPdf(mmd.code, palette.isDark)
    } else if (isSafeSlideImageSrc(s.imageSrc)) {
      const dims = await getImgSize(s.imageSrc)
      if (dims) visual = { dataUrl: s.imageSrc, width: dims.width, height: dims.height }
    }
    resolved.push({ slide: s, layout, visual })
  }

  const total = resolved.length

  resolved.forEach(({ slide, layout, visual }, idx) => {
    if (idx > 0) doc.addPage([W, H], 'landscape')

    const isSection = layout.kind === 'section-divider'
    const isCover = layout.kind === 'cover'

    // Background fill
    doc.setFillColor(...(isSection ? palette.accentSoft : palette.bg))
    doc.rect(0, 0, W, H, 'F')

    // Top editorial accent bar
    doc.setFillColor(...palette.accent)
    doc.rect(0, 0, W, 3.5, 'F')

    const cleanTitle = sanitizePdfText(stripPageCitationsForSlides(slide.title || `Slide ${idx + 1}`))
    const cleanDeck = sanitizePdfText(deckTitle || 'Presentation')

    if (isCover || isSection) {
      // Left accent rule
      doc.setFillColor(...palette.accent)
      doc.rect(64, 155, 4, 210, 'F')

      // Faint giant slide number watermark in bottom-right
      doc.setFont('helvetica', 'bold')
      doc.setFontSize(148)
      const wmRgb: [number, number, number] = palette.isDark ? [34, 40, 52] : [232, 236, 242]
      doc.setTextColor(...wmRgb)
      doc.text(padNum(idx + 1), W - 44, H - 58, { align: 'right' })

      // Kicker
      doc.setFont('helvetica', 'bold')
      doc.setFontSize(9.5)
      doc.setTextColor(...palette.accent)
      doc.text((isCover ? cleanDeck : `SECTION ${padNum(idx + 1)}`).toUpperCase(), 86, 174)

      // Title
      doc.setFont('helvetica', 'bold')
      doc.setFontSize(cleanTitle.length > 52 ? 28 : 34)
      doc.setTextColor(...palette.title)
      const titleLines = doc.splitTextToSize(cleanTitle, 740) as string[]
      doc.text(titleLines, 86, 216)

      // Subtitle
      const sub = sanitizePdfText(
        stripInlineMarkdown(stripPageCitationsForSlides(slide.bodyMarkdown || ''))
          .replace(/^[-*•>\s]+/gm, '')
          .trim(),
      )
      if (sub) {
        doc.setFont('helvetica', 'normal')
        doc.setFontSize(14)
        doc.setTextColor(...palette.body)
        const subLines = doc.splitTextToSize(sub, 660).slice(0, 5) as string[]
        doc.text(subLines, 86, 216 + titleLines.length * 38 + 14)
      }
    } else {
      // Standard Header: Kicker + Title + Two-tone Divider
      doc.setFont('helvetica', 'bold')
      doc.setFontSize(8.5)
      doc.setTextColor(...palette.accent)
      doc.text(`SLIDE ${padNum(idx + 1)}`, 54, 38)

      doc.setFont('helvetica', 'bold')
      doc.setFontSize(cleanTitle.length > 68 ? 19 : 22)
      doc.setTextColor(...palette.title)
      const tLines = doc.splitTextToSize(cleanTitle, W - 108).slice(0, 2) as string[]
      doc.text(tLines, 54, 64)

      const ruleY = tLines.length > 1 ? 104 : 86
      doc.setDrawColor(...palette.border)
      doc.setLineWidth(0.75)
      doc.line(54, ruleY, W - 54, ruleY)
      doc.setFillColor(...palette.accent)
      doc.rect(54, ruleY - 1, 52, 2.2, 'F')

      const bodyTop = ruleY + 20
      const bodyH = H - bodyTop - 52
      const bodyW = W - 108

      // Helper to place visual proportionally inside any box
      const drawVisualInBox = (bx: number, by: number, bw: number, bh: number) => {
        if (!visual) return
        const fitted = fitImageBoxInInches(visual.width, visual.height, bx, by, bw, bh)
        try {
          const fmt = /^data:image\/jpe?g/i.test(visual.dataUrl) ? 'JPEG' : 'PNG'
          doc.addImage(visual.dataUrl, fmt, fitted.x, fitted.y, fitted.w, fitted.h)
        } catch {
          // Ignore malformed image
        }
      }

      const contentW = visual ? bodyW * 0.48 : bodyW
      const visualX = 54 + contentW + 24
      const visualW = bodyW - contentW - 24

      if (layout.kind === 'kpi-grid' && layout.kpis.length >= 1) {
        const cols = visual ? 1 : layout.kpis.length
        const gap = 14
        const cardW = (contentW - gap * (cols - 1)) / cols
        const rows = Math.ceil(layout.kpis.length / cols)
        const cardH = Math.min(260, (bodyH - gap * (rows - 1)) / rows)

        layout.kpis.forEach((kpi, kIdx) => {
          const c = kIdx % cols
          const r = Math.floor(kIdx / cols)
          const cx = 54 + c * (cardW + gap)
          const cy = bodyTop + r * (cardH + gap)
          doc.setFillColor(...(kIdx === 0 ? palette.accentSoft : palette.surface))
          doc.setDrawColor(...palette.border)
          doc.roundedRect(cx, cy, cardW, cardH, 6, 6, 'FD')
          doc.setFillColor(...(kIdx === 0 ? palette.accent : palette.border))
          doc.rect(cx, cy, cardW, 2.5, 'F')

          doc.setFont('helvetica', 'bold')
          doc.setFontSize(visual ? 24 : 32)
          doc.setTextColor(...(kIdx === 0 ? palette.accent : palette.title))
          doc.text(sanitizePdfText(kpi.value), cx + 16, cy + (visual ? 34 : 46))

          doc.setFont('helvetica', 'bold')
          doc.setFontSize(12)
          doc.setTextColor(...palette.title)
          doc.text(doc.splitTextToSize(sanitizePdfText(kpi.label), cardW - 32).slice(0, 2) as string[], cx + 16, cy + (visual ? 54 : 72))

          if (kpi.detail) {
            doc.setFont('helvetica', 'normal')
            doc.setFontSize(10)
            doc.setTextColor(...palette.body)
            doc.text(doc.splitTextToSize(sanitizePdfText(kpi.detail), cardW - 32).slice(0, 4) as string[], cx + 16, cy + (visual ? 74 : 102))
          }
        })
        if (visual) drawVisualInBox(visualX, bodyTop, visualW, bodyH)
      } else if (layout.kind === 'cards-grid' && layout.cards.length >= 1) {
        const cols = visual ? 1 : layout.cards.length === 3 ? 3 : layout.cards.length === 1 ? 1 : 2
        const rows = Math.ceil(layout.cards.length / cols)
        const gap = 14
        const cardW = (contentW - gap * (cols - 1)) / cols
        const cardH = Math.min(220, (bodyH - gap * (rows - 1)) / rows)

        layout.cards.forEach((card, cIdx) => {
          const c = cIdx % cols
          const r = Math.floor(cIdx / cols)
          const cx = 54 + c * (cardW + gap)
          const cy = bodyTop + r * (cardH + gap)
          doc.setFillColor(...palette.surface)
          doc.setDrawColor(...palette.border)
          doc.roundedRect(cx, cy, cardW, cardH, 6, 6, 'FD')
          doc.setFillColor(...palette.accent)
          doc.rect(cx, cy + 8, 2.5, cardH - 16, 'F')

          doc.setFont('helvetica', 'bold')
          doc.setFontSize(9)
          doc.setTextColor(...palette.accent)
          doc.text(card.number, cx + 14, cy + 20)

          doc.setFont('helvetica', 'bold')
          doc.setFontSize(13)
          doc.setTextColor(...palette.title)
          const hLines = doc.splitTextToSize(sanitizePdfText(card.heading), cardW - 28).slice(0, 2) as string[]
          doc.text(hLines, cx + 14, cy + 38)

          if (card.body) {
            doc.setFont('helvetica', 'normal')
            doc.setFontSize(10.5)
            doc.setTextColor(...palette.body)
            const bLines = doc.splitTextToSize(sanitizePdfText(card.body), cardW - 28).slice(0, 5) as string[]
            doc.text(bLines, cx + 14, cy + 38 + hLines.length * 16 + 6)
          }
        })
        if (visual) drawVisualInBox(visualX, bodyTop, visualW, bodyH)
      } else if (layout.kind === 'quote' && layout.quote) {
        const qBoxY = bodyTop + 36
        const qBoxH = bodyH - 72
        doc.setFillColor(...palette.accentSoft)
        doc.roundedRect(54, qBoxY, contentW, qBoxH, 6, 6, 'F')
        doc.setFillColor(...palette.accent)
        doc.rect(54, qBoxY, 3.5, qBoxH, 'F')

        const qText = sanitizePdfText(`"${layout.quote.quote}"`)
        const qFont = qText.length > 220 ? 14 : qText.length > 130 ? 17 : 21
        doc.setFont('helvetica', 'normal')
        doc.setFontSize(qFont)
        doc.setTextColor(...palette.title)
        const qLines = doc.splitTextToSize(qText, contentW - 56) as string[]
        doc.text(qLines, 82, qBoxY + 48)

        if (layout.quote.attribution) {
          doc.setFont('helvetica', 'bold')
          doc.setFontSize(10)
          doc.setTextColor(...palette.accent)
          doc.text(`-- ${sanitizePdfText(layout.quote.attribution).toUpperCase()}`, 82, qBoxY + qBoxH - 26)
        }
        if (visual) drawVisualInBox(visualX, bodyTop, visualW, bodyH)
      } else {
        // Default / Split Visual / Timeline / Comparison / Table / Standard
        const cleanBody = stripPageCitationsForSlides(slide.bodyMarkdown || '')
        const blocks = parseMessageContent(cleanBody)
        const proseLines = parseProseLines(
          blocks
            .filter((b) => b.type === 'markdown')
            .map((b) => b.content)
            .join('\n\n'),
        )
        const tableBlock = blocks.find((b) => b.type === 'table')
        const isLeftVisual = layout.kind === 'split-visual-left' && Boolean(visual)
        const textX = isLeftVisual ? 54 + visualW + 24 : 54
        const imgX = isLeftVisual ? 54 : visualX

        let cursorY = bodyTop + 14
        proseLines.slice(0, 9).forEach((ln) => {
          if (cursorY > bodyTop + bodyH - 18) return
          const txt = sanitizePdfText(
            ln.boldPrefix ? (ln.text ? `${ln.boldPrefix} -- ${ln.text}` : ln.boldPrefix) : ln.text,
          )
          doc.setFont('helvetica', ln.isHeading ? 'bold' : 'normal')
          doc.setFontSize(ln.isHeading ? 13 : 11.5)
          doc.setTextColor(...(ln.isHeading ? palette.title : palette.body))
          if (ln.isBullet) {
            doc.setFillColor(...palette.accent)
            doc.circle(textX + 3, cursorY - 3.5, 2, 'F')
          }
          const wrapped = doc.splitTextToSize(txt, contentW - (ln.isBullet ? 16 : 0)).slice(0, 3) as string[]
          doc.text(wrapped, textX + (ln.isBullet ? 14 : 0), cursorY)
          cursorY += wrapped.length * 15 + 9
        })

        if (tableBlock && tableBlock.type === 'table' && !visual) {
          const tblY = Math.max(cursorY + 6, bodyTop + 6)
          const headers = tableBlock.headers.map((h) => sanitizePdfText(stripInlineMarkdown(h)))
          const colW = bodyW / Math.max(1, headers.length)
          doc.setFillColor(...palette.surface)
          doc.rect(54, tblY, bodyW, 24, 'F')
          doc.setFont('helvetica', 'bold')
          doc.setFontSize(9.5)
          doc.setTextColor(...palette.title)
          headers.forEach((h, hi) => {
            doc.text(doc.splitTextToSize(h, colW - 12)[0] ?? '', 60 + hi * colW, tblY + 15)
          })
          let rowY = tblY + 24
          tableBlock.rows.slice(0, 7).forEach((row) => {
            if (rowY > H - 64) return
            doc.setDrawColor(...palette.border)
            doc.line(54, rowY, 54 + bodyW, rowY)
            doc.setFont('helvetica', 'normal')
            doc.setFontSize(9.5)
            doc.setTextColor(...palette.body)
            row.forEach((cell, ci) => {
              const ct = sanitizePdfText(stripInlineMarkdown(cell ?? ''))
              doc.text(doc.splitTextToSize(ct, colW - 12)[0] ?? '', 60 + ci * colW, rowY + 15)
            })
            rowY += 23
          })
        }

        if (visual) drawVisualInBox(imgX, bodyTop, visualW, bodyH)
      }
    }

    // Quiet Footer Hairline & Folio
    doc.setDrawColor(...palette.border)
    doc.setLineWidth(0.5)
    doc.line(54, H - 36, W - 54, H - 36)
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(8.5)
    doc.setTextColor(...palette.muted)
    doc.text(cleanDeck.slice(0, 72), 54, H - 20)
    doc.text(`${padNum(idx + 1)} / ${padNum(total)}`, W - 54, H - 20, { align: 'right' })
  })

  const pdfBlob = doc.output('blob')
  if (prePickedHandle) {
    const writable = await prePickedHandle.createWritable()
    await writable.write(pdfBlob)
    await writable.close()
    return true
  }

  const url = URL.createObjectURL(pdfBlob)
  const a = document.createElement('a')
  a.href = url
  a.download = cleanFileName(deckTitle)
  document.body.appendChild(a)
  a.click()
  a.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1500)
  return true
}
