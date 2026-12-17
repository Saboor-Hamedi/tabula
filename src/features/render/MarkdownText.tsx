import { memo, useContext, useMemo, useRef, useState, type ReactNode } from 'react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import type { Components } from 'react-markdown'
import { CheckIcon, CopyIcon, DownloadIcon, SheetIcon } from '../common/Icons'
import { SessionActionsContext, SessionStateContext } from '../session/sessionContext'
import { CodeBlock } from './CodeBlock'
import { VideoCard } from './VideoCard'
import { parseVideoUrl } from './videoUtils'

/**
 * Markdown renderer for assistant prose.
 *
 * GFM tables are wrapped in a scroll container with instant CSV copy & download.
 * Links open in a new tab. Code blocks feature a copy button and interactive
 * execution for Python.
 */

function MarkdownTable({ children }: { children: ReactNode }) {
  const sessionActions = useContext(SessionActionsContext)
  const ref = useRef<HTMLDivElement>(null)
  const [copied, setCopied] = useState(false)

  const extractTableData = (): string[][] => {
    const table = ref.current?.querySelector('table')
    if (!table) return []
    const rows = Array.from(table.querySelectorAll('tr'))
    return rows.map((row) =>
      Array.from(row.querySelectorAll('th, td')).map((cell) => (cell.textContent || '').trim()),
    )
  }

  const handleCopyTable = async () => {
    const tableData = extractTableData()
    if (tableData.length === 0) return

    const html = `<table style="border-collapse: collapse; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 10pt; width: 100%;">${tableData
      .map(
        (row, rIdx) => `<tr>${row
          .map((cell) => {
            const isHeader = rIdx === 0
            const tag = isHeader ? 'th' : 'td'
            const bg = isHeader ? 'background-color: #f3f4f6; font-weight: bold;' : ''
            return `<${tag} style="border: 1px solid #d1d5db; padding: 6px 10px; text-align: left; ${bg}">${cell}</${tag}>`
          })
          .join('')}</tr>`,
      )
      .join('')}</table>`

    const tsv = tableData.map((row) => row.join('\t')).join('\n')

    try {
      if (typeof ClipboardItem !== 'undefined') {
        const item = new ClipboardItem({
          'text/html': new Blob([html], { type: 'text/html' }),
          'text/plain': new Blob([tsv], { type: 'text/plain' }),
        })
        await navigator.clipboard.write([item])
      } else {
        await navigator.clipboard.writeText(tsv)
      }
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1600)
    } catch {
      await navigator.clipboard.writeText(tsv)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1600)
    }
  }

  const handleDownload = () => {
    const tableData = extractTableData()
    if (tableData.length === 0) return
    const csv = tableData
      .map((row) =>
        row
          .map((cell) => {
            const raw = cell.replace(/"/g, '""')
            return raw.includes(',') || raw.includes('\n') || raw.includes('"') ? `"${raw}"` : raw
          })
          .join(','),
      )
      .join('\n')

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `table-${Date.now().toString(36)}.csv`
    link.click()
    URL.revokeObjectURL(url)
  }

  const handleOpenSheet = () => {
    if (!sessionActions) return
    const tableData = extractTableData()
    if (tableData.length === 0) return
    const [headers, ...rows] = tableData
    sessionActions.openSpreadsheet({
      kind: 'static',
      title: 'Generated Table',
      sheets: [{ name: 'Table', headers, rows }],
    })
  }

  return (
    <div className="md-table-container" ref={ref}>
      <div className="md-table-wrap">
        <table>{children}</table>
      </div>
      <div className="md-table-toolbar">
        {sessionActions ? (
          <button
            type="button"
            className="tool-btn"
            onClick={handleOpenSheet}
            title="Open table in Excel-style view (sort, filter, head/tail, .xlsx)"
          >
            <SheetIcon size={12} />
            <span>Open in Excel</span>
          </button>
        ) : null}
        <button
          type="button"
          className="tool-btn"
          onClick={handleCopyTable}
          title="Copy Word & Google Docs ready formatted table"
        >
          {copied ? <CheckIcon size={12} /> : <CopyIcon size={12} />}
          <span>{copied ? 'Copied Table!' : 'Copy as table'}</span>
        </button>
        <button type="button" className="tool-btn" onClick={handleDownload} title="Download table as CSV">
          <DownloadIcon size={12} />
          <span>Download CSV</span>
        </button>
      </div>
    </div>
  )
}

const DOC_PAGE_HREF_PREFIX = 'https://tabula.doc/page/'

/**
 * Turns inline `Page 4` / `Pages 4-6` / `p. 4` citations into clickable links
 * when the active session has an attached PDF/Word document, skipping code blocks
 * and existing Markdown links.
 */
