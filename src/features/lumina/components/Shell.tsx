import '../styles/shell.css'
import '../styles/content.css'
import '../styles/posts.css'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useQuery, useRouter } from '../../../core/router'
import { useIsAdmin } from '../../auth/useProfile'
import { CheckIcon, FileIcon, PlusIcon, SparklesIcon } from '../../common/Icons'
import { Header } from '../../header/Header'
import {
  fetchLuminaDocsMap,
  getCachedLuminaDocsMap,
  type LuminaDocRecord,
} from '../api/docs'
import type { LuminaPost } from '../api/posts'
import { formatStarCount, LUMINA_REPO_URL, type LuminaReleaseInfo } from '../api/release'
import { docSlugToPath } from '../content'
import { DocModal } from './DocModal'
import { DonationModal } from './DonationModal'
import type { DocHeading } from './Markdown'
import { PostModal } from './PostModal'
import { Sidebar } from './Sidebar'
import { MobileInlineToc, TableOfContents } from './TableOfContents'

export interface ShellProps {
  release: LuminaReleaseInfo
  headings?: DocHeading[]
  dbDocsMap?: Record<string, LuminaDocRecord>
  activeDocForEdit?: LuminaDocRecord | null
  onPostCreated?: (post: LuminaPost) => void
  onDocSaved?: (doc: LuminaDocRecord) => void
  children: ReactNode
}

