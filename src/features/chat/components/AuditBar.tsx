import { memo, useState } from 'react'
import type { ExecutedCodeStep } from '../../../core/types'
import { formatCount } from '../../../core/utils/format'
import {
  CheckIcon,
  CodeIcon,
  CopyIcon,
  ExternalIcon,
  ShieldCheckIcon,
  TableIcon,
} from '../../common/Icons'
import { useSessionActions, useSessionState } from '../../SessionProvider'

/**
 * Click-to-Audit provenance bar for verified assistant answers.
 *
 * Lets business users click any executed SQL or Python step to inspect the
 * exact query, timing, and returned rows — or open the result directly in
 * the Spreadsheet / Excel modal.
 */

export interface AuditBarProps {
  steps: ExecutedCodeStep[]
}

export const AuditBar = memo(function AuditBar({ steps }: AuditBarProps) {
  const { activeSession } = useSessionState()
  const { openSpreadsheet } = useSessionActions()
  const [selectedStepId, setSelectedStepId] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  const verifiedSteps = steps.filter((s) => s.code && s.code.trim().length > 0)
  if (verifiedSteps.length === 0) return null

  const selectedStep =
    selectedStepId !== null
      ? verifiedSteps.find((s) => s.id === selectedStepId) ?? null
      : null

  const sqlCount = verifiedSteps.filter((s) => s.language === 'sql').length
  const pyCount = verifiedSteps.filter((s) => s.language === 'python').length
  const summaryParts: string[] = []
  if (sqlCount > 0) summaryParts.push(`${sqlCount} SQL`)
  if (pyCount > 0) summaryParts.push(`${pyCount} Python`)

  const handleCopyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1400)
    } catch {
      // Ignore clipboard rejection
    }
  }

  return (
    <div className="audit-bar" aria-label="Verified computation provenance">
      <div className="audit-bar-row">
        <span className="audit-verified-badge" title="Every number was computed via verified SQL/Python execution">
          <ShieldCheckIcon size={12} />
          <span>Verified · {summaryParts.join(' · ')}</span>
        </span>

        <div className="audit-step-pills">
          {verifiedSteps.map((step, index) => {
            const isOpen = selectedStep?.id === step.id
            const label = step.purpose?.trim() || `${step.language.toUpperCase()} Step ${index + 1}`
            const rowCount = step.table?.totalRows ?? step.table?.rows?.length
            return (
              <button
                key={step.id}
                type="button"
                className={`audit-step-pill ${isOpen ? 'is-active' : ''}`}
                onClick={() => setSelectedStepId(isOpen ? null : step.id)}
                aria-expanded={isOpen}
                title={`Audit ${step.language.toUpperCase()}: ${label}`}
              >
                <CodeIcon size={11} />
                <span className="audit-step-pill-label">{label}</span>
                {typeof rowCount === 'number' && rowCount > 0 ? (
                  <span className="audit-step-pill-meta">{formatCount(rowCount)} rows</span>
                ) : null}
              </button>
            )
          })}
        </div>
      </div>

      {selectedStep ? (
        <div className="audit-drawer" role="region" aria-label="Audit trail details">
          <div className="audit-drawer-head">
            <div className="audit-drawer-title">
              <span className="audit-lang-tag">{selectedStep.language.toUpperCase()}</span>
              <strong>{selectedStep.purpose || 'Executed Verification Step'}</strong>
              {typeof selectedStep.elapsedMs === 'number' ? (
                <span className="audit-drawer-meta">{Math.round(selectedStep.elapsedMs)} ms</span>
              ) : null}
            </div>
            <div className="audit-drawer-actions">
              <button
                type="button"
                className="audit-action-btn"
                onClick={() => void handleCopyCode(selectedStep.code)}
                title="Copy exact query/script"
              >
                {copied ? <CheckIcon size={11} /> : <CopyIcon size={11} />}
                <span>{copied ? 'Copied' : 'Copy'}</span>
              </button>
              {selectedStep.table && selectedStep.table.headers.length > 0 ? (
                <button
                  type="button"
                  className="audit-action-btn is-primary"
                  onClick={() =>
                    openSpreadsheet({
                      kind: 'static',
                      title: selectedStep.purpose || 'Audit Query Result',
                      sheets: [
                        {
                          name: selectedStep.purpose?.slice(0, 31) || 'Audit Result',
                          headers: selectedStep.table!.headers,
                          rows: selectedStep.table!.rows,
                        },
                      ],
                    })
                  }
                  title="Open this verified result table in Excel"
                >
                  <TableIcon size={11} />
                  <span>Open Result in Excel</span>
                </button>
              ) : null}
              {activeSession && activeSession.tables.length > 0 ? (
                <button
                  type="button"
                  className="audit-action-btn"
                  onClick={() =>
                    openSpreadsheet({
                      kind: 'session',
                      title: activeSession.fileName,
                      schemaName: activeSession.schemaName,
                      tables: activeSession.tables,
                      initialTableName: activeSession.primaryTable ?? activeSession.tables[0]?.name,
                    })
                  }
                  title="Inspect underlying source data in Excel"
                >
                  <ExternalIcon size={11} />
                  <span>Source Data</span>
                </button>
              ) : null}
            </div>
          </div>

          <pre className="audit-code-pre">
            <code>{selectedStep.code.trim()}</code>
          </pre>

          {selectedStep.table && selectedStep.table.headers.length > 0 ? (
            <div className="audit-table-wrap">
              <table className="audit-table">
                <thead>
                  <tr>
                    {selectedStep.table.headers.slice(0, 8).map((h, i) => (
                      <th key={`${h}-${i}`}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {selectedStep.table.rows.slice(0, 6).map((row, rIdx) => (
                    <tr key={rIdx}>
                      {selectedStep.table!.headers.slice(0, 8).map((_h, cIdx) => (
                        <td key={cIdx}>{row[cIdx] ?? ''}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
              {(selectedStep.table.totalRows ?? selectedStep.table.rows.length) > 6 ? (
                <div className="audit-table-foot">
                  Showing 6 of {formatCount(selectedStep.table.totalRows ?? selectedStep.table.rows.length)} verified rows
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  )
})
