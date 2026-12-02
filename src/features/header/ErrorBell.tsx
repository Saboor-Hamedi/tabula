import { useEffect, useRef, useState } from 'react'
import {
  clearDiagnostics,
  getDiagnostics,
  removeDiagnostic,
  subscribeDiagnostics,
  type DiagnosticEvent,
} from '../../core/diagnostics'
import { formatTime } from '../../core/utils/format'
import { AlertIcon, CheckIcon, CloseIcon, CopyIcon, TrashIcon } from '../common/Icons'

/**
 * Subtle workspace header error indicator & non-blocking dropdown.
 *
 * Silently signals workspace errors with a small badge so the rest of the app
 * stays completely interactive. Clicking opens a dropdown with file/source,
 * error details, Copy, and Clear controls.
 */

function extractFileLabel(event: DiagnosticEvent): string {
  const ctx = event.context ?? {}
  if (typeof ctx.fileName === 'string' && ctx.fileName.trim()) return ctx.fileName.trim()
  if (typeof ctx.panelName === 'string' && ctx.panelName.trim()) return ctx.panelName.trim()
  if (typeof ctx.filename === 'string' && ctx.filename.trim()) {
    const clean = ctx.filename.replace(/^https?:\/\/[^/]+/, '').split('?')[0]
    const line = typeof ctx.line === 'number' && ctx.line > 0 ? `:${ctx.line}` : ''
    return `${clean}${line}`
  }
  if (event.stack) {
    const match = /([A-Za-z0-9_-]+\.(?:tsx?|jsx?|mjs)(?::\d+:\d+)?)/.exec(event.stack)
    if (match?.[1]) return match[1]
  }
  return event.source === 'upload'
    ? 'File upload'
    : event.source === 'chat'
      ? 'Assistant'
      : 'Workspace'
}

function formatErrorForCopy(event: DiagnosticEvent): string {
  const file = extractFileLabel(event)
  const parts = [`[${event.at}] (${file}) ${event.message}`]
  if (event.stack) parts.push(event.stack)
  return parts.join('\n')
}

export function ErrorBell() {
  const [events, setEvents] = useState<DiagnosticEvent[]>(() => getDiagnostics())
  const [open, setOpen] = useState(false)
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const containerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const sync = () => setEvents(getDiagnostics())
    sync()
    return subscribeDiagnostics(sync)
  }, [])

  useEffect(() => {
    if (!open) return
    const onMouseDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    window.addEventListener('mousedown', onMouseDown)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('mousedown', onMouseDown)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  const count = events.length
  const ordered = [...events].reverse()

  const handleCopyOne = async (event: DiagnosticEvent) => {
    try {
      await navigator.clipboard.writeText(formatErrorForCopy(event))
      setCopiedId(event.id)
      window.setTimeout(() => setCopiedId((prev) => (prev === event.id ? null : prev)), 1400)
    } catch {
      // Clipboard optional
    }
  }

  const handleCopyAll = async () => {
    if (ordered.length === 0) return
    try {
      const text = ordered.map(formatErrorForCopy).join('\n\n---\n\n')
      await navigator.clipboard.writeText(text)
      setCopiedId('__all__')
      window.setTimeout(() => setCopiedId((prev) => (prev === '__all__' ? null : prev)), 1400)
    } catch {
      // Clipboard optional
    }
  }

  return (
    <div ref={containerRef} className="workspace-error-bell">
      <button
        type="button"
        className={`workspace-error-btn ${count > 0 ? 'has-errors' : ''} ${open ? 'is-open' : ''}`}
        onClick={() => setOpen((prev) => !prev)}
        aria-label={count > 0 ? `${count} workspace notification${count === 1 ? '' : 's'}` : 'Workspace status'}
        aria-expanded={open}
        title={count > 0 ? `${count} issue${count === 1 ? '' : 's'} — click to view` : 'No issues'}
      >
        <AlertIcon size={15} />
        {count > 0 ? (
          <span className="workspace-error-badge">{count > 99 ? '99+' : count}</span>
        ) : null}
      </button>

      {open ? (
        <div className="workspace-error-dropdown" role="dialog" aria-label="Workspace notifications">
          <div className="workspace-error-head">
            <span className="workspace-error-title">
              Notifications {count > 0 ? `(${count})` : ''}
            </span>
            {count > 0 ? (
              <div className="workspace-error-head-actions">
                <button
                  type="button"
                  className="workspace-error-head-btn"
                  onClick={() => void handleCopyAll()}
                  title="Copy all"
                >
                  {copiedId === '__all__' ? <CheckIcon size={12} /> : <CopyIcon size={12} />}
                  <span>{copiedId === '__all__' ? 'Copied' : 'Copy all'}</span>
                </button>
                <button
                  type="button"
                  className="workspace-error-head-btn is-danger"
                  onClick={() => clearDiagnostics()}
                  title="Clear all"
                >
                  <TrashIcon size={12} />
                  <span>Clear</span>
                </button>
              </div>
            ) : null}
          </div>

          {ordered.length === 0 ? (
            <div className="workspace-error-empty">Everything is running smoothly.</div>
          ) : (
            <div className="workspace-error-list">
              {ordered.map((item) => {
                const fileLabel = extractFileLabel(item)
                const parsedTime = Date.parse(item.at)
                return (
                  <div key={item.id} className="workspace-error-item">
                    <div className="workspace-error-item-top">
                      <span className="workspace-error-file" title={fileLabel}>
                        {fileLabel}
                      </span>
                      <span className="workspace-error-time">
                        {Number.isFinite(parsedTime) ? formatTime(parsedTime) : ''}
                      </span>
                      <div className="workspace-error-item-actions">
                        <button
                          type="button"
                          className="workspace-error-icon-btn"
                          onClick={() => void handleCopyOne(item)}
                          title="Copy error"
                          aria-label="Copy error"
                        >
                          {copiedId === item.id ? <CheckIcon size={12} /> : <CopyIcon size={12} />}
                        </button>
                        <button
                          type="button"
                          className="workspace-error-icon-btn"
                          onClick={() => removeDiagnostic(item.id)}
                          title="Dismiss"
                          aria-label="Dismiss error"
                        >
                          <CloseIcon size={12} />
                        </button>
                      </div>
                    </div>
                    <p className="workspace-error-msg">{item.message}</p>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      ) : null}
    </div>
  )
}
