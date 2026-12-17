import { memo, useMemo } from 'react'
import type { Session } from '../../core/types'
import { formatCount } from '../../core/utils/format'
import {
  ChevronDownIcon,
  ChevronRightIcon,
  ExternalIcon,
  FileIcon,
  TableIcon,
  TrashIcon,
} from '../common/Icons'
import { DeleteSessionButton } from '../session/DeleteSessionButton'
import { useSessionActions, useSessionState } from '../SessionProvider'
import { groupTablesBySourceFile } from './sessionFileGroups'

/**
 * Sleek, compact session (folder) row in the sidebar.
 *
 * Groups multi-sheet Excel workbooks into one clean file row (with sheet count)
 * instead of listing every worksheet as a separate sub-file.
 */

export interface SessionCardProps {
  session: Session
  active: boolean
  expanded: boolean
  onToggleExpand: (sessionId: string) => void
  onSelect: (sessionId: string) => void
}

export const SessionCard = memo(function SessionCard({
  session,
  active,
  expanded,
  onToggleExpand,
  onSelect,
}: SessionCardProps) {
  const { spreadsheetSource } = useSessionState()
  const { openSpreadsheet, removeSessionTable, removeSessionDocument, downloadSessionDocument } =
    useSessionActions()
  const userTables = useMemo(
    () => (session?.tables ?? []).filter((t) => !t.generated),
    [session?.tables],
  )
  const documents = useMemo(() => session?.documents ?? [], [session?.documents])
  const fileGroups = useMemo(
    () => groupTablesBySourceFile(userTables, session.fileName),
    [userTables, session.fileName],
  )
  const fileCount = fileGroups.length + documents.length
  const hasMultipleFiles = fileCount >= 2
  const canDragToChat = userTables.length > 0
  const showChildren = expanded && hasMultipleFiles
  const singleGroup = fileGroups.length === 1 && documents.length === 0 ? fileGroups[0] : null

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
        {hasMultipleFiles ? (
          <button
            type="button"
            className="session-tree-chevron"
            onClick={(e) => {
              e.stopPropagation()
              onToggleExpand(session.id)
            }}
            aria-label={expanded ? `Collapse files in ${session.fileName}` : `Expand files in ${session.fileName}`}
            aria-expanded={expanded}
            title={expanded ? 'Collapse files' : `Show ${fileCount} files`}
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
          {hasMultipleFiles ? (
            <span className="session-file-count" title={`${fileCount} attached files`}>
              {fileCount}
            </span>
          ) : singleGroup && singleGroup.sheetCount > 1 ? (
            <span className="session-file-count" title={`${singleGroup.sheetCount} sheets`}>
              {singleGroup.sheetCount}s
            </span>
          ) : null}
        </button>

        <div className="session-actions">
          {userTables.length > 0 ? (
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
          {fileGroups.map((group) => {
            const firstTable = group.tables[0]
            const isOpenInModal =
              spreadsheetSource?.kind === 'session' &&
              spreadsheetSource.schemaName === session.schemaName &&
              group.tables.some((t) => t.name === spreadsheetSource.initialTableName)
            const metaText =
              group.sheetCount > 1
                ? `${group.sheetCount} sheets`
                : formatCount(group.totalRows)
            return (
              <div
                key={group.key}
                className={`session-subfile-row ${isOpenInModal ? 'is-active' : ''}`}
              >
                <button
                  type="button"
                  className="session-subfile-item"
                  onClick={(e) => {
                    e.stopPropagation()
                    if (!active) onSelect(session.id)
                    openTableInExcel(firstTable?.name)
                  }}
                  title={`Open ${group.fileName} (${
                    group.sheetCount > 1 ? `${group.sheetCount} sheets, ` : ''
                  }${formatCount(group.totalRows)} rows) in Excel`}
                >
                  <TableIcon size={12} className="session-subfile-icon" />
                  <span className="session-subfile-name">{group.fileName}</span>
                  <span className="session-subfile-rows">{metaText}</span>
                </button>
                <button
                  type="button"
                  className="session-subfile-del-btn"
                  onClick={(e) => {
                    e.stopPropagation()
                    void (async () => {
                      for (const t of group.tables) {
                        await removeSessionTable(session.id, t.name)
                      }
                    })()
                  }}
                  title={`Remove ${group.fileName}`}
                  aria-label={`Remove ${group.fileName}`}
                >
                  <TrashIcon size={11} />
                </button>
              </div>
            )
          })}
          {documents.map((doc) => (
            <div key={`doc-${doc.key}`} className="session-subfile-row">
              <button
                type="button"
                className="session-subfile-item"
                onClick={(e) => {
                  e.stopPropagation()
                  if (!active) onSelect(session.id)
                  void downloadSessionDocument(session.id, doc.fileName)
                }}
                title={`${doc.fileName} (${doc.fileType.toUpperCase()} · ${doc.pageCount}p · ${doc.chunkCount} embedded chunks) — Click to download`}
              >
                <FileIcon size={12} className="session-subfile-icon" />
                <span className="session-subfile-name">{doc.fileName}</span>
                <span className="session-subfile-rows">{doc.pageCount}p</span>
              </button>
              <button
                type="button"
                className="session-subfile-del-btn"
                onClick={(e) => {
                  e.stopPropagation()
                  void removeSessionDocument(session.id, doc.fileName)
                }}
                title={`Remove ${doc.fileName}`}
                aria-label={`Remove ${doc.fileName}`}
              >
                <TrashIcon size={11} />
              </button>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  )
})
