import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

export interface TooltipProps {
  /** Text shown inside the tooltip. */
  content: string
  /** Optional keyboard shortcut badge (e.g. "Ctrl + B"). */
  shortcut?: string
  /** Preferred side relative to the trigger. Defaults to 'top'. */
  placement?: 'top' | 'bottom' | 'left' | 'right'
  children: ReactNode
}

/**
 * Explicit custom tooltip wrapper for components that want a rich tooltip
 * (including optional keyboard shortcut keycaps).
 */
export function Tooltip({ content, shortcut, placement = 'top', children }: TooltipProps) {
  return (
    <span
      className="tabula-tooltip-trigger"
      data-tooltip={content}
      data-tooltip-shortcut={shortcut}
      data-tooltip-placement={placement}
    >
      {children}
    </span>
  )
}

interface ActiveTooltip {
  text: string
  shortcut?: string
  x: number
  y: number
  placement: 'top' | 'bottom' | 'left' | 'right'
}

const VIEWPORT_MARGIN = 10
const TOOLTIP_GAP = 8
const SHOW_DELAY_MS = 260

function computePosition(
  rect: DOMRect,
  preferred: 'top' | 'bottom' | 'left' | 'right',
): { x: number; y: number; placement: 'top' | 'bottom' | 'left' | 'right' } {
  const vw = window.innerWidth
  const vh = window.innerHeight

  let placement = preferred
  if (placement === 'top' && rect.top < 46) placement = 'bottom'
  else if (placement === 'bottom' && vh - rect.bottom < 46) placement = 'top'
  else if (placement === 'left' && rect.left < 140) placement = 'right'
  else if (placement === 'right' && vw - rect.right < 140) placement = 'left'

  if (placement === 'top') {
    return {
      x: Math.min(vw - VIEWPORT_MARGIN, Math.max(VIEWPORT_MARGIN, rect.left + rect.width / 2)),
      y: Math.max(VIEWPORT_MARGIN, rect.top - TOOLTIP_GAP),
      placement,
    }
  }
  if (placement === 'bottom') {
    return {
      x: Math.min(vw - VIEWPORT_MARGIN, Math.max(VIEWPORT_MARGIN, rect.left + rect.width / 2)),
      y: Math.min(vh - VIEWPORT_MARGIN, rect.bottom + TOOLTIP_GAP),
      placement,
    }
  }
  if (placement === 'left') {
    return {
      x: Math.max(VIEWPORT_MARGIN, rect.left - TOOLTIP_GAP),
      y: Math.min(vh - VIEWPORT_MARGIN, Math.max(VIEWPORT_MARGIN, rect.top + rect.height / 2)),
      placement,
    }
  }
  return {
    x: Math.min(vw - VIEWPORT_MARGIN, rect.right + TOOLTIP_GAP),
    y: Math.min(vh - VIEWPORT_MARGIN, Math.max(VIEWPORT_MARGIN, rect.top + rect.height / 2)),
    placement,
  }
}

/**
 * Mounted once at the app root. Automatically upgrades every `[title]` and
 * `[data-tooltip]` element across the entire UI into a crisp, theme-aware
 * custom tooltip without breaking flex layouts or leaving native browser
 * tooltips behind.
 */
