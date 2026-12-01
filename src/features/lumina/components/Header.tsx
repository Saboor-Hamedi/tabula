import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useRouter } from '../../../core/router'
import { ROUTES, userPath } from '../../../core/router/paths'
import { signOutAccount } from '../../../core/supabase/signOut'
import { useAuthUser, useIsAdmin, useProfile, useUserSlug } from '../../auth/useProfile'
import { Account } from '../../header/Account'
import { ArrowRightIcon, CloseIcon, SearchIcon, SidebarIcon } from '../../common/Icons'
import { searchLuminaDocsInDb, type LuminaDocRecord } from '../api/docs'
import { listLuminaPosts, type LuminaPost } from '../api/posts'

import { docSlugToPath, LUMINA_DOC_PAGES } from '../content'

export interface HeaderProps {
  dbDocsMap?: Record<string, LuminaDocRecord>
  onToggleMobileNav: () => void
}

interface SearchSuggestionItem {
  id: string
  title: string
  desc: string
  badge: string
  path: string
}

export function Header({ dbDocsMap = {}, onToggleMobileNav }: HeaderProps) {
  const { navigate } = useRouter()
  const user = useAuthUser()
  const profile = useProfile()
  const userSlug = useUserSlug()
  const isAdmin = useIsAdmin()

  const [value, setValue] = useState('')
  const [open, setOpen] = useState(false)
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [dbDocMatches, setDbDocMatches] = useState<LuminaDocRecord[]>([])
  const [dbPostMatches, setDbPostMatches] = useState<LuminaPost[]>([])
  const [activeIndex, setActiveIndex] = useState(-1)
  const searchWrapRef = useRef<HTMLDivElement>(null)
  const searchInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setOpen(true)
        setMobileSearchOpen(true)
        window.setTimeout(() => {
          searchInputRef.current?.focus()
          searchInputRef.current?.select()
        }, 10)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  useEffect(() => {
    if (!mobileSearchOpen) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMobileSearchOpen(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [mobileSearchOpen])

  useEffect(() => {
    if (!open) return
    const onPointerDown = (e: MouseEvent) => {
      if (searchWrapRef.current && !searchWrapRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', onPointerDown)
    return () => document.removeEventListener('mousedown', onPointerDown)
  }, [open])

  useEffect(() => {
    const q = value.trim()
    if (!open || q.length === 0) {
      setDbDocMatches([])
      setDbPostMatches([])
      setLoading(false)
      setActiveIndex(-1)
      return
    }

    let active = true
    setLoading(true)
    const timer = window.setTimeout(() => {
      Promise.all([
        searchLuminaDocsInDb(q),
        listLuminaPosts({ search: q, includeDrafts: isAdmin }),
      ])
        .then(([docs, posts]) => {
          if (!active) return
          setDbDocMatches(docs)
          setDbPostMatches(posts.slice(0, 5))
          setActiveIndex(-1)
        })
        .catch(() => {
          if (!active) return
          setDbDocMatches([])
          setDbPostMatches([])
        })
        .finally(() => {
          if (active) setLoading(false)
        })
    }, 140)

    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [value, open, isAdmin])

  const suggestions = useMemo<SearchSuggestionItem[]>(() => {
    const q = value.trim().toLowerCase()
    const items: SearchSuggestionItem[] = []
    const seenPaths = new Set<string>()

    const addItem = (item: SearchSuggestionItem) => {
      if (seenPaths.has(item.path)) return
      seenPaths.add(item.path)
      items.push(item)
    }

    if (!q) {
      for (const doc of Object.values(dbDocsMap)) {
        if (!doc?.slug) continue
        addItem({
          id: `doc-${doc.slug}`,
          title: doc.title,
          desc: doc.subtitle || doc.summary || 'Documentation page',
          badge: doc.section,
          path: docSlugToPath(doc.slug),
        })
      }
      for (const page of LUMINA_DOC_PAGES) {
        addItem({
          id: `base-${page.slug}`,
          title: page.title,
          desc: page.subtitle || page.summary || 'Documentation section',
          badge: page.section,
          path: page.path,
        })
      }
      return items.slice(0, 6)
    }

    for (const row of dbDocMatches) {
      addItem({
        id: `dbdoc-${row.slug}`,
        title: row.title,
        desc: row.subtitle || row.summary || 'Documentation page',
        badge: row.section,
        path: docSlugToPath(row.slug),
      })
    }

    for (const doc of Object.values(dbDocsMap)) {
      if (!doc?.slug) continue
      if (
        doc.title.toLowerCase().includes(q) ||
        (doc.subtitle && doc.subtitle.toLowerCase().includes(q)) ||
        doc.content.toLowerCase().includes(q)
      ) {
        addItem({
          id: `mapdoc-${doc.slug}`,
          title: doc.title,
          desc: doc.subtitle || doc.summary || 'Documentation page',
          badge: doc.section,
          path: docSlugToPath(doc.slug),
        })
      }
    }

    for (const page of LUMINA_DOC_PAGES) {
      if (
        page.title.toLowerCase().includes(q) ||
        page.subtitle.toLowerCase().includes(q) ||
        page.content.toLowerCase().includes(q) ||
        page.section.toLowerCase().includes(q)
      ) {
        addItem({
          id: `static-${page.slug}`,
          title: page.title,
          desc: page.subtitle || page.summary || 'Documentation page',
          badge: page.section,
          path: page.path,
        })
      }
    }

    for (const post of dbPostMatches) {
      addItem({
        id: `post-${post.id}`,
        title: post.title,
        desc: post.summary || `${post.category} post`,
        badge: post.category,
        path: `/lumina/posts/${post.slug}`,
      })
    }

    return items.slice(0, 7)
  }, [value, dbDocsMap, dbDocMatches, dbPostMatches])

  const selectResult = (path: string) => {
    setOpen(false)
    setMobileSearchOpen(false)
    setValue('')
    setActiveIndex(-1)
    navigate(path)
  }

  const toggleMobileSearch = () => {
    setMobileSearchOpen((prev) => !prev)
    window.setTimeout(() => searchInputRef.current?.focus(), 20)
  }

  const handleClear = () => {
    setValue('')
    setActiveIndex(-1)
    searchInputRef.current?.focus()
  }

  const isSignedIn = Boolean(user && !user.is_anonymous)

  return (
    <header className="lumina-topbar">
      <div className="lumina-topbar-left">
        <button
          type="button"
          className="lumina-mobile-menu-btn"
          onClick={onToggleMobileNav}
          aria-label="Toggle documentation navigation"
        >
          <SidebarIcon size={15} />
        </button>

        <Link to="/lumina" className="lumina-brand">
          <span className="lumina-brand-text">Lumina</span>
        </Link>
      </div>

      {/* Transparent Search Input & Glass Dropdown matching Lumina Tabula */}
      <div
        className={`lumina-topbar-center ${mobileSearchOpen ? 'is-mobile-search-open' : ''}`}
        ref={searchWrapRef}
      >
        <form
          className={`hero-search-box lumina-hero-search-box ${open ? 'is-open' : ''}`}
          role="search"
          onSubmit={(event) => {
            event.preventDefault()
            if (activeIndex >= 0 && suggestions[activeIndex]) {
              selectResult(suggestions[activeIndex].path)
              return
            }
            if (suggestions.length > 0) {
              selectResult(suggestions[0].path)
            }
          }}
        >
          <span className="hero-search-icon" aria-hidden="true">
            <SearchIcon size={14} />
          </span>

          <input
            ref={searchInputRef}
            type="search"
            className="hero-search-input"
            value={value}
            onFocus={() => setOpen(true)}
            onChange={(event) => {
              setValue(event.target.value)
              if (!open) setOpen(true)
            }}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                setOpen(false)
                return
              }
              if (suggestions.length === 0) return
              if (event.key === 'ArrowDown') {
                event.preventDefault()
                setActiveIndex((prev) => (prev + 1) % suggestions.length)
              } else if (event.key === 'ArrowUp') {
                event.preventDefault()
                setActiveIndex((prev) => (prev <= 0 ? suggestions.length - 1 : prev - 1))
              }
            }}
            placeholder="Search Lumina docs, shortcuts & posts…"
            aria-label="Search Lumina documentation and posts"
            autoComplete="off"
            spellCheck={false}
          />

          {value.length > 0 ? (
            <button
              type="button"
              className="hero-search-clear"
              onClick={handleClear}
              aria-label="Clear search"
            >
              <CloseIcon size={12} />
            </button>
          ) : (
            <kbd className="hero-search-kbd" aria-hidden="true">
              Ctrl K
            </kbd>
          )}
        </form>

        {open ? (
          <div className="hero-search-dropdown lumina-hero-search-dropdown" role="listbox" aria-label="Lumina search suggestions">
            {loading && value.trim().length > 0 ? (
              <div className="hero-search-empty">Searching Lumina…</div>
            ) : suggestions.length === 0 ? (
              <div className="hero-search-empty">
                No documentation or posts match “{value.trim()}”
              </div>
            ) : (
              <ul className="hero-search-list">
                {suggestions.map((item, idx) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      role="option"
                      aria-selected={idx === activeIndex}
                      className={`hero-search-item ${idx === activeIndex ? 'is-active' : ''}`}
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => selectResult(item.path)}
                    >
                      <div className="hero-search-item-main">
                        <div className="lumina-search-item-head">
                          <span className="hero-search-item-title">{item.title}</span>
                          <span className="lumina-search-result-section">{item.badge}</span>
                        </div>
                        {item.desc ? (
                          <p className="hero-search-item-desc">{item.desc}</p>
                        ) : null}
                      </div>
                      <span className="hero-search-item-arrow" aria-hidden="true">
                        <ArrowRightIcon size={12} />
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}

            <button
              type="button"
              className="hero-search-footer"
              onClick={() => selectResult('/lumina/posts')}
            >
              <span>Browse all Lumina release updates &amp; posts</span>
              <ArrowRightIcon size={13} />
            </button>
          </div>
        ) : null}
      </div>

      <div className="lumina-topbar-right">
        <button
          type="button"
          className="lumina-mobile-search-btn"
          onClick={toggleMobileSearch}
          aria-label={mobileSearchOpen ? 'Close search' : 'Open search'}
          aria-expanded={mobileSearchOpen}
        >
          <SearchIcon size={14} />
        </button>

        <Account
          isAuthenticated={isSignedIn}
          email={user?.email ?? profile?.email ?? null}
          showWorkspaceLink
          onSignIn={() => navigate(ROUTES.signIn)}
          onSignUp={() => navigate(ROUTES.signUp)}
          onSignOut={() => void signOutAccount()}
          onOpenWorkspace={() => navigate(`${userPath('/app', userSlug)}?section=lumina`)}
        />
      </div>
    </header>
  )
}
