import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'

export interface ShortcutModalProps {
  open: boolean
  onClose: () => void
}

interface ShortcutEntry {
  label: string
  keys: string[]
}

interface ShortcutGroup {
  title: string
  items: ShortcutEntry[]
}

const isMac =
  typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent)

const MOD = isMac ? '⌘' : 'Ctrl'

const SHORTCUT_GROUPS: ShortcutGroup[] = [
  {
    title: 'Navigation & Focus',
    items: [
      { label: 'Focus composer', keys: [MOD, 'L'] },
      { label: 'Focus responses (scroll with ↑ / ↓)', keys: [MOD, 'Shift', 'L'] },
      { label: 'Open command palette', keys: [MOD, 'K'] },
      { label: 'Show keyboard shortcuts', keys: [MOD, '?'] },
      { label: 'Close modal or blur input', keys: ['Esc'] },
    ],
  },
  {
    title: 'Workspace Panels',
    items: [
      { label: 'Toggle left sidebar', keys: [MOD, 'B'] },
      { label: 'Toggle right Studio sidebar', keys: [MOD, 'Shift', 'B'] },
      { label: 'Toggle right Studio sidebar (alt)', keys: [MOD, '\\'] },
    ],
  },
  {
    title: 'Actions',
    items: [
      { label: 'New session', keys: [MOD, 'Shift', 'O'] },
      { label: 'Send message', keys: ['Enter'] },
      { label: 'New line in composer', keys: ['Shift', 'Enter'] },
      { label: 'Export transcript', keys: [MOD, 'Shift', 'E'] },
      { label: 'Open settings', keys: [MOD, ','] },
    ],
  },
]

interface SavedFocus {
  element: HTMLElement
  selectionStart: number | null
  selectionEnd: number | null
}

export function ShortcutModal({ open, onClose }: ShortcutModalProps) {
  const bodyRef = useRef<HTMLDivElement>(null)
  const savedFocusRef = useRef<SavedFocus | null>(null)
  const wasOpenRef = useRef(false)

  useEffect(() => {
    if (open && !wasOpenRef.current) {
      const active = document.activeElement
      if (active instanceof HTMLElement && active !== document.body) {
        const isTextControl =
          active instanceof HTMLTextAreaElement || active instanceof HTMLInputElement
        savedFocusRef.current = {
          element: active,
          selectionStart: isTextControl ? active.selectionStart : null,
          selectionEnd: isTextControl ? active.selectionEnd : null,
        }
      } else {
        savedFocusRef.current = null
      }

      // Focus the scrollable body so ↑ / ↓ / PageUp / PageDown scroll immediately
      const frame = window.requestAnimationFrame(() => {
        bodyRef.current?.focus({ preventScroll: true })
      })
      wasOpenRef.current = true
      return () => window.cancelAnimationFrame(frame)
    }

    if (!open && wasOpenRef.current) {
      wasOpenRef.current = false
      const saved = savedFocusRef.current
      savedFocusRef.current = null
      if (saved && saved.element.isConnected) {
        window.requestAnimationFrame(() => {
          saved.element.focus({ preventScroll: true })
          if (
            (saved.element instanceof HTMLTextAreaElement ||
              saved.element instanceof HTMLInputElement) &&
            saved.selectionStart !== null &&
            saved.selectionEnd !== null
          ) {
            try {
              saved.element.setSelectionRange(saved.selectionStart, saved.selectionEnd)
            } catch {
              // ignore unsupported input types
            }
          }
        })
      }
    }
  }, [open])

  useEffect(() => {
    if (!open) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown, true)
    return () => window.removeEventListener('keydown', handleKeyDown, true)
  }, [open, onClose])

  if (!open) return null

  return createPortal(
    <div
      className="shortcut-modal-backdrop"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Keyboard shortcuts"
    >
      <div className="shortcut-modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="shortcut-modal-header">
          <div className="shortcut-modal-heading">
            <h2 className="shortcut-modal-title">Keyboard shortcuts</h2>
            <span className="shortcut-modal-sub">
              Use ↑ / ↓ to scroll · Press Esc or {MOD} + ? to close
            </span>
          </div>
          <button
            type="button"
            className="shortcut-modal-close"
            onClick={onClose}
            aria-label="Close keyboard shortcuts"
            title="Close (Esc)"
          >
            <svg
              viewBox="0 0 16 16"
              width="14"
              height="14"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            >
              <line x1="3" y1="3" x2="13" y2="13" />
              <line x1="13" y1="3" x2="3" y2="13" />
            </svg>
          </button>
        </div>

        <div
          ref={bodyRef}
          tabIndex={-1}
          className="shortcut-modal-body"
          aria-label="Shortcut list"
        >
          {SHORTCUT_GROUPS.map((group) => (
            <section key={group.title} className="shortcut-group">
              <h3 className="shortcut-group-title">{group.title}</h3>
              <ul className="shortcut-list">
                {group.items.map((item) => (
                  <li key={item.label} className="shortcut-row">
                    <span className="shortcut-row-label">{item.label}</span>
                    <span className="shortcut-keys" aria-label={item.keys.join(' plus ')}>
                      {item.keys.map((key, idx) => (
                        <span key={`${item.label}-${key}-${idx}`} className="shortcut-key-wrap">
                          {idx > 0 ? <span className="shortcut-plus">+</span> : null}
                          <kbd className="shortcut-kbd">{key}</kbd>
                        </span>
                      ))}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>

        <div className="shortcut-modal-footer">
          <span>
            <kbd className="shortcut-kbd">↑</kbd> <kbd className="shortcut-kbd">↓</kbd> scroll
          </span>
          <span>
            <kbd className="shortcut-kbd">Esc</kbd> return to cursor
          </span>
        </div>
      </div>
    </div>,
    document.body,
  )
}
