import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { createShareableReport, deriveReportTitle } from '../../core/share/sharedReports'
import { CheckIcon, CloseIcon, CopyIcon, ExternalIcon, LockIcon, ShareIcon } from '../common/Icons'

export interface ShareReportModalProps {
  open: boolean
  content: string
  images?: string[]
  datasetName?: string | null
  onClose: () => void
}

export function ShareReportModal({
  open,
  content,
  images,
  datasetName = null,
  onClose,
}: ShareReportModalProps) {
  const [title, setTitle] = useState(() => deriveReportTitle(content, datasetName))
  const [passcode, setPasscode] = useState('')
  const [shareUrl, setShareUrl] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [creating, setCreating] = useState(false)

  useEffect(() => {
    if (!open || shareUrl) return
    let cancelled = false
    setCreating(true)
    void createShareableReport({
      title,
      datasetName,
      content,
      images,
      passcode: passcode.trim() || undefined,
    })
      .then((result) => {
        if (!cancelled) setShareUrl(result.url)
      })
      .finally(() => {
        if (!cancelled) setCreating(false)
      })
    return () => {
      cancelled = true
    }
  }, [open])

  if (!open) return null

  const canNativeShare =
    typeof navigator !== 'undefined' && typeof navigator.share === 'function'

  const ensureShareUrl = async (): Promise<string> => {
    if (shareUrl) return shareUrl
    setCreating(true)
    try {
      const result = await createShareableReport({
        title,
        datasetName,
        content,
        images,
        passcode: passcode.trim() || undefined,
      })
      setShareUrl(result.url)
      return result.url
    } finally {
      setCreating(false)
    }
  }

  const handleGenerate = async () => {
    const url = await ensureShareUrl()
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      // Clipboard permission optional
    }
  }

  const handleNativeShare = async () => {
    const url = await ensureShareUrl()
    if (!canNativeShare) return
    try {
      await navigator.share({
        title,
        text: `${title} — Analyzed with Lumina Tabula`,
        url,
      })
    } catch {
      // User canceled native share sheet
    }
  }

  const handleCopy = async () => {
    const url = await ensureShareUrl()
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1800)
    } catch {
      // ignore
    }
  }

  const encodedUrl = shareUrl ? encodeURIComponent(shareUrl) : ''
  const encodedText = encodeURIComponent(`${title} — Analyzed with Lumina Tabula`)
  const whatsappHref = shareUrl
    ? `https://wa.me/?text=${encodeURIComponent(`${title} — ${shareUrl}`)}`
    : undefined
  const xHref = shareUrl
    ? `https://twitter.com/intent/tweet?text=${encodedText}&url=${encodedUrl}`
    : undefined
  const linkedinHref = shareUrl
    ? `https://www.linkedin.com/sharing/share-offsite/?url=${encodedUrl}`
    : undefined
  const emailHref = shareUrl
    ? `mailto:?subject=${encodeURIComponent(title)}&body=${encodeURIComponent(`${title}\n\n${shareUrl}`)}`
    : undefined

  return createPortal(
    <div className="share-modal-backdrop" onMouseDown={onClose} role="presentation">
      <div
        className="share-modal-card"
        role="dialog"
        aria-modal="true"
        aria-label="Share report link"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="share-modal-head">
          <div className="share-modal-title-row">
            <ShareIcon size={15} />
            <h3>Shareable Report Link</h3>
          </div>
          <button
            type="button"
            className="icon-btn is-sm"
            onClick={onClose}
            aria-label="Close share dialog"
          >
            <CloseIcon size={15} />
          </button>
        </div>

        <div className="share-modal-body">
          <label className="share-field-label">
            <span>Report title</span>
            <input
              type="text"
              className="share-field-input"
              value={title}
              onChange={(e) => {
                setTitle(e.target.value)
                setShareUrl(null)
              }}
              placeholder="Executive Analysis Report"
              maxLength={120}
            />
          </label>

          <label className="share-field-label">
            <span className="share-field-label-inline">
              <LockIcon size={12} />
              <span>Optional passcode</span>
            </span>
            <input
              type="password"
              className="share-field-input"
              value={passcode}
              onChange={(e) => {
                setPasscode(e.target.value)
                setShareUrl(null)
              }}
              placeholder="Leave blank for public read-only link"
              maxLength={64}
            />
          </label>

          {shareUrl ? (
            <>
              <div className="share-social-row">
                {canNativeShare ? (
                  <button
                    type="button"
                    className="share-social-chip is-primary"
                    onClick={() => void handleNativeShare()}
                  >
                    <ShareIcon size={13} />
                    <span>Share via…</span>
                  </button>
                ) : null}
                <a
                  href={whatsappHref}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="share-social-chip"
                >
                  WhatsApp
                </a>
                <a
                  href={linkedinHref}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="share-social-chip"
                >
                  LinkedIn
                </a>
                <a
                  href={xHref}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="share-social-chip"
                >
                  X
                </a>
                <a href={emailHref} className="share-social-chip">
                  Email
                </a>
              </div>

              <div className="share-link-result">
                <input
                  type="text"
                  readOnly
                  value={shareUrl}
                  className="share-link-input"
                  onFocus={(e) => e.currentTarget.select()}
                  aria-label="Generated shareable link"
                />
                <button type="button" className="btn btn-small" onClick={() => void handleCopy()}>
                  {copied ? <CheckIcon size={12} /> : <CopyIcon size={12} />}
                  <span>{copied ? 'Copied' : 'Copy'}</span>
                </button>
                <a
                  href={shareUrl}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="btn btn-small"
                  title="Open shared report in a new tab"
                >
                  <ExternalIcon size={12} />
                  <span>Open</span>
                </a>
              </div>
            </>
          ) : null}
        </div>

        <div className="share-modal-foot">
          <button type="button" className="btn btn-ghost btn-small" onClick={onClose}>
            Close
          </button>
          <button
            type="button"
            className="btn btn-primary btn-small"
            disabled={creating}
            onClick={() => void handleGenerate()}
          >
            <ShareIcon size={13} />
            <span>{creating ? 'Creating…' : shareUrl ? 'Regenerate & Copy Link' : 'Create & Copy Link'}</span>
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
