import { useEffect, useState, type FormEvent } from 'react'
import logoUrl from '../../assets/logo.png'
import { Link, useParams } from '../../core/router'
import { ROUTES } from '../../core/router/paths'
import {
  hashReportPasscode,
  loadSharedReportAsync,
  type SharedReportPayload,
} from '../../core/share/sharedReports'
import { ArrowRightIcon, LockIcon, PrintIcon, ShareIcon } from '../common/Icons'
import { Renderer } from '../chat/components/Renderer'

/**
 * Clean, read-only public or passcode-protected shareable report page (`/share/:id`).
 *
 * Includes a subtle "Analyzed with Lumina Tabula" growth footer so every shared
 * client or executive report brings organic users into the workspace.
 */

export function SharedReportPage() {
  const { id = '' } = useParams()
  const [report, setReport] = useState<SharedReportPayload | null>(null)
  const [loading, setLoading] = useState(true)
  const [unlocked, setUnlocked] = useState(false)
  const [passcode, setPasscode] = useState('')
  const [passError, setPassError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    void loadSharedReportAsync(id, window.location.hash).then((loaded) => {
      if (cancelled) return
      setReport(loaded)
      setUnlocked(Boolean(loaded && !loaded.passwordHash))
      setLoading(false)
      if (loaded?.title) {
        const fullTitle = `${loaded.title} — Lumina Tabula`
        document.title = fullTitle
        const plainExcerpt = loaded.content
          .replace(/```[\s\S]*?```/g, ' ')
          .replace(/[#*_>`|[\]()]/g, ' ')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 155)
        const desc =
          plainExcerpt ||
          `Interactive data analysis report (${loaded.datasetName ?? 'Lumina Tabula'}).`
        const publicOrigin = (
          (import.meta.env?.VITE_PUBLIC_APP_URL as string | undefined)?.trim() ||
          'https://www.luminatabula.com'
        ).replace(/\/+$/, '')
        const canonicalUrl = `${publicOrigin}/share/${id}`

        const setMeta = (selector: string, contentValue: string) => {
          const el = document.querySelector<HTMLMetaElement>(selector)
          if (el) el.setAttribute('content', contentValue)
        }
        setMeta('meta[name="description"]', desc)
        setMeta('meta[property="og:title"]', fullTitle)
        setMeta('meta[property="og:description"]', desc)
        setMeta('meta[property="og:url"]', canonicalUrl)
        setMeta('meta[name="twitter:title"]', fullTitle)
        setMeta('meta[name="twitter:description"]', desc)
        const canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]')
        if (canonical) canonical.setAttribute('href', canonicalUrl)
      }
    })
    return () => {
      cancelled = true
    }
  }, [id])

  const handleUnlock = async (e: FormEvent) => {
    e.preventDefault()
    if (!report?.passwordHash) return
    const hashed = await hashReportPasscode(passcode)
    if (hashed === report.passwordHash) {
      setUnlocked(true)
      setPassError(null)
    } else {
      setPassError('Incorrect passcode. Please try again.')
    }
  }

  if (loading) {
    return (
      <div className="shared-report-shell">
        <div className="shared-report-empty">
          <img src={logoUrl} alt="Lumina Tabula" className="shared-report-logo" />
          <p>Loading report…</p>
        </div>
      </div>
    )
  }

  if (!report) {
    return (
      <div className="shared-report-shell">
        <div className="shared-report-empty">
          <img src={logoUrl} alt="Lumina Tabula" className="shared-report-logo" />
          <h1>Report not found</h1>
          <p>This shared link may be incomplete or expired. Ask the sender for a fresh link.</p>
          <Link to={ROUTES.workspace} className="btn btn-primary btn-small">
            <span>Open Lumina Tabula</span>
            <ArrowRightIcon size={13} />
          </Link>
        </div>
      </div>
    )
  }

  if (!unlocked) {
    return (
      <div className="shared-report-shell">
        <form className="shared-report-lock-card" onSubmit={(e) => void handleUnlock(e)}>
          <div className="shared-report-lock-icon">
            <LockIcon size={20} />
          </div>
          <h1>Protected Report</h1>
          <p className="shared-report-lock-sub">{report.title}</p>
          <input
            type="password"
            className="share-field-input"
            value={passcode}
            onChange={(e) => {
              setPasscode(e.target.value)
              setPassError(null)
            }}
            placeholder="Enter report passcode"
            autoFocus
          />
          {passError ? <p className="shared-report-lock-error">{passError}</p> : null}
          <button type="submit" className="btn btn-primary btn-small">
            Unlock Report
          </button>
        </form>
      </div>
    )
  }

  const formattedDate = new Date(report.createdAt).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  })

  const handleNativeShare = async () => {
    const url = window.location.href
    const shareTitle = report?.title || 'Lumina Tabula Report'
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: shareTitle,
          text: `${shareTitle} — Analyzed with Lumina Tabula`,
          url,
        })
        return
      } catch {
        // User dismissed or share unavailable
      }
    }
    try {
      await navigator.clipboard.writeText(url)
    } catch {
      // ignore
    }
  }

  return (
    <div className="shared-report-shell">
      <header className="shared-report-header">
        <div className="shared-report-header-inner">
          <Link to={ROUTES.landing} className="shared-report-brand">
            <img src={logoUrl} alt="Lumina Tabula" className="shared-report-logo" />
            <span>Lumina Tabula</span>
          </Link>

          <div className="shared-report-header-actions">
            <button
              type="button"
              className="btn btn-ghost btn-small"
              onClick={() => void handleNativeShare()}
            >
              <ShareIcon size={13} />
              <span>Share</span>
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-small"
              onClick={() => window.print()}
            >
              <PrintIcon size={13} />
              <span>Print / PDF</span>
            </button>
            <Link to={ROUTES.workspace} className="btn btn-primary btn-small">
              <span>Analyze your data</span>
              <ArrowRightIcon size={13} />
            </Link>
          </div>
        </div>
      </header>

      <main className="shared-report-main">
        <div className="shared-report-meta-block">
          <h1 className="shared-report-title">{report.title}</h1>
          <div className="shared-report-meta">
            {report.datasetName ? <span>Source: {report.datasetName}</span> : null}
            {report.datasetName ? <span>·</span> : null}
            <span>{formattedDate}</span>
          </div>
        </div>

        <article className="shared-report-body">
          <Renderer content={report.content} images={report.images} />
        </article>
      </main>

      <footer className="shared-report-footer">
        <div className="shared-report-footer-inner">
          <span>Analyzed with <strong>Lumina Tabula</strong> — Turn your spreadsheets into growth moves.</span>
          <Link to={ROUTES.workspace} className="shared-report-footer-cta">
            Try free with your own data →
          </Link>
        </div>
      </footer>
    </div>
  )
}
