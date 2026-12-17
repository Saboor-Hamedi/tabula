import { lazy, Suspense, useEffect, useRef, useState, type CSSProperties, type DragEvent } from 'react'
import { useRouter } from '../core/router'
import { buildSampleDatasetFile, SAMPLE_DATASETS } from '../core/data/sampleDatasets'
import { refreshUsage } from '../core/supabase/usage'
import {
  getPanelWidth,
  getSidebarWidth,
  PANEL_WIDTH,
  savePanelWidth,
  saveSidebarWidth,
  SIDEBAR_WIDTH,
} from '../core/storage/uiPrefs'
import { Panel } from './chat'
import { DatabaseIcon, SendIcon, SparklesIcon, UploadIcon } from './common/Icons'
import { useKeyboardShortcuts } from './common/useKeyboardShortcuts'
import { useServiceWorkerUpdate } from './common/useServiceWorkerUpdate'
import { CommandPalette } from './common/CommandPalette'
import { ConfirmModal } from './common/ConfirmModal'
import { ShortcutModal } from './common/ShortcutModal'
import { ErrorBoundary } from './common/ErrorBoundary'
import { Header } from './header/Header'
import { ResizeHandle } from './layout/ResizeHandle'
import { useSessionActions, useSessionState } from './SessionProvider'
import { Inspector } from './panel/Inspector'
import { Sidebar } from './sidebar/Sidebar'
import { SheetPicker } from './upload/SheetPicker'

const ReportView = lazy(() =>
  import('./report/ReportView').then((module) => ({ default: module.ReportView })),
)
const SpreadsheetModal = lazy(() =>
  import('./spreadsheet/SpreadsheetModal').then((module) => ({
    default: module.SpreadsheetModal,
  })),
)
const DocumentPreviewModal = lazy(() =>
  import('./documents/DocumentPreviewModal').then((module) => ({
    default: module.DocumentPreviewModal,
  })),
)

/**
 * Application shell.
 *
 * Three columns share one row: datasets, the chat workspace, and the inspector.
 * Each side column is separated by a 5px draggable gutter. The sidebar becomes
 * an overlay at 800px; the inspector becomes a sheet at 1024px.
 */

const SIDEBAR_OVERLAY_QUERY = '(max-width: 800px)'
const PANEL_OVERLAY_QUERY = '(max-width: 1024px)'

function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(
    () => typeof window !== 'undefined' && window.matchMedia(query).matches,
  )

  useEffect(() => {
    const media = window.matchMedia(query)
    const listener = (event: MediaQueryListEvent) => setMatches(event.matches)
    media.addEventListener('change', listener)
    return () => media.removeEventListener('change', listener)
  }, [query])

  return matches
}

