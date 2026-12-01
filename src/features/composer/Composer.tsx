import { useMemo } from 'react'
import {
  findDimensions,
  findEntityColumn,
  findMeasures,
  humanizeColumn,
} from '../../core/agent/suggestions'
import { openPricingModal, useUsageStatus } from '../../core/supabase/usage'
import { formatCount } from '../../core/utils/format'
import { validateUserPrompt } from '../../core/utils/promptGuard'
import {
  ActivityIcon,
  DatabaseIcon,
  FileIcon,
  LockIcon,
  SearchIcon,
  SparklesIcon,
  TableIcon,
} from '../common/Icons'
import { useSessionActions, useSessionState } from '../SessionProvider'
import { Input } from '../chat'
import { useComposerDraft } from './useComposerDraft'

/**
 * Studio Composer.
 *
 * Features dynamic data-aware quick chips derived from the active dataset's
 * columns and loaded workspace files, plus a sleek elevated prompt input.
 */

export function Composer({ centered = false }: { centered?: boolean } = {}) {
  const { activeSession, sessions, digest, isStreaming, upload } = useSessionState()
  const { sendMessage, stopStreaming, openSpreadsheet } = useSessionActions()
  const { usage } = useUsageStatus()
  const [value, setValue] = useComposerDraft()

  const isGuest = Boolean(usage?.isGuest)
  const isSuspended = Boolean(usage?.isSuspended)
  const trialExpired = !isSuspended && Boolean(usage?.trialExpired)
  const quotaExhausted = Boolean(
    usage &&
      !usage.isAdmin &&
      !isSuspended &&
      usage.monthlyLimit !== null &&
      usage.remainingTokens !== null &&
      usage.remainingTokens <= 0,
  )
  const blockedReason = trialExpired
    ? 'trial-expired'
    : quotaExhausted
      ? isGuest
        ? 'guest-limit'
        : 'quota-exceeded'
      : null
  const disabled = isSuspended || blockedReason !== null

  const quickChips = useMemo(() => {
    // No auto-suggestions on the initial centered welcome composer when there is no data or chat yet
    if (!activeSession || centered) return []
    const primaryTable = activeSession.primaryTable || activeSession.tables?.[0]?.name || 'dataset'
    const digestTable =
      digest?.tables?.find((t) => t.name === primaryTable) || digest?.tables?.[0]
    const totalRows =
      activeSession.tables?.reduce((sum, t) => sum + (t.rowCount || 0), 0) ?? 0
    const cols = (digestTable?.columns ?? []).filter(
      (c) => !/^column_\d+$/i.test(c.name.trim()),
    )

    const measures = findMeasures(cols)
    const dimensions = findDimensions(cols, totalRows)
    const entity = findEntityColumn(cols, totalRows)

    const m1 = measures[0] ? humanizeColumn(measures[0].name) : null
    const m2 = measures[1] ? humanizeColumn(measures[1].name) : null
    const d1 = dimensions[0] ? humanizeColumn(dimensions[0].name) : null
    const ent = entity ? humanizeColumn(entity.name) : null

    const chips: Array<{
      label: string
      prompt: string
      icon: typeof ActivityIcon
    }> = []

    if (sessions.length > 1) {
      chips.push({
        icon: DatabaseIcon,
        label: `Combine & Compare (${sessions.length} files)`,
        prompt: m1
          ? `Combine all ${sessions.length} uploaded files into one dataset and compare average ${m1} across each group with a clean bar chart.`
          : `Combine all ${sessions.length} uploaded files into one dataset and compare their key metrics with a chart.`,
      })
    }

    if (d1 && m1) {
      chips.push({
        icon: ActivityIcon,
        label: `${m1} by ${d1}`,
        prompt: `Compare average and total ${m1} across each ${d1} group with a clean chart and summary table.`,
      })
    } else if (m1) {
      chips.push({
        icon: ActivityIcon,
        label: `Analyze ${m1}`,
        prompt: `Analyze the distribution, average, and key drivers of ${m1} with a clear chart.`,
      })
    }

    if (ent && m1 && ent !== d1) {
      chips.push({
        icon: TableIcon,
        label: `Top 10 ${ent}`,
        prompt: `Rank the top 10 ${ent} records by ${m1} and plot a comparison chart.`,
      })
    } else if (m1 && m2) {
      chips.push({
        icon: TableIcon,
        label: `${m1} vs ${m2}`,
        prompt: `Compare ${m1} and ${m2} across the dataset and visualize their relationship.`,
      })
    }

    chips.push({
      icon: SearchIcon,
      label: 'Outliers & Quality',
      prompt: m1
        ? `Check ${m1} and all columns for outliers, missing values, or unusual rows and summarize the findings.`
        : 'Check this dataset for missing values, duplicate rows, and unusual values.',
    })

    chips.push({
      icon: FileIcon,
      label: 'Write Full Report',
      prompt:
        'Analyze this dataset thoroughly and write a comprehensive, full-fledged analytical report with an executive summary, key performance breakdowns vs. benchmarks, top and bottom performers, a comparison chart, and actionable recommendations.',
    })

    return chips.slice(0, 4)
  }, [activeSession, centered, digest, sessions.length])

  const handleSubmit = () => {
    if (isSuspended) return
    if (blockedReason) {
      openPricingModal(blockedReason)
      return
    }
    const check = validateUserPrompt(value)
    if (!check.ok) return
    setValue('')
    void sendMessage(check.sanitized)
  }

  const isUploadingFile = upload.phase === 'reading' || upload.phase === 'ingesting'
  const attachedRows = useMemo(
    () =>
      (activeSession?.tables ?? []).reduce((sum, table) => sum + (table?.rowCount ?? 0), 0),
    [activeSession?.tables],
  )
  const hasAttachedFile = Boolean(activeSession && (activeSession.tables?.length ?? 0) > 0)

  return (
    <div className={`composer ${centered ? 'is-centered' : ''}`}>
      <div className="composer-inner">
        {centered ? (
          <div className="composer-gemini-welcome">
            <h1 className="composer-gemini-title">Turn your data into your next growth move.</h1>
            <p className="composer-gemini-sub">
              Drop any CSV or Excel workbook, ask about live market trends, or paste a competitor website URL to analyze.
            </p>
          </div>
        ) : null}

        {isSuspended ? (
          <div className="composer-trial-bar" role="status">
            <span className="composer-trial-bar-left">
              <LockIcon size={13} />
              <span>
                {usage?.suspendedReason
                  ? `Account suspended: ${usage.suspendedReason}`
                  : 'Account suspended by administrator'}
              </span>
            </span>
          </div>
        ) : blockedReason ? (
          <div className="composer-trial-bar" role="status">
            <span className="composer-trial-bar-left">
              <LockIcon size={13} />
              <span>
                {blockedReason === 'quota-exceeded' || blockedReason === 'guest-limit'
                  ? 'Trial tokens finished'
                  : '7-day free trial ended'}
              </span>
            </span>
            <button
              type="button"
              className="btn btn-primary btn-small"
              onClick={() => openPricingModal(blockedReason)}
            >
              Upgrade to Lumina Tabula Pro
            </button>
          </div>
        ) : null}

        {quickChips.length > 0 ? (
          <div className="composer-chips">
            {quickChips.map((chip) => {
              const Icon = chip.icon || SparklesIcon
              return (
                <button
                  key={chip.label}
                  type="button"
                  className="chip chip-action"
                  disabled={disabled || isStreaming}
                  onClick={() => void sendMessage(chip.prompt)}
                  title={chip.prompt}
                >
                  <Icon size={11} />
                  <span className="chip-text">{chip.label}</span>
                </button>
              )
            })}
          </div>
        ) : null}

        {isUploadingFile ? (
          <div className="composer-upload-pill" role="status" aria-live="polite">
            <span className="spinner spinner-small" aria-hidden />
            <span className="composer-upload-pill-name">
              {upload.fileName || 'Attaching file…'}
            </span>
            <span className="composer-upload-pill-msg">{upload.message}</span>
          </div>
        ) : hasAttachedFile && activeSession && !centered ? (
          <div className="composer-attached-row">
            {activeSession.tables.slice(0, 4).map((table) => (
              <button
                key={table.name}
                type="button"
                className="composer-attached-file"
                onClick={() =>
                  openSpreadsheet({
                    kind: 'session',
                    title: activeSession.fileName,
                    schemaName: activeSession.schemaName,
                    tables: activeSession.tables,
                    initialTableName: table.name,
                  })
                }
                title={`Open ${table.name} in Excel view`}
              >
                <TableIcon size={12} />
                <span className="composer-attached-name">
                  {activeSession.tables.length === 1 ? activeSession.fileName : table.name}
                </span>
                <span className="composer-attached-meta">
                  {formatCount(table.rowCount)} rows
                </span>
              </button>
            ))}
            {activeSession.tables.length > 4 ? (
              <span className="composer-attached-meta">
                +{activeSession.tables.length - 4} more ({formatCount(attachedRows)} total rows)
              </span>
            ) : null}
          </div>
        ) : null}

        <Input
          value={value}
          onChange={setValue}
          onSubmit={handleSubmit}
          onStop={stopStreaming}
          disabled={disabled}
          streaming={isStreaming}
          placeholder={
            blockedReason === 'quota-exceeded' || blockedReason === 'guest-limit'
              ? 'Trial tokens finished — upgrade to Lumina Tabula Pro to continue…'
              : blockedReason === 'trial-expired'
                ? 'Trial ended — upgrade to Lumina Tabula Pro to ask questions…'
                : !hasAttachedFile
                  ? 'Ask a question, paste a website URL to scrape, or drop a CSV / Excel file…'
                  : 'Ask about your data, compare with live market trends, or drop another file…'
          }
        />
      </div>
    </div>
  )
}
