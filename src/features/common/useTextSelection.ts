import { useCallback, useEffect, useState, type RefObject } from 'react'

export interface TextSelectionAnchor {
  text: string
  rect: {
    top: number
    bottom: number
    left: number
    right: number
    width: number
    height: number
  }
}

export interface UseTextSelectionOptions {
  /** Optional CSS selector restricting valid selection targets inside the container (e.g. '.message-assistant'). */
  withinSelector?: string
  /** Minimum character length to show the toolbar (default: 2). */
  minLength?: number
  /** Disable listening while streaming or hidden. */
  disabled?: boolean
}

function isInteractiveElement(node: Node | null): boolean {
  const el = node instanceof Element ? node : node?.parentElement
  if (!el) return false
  return Boolean(el.closest('input, textarea, select, button, .selection-popover'))
}

/**
 * Reusable hook that tracks user text selection inside a container and returns
 * the trimmed excerpt plus its viewport bounding box.
 */
export function useTextSelection(
  containerRef: RefObject<HTMLElement | null>,
  options: UseTextSelectionOptions = {},
): {
  selection: TextSelectionAnchor | null
  clearSelection: () => void
} {
  const { withinSelector, minLength = 2, disabled = false } = options
  const [selection, setSelection] = useState<TextSelectionAnchor | null>(null)

  const clearSelection = useCallback(() => {
    setSelection(null)
    try {
      window.getSelection()?.removeAllRanges()
    } catch {
      // Ignore selection clear failures
    }
  }, [])

  useEffect(() => {
    if (disabled) {
      setSelection(null)
      return
    }

    const readSelection = () => {
      const container = containerRef.current
      if (!container) return
      const sel = window.getSelection()
      if (!sel || sel.isCollapsed || sel.rangeCount === 0) {
        return
      }

      const rawText = sel.toString().replace(/\s+/g, ' ').trim()
      if (rawText.length < minLength) return

      const range = sel.getRangeAt(0)
      const common = range.commonAncestorContainer
      if (!container.contains(common)) return
      if (isInteractiveElement(sel.anchorNode) || isInteractiveElement(sel.focusNode)) return

      if (withinSelector) {
        const anchorEl =
          sel.anchorNode instanceof Element ? sel.anchorNode : sel.anchorNode?.parentElement
        const focusEl =
          sel.focusNode instanceof Element ? sel.focusNode : sel.focusNode?.parentElement
        if (!anchorEl?.closest(withinSelector) || !focusEl?.closest(withinSelector)) {
          return
        }
      }

      const rect = range.getBoundingClientRect()
      if (rect.width === 0 && rect.height === 0) return

      setSelection({
        text: rawText.slice(0, 1200),
        rect: {
          top: rect.top,
          bottom: rect.bottom,
          left: rect.left,
          right: rect.right,
          width: rect.width,
          height: rect.height,
        },
      })
    }

    const onMouseUp = (event: MouseEvent) => {
      const target = event.target instanceof Element ? event.target : null
      if (target?.closest('.selection-popover')) return
      window.requestAnimationFrame(readSelection)
    }

    const onMouseDown = (event: MouseEvent) => {
      const target = event.target instanceof Element ? event.target : null
      if (target?.closest('.selection-popover')) return
      setSelection(null)
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setSelection(null)
      }
    }

    document.addEventListener('mouseup', onMouseUp)
    document.addEventListener('mousedown', onMouseDown)
    document.addEventListener('keydown', onKeyDown)

    return () => {
      document.removeEventListener('mouseup', onMouseUp)
      document.removeEventListener('mousedown', onMouseDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [containerRef, disabled, minLength, withinSelector])

  return { selection, clearSelection }
}
