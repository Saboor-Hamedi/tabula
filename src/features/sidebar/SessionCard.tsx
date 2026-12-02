import { memo } from 'react'
import type { DetectedJoin } from '../../core/profiling/detectJoins'
import type { Session, TableSummary } from '../../core/types'
import { formatCount } from '../../core/utils/format'
import {
  ChevronDownIcon,
  ChevronRightIcon,
  ExternalIcon,
  KeyIcon,
  TableIcon,
  TrashIcon,
} from '../common/Icons'
import { DeleteSessionButton } from '../session/DeleteSessionButton'
import { useSessionActions, useSessionState } from '../SessionProvider'

/**
 * Sleek, compact session (folder) row in the sidebar, with expandable
 * user-uploaded sub-files underneath and individual sub-file deletion.
 */

export interface SessionCardProps {
  session: Session
  active: boolean
  expanded: boolean
  onToggleExpand: (sessionId: string) => void
  onSelect: (sessionId: string) => void
  detectedJoins?: DetectedJoin[]
}

function getSubfileDisplayName(table: TableSummary, allTables: TableSummary[]): string {
  if (table.sourceFile) {
    const sameSourceCount = allTables.filter((t) => t.sourceFile === table.sourceFile).length
    if (sameSourceCount === 1) {
      return table.sourceFile
    }
    return `${table.sourceFile} · ${table.name}`
  }
  return table.name
}

export const SessionCard = memo(function SessionCard({
  session,
  active,
  expanded,
  onToggleExpand,
  onSelect,
  detectedJoins,
}: SessionCardProps) {
  const { spreadsheetSource } = useSessionState()
  const { openSpreadsheet, removeSessionTable, sendMessage } = useSessionActions()
  // Only user-uploaded / dragged files appear as sub-files under the main session folder.
  const userTables = (session?.tables ?? []).filter((t) => !t.generated)
  const fileCount = userTables.length
  const canDragToChat = fileCount > 0
  const showChildren = expanded && fileCount > 0
  const joins = active && fileCount >= 2 && Array.isArray(detectedJoins) ? detectedJoins : []

  const openTableInExcel = (tableName?: string) => {
    openSpreadsheet({
      kind: 'session',
      title: session.fileName,
      schemaName: session.schemaName,
      tables: userTables,
      initialTableName: tableName ?? userTables[0]?.name,
    })
  }

  return (
    <div className={`session-tree-group ${active ? 'is-active' : ''}`}>
      <div
        className={`session-card is-compact ${active ? 'is-active' : ''}`}
        draggable={canDragToChat}
        onDragStart={(e) => {
          if (!canDragToChat) return
          e.dataTransfer.setData('application/x-tabula-session-id', session.id)
          e.dataTransfer.effectAllowed = 'copy'
        }}
      >
        {fileCount > 0 ? (
          <button
            type="button"
            className="session-tree-chevron"
            onClick={(e) => {
              e.stopPropagation()
              onToggleExpand(session.id)
            }}
            aria-label={expanded ? `Collapse files in ${session.fileName}` : `Expand files in ${session.fileName}`}
            aria-expanded={expanded}
            title={expanded ? 'Collapse files' : `Show ${fileCount} file${fileCount === 1 ? '' : 's'}`}
          >
            {expanded ? <ChevronDownIcon size={12} /> : <ChevronRightIcon size={12} />}
          </button>
        ) : (
          <span className="session-tree-dot" aria-hidden />
        )}

        <button
          type="button"
          className="session-card-main is-compact"
          onClick={() => onSelect(session.id)}
          aria-current={active ? 'true' : undefined}
          title={session.fileName}
        >
          <span className="session-name">{session.fileName}</span>
          {fileCount > 0 ? (
            <span className="session-file-count" title={`${fileCount} attached file${fileCount === 1 ? '' : 's'}`}>
              {fileCount}
            </span>
          ) : null}
        </button>

        <div className="session-actions">
          {fileCount > 0 ? (
            <button
              type="button"
              className="icon-btn is-sm"
              aria-label={`Open ${session.fileName} in spreadsheet view`}
              title="Open Excel view"
              onClick={(e) => {
                e.stopPropagation()
                openTableInExcel()
              }}
            >
              <ExternalIcon size={12} />
            </button>
          ) : null}
          <DeleteSessionButton sessionId={session.id} />
        </div>
      </div>

      {showChildren ? (
        <div className="session-subfiles" role="group" aria-label={`Files in ${session.fileName}`}>
          {userTables.map((table) => {
            const label = getSubfileDisplayName(table, userTables)
            const isOpenInModal =
              spreadsheetSource?.kind === 'session' &&
              spreadsheetSource.schemaName === session.schemaName &&
              spreadsheetSource.initialTableName === table.name
            return (
              <div
                key={table.name}
                className={`session-subfile-row ${isOpenInModal ? 'is-active' : ''}`}
              >
                <button
                  type="button"
                  className="session-subfile-item"
                  onClick={(e) => {
                    e.stopPropagation()
                    if (!active) onSelect(session.id)
                    openTableInExcel(table.name)
                  }}
                  title={`Open ${label} (${formatCount(table.rowCount)} rows) in Excel`}
                >
                  <TableIcon size={12} className="session-subfile-icon" />
                  <span className="session-subfile-name">{label}</span>
                  <span className="session-subfile-rows">{formatCount(table.rowCount)}</span>
                </button>
                <button
                  type="button"
                  className="session-subfile-del-btn"
                  onClick={(e) => {
                    e.stopPropagation()
                    void removeSessionTable(session.id, table.name)
                  }}
                  title={`Remove ${label}`}
                  aria-label={`Remove ${label}`}
                >
                  <TrashIcon size={11} />
                </button>
              </div>
            )
          })}

          {joins.length > 0 ? (
            <button
              type="button"
              className="session-join-link-btn"
              onClick={(e) => {
                e.stopPropagation()
                const summary = joins
                  .slice(0, 3)
                  .map((j) => `${j.leftTable}.${j.leftColumn} = ${j.rightTable}.${j.rightColumn}`)
                  .join(', ')
                void sendMessage(
                  `Combine and analyze the attached files using their matching columns (${summary}). Summarize key combined metrics, unmatched records, and top insights with a table and chart.`,
                )
              }}
              title={joins
                .slice(0, 4)
                .map((j) => `${j.leftTable}.${j.leftColumn} ↔ ${j.rightTable}.${j.rightColumn}`)
                .join('\n')}
            >
              <KeyIcon size={11} />
              <span className="session-join-link-text">
                {joins[0].leftTable}.{joins[0].leftColumn} ↔ {joins[0].rightTable}.{joins[0].rightColumn}
              </span>
              <span className="session-join-link-cta">Combine</span>
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  )
})
