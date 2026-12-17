import { formatCount } from '../../core/utils/format'
import type { PanelTab } from '../../core/types'
import { EmptyPlaceholder } from '../common/EmptyPlaceholder'
import {
  ActivityIcon,
  PanelRightIcon,
  SparklesIcon,
} from '../common/Icons'
import { useSessionActions, useSessionState } from '../SessionProvider'
import { TraceEntry } from '../trace/TraceEntry'
import { StudioPanel } from './StudioPanel'

export interface InspectorProps {
  collapsed?: boolean
  onToggle?: () => void
  onSwitchToChat?: () => void
}

const STUDIO_RAIL_TABS: Array<{ tab: PanelTab; label: string; icon: typeof SparklesIcon }> = [
  { tab: 'studio', label: 'Studio', icon: SparklesIcon },
  { tab: 'trace', label: 'Activity', icon: ActivityIcon },
]

export function Inspector({
  collapsed = false,
  onToggle,
  onSwitchToChat,
}: InspectorProps = {}) {
  const {
    panelTab,
    traces,
    activeSession,
    isStreaming,
    streamingSessionId,
  } = useSessionState()
  const { setPanelTab, openPanel } = useSessionActions()

  const activeTab: PanelTab = panelTab === 'trace' ? 'trace' : 'studio'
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
              className={`sidebar-rail-icon-btn is-rail-tab ${activeTab === tab ? 'is-active' : ''}`}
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
    <aside className="inspector" aria-label="Studio">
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
            aria-selected={activeTab === 'studio'}
            className={`inspector-tab ${activeTab === 'studio' ? 'is-active' : ''}`}
            onClick={() => setPanelTab('studio')}
          >
            Studio
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'trace'}
            className={`inspector-tab ${activeTab === 'trace' ? 'is-active' : ''}`}
            onClick={() => setPanelTab('trace')}
          >
            Activity
          </button>
        </div>
      </div>

      {/* Keep Studio mounted and switch via display so tab switching is 0ms instant and preserves audio/card state */}
      <div
        className="inspector-body is-studio-tab"
        style={{ display: activeTab === 'studio' ? undefined : 'none' }}
      >
        <StudioPanel onSwitchToChat={onSwitchToChat} />
      </div>

      {activeTab === 'trace' ? (
        <div className="inspector-body">
          {traces.length === 0 ? (
            <EmptyPlaceholder
              icon={<ActivityIcon size={17} />}
              title="No activity yet"
              description="Steps taken to analyze and summarize your files appear here."
            />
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
      ) : null}
    </aside>
  )
}
