import { useEffect, useRef, useState } from 'react'
import { useRouter } from '../../core/router'
import { ROUTES, postPath } from '../../core/router/paths'
import { isSupabaseConfigured } from '../../core/supabase/client'
import type { PostSummary } from '../../core/supabase/types'
import { ArrowRightIcon, CloseIcon, SearchIcon } from '../common/Icons'
import { listPublishedPostsPage } from '../posts/api'

export function HeaderSearch() {
  const { navigate } = useRouter()
  const [value, setValue] = useState('')
  const [open, setOpen] = useState(false)
  const [mobileOpen, setMobileOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [suggestions, setSuggestions] = useState<PostSummary[]>([])
  const [activeIndex, setActiveIndex] = useState(-1)
  const wrapRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setOpen(true)
        setMobileOpen(true)
        window.setTimeout(() => {
          inputRef.current?.focus()
          inputRef.current?.select()
        }, 10)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) {
        setOpen(false)
      }
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false)
        setMobileOpen(false)
      }
    }
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  useEffect(() => {
    const term = value.trim()
    if (!open || term.length === 0 || !isSupabaseConfigured) {
      setSuggestions([])
      setLoading(false)
      setActiveIndex(-1)
      return
    }
    let active = true
    setLoading(true)
    const timer = window.setTimeout(() => {
      void listPublishedPostsPage({ search: term, limit: 5, offset: 0 })
        .then((res) => {
          if (!active) return
          setSuggestions(res.posts)
          setActiveIndex(-1)
        })
        .catch(() => {
          if (active) setSuggestions([])
        })
        .finally(() => {
          if (active) setLoading(false)
        })
    }, 150)
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [value, open])

  const closeAll = () => {
    setOpen(false)
    setMobileOpen(false)
  }

  const submitSearch = (term: string) => {
    const cleaned = term.trim()
    closeAll()
    navigate(cleaned.length > 0 ? `${ROUTES.posts}?q=${encodeURIComponent(cleaned)}` : ROUTES.posts)
  }

  const openPost = (slug: string) => {
    closeAll()
    navigate(postPath(slug))
  }

  const toggleMobile = () => {
    setMobileOpen((prev) => !prev)
    window.setTimeout(() => inputRef.current?.focus(), 20)
  }

  return (
    <div
      className={`header-search-wrap ${mobileOpen ? 'is-mobile-open' : ''}`}
      ref={wrapRef}
    >
      <button
        type="button"
        className="header-search-mobile-trigger"
        onClick={toggleMobile}
        aria-label={mobileOpen ? 'Close search' : 'Open search'}
        aria-expanded={mobileOpen}
      >
        <SearchIcon size={15} />
      </button>

      <div className="header-search-bar-container">
        <form
          className={`header-search ${open ? 'is-open' : ''}`}
          role="search"
          onSubmit={(event) => {
            event.preventDefault()
            if (activeIndex >= 0 && suggestions[activeIndex]) {
              openPost(suggestions[activeIndex].slug)
              return
            }
            submitSearch(value)
          }}
        >
          <SearchIcon size={14} />
          <input
            ref={inputRef}
            type="search"
            value={value}
            onFocus={() => setOpen(true)}
            onChange={(event) => {
              setValue(event.target.value)
              if (!open) setOpen(true)
            }}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                closeAll()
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
            placeholder="Search stories…"
            aria-label="Search published stories"
            autoComplete="off"
            spellCheck={false}
          />
          {value.length > 0 ? (
            <button
              type="button"
              className="header-search-clear"
              onClick={() => {
                setValue('')
                inputRef.current?.focus()
              }}
              aria-label="Clear search"
            >
              <CloseIcon size={12} />
            </button>
          ) : (
            <kbd className="header-search-kbd" aria-hidden="true">
              Ctrl K
            </kbd>
          )}
        </form>

        <button
          type="button"
          className="header-search-mobile-cancel"
          onClick={closeAll}
        >
          Cancel
        </button>

        {open && value.trim().length > 0 ? (
          <div className="header-search-dropdown" role="listbox" aria-label="Search suggestions">
            {loading ? (
              <div className="header-search-empty">Searching…</div>
            ) : suggestions.length === 0 ? (
              <div className="header-search-empty">No stories match “{value.trim()}”</div>
            ) : (
              <ul className="header-search-list">
                {suggestions.map((post, idx) => (
                  <li key={post.id}>
                    <button
                      type="button"
                      role="option"
                      aria-selected={idx === activeIndex}
                      className={`header-search-item ${idx === activeIndex ? 'is-active' : ''}`}
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => openPost(post.slug)}
                    >
                      <span className="header-search-item-top">
                        <span className="header-search-item-title">{post.title}</span>
                        {post.tags[0] ? (
                          <span className="header-search-item-badge">{post.tags[0]}</span>
                        ) : null}
                      </span>
                      {post.excerpt || post.subtitle ? (
                        <span className="header-search-item-desc">
                          {post.excerpt || post.subtitle}
                        </span>
                      ) : null}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <button type="button" className="header-search-footer" onClick={() => submitSearch(value)}>
              <span>Explore all results for “{value.trim()}”</span>
              <ArrowRightIcon size={13} />
            </button>
          </div>
        ) : null}
      </div>
    </div>
  )
}
