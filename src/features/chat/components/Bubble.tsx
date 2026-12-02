import { memo, useRef, useState } from 'react'
import type { ChatMessage, ToolTraceEntry } from '../../../core/types'
import { openPricingModal } from '../../../core/supabase/usage'
import { formatCompact, formatTime } from '../../../core/utils/format'
import { ArrowRightIcon, ShareIcon } from '../../common/Icons'
import { GlobalActionsDropdown } from '../../common/GlobalActionsDropdown'
import { FigureLightbox } from '../../common/FigureLightbox'
import { useIsAdmin } from '../../auth/useProfile'
import { Composer, Publish } from '../../posts'
import { createShareableReport, deriveReportTitle } from '../../../core/share/sharedReports'
import { ShareReportModal } from '../../share/ShareReportModal'
import { useSessionActions } from '../../SessionProvider'
import { copyRichAnswer } from '../lib/copyAnswer'
import { Renderer } from './Renderer'
import { Suggestions } from './Suggestions'

/**
 * One message in the transcript.
 *
 * User messages are a compact bubble on the right. Assistant messages have no
 * background plate: they sit directly on the canvas at the composer's width, so
 * long answers, tables and charts all line up on one column.
 */

export interface MessageBubbleProps {
  message: ChatMessage
  streaming: boolean
  activity: string | null
  liveTraces?: ToolTraceEntry[]
  /** Disabled while another turn is running. */
  busy: boolean
  /** The dataset this answer came from, shown on the published page. */
  datasetName?: string | null
}

