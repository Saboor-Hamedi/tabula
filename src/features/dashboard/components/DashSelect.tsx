import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react'
import { createPortal } from 'react-dom'
import { CheckIcon } from '../../common/Icons'

export interface DashSelectOption<T extends string | number = string> {
  value: T
  label: string
  hint?: string
}

export interface DashSelectProps<T extends string | number = string> {
  value: T
  options: ReadonlyArray<DashSelectOption<T>>
  onChange: (value: T) => void
  disabled?: boolean
  size?: 'md' | 'sm'
  ariaLabel?: string
  className?: string
  placeholder?: string
}

/**
 * Custom Tabula / Lumina portal dropdown select (replaces native browser <select>).
 * Anchors directly under the trigger's left edge and adapts to light/dark themes.
 */
export function DashSelect<T extends string | number = string>({
  value,
  options,
  onChange,
  disabled = false,
  size = 'md',
  ariaLabel,
  className = '',
  placeholder = 'Select…',
}: DashSelectProps<T>) {
  const [open, setOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const [menuStyle, setMenuStyle] = useState<CSSProperties>({
    position: 'fixed',
    top: -9999,
    left: -9999,
    minWidth: 160,
    zIndex: 10050,
  })

  const selected = options.find((opt) => opt.value === value) ?? null

  const updatePosition = useCallback(() => {
    const triggerEl = triggerRef.current
    if (!triggerEl) return
    const rect = triggerEl.getBoundingClientRect()
    const menuEl = menuRef.current
    const width = Math.max(rect.width, size === 'sm' ? 124 : 180)
    const menuHeight = menuEl?.offsetHeight || Math.min(options.length * 36 + 12, 260)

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
      maxWidth: `${Math.min(340, window.innerWidth - 20)}px`,
      zIndex: 10050,
    })
  }, [options.length, size])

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
        disabled={disabled}
        className={`dash-select-trigger${size === 'sm' ? ' is-sm' : ''}${open ? ' is-open' : ''}${className ? ` ${className}` : ''}`}
        onClick={() => !disabled && setOpen((prev) => !prev)}
      >
        <span className="dash-select-value">{selected?.label ?? placeholder}</span>
        <svg
          className="dash-select-chevron"
          width="12"
          height="12"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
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
              className="dash-select-menu"
              style={menuStyle}
              role="listbox"
              aria-label={ariaLabel}
              onMouseDown={(e) => e.stopPropagation()}
            >
              {options.map((opt) => {
                const isSelected = opt.value === value
                return (
                  <button
                    key={String(opt.value)}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    className={`dash-select-option${isSelected ? ' is-selected' : ''}`}
                    onClick={() => {
                      onChange(opt.value)
                      setOpen(false)
                    }}
                  >
                    <span className="dash-select-option-text">
                      <span className="dash-select-option-label">{opt.label}</span>
                      {opt.hint ? (
                        <span className="dash-select-option-hint">{opt.hint}</span>
                      ) : null}
                    </span>
                    {isSelected ? (
                      <span className="dash-select-option-check">
                        <CheckIcon size={12} />
                      </span>
                    ) : null}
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

export interface DashEmailSuggestion {
  email: string
  label?: string | null
  product?: 'tabula' | 'lumina' | 'both'
}

export interface DashEmailComboboxProps {
  value: string
  onChange: (value: string) => void
  suggestions: ReadonlyArray<DashEmailSuggestion>
  placeholder?: string
  disabled?: boolean
  required?: boolean
  ariaLabel?: string
}

/**
 * Theme-aware custom email autocomplete combobox (replaces native browser <datalist>,
 * which renders a dark OS popup on light theme and misaligns on Windows).
 */
export function DashEmailCombobox({
  value,
  onChange,
  suggestions,
  placeholder = 'user@company.com',
  disabled = false,
  required = false,
  ariaLabel = 'User email',
}: DashEmailComboboxProps) {
  const [open, setOpen] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const [menuStyle, setMenuStyle] = useState<CSSProperties>({
    position: 'fixed',
    top: -9999,
    left: -9999,
    width: 240,
    zIndex: 10050,
  })

  const filtered = useMemo(() => {
    const q = value.trim().toLowerCase()
    const seen = new Set<string>()
    const list: DashEmailSuggestion[] = []
    for (const item of suggestions) {
      const clean = item.email.trim().toLowerCase()
      if (!clean || seen.has(clean)) continue
      if (q && !clean.includes(q) && !(item.label || '').toLowerCase().includes(q)) continue
      seen.add(clean)
      list.push({ ...item, email: clean })
      if (list.length >= 10) break
    }
    return list
  }, [suggestions, value])

  const updatePosition = useCallback(() => {
    const el = inputRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const width = Math.max(rect.width, 220)
    const menuHeight = menuRef.current?.offsetHeight || Math.min(filtered.length * 40 + 12, 240)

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
  }, [filtered.length])

  useLayoutEffect(() => {
    if (!open || filtered.length === 0) return
    updatePosition()
    const frame = window.requestAnimationFrame(updatePosition)
    return () => window.cancelAnimationFrame(frame)
  }, [open, filtered.length, updatePosition])

  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node
      if (
        inputRef.current &&
        !inputRef.current.contains(target) &&
        (!menuRef.current || !menuRef.current.contains(target))
      ) {
        setOpen(false)
      }
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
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
      <input
        ref={inputRef}
        type="email"
        className="dash-input"
        placeholder={placeholder}
        aria-label={ariaLabel}
        autoComplete="off"
        value={value}
        onFocus={() => setOpen(true)}
        onChange={(e) => {
          onChange(e.target.value)
          setOpen(true)
        }}
        required={required}
        disabled={disabled}
      />
      {open && filtered.length > 0
        ? createPortal(
            <div
              ref={menuRef}
              className="dash-select-menu"
              style={menuStyle}
              role="listbox"
              aria-label="Member email suggestions"
              onMouseDown={(e) => e.preventDefault()}
            >
              {filtered.map((item) => {
                const isSelected = value.trim().toLowerCase() === item.email
                return (
                  <button
                    key={item.email}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    className={`dash-select-option${isSelected ? ' is-selected' : ''}`}
                    onClick={() => {
                      onChange(item.email)
                      setOpen(false)
                    }}
                  >
                    <span className="dash-select-option-text">
                      <span className="dash-select-option-label">{item.email}</span>
                      {item.label && item.label !== item.email ? (
                        <span className="dash-select-option-hint">{item.label}</span>
                      ) : null}
                    </span>
                    {item.product ? (
                      <span
                        className={`dash-product-pill ${
                          item.product === 'lumina' ? 'is-lumina' : 'is-tabula'
                        }`}
                      >
                        {item.product === 'both'
                          ? 'Both'
                          : item.product === 'lumina'
                            ? 'Lumina'
                            : 'Tabula'}
                      </span>
                    ) : null}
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