export function AppShell() {
  const { query, path, navigate } = useRouter()
  const {
    activeSession,
    sidebarOpen,
    panelOpen,
    reportOpen,
    sheetPicker,
    clearChatConfirmOpen,
    spreadsheetSource,
    documentPreview,
  } = useSessionState()
  const activeUserTables = (activeSession?.tables ?? []).filter((t) => !t.generated)
  const activeDocuments = activeSession?.documents ?? []
  const activeFileCount = activeUserTables.length + activeDocuments.length
  const activeRowCount = activeUserTables.reduce((sum, t) => sum + (t.rowCount || 0), 0)
  const activeDatasetName = activeSession?.fileName ?? null
  const {
    closePanel,
    openPanel,
    exportTranscript,
    setSidebarOpen,
    toggleSidebar,
    cancelClearChat,
    confirmClearChat,
    closeSpreadsheet,
    closeDocumentPreview,
    uploadFiles,
    sendMessage,
    newChat,
  } = useSessionActions()
  const sidebarOverlay = useMediaQuery(SIDEBAR_OVERLAY_QUERY)
  const panelOverlay = useMediaQuery(PANEL_OVERLAY_QUERY)
  const [mobilePane, setMobilePane] = useState<'sources' | 'chat' | 'studio'>('chat')
  const [shellDraggingFiles, setShellDraggingFiles] = useState(false)
  const [cmdPaletteOpen, setCmdPaletteOpen] = useState(false)
  const [shortcutsOpen, setShortcutsOpen] = useState(false)
  const shellDragDepthRef = useRef(0)
  const consumedSampleRef = useRef<string | null>(null)

  useEffect(() => {
    const rawSample = query.get('sample')?.trim().toLowerCase()
    if (!rawSample || consumedSampleRef.current === rawSample) return
    const sample =
      SAMPLE_DATASETS.find((item) => item.id === rawSample) ??
      SAMPLE_DATASETS.find((item) => item.id.startsWith(rawSample))
    if (!sample) return

    consumedSampleRef.current = rawSample
    const rawPrompt = query.get('prompt')?.trim() || ''

    // Clean ?sample= / ?prompt= from URL immediately so refresh does not re-import
    try {
      const nextUrl = new URL(window.location.href)
      nextUrl.searchParams.delete('sample')
      nextUrl.searchParams.delete('prompt')
      window.history.replaceState(null, '', `${nextUrl.pathname}${nextUrl.search}${nextUrl.hash}`)
    } catch {
      // ignore history errors
    }

    const file = buildSampleDatasetFile(sample.id)
    void uploadFiles([file]).then(() => {
      if (rawPrompt) {
        void sendMessage(rawPrompt)
      }
    })
  }, [query, uploadFiles, sendMessage])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const mod = event.metaKey || event.ctrlKey
      if (!mod) return
      if (event.key.toLowerCase() === 'k') {
        event.preventDefault()
        event.stopPropagation()
        setShortcutsOpen(false)
        setCmdPaletteOpen((prev) => !prev)
        return
      }
      const isQuestionOrSlash =
        event.key === '?' || event.key === '/' || event.code === 'Slash'
      if (isQuestionOrSlash) {
        event.preventDefault()
        event.stopPropagation()
        setCmdPaletteOpen(false)
        setShortcutsOpen((prev) => !prev)
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [])

  const hasOsFiles = (event: DragEvent<HTMLDivElement>): boolean => {
    const types = event.dataTransfer?.types
    if (!types) return false
    const list = Array.from(types)
    return list.includes('Files') && !list.includes('application/x-tabula-session-id')
  }

  const handleShellDragEnter = (event: DragEvent<HTMLDivElement>) => {
    if (!hasOsFiles(event)) return
    event.preventDefault()
    shellDragDepthRef.current += 1
    setShellDraggingFiles(true)
  }

  const handleShellDragOver = (event: DragEvent<HTMLDivElement>) => {
    if (!hasOsFiles(event)) return
    event.preventDefault()
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = 'copy'
    }
    if (!shellDraggingFiles) setShellDraggingFiles(true)
  }

  const handleShellDragLeave = (event: DragEvent<HTMLDivElement>) => {
    if (!hasOsFiles(event)) return
    event.preventDefault()
    shellDragDepthRef.current = Math.max(0, shellDragDepthRef.current - 1)
    if (shellDragDepthRef.current === 0) {
      setShellDraggingFiles(false)
    }
  }

  const handleShellDrop = (event: DragEvent<HTMLDivElement>) => {
    if (!hasOsFiles(event)) return
    event.preventDefault()
    event.stopPropagation()
    shellDragDepthRef.current = 0
    setShellDraggingFiles(false)
    const files = Array.from(event.dataTransfer.files || [])
    if (files.length > 0) {
      void uploadFiles(files)
    }
  }

  // Refresh entitlement immediately after returning from Stripe Checkout
  useEffect(() => {
    const billing = query.get('billing')
    if (billing === 'success' || billing === 'canceled') {
      void refreshUsage()
      navigate(path, { replace: true })
    }
  }, [query, path, navigate])
  useKeyboardShortcuts({
    exportTranscript,
    toggleSidebar,
    togglePanel: () => (panelOpen ? closePanel() : openPanel('studio')),
    openSettings: () => {},
    newChat,
  })
  const { updateReady, applyUpdate } = useServiceWorkerUpdate()

  const [sidebarWidth, setSidebarWidth] = useState(getSidebarWidth)
  const [panelWidth, setPanelWidth] = useState(getPanelWidth)

  // Start compact: the sidebar is an overlay on phones and should not cover the
  // chat until the user asks for it.
  useEffect(() => {
    if (sidebarOverlay) setSidebarOpen(false, false)
  }, [setSidebarOpen, sidebarOverlay])

  // The inspector becomes a sheet under 1024px; don't let it cover the chat on
  // first paint. The user can still open it from the header.
  useEffect(() => {
    if (panelOverlay) closePanel(false)
  }, [closePanel, panelOverlay])

  const sidebarInGrid = sidebarOpen && !panelOverlay
  const panelInGrid = panelOpen && !panelOverlay

  const updateSidebarWidth = (width: number) => {
    setSidebarWidth(width)
    saveSidebarWidth(width)
  }

  const updatePanelWidth = (width: number) => {
    setPanelWidth(width)
    savePanelWidth(width)
  }

  const layoutStyle = {
    '--sidebar-width': `${sidebarWidth}px`,
    '--inspector-width': `${panelWidth}px`,
  } as CSSProperties

  const gridClasses = [
    'app-grid',
    panelInGrid ? 'has-panel' : '',
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <div
      className={`app-shell is-workspace-shell ${!panelOverlay ? 'has-full-height-sidebar' : ''} ${shellDraggingFiles ? 'is-file-dragging' : ''}`}
      style={layoutStyle}
      onDragEnter={handleShellDragEnter}
      onDragOver={handleShellDragOver}
      onDragLeave={handleShellDragLeave}
      onDrop={handleShellDrop}
    >
      {shellDraggingFiles ? (
        <div className="workspace-shell-drop-overlay" role="status" aria-live="polite">
          <div className="chat-drop-card">
            <div className="chat-drop-icon" aria-hidden="true">
              <UploadIcon size={24} />
            </div>
            <p className="chat-drop-title">
              {activeDatasetName
                ? `Drop to attach into "${activeDatasetName}"`
                : 'Drop your CSV, Excel, PDF, or Word file anywhere'}
            </p>
            <p className="chat-drop-sub">
              Supports .csv, .xlsx, .pdf, .docx, and .doc · Embedded 100% locally in your browser
            </p>
          </div>
        </div>
      ) : null}
      {!panelOverlay ? (
        <>
          <ErrorBoundary inline panelName="Sessions sidebar">
            <Sidebar
              collapsed={!sidebarInGrid}
              onToggle={toggleSidebar}
              onClose={() => setSidebarOpen(false)}
            />
          </ErrorBoundary>
          {sidebarInGrid ? (
            <ResizeHandle
              side="left"
              label="Resize datasets sidebar"
              width={sidebarWidth}
              min={SIDEBAR_WIDTH.min}
              max={SIDEBAR_WIDTH.max}
              onResize={updateSidebarWidth}
            />
          ) : null}
        </>
      ) : null}

      <div className="app-workspace-column">
        <Header
          variant="workspace"
          activeDatasetName={activeDatasetName}
          activeRowCount={activeRowCount}
          onOpenCommandPalette={() => setCmdPaletteOpen(true)}
        />

        <div className={gridClasses} key={panelOverlay ? mobilePane : 'desktop'}>
          {panelOverlay && mobilePane === 'sources' ? (
            <div className="workspace-pane-transition">
              <ErrorBoundary inline panelName="Sessions sidebar">
                <Sidebar
                  onToggle={() => setMobilePane('chat')}
                  onClose={() => setMobilePane('chat')}
                  onSelectSessionComplete={() => setMobilePane('chat')}
                />
              </ErrorBoundary>
            </div>
          ) : null}

          {!panelOverlay || mobilePane === 'chat' ? (
            <div className={`app-main ${panelOverlay ? 'workspace-pane-transition' : ''}`}>
              <main className="app-content">
                <ErrorBoundary inline panelName="Chat workspace">
                  <Panel />
                </ErrorBoundary>
              </main>
            </div>
          ) : null}

          {panelOverlay && mobilePane === 'studio' ? (
            <div className="workspace-pane-transition">
              <ErrorBoundary inline panelName="Studio panel">
                <Inspector
                  onToggle={() => setMobilePane('chat')}
                  onSwitchToChat={() => setMobilePane('chat')}
                />
              </ErrorBoundary>
            </div>
          ) : null}
        </div>
      </div>

      {!panelOverlay ? (
        <>
          {panelInGrid ? (
            <ResizeHandle
              side="right"
              label="Resize studio panel"
              width={panelWidth}
              min={PANEL_WIDTH.min}
              max={PANEL_WIDTH.max}
              onResize={updatePanelWidth}
            />
          ) : null}
          <ErrorBoundary inline panelName="Studio panel">
            <Inspector
              collapsed={!panelInGrid}
              onToggle={() => (panelOpen ? closePanel() : openPanel())}
            />
          </ErrorBoundary>
        </>
      ) : null}

      {panelOverlay ? (
        <nav className="workspace-mobile-nav" aria-label="Workspace panels">
          <div className="workspace-mobile-nav-track" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={mobilePane === 'sources'}
              className={`workspace-mobile-tab ${mobilePane === 'sources' ? 'is-active' : ''}`}
              onClick={() => setMobilePane('sources')}
            >
              <DatabaseIcon size={15} />
              <span>
                Sources{activeFileCount > 0 ? ` (${activeFileCount})` : ''}
              </span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mobilePane === 'chat'}
              className={`workspace-mobile-tab ${mobilePane === 'chat' ? 'is-active' : ''}`}
              onClick={() => setMobilePane('chat')}
            >
              <SendIcon size={15} />
              <span>Chat</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mobilePane === 'studio'}
              className={`workspace-mobile-tab ${mobilePane === 'studio' ? 'is-active' : ''}`}
              onClick={() => setMobilePane('studio')}
            >
              <SparklesIcon size={15} />
              <span>Studio</span>
            </button>
          </div>
        </nav>
      ) : null}

      {reportOpen ? (
        <Suspense fallback={null}>
          <ReportView />
        </Suspense>
      ) : null}
      {spreadsheetSource ? (
        <ErrorBoundary inline panelName="Spreadsheet view">
          <Suspense fallback={null}>
            <SpreadsheetModal
              source={spreadsheetSource}
              onClose={closeSpreadsheet}
              onAskAboutSheet={(prompt) => {
                closeSpreadsheet()
                void sendMessage(prompt)
              }}
            />
          </Suspense>
        </ErrorBoundary>
      ) : null}
      {documentPreview ? (
        <ErrorBoundary inline panelName="Document preview">
          <Suspense fallback={null}>
            <DocumentPreviewModal
              request={documentPreview}
              onClose={closeDocumentPreview}
            />
          </Suspense>
        </ErrorBoundary>
      ) : null}
      <CommandPalette
        open={cmdPaletteOpen}
        onClose={() => setCmdPaletteOpen(false)}
        onOpenShortcuts={() => setShortcutsOpen(true)}
      />
      <ShortcutModal open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
      {sheetPicker ? <SheetPicker /> : null}
      <ConfirmModal
        open={clearChatConfirmOpen}
        title="Delete history"
        message="All contents will be deleted, are you sure?"
        confirmText="Confirm"
        cancelText="Cancel"
        onConfirm={() => void confirmClearChat()}
        onCancel={cancelClearChat}
      />
      {updateReady ? (
        <div className="update-toast" role="status">
          <span>A new version is ready.</span>
          <button type="button" className="btn btn-small btn-primary" onClick={applyUpdate}>
            Update
          </button>
        </div>
      ) : null}
    </div>
  )
}
