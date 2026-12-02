import { getWorkspaceScope, stickyNotesStorageKey } from '../../core/storage/scope'
import { formatCount } from '../../core/utils/format'
import type { PanelTab } from '../../core/types'
import { useAuthUser } from '../auth/useProfile'
import {
  ActivityIcon,
  DatabaseIcon,
  FileIcon,
  PanelRightIcon,
  SparklesIcon,
} from '../common/Icons'
import { useSessionActions, useSessionState } from '../SessionProvider'
import { StickyBoard } from '../theme'
import { TraceEntry } from '../trace/TraceEntry'
import { FilePanel } from './FilePanel'
import { PythonPanel } from './PythonPanel'

export interface InspectorProps {
  collapsed?: boolean
  onToggle?: () => void
  onSwitchToChat?: () => void
}

const STUDIO_RAIL_TABS: Array<{ tab: PanelTab; label: string; icon: typeof DatabaseIcon }> = [
  { tab: 'file', label: 'Data', icon: DatabaseIcon },
  { tab: 'notes', label: 'Notes', icon: FileIcon },
  { tab: 'python', label: 'Results', icon: SparklesIcon },
  { tab: 'trace', label: 'Activity', icon: ActivityIcon },
]

export function Inspector({
  collapsed = false,
  onToggle,
  onSwitchToChat: _onSwitchToChat,
}: InspectorProps = {}) {
  const {
    panelTab,
    traces,
    activeSession,
    isStreaming,
    streamingSessionId,
    notesVersion,
  } = useSessionState()
  const { setPanelTab, openPanel } = useSessionActions()

  const user = useAuthUser()
  const notesStorageKey = stickyNotesStorageKey(getWorkspaceScope(user?.id ?? null))
  const streamingHere = isStreaming && streamingSessionId === activeSession?.id

  if (collapsed) {
    return (
      <aside className="inspector is-collapsed-rail" aria-label="Studio rail">
        <div className="sidebar-rail-top">
          {onToggle ? (
            <button
              type="button"
              className="sidebar-inline-toggle-btn"
              onClick={onToggle}
              title="Open studio panel"
              aria-label="Open studio panel"
            >
              <PanelRightIcon size={16} />
            </button>
          ) : null}
        </div>
        <div className="sidebar-rail-list">
          {STUDIO_RAIL_TABS.map(({ tab, label, icon: Icon }) => (
            <button
              key={tab}
              type="button"
              className={`sidebar-rail-icon-btn is-rail-tab ${panelTab === tab ? 'is-active' : ''}`}
              onClick={() => openPanel(tab)}
              title={label}
              aria-label={`Open ${label}`}
            >
              <Icon size={15} />
            </button>
          ))}
        </div>
      </aside>
    )
  }

  return (
    <aside className="inspector" aria-label="Inspector">
      <div className="inspector-head">
        {onToggle ? (
          <button
            type="button"
            className="sidebar-inline-toggle-btn"
            onClick={onToggle}
            title="Collapse studio panel"
            aria-label="Collapse studio panel"
          >
            <PanelRightIcon size={16} />
          </button>
        ) : null}
        <div className="inspector-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={panelTab === 'file'}
            className={`inspector-tab ${panelTab === 'file' ? 'is-active' : ''}`}
            onClick={() => setPanelTab('file')}
          >
            Data
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={panelTab === 'notes'}
            className={`inspector-tab ${panelTab === 'notes' ? 'is-active' : ''}`}
            onClick={() => setPanelTab('notes')}
          >
            Notes
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={panelTab === 'python'}
            className={`inspector-tab ${panelTab === 'python' ? 'is-active' : ''}`}
            onClick={() => setPanelTab('python')}
          >
            Results
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={panelTab === 'trace'}
            className={`inspector-tab ${panelTab === 'trace' ? 'is-active' : ''}`}
            onClick={() => setPanelTab('trace')}
          >
            Activity
          </button>
        </div>
      </div>

      <div
        key={panelTab}
        className={`inspector-body workspace-pane-transition ${
          panelTab === 'file'
            ? 'is-file-tab'
            : panelTab === 'python'
            ? 'is-python-tab'
            : panelTab === 'notes'
            ? 'is-notes-tab'
            : ''
        }`}
      >
        {panelTab === 'file' ? (
          <FilePanel />
        ) : panelTab === 'notes' ? (
          <StickyBoard key={`${notesStorageKey}:${notesVersion}`} storageKey={notesStorageKey} />
        ) : panelTab === 'python' ? (
          <PythonPanel />
        ) : traces.length === 0 ? (
          <div className="panel-empty">
            <div className="panel-empty-icon" aria-hidden>
              <ActivityIcon size={24} />
            </div>
            <div className="panel-empty-title">No activity yet</div>
            <div className="panel-empty-desc">
              Steps taken to read, combine, and summarize your data will appear here.
            </div>
          </div>
        ) : (
          <div className="trace-list">
            <div className="trace-list-meta">
              <span>{formatCount(traces.length)} operations</span>
              {streamingHere && <span className="trace-pulse">Active</span>}
            </div>
            {traces.map((trace) => (
              <TraceEntry key={trace.id} entry={trace} />
            ))}
          </div>
        )}
      </div>
    </aside>
  )
}
