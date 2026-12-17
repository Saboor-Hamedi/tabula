import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { BUSINESS_PLAYBOOKS } from '../../core/agent/playbooks'
import { buildSampleDatasetFile, SAMPLE_DATASETS } from '../../core/data/sampleDatasets'
import { openPricingModal } from '../../core/supabase/usage'
import {
  ActivityIcon,
  BarChartIcon,
  DatabaseIcon,
  FileIcon,
  GlobeIcon,
  MoonIcon,
  PlusIcon,
  SearchIcon,
  SheetIcon,
  SidebarIcon,
  SparklesIcon,
  SunIcon,
} from './Icons'
import { useTheme } from './useTheme'
import { useSessionActions, useSessionState } from '../SessionProvider'

interface PaletteItem {
  id: string
  group: 'Actions' | 'Playbooks' | 'Sessions' | 'Sample Data'
  label: string
  hint?: string
  icon: ReactNode
  run: () => void
}

export interface CommandPaletteProps {
  open: boolean
  onClose: () => void
  onOpenShortcuts?: () => void
}

export function CommandPalette({ open, onClose, onOpenShortcuts }: CommandPaletteProps) {
  const { sessions, activeSession } = useSessionState()
  const {
    selectSession,
    newChat,
    sendMessage,
    uploadFiles,
    openSpreadsheet,
    toggleSidebar,
    openPanel,
    closePanel,
  } = useSessionActions()
  const { panelOpen } = useSessionState()
  const { theme, toggleTheme } = useTheme()
  const [query, setQuery] = useState('')
  const [activeIdx, setActiveIdx] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const savedFocusRef = useRef<{
    element: HTMLElement
    selectionStart: number | null
    selectionEnd: number | null
  } | null>(null)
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
      wasOpenRef.current = true
      setQuery('')
      setActiveIdx(0)
      const frame = window.requestAnimationFrame(() => inputRef.current?.focus())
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

  const items = useMemo<PaletteItem[]>(() => {
    const list: PaletteItem[] = []
    const userTables = (activeSession?.tables ?? []).filter((t) => !t.generated)

    // Quick workspace actions
    list.push({
      id: 'act-new-session',
      group: 'Actions',
      label: 'New session',
      hint: 'Ctrl + Shift + O',
      icon: <PlusIcon size={14} />,
      run: () => newChat(),
    })

    if (activeSession && userTables.length > 0) {
      list.push({
        id: 'act-open-excel',
        group: 'Actions',
        label: `Open "${activeSession.fileName}" in Excel`,
        hint: `${userTables.length} sheet${userTables.length === 1 ? '' : 's'}`,
        icon: <SheetIcon size={14} />,
        run: () =>
          openSpreadsheet({
            kind: 'session',
            title: activeSession.fileName,
            schemaName: activeSession.schemaName,
            tables: userTables,
            initialTableName: userTables[0]?.name,
          }),
      })
    }

    list.push({
      id: 'act-toggle-sidebar',
      group: 'Actions',
      label: 'Toggle left sidebar',
      hint: 'Sources & sessions',
      icon: <SidebarIcon size={14} />,
      run: () => toggleSidebar(),
    })

    list.push({
      id: 'act-toggle-studio',
      group: 'Actions',
      label: panelOpen ? 'Close Studio panel' : 'Open Studio panel',
      hint: 'Data · Notes · Activity',
      icon: <ActivityIcon size={14} />,
      run: () => (panelOpen ? closePanel() : openPanel('studio')),
    })

    list.push({
      id: 'act-theme',
      group: 'Actions',
      label: theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode',
      hint: 'Appearance',
      icon: theme === 'dark' ? <SunIcon size={14} /> : <MoonIcon size={14} />,
      run: () => toggleTheme(),
    })

    list.push({
      id: 'act-pricing',
      group: 'Actions',
      label: 'Plans & Upgrade to Pro',
      hint: 'Billing',
      icon: <SparklesIcon size={14} />,
      run: () => openPricingModal('upgrade'),
    })

    if (onOpenShortcuts) {
      list.push({
        id: 'act-shortcuts',
        group: 'Actions',
        label: 'Keyboard shortcuts',
        hint: 'Ctrl + ?',
        icon: <SearchIcon size={14} />,
        run: () => onOpenShortcuts(),
      })
    }

    // 1-Click Business Playbooks
    for (const pb of BUSINESS_PLAYBOOKS) {
      const Icon =
        pb.icon === 'sales'
          ? BarChartIcon
          : pb.icon === 'competitor' || pb.icon === 'trends'
            ? GlobeIcon
            : pb.icon === 'brief'
              ? FileIcon
              : SparklesIcon
      list.push({
        id: `pb-${pb.id}`,
        group: 'Playbooks',
        label: pb.title,
        hint: pb.subtitle,
        icon: <Icon size={14} />,
        run: () =>
          void sendMessage(
            pb.buildPrompt({
              fileName: activeSession?.fileName,
              tableCount: userTables.length || 1,
            }),
          ),
      })
    }

    // Sessions
    for (const session of sessions.slice(0, 12)) {
      list.push({
        id: `sess-${session.id}`,
        group: 'Sessions',
        label: session.fileName,
        hint: session.id === activeSession?.id ? 'Active' : 'Switch session',
        icon: <DatabaseIcon size={14} />,
        run: () => selectSession(session.id),
      })
    }

    // Sample Datasets
    for (const sample of SAMPLE_DATASETS) {
      list.push({
        id: `sample-${sample.id}`,
        group: 'Sample Data',
        label: `Load ${sample.shortLabel} sample`,
        hint: sample.fileName,
        icon: <DatabaseIcon size={14} />,
        run: () => void uploadFiles([buildSampleDatasetFile(sample.id)]),
      })
    }

    return list
  }, [
    activeSession,
    sessions,
    panelOpen,
    theme,
    newChat,
    openSpreadsheet,
    toggleSidebar,
    openPanel,
    closePanel,
    toggleTheme,
    sendMessage,
    selectSession,
    uploadFiles,
    onOpenShortcuts,
  ])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return items
    return items.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.group.toLowerCase().includes(q) ||
        (item.hint?.toLowerCase().includes(q) ?? false),
    )
  }, [items, query])

  useEffect(() => {
    setActiveIdx(0)
  }, [query])

  useEffect(() => {
    if (!open) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onClose()
      } else if (event.key === 'ArrowDown') {
        event.preventDefault()
        setActiveIdx((prev) => (filtered.length > 0 ? (prev + 1) % filtered.length : 0))
      } else if (event.key === 'ArrowUp') {
        event.preventDefault()
        setActiveIdx((prev) =>
          filtered.length > 0 ? (prev - 1 + filtered.length) % filtered.length : 0,
        )
      } else if (event.key === 'Enter' && filtered[activeIdx]) {
        event.preventDefault()
        const target = filtered[activeIdx]
        onClose()
        target.run()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [open, filtered, activeIdx, onClose])

  if (!open) return null

  const groups: PaletteItem['group'][] = ['Actions', 'Playbooks', 'Sessions', 'Sample Data']
  let flatIndex = -1

  const modal = (
    <div className="cmd-palette-backdrop" onMouseDown={onClose} role="presentation">
      <div
        className="cmd-palette-card"
        role="dialog"
        aria-modal="true"
        aria-label="Workspace command palette"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="cmd-palette-input-row">
          <SearchIcon size={15} />
          <input
            ref={inputRef}
            type="search"
            className="cmd-palette-input"
            placeholder="Jump to a session, playbook, sample dataset, or action…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Search commands"
          />
          <kbd className="cmd-palette-kbd">Esc</kbd>
        </div>

        <div className="cmd-palette-list" role="listbox">
          {filtered.length === 0 ? (
            <div className="cmd-palette-empty">No matching commands</div>
          ) : (
            groups.map((groupName) => {
              const groupItems = filtered.filter((i) => i.group === groupName)
              if (groupItems.length === 0) return null
              return (
                <div key={groupName} className="cmd-palette-group">
                  <div className="cmd-palette-group-label">{groupName}</div>
                  {groupItems.map((item) => {
                    flatIndex += 1
                    const idx = flatIndex
                    const isSelected = idx === activeIdx
                    return (
                      <button
                        key={item.id}
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        className={`cmd-palette-item ${isSelected ? 'is-active' : ''}`}
                        onMouseEnter={() => setActiveIdx(idx)}
                        onClick={() => {
                          onClose()
                          item.run()
                        }}
                      >
                        <span className="cmd-palette-item-icon" aria-hidden="true">
                          {item.icon}
                        </span>
                        <span className="cmd-palette-item-label">{item.label}</span>
                        {item.hint ? (
                          <span className="cmd-palette-item-hint">{item.hint}</span>
                        ) : null}
                      </button>
                    )
                  })}
                </div>
              )
            })
          )}
        </div>
      </div>
    </div>
  )

  return typeof document !== 'undefined' ? createPortal(modal, document.body) : modal
}
