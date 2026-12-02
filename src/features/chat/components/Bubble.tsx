import { memo, useCallback, useRef, useState } from 'react'
import type { ChatMessage, ToolTraceEntry } from '../../../core/types'
import { openPricingModal } from '../../../core/supabase/usage'
import { formatCompact, formatTime } from '../../../core/utils/format'
import { ArrowRightIcon, CheckIcon, CopyIcon, ExternalIcon, GlobeIcon, ShareIcon } from '../../common/Icons'
import { DropdownMenu, type DropdownMenuItem } from '../../common/DropdownMenu'
import { GlobalActionsDropdown } from '../../common/GlobalActionsDropdown'
import { FigureLightbox } from '../../common/FigureLightbox'
import { useIsAdmin } from '../../auth/useProfile'
import { Composer, Publish } from '../../posts'
import { createShareableReport, deriveReportTitle } from '../../../core/share/sharedReports'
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
  const [linkCopied, setLinkCopied] = useState(false)
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  const cachedShareRef = useRef<{ content: string; title: string; url: string } | null>(null)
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

  const ensureShareLink = useCallback(async () => {
    const title = deriveReportTitle(content, datasetName)
    if (cachedShareRef.current && cachedShareRef.current.content === content) {
      return cachedShareRef.current
    }
    const result = await createShareableReport({
      title,
      datasetName,
      content,
      images: message.images,
    })
    const entry = { content, title, url: result.url }
    cachedShareRef.current = entry
    return entry
  }, [content, datasetName, message.images])

  const openShareTarget = useCallback(
    async (
      buildHref: (title: string, url: string) => string,
      target: string,
      features?: string,
    ) => {
      const cached =
        cachedShareRef.current && cachedShareRef.current.content === content
          ? cachedShareRef.current
          : null
      if (cached) {
        window.open(buildHref(cached.title, cached.url), target, features)
        return
      }
      const win = window.open('about:blank', target, features)
      try {
        const created = await ensureShareLink()
        const href = buildHref(created.title, created.url)
        if (win && !win.closed) {
          win.location.href = href
        } else {
          window.open(href, target, features)
        }
      } catch {
        if (win && !win.closed) win.close()
      }
    },
    [content, ensureShareLink],
  )

  const handleCopyShareLink = useCallback(async () => {
    try {
      const { url } = await ensureShareLink()
      await navigator.clipboard.writeText(url)
      setLinkCopied(true)
      window.setTimeout(() => setLinkCopied(false), 1800)
    } catch {
      // Clipboard unavailable
    }
  }, [ensureShareLink])

  const handleNativeShare = useCallback(async () => {
    if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') return
    try {
      const { title, url } = await ensureShareLink()
      await navigator.share({
        title,
        text: `${title} — Analyzed with Lumina Tabula`,
        url,
      })
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return
    }
  }, [ensureShareLink])

  const isMobileDevice =
    typeof navigator !== 'undefined' &&
    /Android|iPhone|iPad|iPod/i.test(navigator.userAgent)
  const canNativeShare =
    typeof navigator !== 'undefined' && typeof navigator.share === 'function'

  const shareMenuItems: DropdownMenuItem[] = [
    {
      key: 'whatsapp-web',
      label: 'WhatsApp Web',
      icon: <GlobeIcon size={12} />,
      hint: 'Open in browser',
      onSelect: () => {
        void openShareTarget(
          (title, url) =>
            `https://web.whatsapp.com/send?text=${encodeURIComponent(`${title} — ${url}`)}`,
          'tabula-whatsapp-web',
        )
      },
    },
    {
      key: 'whatsapp-app',
      label: 'WhatsApp App',
      icon: <ExternalIcon size={12} />,
      hint: 'Open desktop app',
      onSelect: () => {
        void openShareTarget(
          (title, url) => `https://wa.me/?text=${encodeURIComponent(`${title} — ${url}`)}`,
          '_blank',
          'noopener,noreferrer',
        )
      },
    },
    {
      key: 'linkedin',
      label: 'LinkedIn',
      icon: <ExternalIcon size={12} />,
      dividerBefore: true,
      onSelect: () => {
        void openShareTarget(
          (_title, url) =>
            `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(url)}`,
          '_blank',
          'noopener,noreferrer',
        )
      },
    },
    {
      key: 'x',
      label: 'X',
      icon: <ExternalIcon size={12} />,
      onSelect: () => {
        void openShareTarget(
          (title, url) =>
            `https://twitter.com/intent/tweet?text=${encodeURIComponent(`${title} — Analyzed with Lumina Tabula`)}&url=${encodeURIComponent(url)}`,
          '_blank',
          'noopener,noreferrer',
        )
      },
    },
    {
      key: 'email',
      label: 'Email',
      icon: <ExternalIcon size={12} />,
      onSelect: () => {
        void ensureShareLink().then(({ title, url }) => {
          window.location.href = `mailto:?subject=${encodeURIComponent(title)}&body=${encodeURIComponent(`${title}\n\n${url}`)}`
        })
      },
    },
    {
      key: 'copy-link',
      label: linkCopied ? 'Link copied' : 'Copy link',
      icon: linkCopied ? <CheckIcon size={12} /> : <CopyIcon size={12} />,
      dividerBefore: true,
      onSelect: () => {
        void handleCopyShareLink()
      },
    },
    ...(canNativeShare
      ? [
          {
            key: 'system-share',
            label: 'System share…',
            icon: <ShareIcon size={12} />,
            onSelect: () => {
              void handleNativeShare()
            },
          },
        ]
      : []),
  ]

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
              isMobileDevice && canNativeShare ? (
                <button
                  type="button"
                  className="message-share-btn"
                  onClick={() => void handleNativeShare()}
                  title="Share report"
                  aria-label="Share report"
                >
                  <ShareIcon size={13} />
                  <span>Share</span>
                </button>
              ) : (
                <DropdownMenu
                  align="right"
                  items={shareMenuItems}
                  trigger={({ open, toggle }) => (
                    <button
                      type="button"
                      className={`message-share-btn ${open ? 'is-open' : ''}`}
                      onClick={() => {
                        if (!open) void ensureShareLink()
                        toggle()
                      }}
                      title="Share via WhatsApp Web, WhatsApp App, or link"
                      aria-label="Share report"
                      aria-expanded={open}
                      aria-haspopup="menu"
                    >
                      {linkCopied ? <CheckIcon size={13} /> : <ShareIcon size={13} />}
                      <span>{linkCopied ? 'Copied' : 'Share'}</span>
                    </button>
                  )}
                />
              )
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
    </article>
  )
})