function formatTraceStepLabel(trace: ToolTraceEntry): string {
  const purpose =
    typeof trace.args?.purpose === 'string' && trace.args.purpose.trim().length > 0
      ? trace.args.purpose.trim()
      : null
  if (purpose) return purpose
  if (trace.toolName === 'search_web') {
    const query =
      typeof trace.args?.query === 'string' && trace.args.query.trim().length > 0
        ? trace.args.query.trim().slice(0, 48)
        : ''
    return query ? `Searching live web: ${query}…` : 'Searching live web & market trends…'
  }
  if (trace.toolName === 'scrape_website') {
    const rawUrl = typeof trace.args?.url === 'string' ? trace.args.url.trim() : ''
    let host = rawUrl
    try {
      host = new URL(/^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`).hostname.replace(/^www\./, '')
    } catch {
      host = rawUrl.slice(0, 42)
    }
    return host ? `Scraping website: ${host}…` : 'Scraping website data…'
  }
  if (trace.toolName === 'save_dataset') {
    const title =
      typeof trace.args?.title === 'string' && trace.args.title.trim().length > 0
        ? trace.args.title.trim().slice(0, 42)
        : ''
    return title ? `Preparing "${title}" spreadsheet…` : 'Preparing spreadsheet table…'
  }
  if (trace.toolName === 'inspect_schema') return 'Reading your spreadsheet columns…'
  if (trace.toolName === 'run_python') return 'Analyzing your data & building charts…'
  return 'Calculating metrics & insights…'
}

export const Bubble = memo(function Bubble({
  message,
  streaming,
  activity,
  liveTraces,
  busy,
  datasetName = null,
}: MessageBubbleProps) {
  const { editFigure, sendMessage, saveToNotes } = useSessionActions()
  const isAdmin = useIsAdmin()
  const [composing, setComposing] = useState(false)
  const [sharing, setSharing] = useState(false)
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  const content = typeof message.content === 'string' ? message.content : ''

  const isUser = message.role === 'user'
  const hasCodeSteps = Array.isArray(message.codeSteps) && message.codeSteps.length > 0
  const isThinking = streaming && !isUser && content.trim().length === 0 && !hasCodeSteps

  const handleCopy = async () => {
    await copyRichAnswer(bodyRef.current, content)
  }

  const handleSaveToNotes = () => {
    saveToNotes(content)
  }

  const handleShare = async () => {
    const title = deriveReportTitle(content, datasetName)
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        const result = await createShareableReport({
          title,
          datasetName,
          content,
          images: message.images,
        })
        await navigator.share({
          title,
          text: `${title} — Analyzed with Lumina Tabula`,
          url: result.url,
        })
        return
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return
      }
    }
    setSharing(true)
  }

  if (isUser) {
    return (
      <article className="message message-user">
        <div className="user-bubble">{content}</div>
      </article>
    )
  }

  const activeTrace = Array.isArray(liveTraces) && liveTraces.length > 0
    ? (liveTraces.find((t) => t.status === 'running') ?? liveTraces[liveTraces.length - 1])
    : null
  const thinkingLabel = activeTrace
    ? formatTraceStepLabel(activeTrace)
    : (activity ?? 'Analyzing data…')

  return (
    <article
      className={`message message-assistant ${message.error ? 'is-error' : ''}`}
      data-message-id={message.id}
    >
      {isThinking ? (
        <div className="chatgpt-thinking-row" role="status" aria-live="polite">
          <span className="chatgpt-thinking-orb" aria-hidden />
          <span className="chatgpt-thinking-shimmer">{thinkingLabel}</span>
        </div>
      ) : (
        <div ref={bodyRef}>
          <Renderer
            content={content}
            streaming={streaming}
            onEditFigure={(figureIndex, changes) =>
              editFigure(message.id, figureIndex, changes)
            }
            images={message.images}
            codeSteps={message.codeSteps}
            onOpenImage={(idx) => setLightboxIndex(idx)}
          />
          {streaming ? (
            <div className="chatgpt-thinking-row is-streaming-foot" role="status">
              <span className="chatgpt-thinking-orb" aria-hidden />
              <span className="chatgpt-thinking-shimmer">{thinkingLabel}</span>
            </div>
          ) : null}
        </div>
      )}

      <FigureLightbox
        src={
          lightboxIndex !== null && Array.isArray(message.images)
            ? (message.images[lightboxIndex] ?? null)
            : null
        }
        title={
          lightboxIndex !== null ? `Generated chart ${lightboxIndex + 1}` : 'Chart'
        }
        onClose={() => setLightboxIndex(null)}
      />

      {!streaming && message.upgradeReason ? (
        <div className="message-upgrade-cta">
          <button
            type="button"
            className="btn btn-primary btn-small"
            onClick={() => openPricingModal(message.upgradeReason!)}
          >
            <span>Upgrade to Lumina Tabula Pro</span>
            <ArrowRightIcon size={13} />
          </button>
        </div>
      ) : null}

      {!streaming && (content.trim().length > 0 || hasCodeSteps) ? (
        <div className={`message-tools ${isAdmin ? 'is-admin' : ''}`}>
          <div className="message-tools-meta">
            {isAdmin ? (
              <Publish
                message={message}
                datasetName={datasetName}
                onCustomize={() => setComposing(true)}
              />
            ) : null}
            {message.usage ? (
              <span className="message-time">
                {formatCompact(message.usage.inputTokens + message.usage.outputTokens)} tokens
              </span>
            ) : null}
            <time className="message-time">{formatTime(message.createdAt)}</time>
          </div>
          <div className="message-tools-right">
            {content.trim().length > 0 ? (
              <button
                type="button"
                className="message-share-btn"
                onClick={() => void handleShare()}
                title="Share report via WhatsApp, social apps, or link"
                aria-label="Share report"
              >
                <ShareIcon size={13} />
                <span>Share</span>
              </button>
            ) : null}
            <GlobalActionsDropdown
              variant="response"
              message={message}
              datasetName={datasetName}
              onCopyResponse={handleCopy}
              onSaveToNotes={handleSaveToNotes}
            />
          </div>
        </div>
      ) : null}

      {!streaming && !message.error ? (
        <Suggestions
          items={message.suggestions ?? []}
          pending={message.suggestionsPending}
          disabled={busy}
          onPick={(question) => void sendMessage(question)}
        />
      ) : null}

      {composing ? (
        <Composer
          message={message}
          datasetName={datasetName}
          onClose={() => setComposing(false)}
        />
      ) : null}

      {sharing ? (
        <ShareReportModal
          open={sharing}
          content={content}
          images={message.images}
          datasetName={datasetName}
          onClose={() => setSharing(false)}
        />
      ) : null}
    </article>
  )
})
