import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { ACCEPTED_EXTENSIONS } from '../../core/constants'
import { useRouter } from '../../core/router'
import { ROUTES } from '../../core/router/paths'
import { openPricingModal, useUsageStatus } from '../../core/supabase/usage'
import { formatBytes, formatCount } from '../../core/utils/format'
import { DatabaseIcon, PlusIcon, SidebarIcon, TrashIcon } from '../common/Icons'
import { useSessionActions, useSessionState } from '../SessionProvider'
import { UploadStatus } from '../upload/UploadStatus'
import { SessionCard } from './SessionCard'
import { SidebarFooter } from './SidebarFooter'

/**
 * Sidebar: virtualized session & dataset list, collapsed 44px rail,
 * IndexedDB storage indicator with clear action, and account footer.
 */

const SESSION_ROW_HEIGHT = 46
const RAIL_ROW_HEIGHT = 34
const VIRTUAL_OVERSCAN = 10

export interface SidebarProps {
  collapsed?: boolean
  onToggle?: () => void
  onClose: () => void
  closable?: boolean
  onSelectSessionComplete?: () => void
}

function toRailMonogram(name: string): string {
  const clean = name.replace(/\.(csv|xlsx|xls)$/i, '').replace(/[^a-zA-Z0-9\s_-]+/g, ' ').trim()
  const parts = clean.split(/[\s_-]+/).filter(Boolean)
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase()
  }
  return (clean.slice(0, 2) || '•').toUpperCase()
}

