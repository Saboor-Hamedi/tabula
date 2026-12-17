/**
 * Image export helpers for charts and figures.
 *
 * A rendered Mermaid chart is an <svg>. To let the user copy it as an image we
 * serialize the SVG, paint it onto a canvas at 2x, and hand the PNG to the
 * clipboard. When the clipboard API is unavailable (or the browser refuses an
 * image write) the same PNG is downloaded instead, so the action never dead-ends.
 */

/** True when a hex color is too light to read on a transparent/white page. */
function isLightColor(color: string): boolean {
  const match = /^#([0-9a-f]{3,8})$/i.exec(color.trim())
  if (!match) return false
  const hex = match[1]
  const full =
    hex.length === 3
      ? hex
          .split('')
          .map((part) => part + part)
          .join('')
      : hex.slice(0, 6)
  if (full.length < 6) return false
  const [red, green, blue] = [0, 2, 4].map((offset) => {
    const value = parseInt(full.slice(offset, offset + 2), 16) / 255
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue > 0.62
}

/** Rasterizes an SVG element to a PNG blob at the given scale. */
export async function svgToPngBlob(
  svg: SVGSVGElement,
  scale = 2,
  includeWatermark = true,
): Promise<Blob> {
  const bounds = svg.getBoundingClientRect()
  const viewBox = svg.viewBox?.baseVal
  const width = Math.max(1, Math.round(viewBox?.width || bounds.width || 960))
  const height = Math.max(1, Math.round(viewBox?.height || bounds.height || 540))
  const renderScale = Math.min(4, Math.max(scale, Math.ceil(1400 / width)))
  const pixelWidth = Math.max(1, Math.round(width * renderScale))
  const pixelHeight = Math.max(1, Math.round(height * renderScale))
  const svgUnitRatio = bounds.width > 0 ? width / bounds.width : 1

  // Capture live computed font sizes (converted to SVG viewBox units) and colors
  // before cloning so shape labels never render oversized or inherit thick strokes.
  const liveFoStyles = Array.from(svg.querySelectorAll('foreignObject')).map((fo) => {
    const leaf = fo.querySelector('p, span, div') ?? fo.firstElementChild ?? fo
    const cs = window.getComputedStyle(leaf)
    const parsed = parseFloat(cs.fontSize)
    const unitSize = Number.isFinite(parsed) && parsed > 0 ? parsed * svgUnitRatio : 12
    const foH = parseFloat(fo.getAttribute('height') || '0')
    const maxForBox = foH > 0 ? Math.max(9, foH * 0.65) : 13
    return {
      fontSize: Math.min(Math.max(unitSize, 9), maxForBox, 13),
      color: cs.color || '',
    }
  })

  const clone = svg.cloneNode(true) as SVGSVGElement
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
  if (!clone.getAttribute('viewBox')) {
    clone.setAttribute('viewBox', `0 0 ${width} ${height}`)
  }
  // Rasterize the SVG vector directly at target pixel dimensions so the browser
  // never upscales a 1x bitmap onto a 2x canvas (which causes blurry text).
  clone.setAttribute('width', String(pixelWidth))
  clone.setAttribute('height', String(pixelHeight))
  clone.setAttribute('preserveAspectRatio', 'xMidYMid meet')
  clone.style.maxWidth = 'none'
  clone.style.width = `${pixelWidth}px`
  clone.style.height = `${pixelHeight}px`
  // Exported figures must be transparent for Word/Google Docs. Mermaid can put
  // a theme background on the root SVG or an xychart background rect, so both
  // are neutralized before rasterizing.
  clone.style.setProperty('background', 'transparent', 'important')
  clone.style.setProperty('background-color', 'transparent', 'important')
  clone.querySelectorAll('rect.background').forEach((rect) => rect.remove())

  // Export is transparent, so light-theme/dark-theme title colors can disappear
  // on a white Word page. The agent can request one explicit color with the
  // `data-export-text-color` marker; otherwise every chart label uses dark ink.
  const marker =
    svg.getAttribute('data-export-text-color') ??
    svg.closest('[data-export-text-color]')?.getAttribute('data-export-text-color')
  // Honor a deliberate dark custom color, but never export white/near-white
  // labels onto a transparent PNG that will usually sit on a white document.
  const textColor =
    marker && /^#[0-9a-fA-F]{3,8}$/.test(marker) && !isLightColor(marker)
      ? marker
      : '#111827'

  const exportStyle = document.createElementNS('http://www.w3.org/2000/svg', 'style')
  exportStyle.textContent =
    'svg{background:transparent!important;background-color:transparent!important}' +
    'text,tspan{font-family:Inter,system-ui,-apple-system,sans-serif}' +
    'rect.background{display:none!important}' +
    `.chart-title text,.bottom-axis text,.left-axis text,.pieTitleText,.legend text,.elbow-chart-text,.series-chart-text{fill:${textColor}!important}` +
    `.chart-title text,.pieTitleText{font-weight:700!important}`
  clone.insertBefore(exportStyle, clone.firstChild)

  // CSS in a detached SVG can be inconsistent across browsers. Apply the export
  // color directly to every chart-label node so a copied PNG never inherits the
  // dark-theme white text.
  clone
    .querySelectorAll(
      '.chart-title text,.bottom-axis text,.left-axis text,.pieTitleText,.legend text,.elbow-chart-text,.series-chart-text',
    )
    .forEach((node) => {
      if (!(node instanceof SVGElement)) return
      node.setAttribute('fill', textColor)
      node.style.setProperty('fill', textColor, 'important')
    })

  // Convert HTML foreignObject elements into standard SVG <text> nodes.
  // ForeignObjects in SVGs cause browser security sandboxes to reject <img> loading.
  clone.querySelectorAll('foreignObject').forEach((fo, foIndex) => {
    const textContent = fo.textContent?.trim() || ''
    if (!textContent) {
      fo.remove()
      return
    }
    const x = parseFloat(fo.getAttribute('x') || '0')
    const y = parseFloat(fo.getAttribute('y') || '0')
    const w = parseFloat(fo.getAttribute('width') || '0')
    const h = parseFloat(fo.getAttribute('height') || '0')

    const liveStyle = liveFoStyles[foIndex]
    const fontSize = liveStyle?.fontSize ?? 12
    const maxChars = Math.max(6, Math.floor((w - 8) / (fontSize * 0.55)))
    const words = textContent.split(/\s+/)
    const lines: string[] = []
    let line = ''
    for (const word of words) {
      const candidate = line ? `${line} ${word}` : word
      if (candidate.length <= maxChars) {
        line = candidate
      } else {
        if (line) lines.push(line)
        line = word
      }
    }
    if (line) lines.push(line)

    const lineHeight = fontSize * 1.25
    const totalHeight = lineHeight * lines.length
    const startY = y + (h - totalHeight) / 2 + lineHeight * 0.85

    const textNode = document.createElementNS('http://www.w3.org/2000/svg', 'text')
    textNode.setAttribute('text-anchor', 'middle')
    textNode.setAttribute('fill', liveStyle?.color || textColor)
    textNode.setAttribute('stroke', 'none')
    textNode.setAttribute('stroke-width', '0')
    textNode.setAttribute('font-family', 'Inter, system-ui, -apple-system, sans-serif')
    textNode.setAttribute('font-size', `${fontSize}px`)
    textNode.setAttribute('font-weight', '400')
    lines.forEach((lineText, index) => {
      const tspan = document.createElementNS('http://www.w3.org/2000/svg', 'tspan')
      tspan.setAttribute('x', String(x + w / 2))
      tspan.setAttribute('y', String(startY + index * lineHeight))
      tspan.textContent = lineText
      textNode.appendChild(tspan)
    })

    fo.parentNode?.replaceChild(textNode, fo)
  })

  const markup = new XMLSerializer().serializeToString(clone)
  const source = URL.createObjectURL(new Blob([markup], { type: 'image/svg+xml;charset=utf-8' }))

  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image()
      element.onload = () => resolve(element)
      element.onerror = () => reject(new Error('Could not render the chart image.'))
      element.src = source
    })

    const canvas = document.createElement('canvas')
    canvas.width = pixelWidth
    canvas.height = pixelHeight
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Canvas is unavailable in this browser.')

    context.clearRect(0, 0, canvas.width, canvas.height)
    // Draw preserving exact natural aspect ratio (never stretch tall flowcharts)
    const natW = image.naturalWidth || pixelWidth
    const natH = image.naturalHeight || pixelHeight
    const fitScale = Math.min(canvas.width / natW, canvas.height / natH)
    const drawW = Math.round(natW * fitScale)
    const drawH = Math.round(natH * fitScale)
    const drawX = Math.round((canvas.width - drawW) / 2)
    const drawY = Math.round((canvas.height - drawH) / 2)
    context.drawImage(image, drawX, drawY, drawW, drawH)
    context.scale(renderScale, renderScale)

    if (includeWatermark) {
      // Subtle "Made with Lumina Tabula" watermark badge on exported chart PNGs (Prompt 5.1)
      context.save()
      const watermarkText = 'Made with Lumina Tabula'
      context.font = '500 11px Inter, system-ui, -apple-system, sans-serif'
      const metrics = context.measureText(watermarkText)
      const padX = 8
      const badgeW = metrics.width + padX * 2
      const badgeH = 20
      const badgeX = width - badgeW - 10
      const badgeY = height - badgeH - 8

      // Pill background
      context.fillStyle = 'rgba(248, 250, 252, 0.88)'
      context.beginPath()
      if (typeof context.roundRect === 'function') {
        context.roundRect(badgeX, badgeY, badgeW, badgeH, 4)
      } else {
        context.rect(badgeX, badgeY, badgeW, badgeH)
      }
      context.fill()
      context.strokeStyle = 'rgba(203, 213, 225, 0.8)'
      context.lineWidth = 1
      context.stroke()

      // Text
      context.fillStyle = '#475569'
      context.textBaseline = 'middle'
      context.fillText(watermarkText, badgeX + padX, badgeY + badgeH / 2)
      context.restore()
    }

    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob)
        else reject(new Error('Could not export the chart image.'))
      }, 'image/png')
    })
  } finally {
    URL.revokeObjectURL(source)
  }
}

