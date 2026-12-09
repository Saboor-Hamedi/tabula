import { useEffect, useState } from 'react'
import mermaid from 'mermaid'
import { MermaidFallback } from './MermaidFallback'
import {
  enqueue,
  getNextRenderId,
  PIE_COLORS,
  sanitizeMermaidCode,
  XY_COLORS,
} from './utils/mermaidUtils'

let initializedKey = ''

function resolveIsDark(): boolean {
  if (typeof document === 'undefined') return false
  const explicit = document.documentElement.getAttribute('data-theme')
  if (explicit === 'dark') return true
  if (explicit === 'light') return false
  return typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches
}

function ensureInitialized(dark: boolean): void {
  const key = dark ? 'dark' : 'light'
  if (initializedKey === key) return

  const text = dark ? '#f3f4f6' : '#14171c'
  const muted = dark ? '#9ca3af' : '#5b6270'
  const border = dark ? '#2e2e33' : '#d8d5ce'
  const borderStrong = dark ? '#45454c' : '#b8b4aa'
  const surface = dark ? '#18181a' : '#ffffff'
  const surface2 = dark ? '#202023' : '#f4f3ef'

  const themeVariables: Record<string, unknown> = {
    background: 'transparent',
    primaryColor: dark ? '#133834' : '#e8f3f1',
    primaryBorderColor: dark ? '#2dd4bf' : '#0f766e',
    primaryTextColor: text,
    secondaryColor: dark ? '#3a2415' : '#fef3e6',
    secondaryBorderColor: dark ? '#fb923c' : '#d97706',
    secondaryTextColor: text,
    tertiaryColor: dark ? '#172e21' : '#e7f5ee',
    tertiaryBorderColor: dark ? '#34d399' : '#0f7b52',
    tertiaryTextColor: text,
    lineColor: dark ? '#9ca3af' : '#64748b',
    textColor: text,
    mainBkg: surface,
    nodeBorder: borderStrong,
    clusterBkg: surface2,
    clusterBorder: border,
    titleColor: text,
    edgeLabelBackground: surface,
    fontSize: '13px',
    pieTitleTextColor: text,
    pieLegendTextColor: text,
    pieSectionTextColor: '#ffffff',
    pieStrokeColor: surface,
    pieStrokeWidth: '2px',
    pieOuterStrokeColor: border,
    pieOpacity: '0.95',
    xyChart: {
      backgroundColor: 'transparent',
      titleColor: text,
      dataLabelColor: text,
      legendTextColor: text,
      xAxisLabelColor: text,
      xAxisTitleColor: text,
      xAxisTickColor: muted,
      xAxisLineColor: borderStrong,
      yAxisLabelColor: text,
      yAxisTitleColor: text,
      yAxisTickColor: muted,
      yAxisLineColor: borderStrong,
      plotColorPalette: XY_COLORS.join(', '),
    },
  }

  PIE_COLORS.forEach((color, index) => {
    themeVariables[`pie${index + 1}`] = color
  })

  mermaid.initialize({
    startOnLoad: false,
    securityLevel: 'strict',
    theme: 'base',
    fontFamily: 'Inter, system-ui, -apple-system, "Segoe UI", sans-serif',
    themeVariables,
    themeCSS: `
      .nodeLabel, .edgeLabel, .label, .label text, foreignObject span, foreignObject div, foreignObject p {
        color: ${text} !important;
        fill: ${text} !important;
        font-weight: 550;
      }
      .edgeLabel rect {
        fill: ${surface} !important;
        opacity: 0.96 !important;
      }
      .node rect, .node polygon, .node circle { rx: 8px; ry: 8px; }
      .chart-title text, .pieTitleText { font-weight: 700; }
      .chart-title text, .bottom-axis text, .left-axis text,
      .pieTitleText, .legend text, .plot text { fill: ${text} !important; }
    `,
    flowchart: { curve: 'basis', padding: 12, useMaxWidth: true, wrappingWidth: 240 },
    pie: { textPosition: 0.62, useMaxWidth: true },
    xyChart: { useMaxWidth: true },
  })

  initializedKey = key
}

function extractCustomTextColor(code: string): string | null {
  const match = /%%\s*tabula:textColor\s*=\s*(#[0-9a-fA-F]{3,8})\s*%%/i.exec(code)
  return match ? match[1] : null
}

const CHART_TEXT_SELECTOR =
  '.chart-title text,.bottom-axis text,.left-axis text,.pieTitleText,.legend text,.plot text'

function applyCustomTextColor(svgMarkup: string, color: string): string {
  try {
    const documentNode = new DOMParser().parseFromString(svgMarkup, 'image/svg+xml')
    if (documentNode.querySelector('parsererror')) return svgMarkup

    documentNode.querySelectorAll(CHART_TEXT_SELECTOR).forEach((node) => {
      if (!(node instanceof SVGElement)) return
      node.setAttribute('fill', color)
      node.style.setProperty('fill', color, 'important')
    })

    return new XMLSerializer().serializeToString(documentNode.documentElement)
  } catch {
    return svgMarkup
  }
}

export interface MermaidDiagramProps {
  code: string
}

interface RenderState {
  code: string
  svg: string
  error: string | null
}

export function MermaidDiagram({ code }: MermaidDiagramProps) {
  const [result, setResult] = useState<RenderState | null>(null)
  const customTextColor = extractCustomTextColor(code)
  const [dark, setDark] = useState(resolveIsDark)

  useEffect(() => {
    const sync = () => setDark(resolveIsDark())
    const query = window.matchMedia('(prefers-color-scheme: dark)')
    query.addEventListener('change', sync)
    const observer = new MutationObserver(sync)
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    })
    return () => {
      query.removeEventListener('change', sync)
      observer.disconnect()
    }
  }, [])

  useEffect(() => {
    let active = true
    const source = sanitizeMermaidCode(code.trim())
    if (source.length === 0) return

    ensureInitialized(dark)

    const run = async () => {
      const id = getNextRenderId()
      try {
        await mermaid.parse(source)
        if (!active) return
        const rendered = await enqueue(async () => {
          if (!active) return null
          try {
            return await mermaid.render(id, source)
          } finally {
            document.getElementById(`d${id}`)?.remove()
            document.getElementById(id)?.remove()
          }
        })
        if (!active || !rendered) return
        const svg = customTextColor
          ? applyCustomTextColor(rendered.svg, customTextColor)
          : rendered.svg
        setResult({ code, svg, error: null })
      } catch (renderError) {
        document.getElementById(`d${id}`)?.remove()
        document.getElementById(id)?.remove()
        if (!active) return
        setResult({
          code,
          svg: '',
          error:
            renderError instanceof Error ? renderError.message : 'Invalid diagram syntax',
        })
      }
    }

    void run()
    return () => {
      active = false
    }
  }, [code, customTextColor, dark])

  if (code.trim().length === 0) return <MermaidFallback code={code} />

  const current = result !== null && result.code === code ? result : null

  if (current?.error) {
    return <MermaidFallback code={code} tone="error" message={current.error} />
  }

  if (current === null || current.svg.length === 0) {
    return <MermaidFallback />
  }

  return (
    <div
      className="mermaid-diagram"
      role="img"
      aria-label="Generated chart"
      data-export-text-color={customTextColor ?? undefined}
      dangerouslySetInnerHTML={{ __html: current.svg }}
    />
  )
}

export default MermaidDiagram
