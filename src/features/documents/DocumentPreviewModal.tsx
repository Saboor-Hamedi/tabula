import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  readSessionDocument,
  searchSessionDocuments,
  type DocumentSearchHit,
} from '../../core/documents/documentStore'
import { loadSessionAttachedFile } from '../../core/storage/persistence'
import { getWorkspaceScope } from '../../core/storage/scope'
import { useAuthUser } from '../auth/useProfile'
import {
  ChevronDownIcon,
  ChevronUpIcon,
  CloseIcon,
  DownloadIcon,
  FileIcon,
  SearchIcon,
} from '../common/Icons'
import { MarkdownText } from '../render/MarkdownText'
import { useSessionActions } from '../SessionProvider'
import type { DocumentPreviewRequest } from '../session/sessionContext'
import './documentPreview.css'

export interface DocumentPreviewModalProps {
  request: DocumentPreviewRequest
  onClose: () => void
}

interface TextPageBlock {
  page: number
  text: string
}

/** Builds a strict exact-phrase regex (flexible whitespace between words, never splitting into standalone words). */
function buildExactPhraseRegex(rawQuery: string): RegExp | null {
  const trimmed = rawQuery.trim()
  if (!trimmed) return null
  const escaped = trimmed
    .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    .replace(/\s+/g, '\\s+')
  return new RegExp(`(${escaped})`, 'gi')
}

