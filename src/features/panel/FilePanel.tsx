import { useMemo, useRef } from 'react'
import { BUSINESS_PLAYBOOKS, type BusinessPlaybook } from '../../core/agent/playbooks'
import { ACCEPTED_EXTENSIONS } from '../../core/constants'
import { formatCount } from '../../core/utils/format'
import { EmptyPlaceholder } from '../common/EmptyPlaceholder'
import {
  ActivityIcon,
  BarChartIcon,
  CheckIcon,
  DownloadIcon,
  ExternalIcon,
  FileIcon,
  GlobeIcon,
  SheetIcon,
  SparklesIcon,
  TableIcon,
  TrashIcon,
  UploadIcon,
  ZapIcon,
} from '../common/Icons'
import { useSessionActions, useSessionState } from '../SessionProvider'

/**
 * Tables & schema inspector.
 *
 * Shows the tables and columns the agent is working from in plain, non-technical
 * language, along with a Data Health card and 1-click data cleaning action.
 */

export function friendlyColumnType(rawType: string): string {
  const upper = (rawType || '').toUpperCase()
  if (
    upper.includes('INT') ||
    upper.includes('DOUBLE') ||
    upper.includes('FLOAT') ||
    upper.includes('DEC') ||
    upper.includes('NUM') ||
    upper.includes('REAL')
  ) {
    return 'Number'
  }
  if (upper.includes('DATE') || upper.includes('TIME') || upper.includes('INTERVAL')) {
    return 'Date'
  }
  if (upper.includes('BOOL')) {
    return 'Yes/No'
  }
  return 'Text'
}

