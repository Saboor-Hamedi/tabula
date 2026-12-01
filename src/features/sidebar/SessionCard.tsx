import { memo } from 'react'
import type { Session } from '../../core/types'
import { formatCount } from '../../core/utils/format'
import { ExternalIcon } from '../common/Icons'
import { DeleteSessionButton } from '../session/DeleteSessionButton'
import { useSessionActions } from '../SessionProvider'

/**
 * One session/dataset row in the sidebar.
 */

export interface SessionCardProps {
  session: Session
  active: boolean
  onSelect: (sessionId: string) => void
}

export const SessionCard = memo(function SessionCard({ session, active, onSelect }: SessionCardProps) {
  const { openSpreadsheet } = useSessionActions()
  const totalRows = (session?.tables ?? []).reduce((total, table) => total + (table?.rowCount ?? 0), 0)
  const isChatOnly = session.fileType === 'chat' && totalRows === 0

  const canDragToChat = (session.tables?.length ?? 0) > 0

  return (
    <div
      className={`session-card ${active ? 'is-active' : ''}`}
      draggable={canDragToChat}
      onDragStart={(e) => {
        if (!canDragToChat) return
        e.dataTransfer.setData('application/x-tabula-session-id', session.id)
        e.dataTransfer.effectAllowed = 'copy'
      }}
    >
      <button
        type="button"
        className="session-card-main"
        onClick={() => onSelect(session.id)}
        aria-current={active ? 'true' : undefined}
        title={session.fileName}
      >
        <span className="session-copy">
          <span className="session-name">{session.fileName}</span>
          <span className="session-meta">
            <span className="session-badge">{isChatOnly ? 'CHAT' : session.fileType.toUpperCase()}</span>
            {!isChatOnly ? <span>{formatCount(totalRows)} rows</span> : null}
          </span>
        </span>
      </button>

      <div className="session-actions">
        {(session.tables?.length ?? 0) > 0 ? (
          <button
            type="button"
            className="icon-btn is-sm"
            aria-label={`Open ${session.fileName} in spreadsheet view`}
            title="Open Excel view"
            onClick={(e) => {
              e.stopPropagation()
              openSpreadsheet({
                kind: 'session',
                title: session.fileName,
                schemaName: session.schemaName,
                tables: session.tables,
                initialTableName: session.primaryTable ?? session.tables[0]?.name,
              })
            }}
          >
            <ExternalIcon size={13} />
          </button>
        ) : null}
        <DeleteSessionButton sessionId={session.id} />
      </div>
    </div>
  )
})