export function Sidebar({
  collapsed = false,
  onToggle,
  onClose: _onClose,
  closable: _closable = false,
  onSelectSessionComplete,
}: SidebarProps) {
  const { sessions, activeSession, upload, uploadQueue } = useSessionState()
  const { selectSession, uploadFiles, newChat, clearAllLocalData } = useSessionActions()
  const { usage } = useUsageStatus()
  const { path, navigate } = useRouter()
  const trialExpired = Boolean(usage?.trialExpired)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const listScrollRef = useRef<HTMLDivElement>(null)
  const [sourceQuery, setSourceQuery] = useState('')
  const deferredQuery = useDeferredValue(sourceQuery)
  const [confirmClearAll, setConfirmClearAll] = useState(false)
  const [scrollTop, setScrollTop] = useState(0)
  const [viewportHeight, setViewportHeight] = useState(520)

  useEffect(() => {
    const el = listScrollRef.current
    if (!el) return
    const measure = () => setViewportHeight(el.clientHeight || 520)
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [collapsed])

  const filteredSessions = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase()
    if (!q) return sessions
    return sessions.filter((s) => s.fileName.toLowerCase().includes(q))
  }, [sessions, deferredQuery])

  const totalRows = useMemo(
    () =>
      sessions.reduce(
        (total, session) =>
          total + (session?.tables ?? []).reduce((sum, table) => sum + (table?.rowCount ?? 0), 0),
        0,
      ),
    [sessions],
  )

  const totalBytes = useMemo(
    () => sessions.reduce((total, session) => total + (session?.fileSize ?? 0), 0),
    [sessions],
  )

  const rowHeight = collapsed ? RAIL_ROW_HEIGHT : SESSION_ROW_HEIGHT
  const totalHeight = filteredSessions.length * rowHeight
  const startIndex = Math.max(0, Math.floor(scrollTop / rowHeight) - VIRTUAL_OVERSCAN)
  const visibleCount = Math.ceil(viewportHeight / rowHeight) + VIRTUAL_OVERSCAN * 2
  const endIndex = Math.min(filteredSessions.length, startIndex + visibleCount)
  const visibleSessions = filteredSessions.slice(startIndex, endIndex)

  // Compact 44px rail when sidebar is closed on desktop — crisp fixed-size icons/monograms, zero text squishing
  if (collapsed) {
    return (
      <aside className="sidebar is-collapsed-rail" aria-label="Sessions rail">
        <div className="sidebar-rail-top">
          {onToggle ? (
            <button
              type="button"
              className="sidebar-inline-toggle-btn"
              onClick={onToggle}
              title="Open sidebar"
              aria-label="Open sidebar"
            >
              <SidebarIcon size={16} />
            </button>
          ) : null}
        </div>

        <div
          ref={listScrollRef}
          className="sidebar-rail-list"
          onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
        >
          <button
            type="button"
            className="sidebar-rail-icon-btn"
            onClick={() => newChat()}
            title="New chat session"
            aria-label="New chat session"
          >
            <PlusIcon size={15} />
          </button>
          <div style={{ height: `${totalHeight}px`, position: 'relative' }}>
            <div
              style={{
                position: 'absolute',
                top: `${startIndex * RAIL_ROW_HEIGHT}px`,
                left: 0,
                right: 0,
              }}
            >
              {visibleSessions.map((session) => {
                const isActive = session.id === activeSession?.id
                return (
                  <button
                    key={session.id}
                    type="button"
                    className={`sidebar-rail-item ${isActive ? 'is-active' : ''}`}
                    onClick={() => {
                      selectSession(session.id)
                      onSelectSessionComplete?.()
                    }}
                    title={session.fileName}
                    aria-current={isActive ? 'true' : undefined}
                  >
                    <span className="sidebar-rail-monogram">{toRailMonogram(session.fileName)}</span>
                  </button>
                )
              })}
            </div>
          </div>
        </div>
      </aside>
    )
  }

  return (
    <aside className="sidebar" aria-label="Sources and sessions">
      <div className="sidebar-top-search">
        <input
          type="search"
          className="sidebar-source-search-input"
          placeholder="Search sessions & files..."
          value={sourceQuery}
          onChange={(e) => setSourceQuery(e.target.value)}
          aria-label="Search sessions and files"
        />
        {onToggle ? (
          <button
            type="button"
            className="sidebar-inline-toggle-btn"
            onClick={onToggle}
            title="Collapse sidebar"
            aria-label="Collapse sidebar"
          >
            <SidebarIcon size={16} />
          </button>
        ) : null}
      </div>

      <div className="sidebar-segmented-nav" role="tablist" aria-label="Workspace navigation">
        <button
          type="button"
          role="tab"
          aria-selected={!path.startsWith('/lumina')}
          className={`sidebar-segmented-pill ${!path.startsWith('/lumina') ? 'is-active' : ''}`}
          onClick={() => navigate(ROUTES.landing)}
          title="Return to the front page"
        >
          <span>Front page</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={path.startsWith('/lumina')}
          className={`sidebar-segmented-pill ${path.startsWith('/lumina') ? 'is-active' : ''}`}
          onClick={() => navigate(ROUTES.lumina)}
          title="Open Lumina documentation"
        >
          <span>Lumina</span>
        </button>
      </div>

      <div className="sidebar-body">
        <div className="sidebar-section-head">
          <span className="sidebar-section-label">
            {sessions.length} SESSION{sessions.length === 1 ? '' : 'S'}
            {totalRows > 0 ? ` · ${formatCount(totalRows)}` : ''}
          </span>
          <div className="sidebar-head-actions">
            <button
              type="button"
              className="sidebar-add-source-inline-btn"
              onClick={() => newChat()}
              title="Start a new chat session"
            >
              <span>+ Chat</span>
            </button>
            <button
              type="button"
              className="sidebar-add-source-inline-btn"
              onClick={() => {
                if (trialExpired) {
                  openPricingModal('trial-expired')
                  return
                }
                fileInputRef.current?.click()
              }}
              title={
                trialExpired
                  ? 'Trial ended — upgrade to add new datasets'
                  : 'Attach CSV or Excel to current session (or add new source)'
              }
            >
              <span>{trialExpired ? 'Upgrade' : '+ File'}</span>
            </button>
          </div>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept={ACCEPTED_EXTENSIONS.join(',')}
          className="visually-hidden"
          onChange={(event) => {
            const files = event.target.files ? Array.from(event.target.files) : []
            event.target.value = ''
            if (files.length === 0) return
            void uploadFiles(files)
            onSelectSessionComplete?.()
          }}
        />

        <div
          ref={listScrollRef}
          className="sidebar-list is-virtualized"
          onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
        >
          {(() => {
            // Only show an uploading placeholder card in the sidebar when creating a brand-new
            // session (no activeSession yet). When attaching files to the current session,
            // the live upload chip renders cleanly inside the chat composer instead.
            const busyItems = activeSession
              ? []
              : uploadQueue.length > 0
                ? uploadQueue.filter(
                    (item) =>
                      item.phase !== 'done' &&
                      item.phase !== 'error' &&
                      !sessions.some((s) => s.fileName === item.fileName),
                  )
                : upload.phase !== 'idle' &&
                    upload.phase !== 'done' &&
                    upload.phase !== 'error' &&
                    !sessions.some((s) => s.fileName === upload.fileName)
                  ? [
                      {
                        id: 'single-upload',
                        fileName: upload.fileName,
                        phase: upload.phase,
                        message: upload.message,
                      },
                    ]
                  : []

            if (sessions.length === 0 && busyItems.length === 0) {
              return (
                <div className="sidebar-empty">
                  <p>No sessions yet</p>
                  <span>Start chatting or upload a CSV/Excel file to begin.</span>
                </div>
              )
            }

            return (
              <>
                {busyItems.map((item) => (
                  <div
                    key={item.id}
                    className="session-card is-uploading"
                    role="status"
                    aria-label={`Uploading ${item.fileName || 'dataset'}`}
                  >
                    <div className="session-card-main">
                      <span className="session-icon" aria-hidden>
                        <span className="spinner" />
                      </span>
                      <span className="session-copy">
                        <span className="session-name">
                          {item.fileName || 'Uploading source…'}
                        </span>
                        <span className="session-meta">{item.message}</span>
                      </span>
                    </div>
                  </div>
                ))}

                <div style={{ height: `${totalHeight}px`, position: 'relative' }}>
                  <div
                    style={{
                      position: 'absolute',
                      top: `${startIndex * SESSION_ROW_HEIGHT}px`,
                      left: 0,
                      right: 0,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '2px',
                    }}
                  >
                    {visibleSessions.map((session) => (
                      <div
                        key={session.id}
                        style={{ height: `${SESSION_ROW_HEIGHT - 2}px` }}
                      >
                        <SessionCard
                          session={session}
                          active={session.id === activeSession?.id}
                          onSelect={(id) => {
                            selectSession(id)
                            onSelectSessionComplete?.()
                          }}
                        />
                      </div>
                    ))}
                  </div>
                </div>
              </>
            )
          })()}
        </div>

        <UploadStatus state={upload} queue={uploadQueue} />
      </div>

      {sessions.length > 0 ? (
        <div className="sidebar-storage-bar" title="Saved locally in your browser's IndexedDB">
          <div className="sidebar-storage-info">
            <DatabaseIcon size={12} />
            <span>
              {formatCount(sessions.length)} · {formatBytes(totalBytes)}
            </span>
          </div>
          {confirmClearAll ? (
            <div className="sidebar-storage-confirm">
              <button
                type="button"
                className="sidebar-storage-clear-btn is-confirm"
                onClick={() => {
                  setConfirmClearAll(false)
                  void clearAllLocalData()
                }}
              >
                Delete all
              </button>
              <button
                type="button"
                className="sidebar-storage-cancel-btn"
                onClick={() => setConfirmClearAll(false)}
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="sidebar-storage-clear-btn"
              onClick={() => setConfirmClearAll(true)}
              title="Delete all locally saved sessions and files from IndexedDB"
              aria-label="Delete all saved sessions"
            >
              <TrashIcon size={12} />
              <span>Clear</span>
            </button>
          )}
        </div>
      ) : null}

      <SidebarFooter />
    </aside>
  )
}
