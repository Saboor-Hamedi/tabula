import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'

export interface DropdownMenuItem {
  key: string
  label: string
  icon?: ReactNode
  onSelect: () => void
  disabled?: boolean
  danger?: boolean
  hint?: string
  dividerBefore?: boolean
}

export interface DropdownMenuProps {
  trigger: (state: { open: boolean; toggle: () => void }) => ReactNode
  items: DropdownMenuItem[]
  align?: 'left' | 'right'
  className?: string
}

/**
 * Smart responsive portal dropdown container.
 *
 * Renders the menu in a document.body portal with fixed viewport coordinates
 * clamped inside the center workspace / viewport bounds so it never gets clipped
 * by overflow containers and never hides under the left or right sidebars.
 */
export function DropdownMenu({
  trigger,
  items,
  align = 'right',
  className = '',
}: DropdownMenuProps) {
  const [open, setOpen] = useState(false)
  const wrapRef = useRef<HTMLDivElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const [menuStyle, setMenuStyle] = useState<CSSProperties>({
    position: 'fixed',
    top: -9999,
    left: -9999,
    right: 'auto',
    bottom: 'auto',
    width: '196px',
    zIndex: 9999,
  })

  const updatePosition = useCallback(() => {
    const triggerEl = wrapRef.current
    if (!triggerEl) return
    const rect = triggerEl.getBoundingClientRect()
    const menuEl = menuRef.current
    const menuWidth = menuEl?.offsetWidth || 196
    const menuHeight = menuEl?.offsetHeight || 210

    // Clamp strictly within .app-main (when inside the center workspace) so the menu
    // never overlaps or hides under the left or right sidebars.
    const mainIsland = triggerEl.closest('.app-main') as HTMLElement | null
    const boundsRect = mainIsland ? mainIsland.getBoundingClientRect() : null
    const minLeft = boundsRect ? Math.max(8, boundsRect.left + 8) : 8
    const maxRight = boundsRect
      ? Math.min(window.innerWidth - 8, boundsRect.right - 8)
      : window.innerWidth - 8

    let desiredLeft = align === 'right' ? rect.right - menuWidth : rect.left
    if (desiredLeft + menuWidth > maxRight) {
      desiredLeft = maxRight - menuWidth
    }
    if (desiredLeft < minLeft) {
      desiredLeft = minLeft
    }

    const spaceBelow = window.innerHeight - rect.bottom - 10
    const spaceAbove = rect.top - 10
    let desiredTop = rect.bottom + 6
    if (spaceBelow < menuHeight && spaceAbove > spaceBelow) {
      desiredTop = Math.max(8, rect.top - menuHeight - 6)
    } else if (desiredTop + menuHeight > window.innerHeight - 8) {
      desiredTop = Math.max(8, window.innerHeight - menuHeight - 8)
    }

    setMenuStyle({
      position: 'fixed',
      top: `${Math.round(desiredTop)}px`,
      left: `${Math.round(desiredLeft)}px`,
      right: 'auto',
      bottom: 'auto',
      width: '196px',
      zIndex: 9999,
    })
  }, [align])

  useLayoutEffect(() => {
    if (!open) return
    updatePosition()
    const frame = window.requestAnimationFrame(updatePosition)
    return () => window.cancelAnimationFrame(frame)
  }, [open, items.length, updatePosition])

  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node
      if (
        wrapRef.current &&
        !wrapRef.current.contains(target) &&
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

  const menuNode = open ? (
    <div
      ref={menuRef}
      className="ui-dropdown-menu is-portal"
      style={menuStyle}
      role="menu"
      aria-label="More actions"
    >
      {items.map((item) => (
        <div key={item.key} className="ui-dropdown-entry">
          {item.dividerBefore ? <div className="ui-dropdown-divider" role="separator" /> : null}
          <button
            type="button"
            role="menuitem"
            className={`ui-dropdown-item ${item.danger ? 'is-danger' : ''}`}
            disabled={item.disabled}
            title={item.hint}
            onClick={() => {
              setOpen(false)
              item.onSelect()
            }}
          >
            {item.icon ? <span className="ui-dropdown-item-icon">{item.icon}</span> : null}
            <span className="ui-dropdown-item-label">{item.label}</span>
          </button>
        </div>
      ))}
    </div>
  ) : null

  return (
    <div ref={wrapRef} className={`ui-dropdown ${className}`}>
      {trigger({ open, toggle: () => setOpen((prev) => !prev) })}
      {menuNode && typeof document !== 'undefined'
        ? createPortal(menuNode, document.body)
        : menuNode}
    </div>
  )
}
