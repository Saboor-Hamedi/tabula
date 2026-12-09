import { useEffect } from 'react'

interface ShortcutActions {
  exportTranscript: () => void
  toggleSidebar?: () => void
  togglePanel?: () => void
  openSettings?: () => void
  newChat?: () => void
}

/** Global power shortcuts that stay out of the way while typing. */
export function useKeyboardShortcuts({
  exportTranscript,
  toggleSidebar,
  togglePanel,
  openSettings,
  newChat,
}: ShortcutActions): void {
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const modifier = event.metaKey || event.ctrlKey

      // Escape key to blur active input or close sheets
      if (event.key === 'Escape' && !modifier) {
        const active = document.activeElement
        if (active instanceof HTMLElement && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')) {
          active.blur()
        }
        return
      }

      if (!modifier) return

      // Toggle right Studio / Inspector panel: Ctrl + \ or Cmd + \
      if (event.key === '\\' && togglePanel) {
        event.preventDefault()
        togglePanel()
        return
      }

      // Toggle right Studio / Inspector sidebar: Ctrl + Shift + B or Cmd + Shift + B
      if (event.shiftKey && event.key.toLowerCase() === 'b' && togglePanel) {
        event.preventDefault()
        togglePanel()
        return
      }

      // Toggle left dataset sidebar: Ctrl + B or Cmd + B
      if (!event.shiftKey && event.key.toLowerCase() === 'b' && toggleSidebar) {
        event.preventDefault()
        toggleSidebar()
        return
      }

      // Open Settings: Ctrl + , or Cmd + ,
      if (event.key === ',' && openSettings) {
        event.preventDefault()
        openSettings()
        return
      }

      // Focus responses pane for keyboard arrow scrolling: Ctrl + Shift + L or Cmd + Shift + L
      if (event.shiftKey && event.key.toLowerCase() === 'l') {
        const transcript = document.querySelector<HTMLElement>('.chat-scroll')
        if (!transcript) return
        event.preventDefault()
        transcript.focus({ preventScroll: true })
        return
      }

      // Focus composer: Ctrl + L or Cmd + L
      if (!event.shiftKey && event.key.toLowerCase() === 'l') {
        const composer = document.querySelector<HTMLTextAreaElement>('.composer-textarea')
        if (!composer) return
        event.preventDefault()
        composer.focus()
        const end = composer.value.length
        try {
          composer.setSelectionRange(end, end)
        } catch {
          // ignore if selection range unsupported
        }
        return
      }

      // Quick new session: Ctrl + Shift + O or Cmd + Shift + O (focuses composer ready to type)
      if (event.shiftKey && event.key.toLowerCase() === 'o' && newChat) {
        event.preventDefault()
        newChat()
        window.requestAnimationFrame(() => {
          const composer = document.querySelector<HTMLTextAreaElement>('.composer-textarea')
          if (!composer) return
          composer.focus()
          const end = composer.value.length
          try {
            composer.setSelectionRange(end, end)
          } catch {
            // ignore
          }
        })
        return
      }

      // Quick export transcript: Ctrl + Shift + E
      if (event.shiftKey && event.key.toLowerCase() === 'e') {
        event.preventDefault()
        exportTranscript()
      }
    }

    window.addEventListener('keydown', handleKeyDown, true)
    return () => window.removeEventListener('keydown', handleKeyDown, true)
  }, [exportTranscript, toggleSidebar, togglePanel, openSettings, newChat])
}
