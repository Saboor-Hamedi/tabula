import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { ACCEPTED_EXTENSIONS } from '../../core/constants'
import { detectCrossTableJoins } from '../../core/profiling/detectJoins'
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
 * Sidebar: virtualized folder-and-files session tree, collapsed 44px rail,
 * IndexedDB storage indicator with clear action, and account footer.
 */

const SESSION_BASE_HEIGHT = 34
const SUBFILE_ROW_HEIGHT = 28
const SUBFILE_GROUP_PADDING = 8
const JOIN_ROW_HEIGHT = 30
const RAIL_ROW_HEIGHT = 34
const VIRTUAL_OVERSCAN = 8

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

function findFirstVisibleIndex(offsets: number[], scrollTop: number): number {
  let low = 0
  let high = offsets.length - 1
  while (low < high) {
    const mid = (low + high) >>> 1
    if (offsets[mid + 1] <= scrollTop) {
      low = mid + 1
    } else {
      high = mid
    }
  }
  return low
}

export function Sidebar({
  collapsed = false,
  onToggle,
  onClose: _onClose,
  closable: _closable = false,
  onSelectSessionComplete,
}: SidebarProps) {
  const { sessions, activeSession, digest, upload, uploadQueue } = useSessionState()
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
  const [expandedOverrides, setExpandedOverrides] = useState<Record<string, boolean>>({})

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

  const detectedJoins = useMemo(() => {
    const userTableCount = (activeSession?.tables ?? []).filter((t) => !t.generated).length
    return activeSession && userTableCount >= 2 ? detectCrossTableJoins(digest) : []
  }, [activeSession, digest])

  const filteredSessions = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase()
    if (!q) return sessions
    return sessions.filter(
      (s) =>
        s.fileName.toLowerCase().includes(q) ||
        (s.tables ?? [])
          .filter((t) => !t.generated)
          .some(
            (t) =>
              t.name.toLowerCase().includes(q) ||
              (t.sourceFile?.toLowerCase().includes(q) ?? false),
          ),
    )
  }, [sessions, deferredQuery])

  const isSessionExpanded = useCallback(
    (sessionId: string, fileCount: number): boolean => {
      if (fileCount === 0) return false
      if (sessionId in expandedOverrides) return expandedOverrides[sessionId]
      // Auto-expand the active session so dropped files appear immediately underneath it
      return sessionId === activeSession?.id
    },
    [activeSession?.id, expandedOverrides],
  )

  const toggleSessionExpand = useCallback(
    (sessionId: string) => {
      setExpandedOverrides((prev) => {
        const current = sessionId in prev ? prev[sessionId] : sessionId === activeSession?.id
        return { ...prev, [sessionId]: !current }
      })
    },
    [activeSession?.id],
  )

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

  // Variable-height virtualization for expanded folder->subfiles trees (scales to 10,000+ sessions)
  const layout = useMemo(() => {
    const offsets = new Array<number>(filteredSessions.length + 1)
    offsets[0] = 0
    for (let i = 0; i < filteredSessions.length; i++) {
      const s = filteredSessions[i]
      if (collapsed) {
        offsets[i + 1] = offsets[i] + RAIL_ROW_HEIGHT
      } else {
        const fileCount = (s.tables ?? []).filter((t) => !t.generated).length
        const expanded = isSessionExpanded(s.id, fileCount)
        const hasJoinBar = expanded && s.id === activeSession?.id && detectedJoins.length > 0
        const itemHeight =
          SESSION_BASE_HEIGHT +
          (expanded
            ? fileCount * SUBFILE_ROW_HEIGHT + SUBFILE_GROUP_PADDING + (hasJoinBar ? JOIN_ROW_HEIGHT : 0)
            : 0)
        offsets[i + 1] = offsets[i] + itemHeight
      }
    }
    return {
      offsets,
      totalHeight: offsets[filteredSessions.length] ?? 0,
    }
  }, [filteredSessions, collapsed, isSessionExpanded, activeSession?.id, detectedJoins.length])

  const startIndex =
    filteredSessions.length === 0
      ? 0
      : Math.max(0, findFirstVisibleIndex(layout.offsets, scrollTop) - VIRTUAL_OVERSCAN)

  let endIndex = startIndex
  const viewportBottom = scrollTop + viewportHeight + VIRTUAL_OVERSCAN * SESSION_BASE_HEIGHT
  while (endIndex < filteredSessions.length && layout.offsets[endIndex] < viewportBottom) {
    endIndex += 1
  }
  const visibleSessions = filteredSessions.slice(startIndex, endIndex)
  const topOffset = layout.offsets[startIndex] ?? 0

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
            title="New session"
            aria-label="New session"
          >
            <PlusIcon size={15} />
          </button>
          <div style={{ width: '100%', height: `${layout.totalHeight}px`, position: 'relative' }}>
            <div
              style={{
                position: 'absolute',
                top: `${topOffset}px`,
                left: 0,
                right: 0,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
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
              title="Start a new session"
            >
              <span>Session</span>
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

                <div style={{ height: `${layout.totalHeight}px`, position: 'relative' }}>
                  <div
                    style={{
                      position: 'absolute',
                      top: `${topOffset}px`,
                      left: 0,
                      right: 0,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '2px',
                    }}
                  >
                    {visibleSessions.map((session) => {
                      const isActive = session.id === activeSession?.id
                      const userFileCount = (session.tables ?? []).filter((t) => !t.generated).length
                      const expanded = isSessionExpanded(session.id, userFileCount)
                      return (
                        <SessionCard
                          key={session.id}
                          session={session}
                          active={isActive}
                          expanded={expanded}
                          onToggleExpand={toggleSessionExpand}
                          detectedJoins={isActive ? detectedJoins : undefined}
                          onSelect={(id) => {
                            selectSession(id)
                            onSelectSessionComplete?.()
                          }}
                        />
                      )
                    })}
                  </div>
                </div>
              </>
            )
          })()}
        </div>

        <UploadStatus state={upload} queue={uploadQueue} />
      </div>

      {sessions.length > 0 ? (
        <div className="sidebar-storage-bar" title="Saved locally in your browser">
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
              title="Delete all saved sessions and files"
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