export function FilePanel() {
  const { activeSession, digest, isStreaming } = useSessionState()
  const {
    openSpreadsheet,
    openDocumentPreview,
    sendMessage,
    uploadFiles,
    removeSessionDocument,
    downloadSessionDocument,
  } = useSessionActions()
  const fileInputRef = useRef<HTMLInputElement>(null)

  const userTables = useMemo(
    () => (activeSession?.tables ?? []).filter((t) => !t.generated),
    [activeSession?.tables],
  )
  const documents = useMemo(
    () => activeSession?.documents ?? [],
    [activeSession?.documents],
  )
  const userTableNames = useMemo(
    () => new Set(userTables.map((t) => t.name)),
    [userTables],
  )
  const visibleDigestTables = useMemo(
    () => (digest?.tables ?? []).filter((t) => userTableNames.has(t.name)),
    [digest?.tables, userTableNames],
  )

  const openSessionWorkbook = (initialTableName?: string) => {
    if (!activeSession || userTables.length === 0) return
    openSpreadsheet({
      kind: 'session',
      title: activeSession.fileName,
      schemaName: activeSession.schemaName,
      tables: userTables,
      initialTableName: initialTableName ?? userTables[0]?.name,
    })
  }

  const totalRows = useMemo(
    () => userTables.reduce((total, table) => total + (table?.rowCount ?? 0), 0),
    [userTables],
  )

  const healthMetrics = useMemo(() => {
    const allCols = visibleDigestTables.flatMap((t) => t.columns ?? [])
    if (allCols.length === 0) {
      return { completenessPct: 100, missingColsCount: 0, totalCols: 0 }
    }
    const totalNullPct = allCols.reduce((sum, c) => sum + Math.max(0, Math.min(100, c.nullPct ?? 0)), 0)
    const avgNullPct = totalNullPct / allCols.length
    const completenessPct = Math.max(0, Math.min(100, Math.round((100 - avgNullPct) * 10) / 10))
    const missingColsCount = allCols.filter((c) => (c.nullPct ?? 0) > 0).length
    return { completenessPct, missingColsCount, totalCols: allCols.length }
  }, [visibleDigestTables])

  const handleCleanData = () => {
    if (isStreaming) return
    void sendMessage(
      'Clean and standardize this dataset: fix missing values, remove any duplicate rows, standardize text and number formatting, and show a summary of what was cleaned along with the updated table.',
    )
  }

  const handleGenerateFullReport = () => {
    if (isStreaming) return
    void sendMessage(
      'Analyze this dataset thoroughly and write a comprehensive, full-fledged analytical report with an executive summary, key performance breakdowns vs. benchmarks, top and bottom performers, a comparison chart, and actionable recommendations.',
    )
  }

  const handleRunPlaybook = (playbook: BusinessPlaybook) => {
    if (isStreaming) return
    void sendMessage(
      playbook.buildPrompt({
        fileName: activeSession?.fileName,
        tableCount: userTables.length,
      }),
    )
  }

  const renderPlaybookIcon = (icon: BusinessPlaybook['icon']) => {
    if (icon === 'sales') return <BarChartIcon size={13} />
    if (icon === 'competitor') return <GlobeIcon size={13} />
    if (icon === 'cashflow') return <ActivityIcon size={13} />
    return <ZapIcon size={13} />
  }

  const handleAnalyzeColumn = (columnName: string) => {
    if (isStreaming) return
    void sendMessage(
      `Analyze the "${columnName}" field in detail: show its distribution, key statistics, top/bottom records, and how it relates to the other metrics in this dataset.`,
    )
  }

  if (!activeSession || (userTables.length === 0 && documents.length === 0)) {
    return (
      <>
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept={ACCEPTED_EXTENSIONS.join(',')}
          className="visually-hidden"
          onChange={(e) => {
            const files = e.target.files ? Array.from(e.target.files) : []
            e.target.value = ''
            if (files.length > 0) void uploadFiles(files)
          }}
        />
        <EmptyPlaceholder
          icon={<TableIcon size={17} />}
          title="No files attached"
          description="Drop a CSV, Excel, PDF, or Word document to inspect and analyze."
          action={
            <button
              type="button"
              className="btn btn-small"
              onClick={() => fileInputRef.current?.click()}
            >
              <UploadIcon size={13} />
              <span>Attach File</span>
            </button>
          }
        />
      </>
    )
  }

  const totalFilesCount = userTables.length + documents.length
  const fileBadge =
    totalFilesCount > 1
      ? `${totalFilesCount} FILES`
      : activeSession.fileType === 'xlsx'
        ? 'EXCEL'
        : activeSession.fileType === 'pdf'
          ? 'PDF'
          : activeSession.fileType === 'docx' || activeSession.fileType === 'doc'
            ? 'WORD'
            : 'CSV'

  return (
    <div className="file-panel">
      {userTables.length > 0 ? (
        <button
          type="button"
          className="file-card"
          onClick={() => openSessionWorkbook()}
          title="Open full Excel-style spreadsheet view (sort, filter, head/tail, stats)"
        >
          <span className="file-card-icon" aria-hidden>
            <SheetIcon size={17} />
          </span>
          <span className="file-card-body">
            <span className="file-card-name">{activeSession.fileName}</span>
            <span className="file-card-meta">
              <span>{fileBadge}</span>
              <span>·</span>
              <span>{formatCount(totalRows)} rows</span>
            </span>
            <span className="file-card-hint">
              <ExternalIcon size={12} />
              <span>Open Excel view</span>
            </span>
          </span>
        </button>
      ) : null}

      {documents.length > 0 ? (
        <div className="file-tables" aria-label="Attached PDF and Word documents">
          {documents.map((doc) => (
            <section key={doc.key} className="file-table">
              <header className="file-table-head">
                <FileIcon size={14} />
                <span className="file-table-name" title={doc.fileName}>
                  {doc.fileName}
                </span>
                <span className="file-table-rows">
                  {doc.fileType.toUpperCase()} · {doc.pageCount}p
                </span>
                <button
                  type="button"
                  className="tool-btn"
                  onClick={() =>
                    openDocumentPreview({
                      sessionId: activeSession.id,
                      fileName: doc.fileName,
                      initialPage: 1,
                    })
                  }
                  title={`Preview ${doc.fileName}`}
                >
                  <ExternalIcon size={11} />
                  <span>Open</span>
                </button>
                <button
                  type="button"
                  className="tool-btn"
                  onClick={() => void downloadSessionDocument(activeSession.id, doc.fileName)}
                  title={`Download ${doc.fileName}`}
                >
                  <DownloadIcon size={11} />
                </button>
                <button
                  type="button"
                  className="tool-btn"
                  onClick={() => void removeSessionDocument(activeSession.id, doc.fileName)}
                  title={`Remove ${doc.fileName}`}
                  aria-label={`Remove ${doc.fileName}`}
                >
                  <TrashIcon size={11} />
                </button>
              </header>
              <div className="file-panel-note" style={{ marginTop: 6 }}>
                {formatCount(doc.wordCount)} words · {doc.pageCount} page{doc.pageCount === 1 ? '' : 's'}
                {doc.tableCount ? ` · ${doc.tableCount} tables` : ''}
              </div>
              <div className="file-health-actions" style={{ marginTop: 8 }}>
                <button
                  type="button"
                  className="file-health-clean-btn is-primary-report"
                  disabled={isStreaming}
                  onClick={() =>
                    void sendMessage(
                      `Read and summarize "${doc.fileName}" thoroughly: provide an executive summary, key findings, important figures/tables, and cite exact page numbers.`,
                    )
                  }
                >
                  <SparklesIcon size={12} />
                  <span>Summarize Document</span>
                </button>
              </div>
            </section>
          ))}
        </div>
      ) : null}

      {userTables.length > 0 ? (
        <>
          <div className="file-facts">
            <div className="file-fact">
              <span className="file-fact-label">Files / Sheets</span>
              <span className="file-fact-value">{totalFilesCount}</span>
            </div>
            <div className="file-fact">
              <span className="file-fact-label">Total Rows</span>
              <span className="file-fact-value">{formatCount(totalRows)}</span>
            </div>
          </div>

      {digest && healthMetrics.totalCols > 0 ? (
        <div className="file-health-card">
          <div className="file-health-head">
            <span className="file-health-title">Data Health</span>
            <span
              className={`file-health-badge ${
                healthMetrics.missingColsCount === 0 ? 'is-good' : 'is-warn'
              }`}
            >
              {healthMetrics.completenessPct}% Complete
            </span>
          </div>
          <div className="file-health-bar" aria-hidden>
            <div
              className="file-health-bar-fill"
              style={{ width: `${Math.max(4, healthMetrics.completenessPct)}%` }}
            />
          </div>
          <span className="file-health-desc">
            {healthMetrics.missingColsCount === 0
              ? `All ${healthMetrics.totalCols} fields are 100% populated.`
              : `${healthMetrics.missingColsCount} of ${healthMetrics.totalCols} fields have missing cells.`}
          </span>
          <div className="file-health-actions">
            <button
              type="button"
              className="file-health-clean-btn is-primary-report"
              onClick={handleGenerateFullReport}
              disabled={isStreaming}
              title="Have the agent analyze the dataset and write a complete report"
            >
              <SparklesIcon size={12} />
              <span>Write Full Data Report</span>
            </button>
            <button
              type="button"
              className="file-health-clean-btn"
              onClick={handleCleanData}
              disabled={isStreaming}
              title="Automatically clean missing values, duplicates, and formatting"
            >
              {healthMetrics.missingColsCount === 0 ? (
                <CheckIcon size={12} />
              ) : (
                <SparklesIcon size={12} />
              )}
              <span>Clean & Fix Missing Values</span>
            </button>
          </div>
        </div>
      ) : null}

      <div className="file-playbooks">
        <div className="file-playbooks-head">
          <span className="file-playbooks-title">1-Click Business Playbooks</span>
        </div>
        <div className="file-playbooks-grid">
          {BUSINESS_PLAYBOOKS.map((playbook) => (
            <button
              key={playbook.id}
              type="button"
              className="file-playbook-card"
              disabled={isStreaming}
              onClick={() => handleRunPlaybook(playbook)}
              title={playbook.subtitle}
            >
              <span className="file-playbook-icon">{renderPlaybookIcon(playbook.icon)}</span>
              <span className="file-playbook-copy">
                <span className="file-playbook-name">{playbook.title}</span>
                <span className="file-playbook-sub">{playbook.subtitle}</span>
              </span>
            </button>
          ))}
        </div>
      </div>

      <div className="file-tables">
        {visibleDigestTables.map((table) => (
          <section key={table.name} className="file-table">
            <header className="file-table-head">
              <TableIcon size={14} />
              <span className="file-table-name">{table.name}</span>
              <span className="file-table-rows">{formatCount(table.rowCount)}</span>
              <button
                type="button"
                className="tool-btn"
                onClick={() => openSessionWorkbook(table.name)}
                title={`Open ${table.name} in Excel view`}
              >
                <ExternalIcon size={11} />
                <span>Open</span>
              </button>
            </header>

            <ul className="file-columns">
              {(table.columns ?? []).map((column) => {
                const filledPct = Math.max(0, Math.min(100, Math.round(100 - (column.nullPct ?? 0))))
                return (
                  <li key={column.name} className="file-column">
                    <button
                      type="button"
                      className="file-column-btn"
                      disabled={isStreaming}
                      onClick={() => handleAnalyzeColumn(column.name)}
                      title={`Click to analyze "${column.name}"`}
                    >
                      <span className="file-column-name">{column.name}</span>
                      <span className="file-column-type">
                        {friendlyColumnType(column.type)}
                        {column.nullPct !== undefined && column.nullPct !== null && column.nullPct > 0
                          ? ` · ${filledPct}%`
                          : ''}
                      </span>
                    </button>
                  </li>
                )
              })}
              {(table.columns?.length ?? 0) === 0 ? (
                <li className="file-column is-empty">No columns readable</li>
              ) : null}
            </ul>
          </section>
        ))}

        {!digest ? (
          <div className="file-panel-note">Reading columns…</div>
        ) : visibleDigestTables.length < userTables.length ? (
          <div className="file-panel-note">
            Showing the {formatCount(visibleDigestTables.length)} largest of{' '}
            {formatCount(userTables.length)} sheets. Ask about a specific sheet or field
            for more detail.
          </div>
        ) : null}
      </div>
        </>
      ) : null}
    </div>
  )
}
