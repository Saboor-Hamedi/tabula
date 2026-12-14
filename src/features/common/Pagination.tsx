import {
  type CSSProperties,
  type FormEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { createPortal } from 'react-dom'
import { formatCount } from '../../core/utils/format'
import { CheckIcon } from './Icons'

export interface PaginationProps {
  page: number
  pageSize: number
  totalItems: number
  onPageChange: (nextPage: number) => void
  onPageSizeChange?: (nextSize: number) => void
  pageSizeOptions?: number[]
  itemLabel?: string
}

type PageToken = number | 'ellipsis-left' | 'ellipsis-right'

function buildPageTokens(current: number, totalPages: number): PageToken[] {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, index) => index + 1)
  }

  const tokens: PageToken[] = [1]
  const start = Math.max(2, current - 1)
  const end = Math.min(totalPages - 1, current + 1)

  if (start > 2) tokens.push('ellipsis-left')
  for (let p = start; p <= end; p += 1) tokens.push(p)
  if (end < totalPages - 1) tokens.push('ellipsis-right')
  tokens.push(totalPages)

  return tokens
}

interface PageSizeDropdownProps {
  value: number
  options: number[]
  onChange: (nextSize: number) => void
  ariaLabel: string
}

function PageSizeDropdown({ value, options, onChange, ariaLabel }: PageSizeDropdownProps) {
  const [open, setOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const [menuStyle, setMenuStyle] = useState<CSSProperties>({
    position: 'fixed',
    top: -9999,
    left: -9999,
    minWidth: 96,
    zIndex: 10050,
  })

  const updatePosition = useCallback(() => {
    const triggerEl = triggerRef.current
    if (!triggerEl) return
    const rect = triggerEl.getBoundingClientRect()
    const width = Math.max(rect.width, 96)
    const menuHeight = menuRef.current?.offsetHeight || options.length * 32 + 10

    let left = rect.left
    if (left + width > window.innerWidth - 10) {
      left = Math.max(10, window.innerWidth - width - 10)
    }

    const spaceBelow = window.innerHeight - rect.bottom - 10
    const spaceAbove = rect.top - 10
    let top = rect.bottom + 5
    if (spaceBelow < menuHeight && spaceAbove > spaceBelow) {
      top = Math.max(10, rect.top - menuHeight - 5)
    }

    setMenuStyle({
      position: 'fixed',
      top: `${Math.round(top)}px`,
      left: `${Math.round(left)}px`,
      width: `${Math.round(width)}px`,
      zIndex: 10050,
    })
  }, [options.length])

  useLayoutEffect(() => {
    if (!open) return
    updatePosition()
    const frame = window.requestAnimationFrame(updatePosition)
    return () => window.cancelAnimationFrame(frame)
  }, [open, updatePosition])

  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node
      if (
        triggerRef.current &&
        !triggerRef.current.contains(target) &&
        (!menuRef.current || !menuRef.current.contains(target))
      ) {
        setOpen(false)
      }
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        setOpen(false)
      }
    }
    const onScrollOrResize = () => updatePosition()

    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    window.addEventListener('resize', onScrollOrResize)
    window.addEventListener('scroll', onScrollOrResize, true)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('resize', onScrollOrResize)
      window.removeEventListener('scroll', onScrollOrResize, true)
    }
  }, [open, updatePosition])

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        role="combobox"
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-label={ariaLabel}
        className={`pagination-size-trigger${open ? ' is-open' : ''}`}
        onClick={() => setOpen((prev) => !prev)}
      >
        <span>{value}</span>
        <svg
          className="pagination-size-chevron"
          width="11"
          height="11"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <polyline points="6 9 12 15 18 9" />
        </svg>
      </button>

      {open
        ? createPortal(
            <div
              ref={menuRef}
              className="pagination-size-menu"
              style={menuStyle}
              role="listbox"
              aria-label={ariaLabel}
              onMouseDown={(e) => e.stopPropagation()}
            >
              {options.map((size) => {
                const isSelected = size === value
                return (
                  <button
                    key={size}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    className={`pagination-size-option${isSelected ? ' is-selected' : ''}`}
                    onClick={() => {
                      onChange(size)
                      setOpen(false)
                    }}
                  >
                    <span>{size} / page</span>
                    {isSelected ? <CheckIcon size={11} /> : null}
                  </button>
                )
              })}
            </div>,
            document.body,
          )
        : null}
    </>
  )
}