/** Triggers a browser download for a blob. */
export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = fileName
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000)
}

export type ImageExportMode = 'copied' | 'downloaded'

/**
 * Copies the chart inside `container` to the clipboard as a PNG.
 * Falls back to a download when the clipboard cannot take an image.
 */
export async function copyFigureImage(
  container: HTMLElement,
  fileName: string,
): Promise<ImageExportMode> {
  const svg = container.querySelector('svg')
  if (!(svg instanceof SVGSVGElement)) {
    throw new Error('The chart is not ready yet.')
  }

  const blob = await svgToPngBlob(svg)

  if (typeof navigator !== 'undefined' && navigator.clipboard && typeof ClipboardItem !== 'undefined') {
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
      return 'copied'
    } catch (err) {
      console.warn('Clipboard write permission denied or unsupported:', err)
      downloadBlob(blob, fileName)
      return 'downloaded'
    }
  }

  downloadBlob(blob, fileName)
  return 'downloaded'
}

/** Downloads the chart inside `container` as a PNG. */
export async function downloadFigureImage(
  container: HTMLElement,
  fileName: string,
): Promise<void> {
  const svg = container.querySelector('svg')
  if (!(svg instanceof SVGSVGElement)) {
    throw new Error('The chart is not ready yet.')
  }
  downloadBlob(await svgToPngBlob(svg), fileName)
}