export function GlobalTooltipHost() {
  const [tip, setTip] = useState<ActiveTooltip | null>(null)
  const targetRef = useRef<HTMLElement | null>(null)
  const tipRef = useRef<HTMLDivElement | null>(null)
  const timerRef = useRef<number | null>(null)

  // Clamp the rendered tooltip strictly inside the viewport so right-edge or
  // left-edge buttons never clip or wrap text vertically.
  useLayoutEffect(() => {
    if (!tip || !tipRef.current) return
    const el = tipRef.current
    el.style.left = `${tip.x}px`
    el.style.top = `${tip.y}px`
    const rect = el.getBoundingClientRect()
    const vw = window.innerWidth
    const vh = window.innerHeight
    let dx = 0
    let dy = 0
    if (rect.right > vw - VIEWPORT_MARGIN) {
      dx = vw - VIEWPORT_MARGIN - rect.right
    } else if (rect.left < VIEWPORT_MARGIN) {
      dx = VIEWPORT_MARGIN - rect.left
    }
    if (rect.bottom > vh - VIEWPORT_MARGIN) {
      dy = vh - VIEWPORT_MARGIN - rect.bottom
    } else if (rect.top < VIEWPORT_MARGIN) {
      dy = VIEWPORT_MARGIN - rect.top
    }
    if (dx !== 0) el.style.left = `${tip.x + dx}px`
    if (dy !== 0) el.style.top = `${tip.y + dy}px`
  }, [tip])

  useEffect(() => {
    const clearTimer = () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current)
        timerRef.current = null
      }
    }

    const hide = () => {
      clearTimer()
      targetRef.current = null
      setTip(null)
    }

    const findTooltipTarget = (raw: EventTarget | null): HTMLElement | null => {
      if (!(raw instanceof Element)) return null
      // Walk up to nearest element with data-tooltip or title
      const el = raw.closest<HTMLElement>('[data-tooltip], [title]')
      if (!el) return null
      // Skip if disabled or empty
      const rawTitle = el.getAttribute('title')
      if (rawTitle && rawTitle.trim().length > 0) {
        el.setAttribute('data-tooltip', rawTitle.trim())
        el.removeAttribute('title')
      }
      const text = el.getAttribute('data-tooltip')?.trim()
      return text ? el : null
    }

    const scheduleShow = (el: HTMLElement, immediate = false) => {
      const text = el.getAttribute('data-tooltip')?.trim()
      if (!text) return
      const shortcut = el.getAttribute('data-tooltip-shortcut')?.trim() || undefined
      const pref = (el.getAttribute('data-tooltip-placement') || 'top') as
        | 'top'
        | 'bottom'
        | 'left'
        | 'right'

      targetRef.current = el
      clearTimer()

      const reveal = () => {
        if (targetRef.current !== el || !el.isConnected) return
        const rect = el.getBoundingClientRect()
        if (rect.width === 0 && rect.height === 0) return
        const pos = computePosition(rect, pref)
        setTip({
          text,
          shortcut,
          x: pos.x,
          y: pos.y,
          placement: pos.placement,
        })
      }

      if (immediate) {
        reveal()
      } else {
        timerRef.current = window.setTimeout(reveal, SHOW_DELAY_MS)
      }
    }

    const handlePointerOver = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return
      const el = findTooltipTarget(event.target)
      if (!el) {
        if (targetRef.current) hide()
        return
      }
      if (targetRef.current === el) return
      scheduleShow(el, false)
    }

    const handlePointerOut = (event: PointerEvent) => {
      if (!targetRef.current) return
      const related = event.relatedTarget
      if (related instanceof Node && targetRef.current.contains(related)) return
      hide()
    }

    const handleFocusIn = (event: FocusEvent) => {
      const el = findTooltipTarget(event.target)
      if (!el) return
      // Only show on keyboard focus-visible to avoid distracting click focus
      if (!el.matches(':focus-visible')) return
      scheduleShow(el, true)
    }

    const handleFocusOut = () => {
      if (targetRef.current) hide()
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') hide()
    }

    document.addEventListener('pointerover', handlePointerOver, true)
    document.addEventListener('pointerout', handlePointerOut, true)
    document.addEventListener('pointerdown', hide, true)
    document.addEventListener('focusin', handleFocusIn, true)
    document.addEventListener('focusout', handleFocusOut, true)
    window.addEventListener('scroll', hide, true)
    window.addEventListener('resize', hide)
    window.addEventListener('keydown', handleKeyDown, true)

    return () => {
      clearTimer()
      document.removeEventListener('pointerover', handlePointerOver, true)
      document.removeEventListener('pointerout', handlePointerOut, true)
      document.removeEventListener('pointerdown', hide, true)
      document.removeEventListener('focusin', handleFocusIn, true)
      document.removeEventListener('focusout', handleFocusOut, true)
      window.removeEventListener('scroll', hide, true)
      window.removeEventListener('resize', hide)
      window.removeEventListener('keydown', handleKeyDown, true)
    }
  }, [])

  if (!tip) return null

  return createPortal(
    <div
      ref={tipRef}
      role="tooltip"
      className={`tabula-tooltip is-${tip.placement}`}
      style={{ left: `${tip.x}px`, top: `${tip.y}px` }}
    >
      <span className="tabula-tooltip-text">{tip.text}</span>
      {tip.shortcut ? <kbd className="tabula-tooltip-kbd">{tip.shortcut}</kbd> : null}
    </div>,
    document.body,
  )
}