export function DocumentPreviewModal({ request, onClose }: DocumentPreviewModalProps) {
  const authUser = useAuthUser()
  const scope = getWorkspaceScope(authUser?.id ?? null)
  const { downloadSessionDocument } = useSessionActions()

  const isPdf = request.fileName.toLowerCase().endsWith('.pdf')
  const [targetPage, setTargetPage] = useState(() => Math.max(1, request.initialPage ?? 1))
  const [pdfBlobUrl, setPdfBlobUrl] = useState<string | null>(null)
  const [textPages, setTextPages] = useState<TextPageBlock[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  // Search state: exact-phrase matching with Prev/Next match navigation
  const [searchInput, setSearchInput] = useState('')
  const [activeQuery, setActiveQuery] = useState('')
  const [pdfSearchHits, setPdfSearchHits] = useState<DocumentSearchHit[]>([])
  const [matchCount, setMatchCount] = useState(0)
  const [activeMatchIdx, setActiveMatchIdx] = useState(0)

  const bodyRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    setTargetPage(Math.max(1, request.initialPage ?? 1))
  }, [request.fileName, request.initialPage, request.sessionId])

  // Clear highlights & search hits immediately when search input is emptied
  useEffect(() => {
    if (!searchInput.trim()) {
      setActiveQuery('')
      setPdfSearchHits([])
      setMatchCount(0)
      setActiveMatchIdx(0)
    }
  }, [searchInput])

  // Load PDF as native browser blob URL (continuous scroll, native text selection, native Ctrl+F)
  // or load all pages of Word documents into a clean continuous reader.
  useEffect(() => {
    let active = true
    let createdUrl: string | null = null
    setLoading(true)
    setError(null)
    setPdfBlobUrl(null)
    setTextPages([])

    const load = async () => {
      if (isPdf) {
        try {
          const file = await loadSessionAttachedFile(request.sessionId, request.fileName, scope)
          if (!active) return
          if (file) {
            const pdfBlob =
              file.type === 'application/pdf'
                ? file
                : new Blob([await file.arrayBuffer()], { type: 'application/pdf' })
            if (!active) return
            createdUrl = URL.createObjectURL(pdfBlob)
            setPdfBlobUrl(createdUrl)
            setLoading(false)
            return
          }
        } catch {
          // Fallback to extracted text pages below
        }
      }

      try {
        const res = await readSessionDocument({
          sessionId: request.sessionId,
          fileName: request.fileName,
          startChunk: 0,
          maxChunks: 200,
          scope,
        })
        if (!active) return
        const byPage = new Map<number, string[]>()
        for (const chunk of res.chunks) {
          const list = byPage.get(chunk.page) ?? []
          list.push(chunk.text)
          byPage.set(chunk.page, list)
        }
        const pages = Array.from(byPage.entries())
          .sort((a, b) => a[0] - b[0])
          .map(([page, texts]) => ({ page, text: texts.join('\n\n') }))
        setTextPages(pages)
        setLoading(false)
      } catch (err) {
        if (!active) return
        setError(err instanceof Error ? err.message : 'Could not open this document.')
        setLoading(false)
      }
    }

    void load()

    return () => {
      active = false
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl)
      }
    }
  }, [isPdf, request.fileName, request.sessionId, scope])

  // Scroll to initial page for Word documents
  useEffect(() => {
    if (loading || pdfBlobUrl || textPages.length === 0) return
    const frame = window.requestAnimationFrame(() => {
      const targetEl = bodyRef.current?.querySelector<HTMLElement>(
        `[data-doc-page="${targetPage}"]`,
      )
      targetEl?.scrollIntoView({ behavior: 'auto', block: 'start' })
    })
    return () => window.cancelAnimationFrame(frame)
  }, [loading, pdfBlobUrl, targetPage, textPages.length])

  // Escape to close
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  const exactPhraseRegex = useMemo(() => buildExactPhraseRegex(activeQuery), [activeQuery])

  // Count exact phrase matches in Word document view & jump to active match
  useEffect(() => {
    if (pdfBlobUrl || !activeQuery) {
      setMatchCount(0)
      return
    }
    const frame = window.requestAnimationFrame(() => {
      const marks = Array.from(
        bodyRef.current?.querySelectorAll<HTMLElement>('mark.doc-preview-mark') ?? [],
      )
      setMatchCount(marks.length)
      marks.forEach((m, idx) => {
        m.classList.toggle('is-current', idx === activeMatchIdx)
      })
      if (marks[activeMatchIdx]) {
        marks[activeMatchIdx].scrollIntoView({ behavior: 'smooth', block: 'center' })
      }
    })
    return () => window.cancelAnimationFrame(frame)
  }, [activeMatchIdx, activeQuery, pdfBlobUrl, textPages])

  const runSearch = useCallback(async () => {
    const q = searchInput.trim()
    if (!q) {
      setActiveQuery('')
      setPdfSearchHits([])
      setMatchCount(0)
      setActiveMatchIdx(0)
      return
    }
    setActiveQuery(q)
    setActiveMatchIdx(0)

    if (pdfBlobUrl) {
      const res = await searchSessionDocuments({
        sessionId: request.sessionId,
        fileName: request.fileName,
        query: q,
        topK: 12,
        scope,
      })
      // Prioritize hits containing the exact phrase first
      const lowerQ = q.toLowerCase()
      const exactHits = res.hits.filter((h) => h.text.toLowerCase().includes(lowerQ))
      const finalHits = exactHits.length > 0 ? exactHits : res.hits
      setPdfSearchHits(finalHits)
      if (finalHits.length > 0) {
        setTargetPage(finalHits[0].page)
      }
    }
  }, [pdfBlobUrl, request.fileName, request.sessionId, scope, searchInput])

  const stepMatch = (delta: number) => {
    if (matchCount <= 0) return
    setActiveMatchIdx((prev) => (prev + delta + matchCount) % matchCount)
  }

  const renderWordPageContent = (text: string) => {
    if (!exactPhraseRegex) {
      return <MarkdownText content={text} />
    }
    return (
      <div className="doc-preview-highlighted-prose">
        {text.split(/\n{2,}/).map((para, pIdx) => {
          const parts = para.split(exactPhraseRegex)
          return (
            <p key={pIdx}>
              {parts.map((part, idx) =>
                idx % 2 === 1 ? (
                  <mark key={idx} className="doc-preview-mark">
                    {part}
                  </mark>
                ) : (
                  <span key={idx}>{part}</span>
                ),
              )}
            </p>
          )
        })}
      </div>
    )
  }

  const iframeSrc = pdfBlobUrl ? `${pdfBlobUrl}#page=${targetPage}&view=FitH` : null

  return (
    <div
      className="doc-preview-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={`Preview ${request.fileName}`}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="doc-preview-modal">
        <header className="doc-preview-header">
          <div className="doc-preview-title-wrap">
            <FileIcon size={15} />
            <span className="doc-preview-title" title={request.fileName}>
              {request.fileName}
            </span>
            <span className="doc-preview-badge">{isPdf ? 'PDF' : 'WORD'}</span>
          </div>

          <div className="doc-preview-controls">
            <div className="doc-preview-find-bar">
              <SearchIcon size={12} />
              <input
                type="search"
                className="doc-preview-find-input"
                placeholder={pdfBlobUrl ? 'Jump to text…' : 'Find exact phrase…'}
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    if (!pdfBlobUrl && activeQuery === searchInput.trim() && matchCount > 0) {
                      stepMatch(e.shiftKey ? -1 : 1)
                    } else {
                      void runSearch()
                    }
                  }
                }}
                aria-label="Find in document"
              />
              {!pdfBlobUrl && activeQuery ? (
                <span className="doc-preview-find-count">
                  {matchCount > 0 ? `${activeMatchIdx + 1}/${matchCount}` : '0'}
                </span>
              ) : null}
              {!pdfBlobUrl && matchCount > 1 ? (
                <>
                  <button
                    type="button"
                    className="doc-preview-find-nav"
                    onClick={() => stepMatch(-1)}
                    title="Previous match"
                    aria-label="Previous match"
                  >
                    <ChevronUpIcon size={12} />
                  </button>
                  <button
                    type="button"
                    className="doc-preview-find-nav"
                    onClick={() => stepMatch(1)}
                    title="Next match"
                    aria-label="Next match"
                  >
                    <ChevronDownIcon size={12} />
                  </button>
                </>
              ) : null}
            </div>

            <button
              type="button"
              className="doc-preview-btn"
              onClick={() => void downloadSessionDocument(request.sessionId, request.fileName)}
              title="Download original file"
            >
              <DownloadIcon size={12} />
              <span>Download</span>
            </button>

            <button
              type="button"
              className="doc-preview-btn"
              onClick={onClose}
              aria-label="Close preview"
              title="Close (Esc)"
            >
              <CloseIcon size={13} />
            </button>
          </div>
        </header>

        {pdfBlobUrl && pdfSearchHits.length > 0 ? (
          <div className="doc-preview-hits-bar">
            <span>Found on:</span>
            {Array.from(new Set(pdfSearchHits.map((h) => h.page))).map((hitPage) => (
              <button
                key={hitPage}
                type="button"
                className={`doc-preview-hit-pill ${hitPage === targetPage ? 'is-active' : ''}`}
                onClick={() => setTargetPage(hitPage)}
              >
                Page {hitPage}
              </button>
            ))}
          </div>
        ) : null}

        <div className={`doc-preview-body ${iframeSrc ? 'is-native-pdf' : ''}`} ref={bodyRef}>
          {loading ? (
            <div className="doc-preview-state">
              <span className="spinner" aria-hidden />
              <span>Opening {request.fileName}…</span>
            </div>
          ) : error ? (
            <div className="doc-preview-state">
              <span>{error}</span>
            </div>
          ) : iframeSrc ? (
            <iframe
              key={`${request.sessionId}-${request.fileName}-${targetPage}`}
              src={iframeSrc}
              title={request.fileName}
              className="doc-preview-iframe"
            />
          ) : (
            <div className="doc-preview-pages-stack">
              {textPages.map((p) => (
                <article
                  key={p.page}
                  data-doc-page={p.page}
                  className="doc-preview-text-sheet"
                >
                  <div className="doc-preview-page-tag">Page {p.page}</div>
                  {renderWordPageContent(p.text)}
                </article>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