export function Shell({
  release,
  headings = [],
  dbDocsMap: externalDocsMap,
  activeDocForEdit = null,
  onPostCreated,
  onDocSaved,
  children,
}: ShellProps) {
  const { path, navigate } = useRouter()
  const query = useQuery()
  const isAdmin = useIsAdmin()
  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  const [donateOpen, setDonateOpen] = useState(false)
  const [internalDocsMap, setInternalDocsMap] = useState<Record<string, LuminaDocRecord>>(() =>
    getCachedLuminaDocsMap(),
  )
  const [fabOpen, setFabOpen] = useState(false)
  const [creatingPost, setCreatingPost] = useState(false)
  const [creatingDoc, setCreatingDoc] = useState(false)
  const [editingActiveDoc, setEditingActiveDoc] = useState(false)
  const fabRef = useRef<HTMLDivElement>(null)

  const donationSuccess = query.get('donation') === 'success'
  const effectiveDocsMap = externalDocsMap ?? internalDocsMap
  const starBadge = formatStarCount(release.stars ?? (release.loading ? null : 0))

  useEffect(() => {
    if (externalDocsMap) return
    let mounted = true
    fetchLuminaDocsMap().then((map) => {
      if (mounted) setInternalDocsMap(map)
    })
    return () => {
      mounted = false
    }
  }, [externalDocsMap])

  useEffect(() => {
    setMobileNavOpen(false)
    setFabOpen(false)
    window.scrollTo(0, 0)
  }, [path])

  useEffect(() => {
    if (!fabOpen) return
    const onPointerDown = (e: MouseEvent) => {
      if (fabRef.current && !fabRef.current.contains(e.target as Node)) {
        setFabOpen(false)
      }
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFabOpen(false)
    }
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [fabOpen])

  return (
    <div className="lumina-docs-root">
      <Header variant="page" />

      {mobileNavOpen ? (
        <div
          className="lumina-mobile-backdrop"
          onClick={() => setMobileNavOpen(false)}
          aria-hidden="true"
        />
      ) : null}

      <div className="lumina-layout">
        <Sidebar
          mobileOpen={mobileNavOpen}
          dbDocsMap={effectiveDocsMap}
          onOpenDonate={() => setDonateOpen(true)}
        />

        <main className="lumina-main">
          <div className="lumina-main-inner">
            <div className="lumina-page-top-bar">
              <a
                href={LUMINA_REPO_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="lumina-gh-icon-btn"
                aria-label={starBadge ? `Lumina on GitHub (${starBadge} stars)` : 'Lumina on GitHub'}
                title={starBadge ? `GitHub Repository · ${starBadge} stars` : 'GitHub Repository'}
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.58.11.79-.25.79-.56 0-.28-.01-1.02-.02-2-3.2.7-3.88-1.54-3.88-1.54-.52-1.33-1.28-1.68-1.28-1.68-1.05-.71.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.76 2.7 1.25 3.36.96.1-.75.4-1.25.73-1.54-2.55-.29-5.23-1.28-5.23-5.68 0-1.25.45-2.28 1.18-3.08-.12-.29-.51-1.46.11-3.04 0 0 .96-.31 3.15 1.18a10.9 10.9 0 0 1 5.74 0c2.18-1.49 3.14-1.18 3.14-1.18.63 1.58.24 2.75.12 3.04.74.8 1.18 1.83 1.18 3.08 0 4.41-2.69 5.38-5.25 5.67.41.36.78 1.06.78 2.14 0 1.55-.01 2.79-.01 3.17 0 .31.21.68.8.56A11.51 11.51 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5z" />
                </svg>
                {starBadge !== null ? (
                  <span className="lumina-gh-star-badge" aria-hidden="true">
                    {starBadge}
                  </span>
                ) : null}
              </a>
            </div>

            {donationSuccess ? (
              <div className="lumina-callout is-tip" style={{ marginTop: 0, marginBottom: 20 }}>
                <div className="lumina-callout-badge">
                  <CheckIcon size={12} /> THANK YOU FOR SUPPORTING LUMINA
                </div>
                <div className="lumina-callout-body">
                  Your contribution directly supports Lumina’s open-source Rust &amp; Tauri development!
                </div>
              </div>
            ) : null}
            <MobileInlineToc headings={headings} />
            {children}
          </div>
        </main>

        <TableOfContents headings={headings} />
      </div>

      {/* Small Bottom-Right Floating CRUD Action Button (Admin Only) */}
      {isAdmin ? (
        <div className="lumina-fab-wrap" ref={fabRef}>
          {fabOpen ? (
            <div className="lumina-fab-menu" role="menu">
              <button
                type="button"
                className="lumina-fab-menu-item"
                role="menuitem"
                onClick={() => {
                  setFabOpen(false)
                  setCreatingPost(true)
                }}
              >
                <SparklesIcon size={13} />
                <span>Write a Post</span>
              </button>

              {activeDocForEdit ? (
                <button
                  type="button"
                  className="lumina-fab-menu-item"
                  role="menuitem"
                  onClick={() => {
                    setFabOpen(false)
                    setEditingActiveDoc(true)
                  }}
                >
                  <FileIcon size={13} />
                  <span>Edit This Doc Page</span>
                </button>
              ) : null}

              <button
                type="button"
                className="lumina-fab-menu-item"
                role="menuitem"
                onClick={() => {
                  setFabOpen(false)
                  setCreatingDoc(true)
                }}
              >
                <PlusIcon size={13} />
                <span>New Documentation Page</span>
              </button>
            </div>
          ) : null}

          <button
            type="button"
            className={`lumina-fab-btn ${fabOpen ? 'is-open' : ''}`}
            onClick={() => setFabOpen((prev) => !prev)}
            aria-expanded={fabOpen}
            aria-label="Create Lumina post or documentation"
            title="Create Lumina post or documentation"
          >
            <PlusIcon size={15} />
          </button>
        </div>
      ) : null}

      <DonationModal open={donateOpen} onClose={() => setDonateOpen(false)} />

      {creatingPost ? (
        <PostModal
          mode="create"
          defaultVersion={release.version}
          onClose={() => setCreatingPost(false)}
          onSaved={(saved) => {
            onPostCreated?.(saved)
            navigate(`/lumina/posts/${saved.slug}`)
          }}
        />
      ) : null}

      {creatingDoc ? (
        <DocModal
          doc={null}
          onClose={() => setCreatingDoc(false)}
          onSaved={(saved) => {
            setInternalDocsMap((prev) => ({ ...prev, [saved.slug]: saved }))
            onDocSaved?.(saved)
            navigate(docSlugToPath(saved.slug))
          }}
        />
      ) : null}

      {editingActiveDoc && activeDocForEdit ? (
        <DocModal
          doc={activeDocForEdit}
          onClose={() => setEditingActiveDoc(false)}
          onSaved={(saved) => {
            setInternalDocsMap((prev) => ({ ...prev, [saved.slug]: saved }))
            onDocSaved?.(saved)
          }}
        />
      ) : null}
    </div>
  )
}
