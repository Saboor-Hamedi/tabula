import { useEffect, useMemo } from 'react'
import {
  findDimensions,
  findEntityColumn,
  findMeasures,
  humanizeColumn,
} from '../../core/agent/suggestions'
import {
  buildSampleDatasetFile,
  SAMPLE_DATASETS,
  type SampleDatasetDef,
} from '../../core/data/sampleDatasets'
import { openPricingModal, useUsageStatus } from '../../core/supabase/usage'
import { validateUserPrompt } from '../../core/utils/promptGuard'
import {
  ActivityIcon,
  DatabaseIcon,
  FileIcon,
  GlobeIcon,
  LockIcon,
  SearchIcon,
  SparklesIcon,
  TableIcon,
} from '../common/Icons'
import { useAuthUser } from '../auth/useProfile'
import { useDisplayName } from '../auth/display'
import { useSessionActions, useSessionState } from '../SessionProvider'
import { Input } from '../chat'
import { useComposerDraft } from './useComposerDraft'

/**
 * Studio Composer.
 *
 * Features dynamic data-aware quick chips derived from the active dataset's
 * columns and loaded workspace files, plus a sleek elevated prompt input.
 */

const LIVE_TREND_STARTERS = [
  {
    label: 'Live Market Trend Radar',
    prompt:
      'Use live web search (mode: "trends" and "news") to find the top 5 fastest-growing consumer & B2B product trends right now, summarize demand drivers and pricing tiers in a structured comparison table, and give 3 concrete business opportunities with cited sources.',
  },
  {
    label: 'Competitor Pricing Scan',
    prompt:
      'Use live web search (mode: "web") to benchmark current SaaS and AI analytics pricing tiers across top competitors, build a side-by-side comparison table (plan, price, key features, positioning), and recommend the strongest pricing strategy.',
  },
]

function getPersonalGreeting(isSignedIn: boolean, displayName: string): string {
  if (!isSignedIn) return 'What are we analyzing today?'
  const raw = displayName.includes('@') ? displayName.split('@')[0] : displayName
  const first = raw.trim().split(/[\s._-]+/)[0] || ''
  const firstName = first ? first.charAt(0).toUpperCase() + first.slice(1) : ''
  const hour = new Date().getHours()
  const timeWord = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'
  return firstName ? `${timeWord}, ${firstName}` : `${timeWord}`
}

export function Composer({ centered = false }: { centered?: boolean } = {}) {
  const { activeSession, sessions, digest, isStreaming, upload, replyQuote } = useSessionState()
  const { sendMessage, stopStreaming, uploadFiles, clearReplyQuote } = useSessionActions()
  const user = useAuthUser()
  const displayName = useDisplayName()
  const isSignedIn = Boolean(user && !user.is_anonymous)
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

  useEffect(() => {
    if (!replyQuote) return
    const textarea = document.querySelector<HTMLTextAreaElement>('.composer textarea')
    textarea?.focus()
  }, [replyQuote])

  const handleSubmit = () => {
    if (isSuspended) return
    if (blockedReason) {
      openPricingModal(blockedReason)
      return
    }
    const check = validateUserPrompt(value)
    if (!check.ok) return
    const activeQuote = replyQuote
    setValue('')
    if (activeQuote) {
      clearReplyQuote()
      const cleanQuote = activeQuote.text.replace(/\s+/g, ' ').trim()
      const displayExcerpt = cleanQuote.length > 220 ? `${cleanQuote.slice(0, 219)}…` : cleanQuote
      const visiblePrompt = `> "${displayExcerpt}"\n\n${check.sanitized}`
      const hiddenContext =
        activeQuote.source === 'assistant'
          ? `The user selected and is replying specifically to this exact excerpt from YOUR previous response:\n> "${cleanQuote}"\nRecognize that you said this in your earlier response and directly address, clarify, or expand on it.`
          : `The user highlighted this exact excerpt from ${activeQuote.label}:\n> "${cleanQuote}"\nAddress this exact passage directly.`
      void sendMessage(visiblePrompt, { hiddenContext })
      return
    }
    void sendMessage(check.sanitized)
  }

  const handleLoadSample = (id: SampleDatasetDef['id']) => {
    if (isSuspended) return
    if (blockedReason) {
      openPricingModal(blockedReason)
      return
    }
    const sampleFile = buildSampleDatasetFile(id)
    void uploadFiles([sampleFile])
  }

  const isUploadingFile = upload.phase === 'reading' || upload.phase === 'ingesting'
  const hasAttachedFile = Boolean(
    activeSession &&
      ((activeSession.tables ?? []).some((t) => !t.generated) ||
        (activeSession.documents?.length ?? 0) > 0),
  )

  return (
    <div className={`composer ${centered ? 'is-centered' : ''}`}>
      <div className="composer-inner">
        {centered ? (
          <div className="composer-gemini-welcome">
            <h1 className="composer-gemini-title">
              {getPersonalGreeting(isSignedIn, displayName)}
            </h1>
            <p className="composer-gemini-sub">
              Drop a CSV, Excel, PDF, or Word file, or ask about live market trends.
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
        ) : null}

        <Input
          value={value}
          onChange={setValue}
          onSubmit={handleSubmit}
          onStop={stopStreaming}
          disabled={disabled}
          streaming={isStreaming}
          replyQuote={replyQuote}
          onClearReplyQuote={clearReplyQuote}
          placeholder={
            blockedReason === 'quota-exceeded' || blockedReason === 'guest-limit'
              ? 'Trial tokens finished — upgrade to Lumina Tabula Pro to continue…'
              : blockedReason === 'trial-expired'
                ? 'Trial ended — upgrade to Lumina Tabula Pro to ask questions…'
                : !hasAttachedFile
                  ? 'Ask a question, paste a website URL to scrape, or drop a CSV, Excel, PDF, or Word file…'
                  : 'Ask about your data or documents, compare with live market trends, or drop another file…'
          }
        />

        {centered && !isUploadingFile ? (
          <div className="composer-starter-strip" aria-label="Quick start options">
            <div className="composer-starter-group">
              <span className="composer-starter-label">Try sample data</span>
              {SAMPLE_DATASETS.map((sample) => (
                <button
                  key={sample.id}
                  type="button"
                  className="composer-starter-pill"
                  disabled={disabled || isStreaming}
                  onClick={() => handleLoadSample(sample.id)}
                  title={`Load ${sample.fileName} — ${sample.description}`}
                >
                  <DatabaseIcon size={12} />
                  <span>{sample.shortLabel}</span>
                </button>
              ))}
            </div>
            <div className="composer-starter-group">
              <span className="composer-starter-label">Live trends</span>
              {LIVE_TREND_STARTERS.map((starter) => (
                <button
                  key={starter.label}
                  type="button"
                  className="composer-starter-pill is-trend"
                  disabled={disabled || isStreaming}
                  onClick={() => void sendMessage(starter.prompt)}
                  title={starter.prompt}
                >
                  <GlobeIcon size={12} />
                  <span>{starter.label}</span>
                </button>
              ))}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  )
}