/**
 * Shared, accessible pagination bar with custom portal row-size dropdown,
 * smart ellipsis page numbers, and direct page jump for million-row datasets.
 */
export function Pagination({
  page,
  pageSize,
  totalItems,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = [10, 25, 50, 100],
  itemLabel = 'items',
}: PaginationProps) {
  const totalPages = Math.max(1, Math.ceil(totalItems / Math.max(1, pageSize)))
  const safePage = Math.min(Math.max(1, page), totalPages)
  const tokens = useMemo(() => buildPageTokens(safePage, totalPages), [safePage, totalPages])
  const [jumpInput, setJumpInput] = useState('')

  const startItem = totalItems === 0 ? 0 : (safePage - 1) * pageSize + 1
  const endItem = Math.min(totalItems, safePage * pageSize)

  const handleJump = (event: FormEvent) => {
    event.preventDefault()
    const parsed = Number.parseInt(jumpInput.trim(), 10)
    if (!Number.isNaN(parsed)) {
      const clamped = Math.min(totalPages, Math.max(1, parsed))
      onPageChange(clamped)
    }
    setJumpInput('')
  }

  return (
    <nav className="pagination-bar" aria-label={`${itemLabel} pagination`}>
      <div className="pagination-meta">
        <span>
          {totalItems === 0 ? (
            <>
              Showing <strong>0</strong> {itemLabel}
            </>
          ) : (
            <>
              Showing <strong>{formatCount(startItem)}</strong>–<strong>{formatCount(endItem)}</strong>{' '}
              of <strong>{formatCount(totalItems)}</strong> {itemLabel}
            </>
          )}
        </span>

        {onPageSizeChange ? (
          <div className="pagination-size">
            <span>Rows</span>
            <PageSizeDropdown
              value={pageSize}
              options={pageSizeOptions}
              onChange={onPageSizeChange}
              ariaLabel={`Items per page for ${itemLabel}`}
            />
          </div>
        ) : null}
      </div>

      {totalPages > 1 ? (
        <div className="pagination-controls">
          <button
            type="button"
            className="pagination-btn"
            disabled={safePage <= 1}
            onClick={() => onPageChange(safePage - 1)}
            aria-label="Previous page"
          >
            Prev
          </button>

          {tokens.map((token) =>
            typeof token === 'number' ? (
              <button
                key={token}
                type="button"
                className={`pagination-btn ${token === safePage ? 'is-active' : ''}`}
                aria-current={token === safePage ? 'page' : undefined}
                onClick={() => onPageChange(token)}
              >
                {formatCount(token)}
              </button>
            ) : (
              <span key={token} className="pagination-ellipsis" aria-hidden="true">
                …
              </span>
            ),
          )}

          <button
            type="button"
            className="pagination-btn"
            disabled={safePage >= totalPages}
            onClick={() => onPageChange(safePage + 1)}
            aria-label="Next page"
          >
            Next
          </button>

          {totalPages > 7 ? (
            <form className="pagination-jump" onSubmit={handleJump}>
              <input
                type="number"
                min={1}
                max={totalPages}
                className="pagination-jump-input"
                value={jumpInput}
                onChange={(e) => setJumpInput(e.target.value)}
                placeholder={`Page / ${formatCount(totalPages)}`}
                aria-label="Jump to page number"
              />
            </form>
          ) : null}
        </div>
      ) : null}
    </nav>
  )
}