function linkifyPageCitations(markdown: string, docNames: readonly string[]): string {
  const parts = markdown.split(/(```[\s\S]*?```|`[^`\n]+`|\[[^\]]+\]\([^)]+\))/g)
  return parts
    .map((part, idx) => {
      if (idx % 2 === 1) return part
      return part.replace(
        /(?<![[\w])(\*{0,2}(?:Pages?|pp?\.)\s*(\d+)(?:\s*[-–—]\s*\d+)?\*{0,2})(?![\w\]])/gi,
        (full, _label, firstPage, offset: number, source: string) => {
          const cleanLabel = full.replace(/^\*+|\*+$/g, '').trim()
          let matchedDoc = ''
          if (docNames.length > 1) {
            const lookbehind = source.slice(Math.max(0, offset - 140), offset).toLowerCase()
            let bestPos = -1
            for (const name of docNames) {
              const lower = name.toLowerCase()
              const stem = lower.replace(/\.(pdf|docx|doc)$/i, '')
              const pos = Math.max(lookbehind.lastIndexOf(lower), stem.length >= 4 ? lookbehind.lastIndexOf(stem) : -1)
              if (pos > bestPos) {
                bestPos = pos
                matchedDoc = name
              }
            }
          }
          const docParam = matchedDoc ? `?doc=${encodeURIComponent(matchedDoc)}` : ''
          return `[${cleanLabel}](${DOC_PAGE_HREF_PREFIX}${firstPage}${docParam})`
        },
      )
    })
    .join('')
}

function DocPageCitation({
  page,
  preferredFileName,
  children,
}: {
  page: number
  preferredFileName?: string
  children: ReactNode
}) {
  const sessionState = useContext(SessionStateContext)
  const sessionActions = useContext(SessionActionsContext)
  const activeSession = sessionState?.activeSession
  const docs = activeSession?.documents ?? []
  const matchedDoc = preferredFileName
    ? docs.find((d) => d.fileName.toLowerCase() === preferredFileName.toLowerCase())
    : undefined
  const firstDoc = matchedDoc ?? docs[0]
  const fallbackFileName =
    activeSession &&
    (activeSession.fileType === 'pdf' ||
      activeSession.fileType === 'docx' ||
      activeSession.fileType === 'doc')
      ? activeSession.fileName
      : null
  const targetFileName = firstDoc?.fileName ?? fallbackFileName

  if (!activeSession || !targetFileName || !sessionActions) {
    return <span className="md-doc-cite-pill is-static">{children}</span>
  }

  return (
    <button
      type="button"
      className="md-doc-cite-pill"
      onClick={(e) => {
        e.preventDefault()
        e.stopPropagation()
        sessionActions.openDocumentPreview({
          sessionId: activeSession.id,
          fileName: targetFileName,
          initialPage: page,
        })
      }}
      title={`Open ${targetFileName} at Page ${page}`}
    >
      {children}
    </button>
  )
}

const SAFE_IMAGE_SRC_RE = /^(?:https?:\/\/|data:image\/|blob:|\/)/i
const UNSAFE_URL_SCHEME_RE = /^(?:attachment|sandbox|file|cid|javascript|vbscript):/i

function sanitizeMarkdownUrl(url: string): string {
  const trimmed = (url || '').trim()
  if (!trimmed || UNSAFE_URL_SCHEME_RE.test(trimmed)) return ''
  return trimmed
}

const components: Components = {
  img: ({ src, alt, ...props }) => {
    const cleanSrc = typeof src === 'string' ? src.trim() : ''
    if (!cleanSrc || !SAFE_IMAGE_SRC_RE.test(cleanSrc)) {
      return null
    }
    return (
      <img
        src={cleanSrc}
        alt={alt || ''}
        loading="lazy"
        onError={(e) => {
          e.currentTarget.style.display = 'none'
        }}
        {...props}
      />
    )
  },
  a: ({ href, children }) => {
    if (href && href.startsWith(DOC_PAGE_HREF_PREFIX)) {
      const rest = href.slice(DOC_PAGE_HREF_PREFIX.length)
      const [pagePart, queryPart] = rest.split('?')
      const page = parseInt(pagePart, 10)
      let preferredFileName: string | undefined
      if (queryPart) {
        const params = new URLSearchParams(queryPart)
        const doc = params.get('doc')
        if (doc) preferredFileName = doc
      }
      if (Number.isFinite(page) && page > 0) {
        return (
          <DocPageCitation page={page} preferredFileName={preferredFileName}>
            {children}
          </DocPageCitation>
        )
      }
    }
    const video = parseVideoUrl(href)
    if (video) {
      return <VideoCard video={video}>{children}</VideoCard>
    }
    return (
      <a href={href} target="_blank" rel="noreferrer noopener" className="md-nav-link">
        {children}
      </a>
    )
  },
  table: ({ children }) => <MarkdownTable>{children}</MarkdownTable>,
  pre: ({ children }) => <>{children}</>,
  code: ({ className, children, ...props }) => {
    const text = String(children).replace(/\n$/, '')
    const isCodeLang = Boolean(
      className &&
        /^language-(?:python|py|sql|duckdb|javascript|js|typescript|ts|json|bash|sh|r)$/i.test(
          className.trim(),
        ),
    )
    if (isCodeLang) {
      return <CodeBlock code={text} className={className} />
    }
    if (text.includes('\n')) {
      return <div className="markdown-plain-block">{text}</div>
    }
    return (
      <code className={className} {...props}>
        {children}
      </code>
    )
  },
}

export const MarkdownText = memo(function MarkdownText({ content }: { content: string }) {
  const sessionState = useContext(SessionStateContext)
  const activeSession = sessionState?.activeSession
  const hasDocs = Boolean(
    (activeSession?.documents?.length ?? 0) > 0 ||
      activeSession?.fileType === 'pdf' ||
      activeSession?.fileType === 'docx' ||
      activeSession?.fileType === 'doc',
  )
  const docNames = useMemo(
    () => (activeSession?.documents ?? []).map((d) => d.fileName),
    [activeSession?.documents],
  )
  const renderedContent = useMemo(
    () => (hasDocs ? linkifyPageCitations(content, docNames) : content),
    [content, docNames, hasDocs],
  )
  return (
    <div className="markdown">
      <Markdown
        remarkPlugins={[remarkGfm]}
        urlTransform={sanitizeMarkdownUrl}
        components={components}
      >
        {renderedContent}
      </Markdown>
    </div>
  )
})
