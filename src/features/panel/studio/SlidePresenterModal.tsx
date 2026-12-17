import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type DragEvent, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import {
  exportSlidesAsPptx,
  pickPptxSaveHandle,
  type PresentationTheme,
} from '../../../core/export/exportPptx'
import { parseMessageContent } from '../../../core/parsing/parseMessage'
import { applyDeckOps, editSlideWithAgent } from '../../../core/studio/editSlideWithAgent'
import {
  deleteStudioDeck,
  loadStudioDeck,
  saveOpenPresentation,
  saveStudioDeck,
  type PersistedPresentationSession,
} from '../../../core/studio/studioStorage'
import { clampPromptInput, validateUserPrompt } from '../../../core/utils/promptGuard'
import type { SlideItem } from '../../../core/studio/studioUtils'
import { FigureLightbox } from '../../common/FigureLightbox'
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  CheckIcon,
  CloseIcon,
  CopyIcon,
  DownloadIcon,
  FileIcon,
  PlusIcon,
  RefreshIcon,
  TrashIcon,
} from '../../common/Icons'
import { ContentBlocks } from '../../render/ContentBlocks'
import { useSessionState } from '../../SessionProvider'

const THEME_OPTIONS: Array<{ id: PresentationTheme; label: string }> = [
  { id: 'studio', label: 'App' },
  { id: 'paper', label: 'Paper' },
  { id: 'warm', label: 'Warm' },
  { id: 'ink', label: 'Ink' },
]

export interface SlidePresenterModalProps {
  sessionId?: string
  deckId?: string
  deckTitle: string
  slides: SlideItem[]
  initialUiState?: Partial<PersistedPresentationSession>
  onClose: () => void
}

function padNum(n: number): string {
  return String(n).padStart(2, '0')
}

/**
 * Full-screen 16:9 Editorial Presentation Viewer & Editor.
 *
 * Supports:
 * - Present Mode (clean 16:9 widescreen playback with App / Paper / Warm / Ink themes)
 * - Edit Mode (inline Title & Body editing, Add / Duplicate / Reorder / Delete slides,
 *   Attach / Remove slide images, Editable Speaker Notes, auto-saved to localStorage)
 * - 1-click native PowerPoint (.pptx) export of the current edited deck
 */
export function SlidePresenterModal({
  sessionId = '',
  deckId = '',
  deckTitle,
  slides: initialSlides,
  initialUiState,
  onClose,
}: SlidePresenterModalProps) {
  const { messages, model } = useSessionState()
  const [deckSlides, setDeckSlides] = useState<SlideItem[]>(initialSlides)
  const [index, setIndex] = useState(() => initialUiState?.slideIndex ?? 0)
  const [editMode, setEditMode] = useState(() => Boolean(initialUiState?.editMode))
  const [gridView, setGridView] = useState(false)
  const [showNotes, setShowNotes] = useState(() => Boolean(initialUiState?.showNotes))
  const [showRail, setShowRail] = useState(() => initialUiState?.showRail ?? true)
  const [theme, setTheme] = useState<PresentationTheme>(() => initialUiState?.theme ?? 'studio')
  const [isFullscreen, setIsFullscreen] = useState(false)
  const [elapsedSec, setElapsedSec] = useState(0)
  const [savingPptx, setSavingPptx] = useState(false)
  const [savedPptx, setSavedPptx] = useState(false)
  const [isDirty, setIsDirty] = useState(false)
  const [dragFromIdx, setDragFromIdx] = useState<number | null>(null)
  const [dropTarget, setDropTarget] = useState<{ idx: number; pos: 'above' | 'below' } | null>(null)
  const [agentPrompt, setAgentPrompt] = useState('')
  const [agentBusy, setAgentBusy] = useState(false)
  const [agentError, setAgentError] = useState<string | null>(null)
  const [agentStatus, setAgentStatus] = useState<string | null>(null)
  const [undoSnapshot, setUndoSnapshot] = useState<{ slides: SlideItem[]; index: number } | null>(
    null,
  )
  const [zoomedImg, setZoomedImg] = useState<string | null>(null)
  const [stageScale, setStageScale] = useState(0.76)
  const rootRef = useRef<HTMLDivElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const saveTimerRef = useRef<number | null>(null)

  // Real 16:9 1280×720 PowerPoint slide canvas scaling (zero scrollbars, exact slide proportions)
  useEffect(() => {
    if (gridView) return
    const el = stageRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const updateScale = () => {
      const availW = Math.max(320, el.clientWidth - 112)
      const availH = Math.max(180, el.clientHeight - 20)
      const next = Math.max(0.35, Math.min(1, availW / 1280, availH / 720))
      setStageScale((prev) => (Math.abs(prev - next) > 0.005 ? next : prev))
    }
    updateScale()
    const ro = new ResizeObserver(updateScale)
    ro.observe(el)
    return () => ro.disconnect()
  }, [gridView, showNotes, showRail, isFullscreen])

  // Subtle rehearsal clock while presenting
  useEffect(() => {
    const id = window.setInterval(() => {
      setElapsedSec((s) => s + 1)
    }, 1000)
    return () => window.clearInterval(id)
  }, [])

  // Persist open Presentation Mode UI state in IndexedDB so page refresh restores exact slide & mode
  useEffect(() => {
    if (!sessionId || !deckId || savingPptx) return
    void saveOpenPresentation(sessionId, {
      deckId,
      deckTitle,
      slideIndex: index,
      theme,
      editMode,
      showNotes,
      showRail,
    })
  }, [deckId, deckTitle, editMode, index, savingPptx, sessionId, showNotes, showRail, theme])

  // Hydrate saved deck asynchronously from IndexedDB
  useEffect(() => {
    if (!deckId) return
    let cancelled = false
    void loadStudioDeck(deckId).then((saved) => {
      if (cancelled || !saved || saved.length === 0) return
      setDeckSlides(saved)
      setIsDirty(true)
    })
    return () => {
      cancelled = true
    }
  }, [deckId])

  useEffect(() => {
    return () => {
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current)
      }
    }
  }, [])

  const safeIndex = deckSlides.length > 0 ? Math.min(index, deckSlides.length - 1) : 0
  const current = deckSlides[safeIndex] ?? null

  const persistSlidesAsync = useCallback(
    (next: SlideItem[], immediate = false) => {
      if (!deckId) return
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current)
        saveTimerRef.current = null
      }
      if (immediate) {
        void saveStudioDeck(deckId, next)
      } else {
        saveTimerRef.current = window.setTimeout(() => {
          saveTimerRef.current = null
          void saveStudioDeck(deckId, next)
        }, 220)
      }
    },
    [deckId],
  )

  const commitSlides = useCallback(
    (updater: (prev: SlideItem[]) => SlideItem[], immediate = true) => {
      setDeckSlides((prev) => {
        const next = updater(prev).map((s, i) => ({ ...s, index: i }))
        persistSlidesAsync(next, immediate)
        return next
      })
      setIsDirty(true)
    },
    [persistSlidesAsync],
  )

  const updateCurrentSlide = useCallback(
    (patch: Partial<SlideItem>, immediate = false) => {
      commitSlides(
        (prev) => prev.map((s, idx) => (idx === safeIndex ? { ...s, ...patch } : s)),
        immediate,
      )
    },
    [commitSlides, safeIndex],
  )

  const handleAddSlide = () => {
    const insertAt = safeIndex + 1
    commitSlides((prev) => {
      const next = [...prev]
      next.splice(insertAt, 0, {
        index: insertAt,
        title: `New Slide ${insertAt + 1}`,
        bodyMarkdown: '- Key point one\n- Key point two\n- Key point three',
        speakerNotes: '',
      })
      return next
    }, true)
    setIndex(insertAt)
    setEditMode(true)
  }

  const handleDuplicateSlide = useCallback(
    (targetIdx: number) => {
      const src = deckSlides[targetIdx]
      if (!src) return
      const insertAt = targetIdx + 1
      setUndoSnapshot({ slides: deckSlides.map((s) => ({ ...s })), index: safeIndex })
      commitSlides((prev) => {
        const next = [...prev]
        next.splice(insertAt, 0, {
          ...src,
          title: `${src.title} (Copy)`,
        })
        return next
      }, true)
      setIndex(insertAt)
    },
    [commitSlides, deckSlides, safeIndex],
  )

  const handleReorderSlide = (fromIdx: number, toIdx: number) => {
    if (fromIdx === toIdx || fromIdx < 0 || toIdx < 0 || fromIdx >= deckSlides.length) return
    const clampedTo = Math.min(deckSlides.length - 1, toIdx)
    if (fromIdx === clampedTo) return
    commitSlides((prev) => {
      const next = [...prev]
      const [moved] = next.splice(fromIdx, 1)
      next.splice(clampedTo, 0, moved)
      return next
    }, true)
    if (safeIndex === fromIdx) {
      setIndex(clampedTo)
    } else if (fromIdx < safeIndex && clampedTo >= safeIndex) {
      setIndex(safeIndex - 1)
    } else if (fromIdx > safeIndex && clampedTo <= safeIndex) {
      setIndex(safeIndex + 1)
    }
  }

  const handleThumbDragStart = (e: DragEvent<HTMLDivElement>, idx: number) => {
    setDragFromIdx(idx)
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData('text/plain', String(idx))
  }

  const handleThumbDragOver = (e: DragEvent<HTMLDivElement>, idx: number) => {
    if (dragFromIdx === null || dragFromIdx === idx) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
    const rect = e.currentTarget.getBoundingClientRect()
    const pos: 'above' | 'below' = e.clientY < rect.top + rect.height / 2 ? 'above' : 'below'
    if (dropTarget?.idx !== idx || dropTarget?.pos !== pos) {
      setDropTarget({ idx, pos })
    }
  }

  const handleThumbDrop = (e: DragEvent<HTMLDivElement>, idx: number) => {
    e.preventDefault()
    if (dragFromIdx === null) return
    const pos = dropTarget?.idx === idx ? dropTarget.pos : 'below'
    let dest = pos === 'above' ? idx : idx + 1
    if (dragFromIdx < dest) dest -= 1
    handleReorderSlide(dragFromIdx, dest)
    setDragFromIdx(null)
    setDropTarget(null)
  }

  const handleThumbDragEnd = () => {
    setDragFromIdx(null)
    setDropTarget(null)
  }

  const handleDeleteSlide = (targetIdx: number) => {
    if (deckSlides.length <= 1) return
    commitSlides((prev) => prev.filter((_, idx) => idx !== targetIdx), true)
    setIndex((i) => Math.max(0, Math.min(i, deckSlides.length - 2)))
  }

  const handleResetDeck = () => {
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current)
      saveTimerRef.current = null
    }
    void deleteStudioDeck(deckId)
    setDeckSlides(initialSlides)
    setIndex(0)
    setIsDirty(false)
  }

  const handleAttachImage = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        updateCurrentSlide({ imageSrc: reader.result }, true)
      }
    }
    reader.readAsDataURL(file)
  }

  const blocks = useMemo(
    () => (current ? parseMessageContent(current.bodyMarkdown) : []),
    [current],
  )

  const toggleFullscreen = useCallback(() => {
    const el = rootRef.current
    if (!el) return
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => undefined)
    } else if (el.requestFullscreen) {
      void el.requestFullscreen().catch(() => undefined)
    }
  }, [])

  const runAgentSlideEdit = async (instructionText: string) => {
    if (agentBusy || !current) return

    const check = validateUserPrompt(instructionText)
    if (!check.ok) {
      if (check.error) setAgentError(check.error)
      return
    }

    // Clear the input immediately on submit so it never stays stuck in the box
    setAgentPrompt('')
    setAgentBusy(true)
    setAgentError(null)
    setAgentStatus(null)

    const targetIdx = safeIndex
    const prevSlidesSnapshot = deckSlides.map((s) => ({ ...s }))

    try {
      const result = await editSlideWithAgent({
        instruction: check.sanitized,
        deckTitle,
        slides: deckSlides,
        activeIndex: targetIdx,
        messages,
        model,
      })

      const applied = applyDeckOps(deckSlides, result.ops, targetIdx)
      setUndoSnapshot({ slides: prevSlidesSnapshot, index: targetIdx })
      commitSlides(() => applied.slides, true)
      setIndex(applied.nextIndex)

      setAgentStatus(result.summary || 'Updated presentation')
      window.setTimeout(() => setAgentStatus(null), 2600)
    } catch (err) {
      setAgentError(err instanceof Error ? err.message : 'Could not complete that request.')
    } finally {
      setAgentBusy(false)
    }
  }

  const handleAgentSubmit = (e: FormEvent) => {
    e.preventDefault()
    void runAgentSlideEdit(agentPrompt)
  }

  const handleUndoAgentEdit = useCallback(() => {
    if (!undoSnapshot) return
    commitSlides(() => undoSnapshot.slides, true)
    setIndex(undoSnapshot.index)
    setUndoSnapshot(null)
    setAgentStatus('Reverted')
    window.setTimeout(() => setAgentStatus(null), 1800)
  }, [commitSlides, undoSnapshot])

  const handleSavePptx = async () => {
    if (savingPptx || deckSlides.length === 0) return

    // Open Save File Picker immediately on click so browser gesture activation is fresh
    const picked = await pickPptxSaveHandle(deckTitle)
    if (picked === 'aborted') return

    setSavingPptx(true)
    setAgentError(null)
    try {
      const ok = await exportSlidesAsPptx(deckTitle, deckSlides, theme, picked)
      if (ok) {
        setSavedPptx(true)
        window.setTimeout(() => setSavedPptx(false), 2200)
      }
    } catch (err) {
      setAgentError(err instanceof Error ? err.message : 'Could not save PowerPoint file.')
    } finally {
      setSavingPptx(false)
    }
  }

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement))
    document.addEventListener('fullscreenchange', onFsChange)
    return () => document.removeEventListener('fullscreenchange', onFsChange)
  }, [])

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      const isTyping = Boolean(
        target &&
          (target.tagName === 'INPUT' ||
            target.tagName === 'TEXTAREA' ||
            target.isContentEditable),
      )

      if (e.key === 'Escape') {
        if (zoomedImg) {
          e.preventDefault()
          setZoomedImg(null)
          return
        }
        if (gridView) {
          e.preventDefault()
          setGridView(false)
          return
        }
        if (isTyping) {
          target?.blur()
          return
        }
        // Never close Presentation Mode on Escape — users exit intentionally via the Close button
        return
      }

      // Ctrl+D / Cmd+D duplicates current slide (prevent browser Bookmark dialog)
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') {
        e.preventDefault()
        handleDuplicateSlide(safeIndex)
        return
      }

      if (isTyping) return

      // Ctrl+Z / Cmd+Z undoes last deck change when not typing
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && undoSnapshot) {
        e.preventDefault()
        handleUndoAgentEdit()
        return
      }

      if (e.key === 'ArrowRight' || e.key === ' ' || e.key === 'PageDown') {
        e.preventDefault()
        setIndex((i) => Math.min(deckSlides.length - 1, i + 1))
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        e.preventDefault()
        setIndex((i) => Math.max(0, i - 1))
      } else if (e.key === 'Home') {
        e.preventDefault()
        setIndex(0)
      } else if (e.key === 'End') {
        e.preventDefault()
        setIndex(deckSlides.length - 1)
      } else if (e.key.toLowerCase() === 'n') {
        setShowNotes((s) => !s)
      } else if (e.key.toLowerCase() === 'g') {
        setShowRail((r) => !r)
      } else if (e.key.toLowerCase() === 'o') {
        setGridView((v) => !v)
      } else if (e.key.toLowerCase() === 'e') {
        setGridView(false)
        setEditMode((m) => !m)
      } else if (e.key.toLowerCase() === 'f') {
        toggleFullscreen()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [
    deckSlides.length,
    gridView,
    handleDuplicateSlide,
    handleUndoAgentEdit,
    safeIndex,
    toggleFullscreen,
    undoSnapshot,
    zoomedImg,
  ])

  if (!current) return null

  const progressPct = Math.round(((safeIndex + 1) / deckSlides.length) * 100)
  const isCoverSlide =
    !editMode &&
    safeIndex === 0 &&
    deckSlides.length > 1 &&
    !current.imageSrc &&
    current.bodyMarkdown.length < 340 &&
    !blocks.some((b) => b.type === 'table' || b.type === 'mermaid' || b.type === 'chart')

  const hasVisualImage = Boolean(current.imageSrc)
  const hasProseOrBlocks = blocks.length > 0

  return createPortal(
    <div
      ref={rootRef}
      className="studio-presenter-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={`Presenting ${deckTitle}`}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        style={{ display: 'none' }}
        onChange={handleAttachImage}
      />

      {/* Top Bar */}
      <header className="studio-presenter-top">
        <div className="studio-presenter-title-wrap">
          <button
            type="button"
            className={`studio-presenter-hud-btn ${showRail ? 'is-active' : ''}`}
            onClick={() => setShowRail((r) => !r)}
            title="Toggle slide rail (G)"
            aria-label="Toggle slide rail"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
              <rect x="3" y="4" width="6" height="16" rx="1.2" />
              <rect x="12" y="4" width="9" height="16" rx="1.2" />
            </svg>
          </button>
          <button
            type="button"
            className={`studio-presenter-hud-btn ${gridView ? 'is-active' : ''}`}
            onClick={() => setGridView((v) => !v)}
            title="All slides grid view (O)"
            aria-label="All slides grid view"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
              <rect x="3" y="3" width="7" height="7" rx="1" />
              <rect x="14" y="3" width="7" height="7" rx="1" />
              <rect x="3" y="14" width="7" height="7" rx="1" />
              <rect x="14" y="14" width="7" height="7" rx="1" />
            </svg>
          </button>
          <span className="studio-presenter-kicker" title={deckTitle}>
            {deckTitle}
          </span>
          <span className="studio-presenter-counter">
            {padNum(safeIndex + 1)} / {padNum(deckSlides.length)}
          </span>
        </div>

        <div className="studio-presenter-top-actions">
          {/* Edit / Present Mode Switch */}
          <div className="studio-presenter-theme-group" role="group" aria-label="Presentation mode">
            <button
              type="button"
              className={`studio-presenter-theme-btn ${!editMode ? 'is-active' : ''}`}
              onClick={() => setEditMode(false)}
              title="View presentation (E)"
            >
              Present
            </button>
            <button
              type="button"
              className={`studio-presenter-theme-btn ${editMode ? 'is-active' : ''}`}
              onClick={() => setEditMode(true)}
              title="Edit slides (E)"
            >
              Edit
            </button>
          </div>

          <div className="studio-presenter-theme-group" role="group" aria-label="Slide theme">
            {THEME_OPTIONS.map((t) => (
              <button
                key={t.id}
                type="button"
                className={`studio-presenter-theme-btn ${theme === t.id ? 'is-active' : ''}`}
                onClick={() => setTheme(t.id)}
              >
                {t.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            className={`studio-presenter-pill ${showNotes ? 'is-active' : ''}`}
            onClick={() => setShowNotes((s) => !s)}
            title="Toggle speaker notes (N)"
          >
            <FileIcon size={12} />
            <span>Notes</span>
          </button>

          {isDirty ? (
            <button
              type="button"
              className="studio-presenter-hud-btn"
              onClick={handleResetDeck}
              title="Reset slides to original"
              aria-label="Reset slides to original"
            >
              <RefreshIcon size={13} />
            </button>
          ) : null}

          <button
            type="button"
            className="studio-presenter-pptx-btn"
            disabled={savingPptx}
            onClick={() => void handleSavePptx()}
            title="Save as editable PowerPoint (.pptx)"
          >
            {savedPptx ? <CheckIcon size={12} /> : <DownloadIcon size={12} />}
            <span>{savingPptx ? 'Saving…' : savedPptx ? 'Saved .pptx' : 'Save PowerPoint'}</span>
          </button>

          <button
            type="button"
            className={`studio-presenter-hud-btn ${isFullscreen ? 'is-active' : ''}`}
            onClick={toggleFullscreen}
            title={isFullscreen ? 'Exit fullscreen (F)' : 'Fullscreen (F)'}
            aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
          >
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="15 3 21 3 21 9" />
              <polyline points="9 21 3 21 3 15" />
              <line x1="21" y1="3" x2="14" y2="10" />
              <line x1="3" y1="21" x2="10" y2="14" />
            </svg>
          </button>

          <button
            type="button"
            className="studio-presenter-close"
            onClick={onClose}
            title="Exit presentation"
            aria-label="Exit presentation"
          >
            <CloseIcon size={15} />
          </button>
        </div>
      </header>

      {/* Main Workspace: Slide Rail + 16:9 Canvas */}
      <div className="studio-presenter-workspace">
        {showRail ? (
          <aside className="studio-presenter-rail" aria-label="Slide list">
            <button
              type="button"
              className="studio-presenter-add-slide-btn"
              onClick={handleAddSlide}
              title="Add a new slide after current"
            >
              <PlusIcon size={12} />
              <span>Add Slide</span>
            </button>

            <div className="studio-presenter-rail-list">
              {deckSlides.map((s, idx) => {
                const isDragging = dragFromIdx === idx
                const dropClass =
                  dropTarget?.idx === idx
                    ? dropTarget.pos === 'above'
                      ? 'is-drop-above'
                      : 'is-drop-below'
                    : ''
                return (
                  <div
                    key={idx}
                    draggable
                    onDragStart={(e) => handleThumbDragStart(e, idx)}
                    onDragOver={(e) => handleThumbDragOver(e, idx)}
                    onDrop={(e) => handleThumbDrop(e, idx)}
                    onDragEnd={handleThumbDragEnd}
                    className={`studio-presenter-thumb-wrap ${
                      idx === safeIndex ? 'is-active' : ''
                    } ${isDragging ? 'is-dragging' : ''} ${dropClass}`}
                  >
                    <button
                      type="button"
                      className="studio-presenter-thumb"
                      onClick={() => {
                        setIndex(idx)
                        setGridView(false)
                      }}
                    >
                      <span className="studio-presenter-thumb-top">
                        <span className="studio-presenter-thumb-num">{padNum(idx + 1)}</span>
                        <span
                          className="studio-presenter-thumb-grip"
                          title="Drag to reorder"
                          aria-hidden="true"
                        >
                          ⋮⋮
                        </span>
                      </span>
                      <span className="studio-presenter-thumb-title">
                        {s.title || 'Untitled slide'}
                      </span>
                    </button>
                    <div className="studio-presenter-thumb-actions">
                      <button
                        type="button"
                        className="studio-presenter-thumb-act"
                        onClick={() => handleDuplicateSlide(idx)}
                        title="Duplicate slide (Ctrl+D)"
                        aria-label="Duplicate slide"
                      >
                        <CopyIcon size={10} />
                      </button>
                      <button
                        type="button"
                        className="studio-presenter-thumb-act is-danger"
                        disabled={deckSlides.length <= 1}
                        onClick={() => handleDeleteSlide(idx)}
                        title="Delete slide"
                        aria-label="Delete slide"
                      >
                        <TrashIcon size={10} />
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
          </aside>
        ) : null}

        <div className="studio-presenter-stage-wrap">
          {gridView ? (
            <div className="studio-presenter-grid-wrap">
              <div className="studio-presenter-grid">
                {deckSlides.map((s, idx) => {
                  const isDragging = dragFromIdx === idx
                  const dropClass =
                    dropTarget?.idx === idx
                      ? dropTarget.pos === 'above'
                        ? 'is-drop-above'
                        : 'is-drop-below'
                      : ''
                  return (
                    <div
                      key={idx}
                      draggable
                      onDragStart={(e) => handleThumbDragStart(e, idx)}
                      onDragOver={(e) => handleThumbDragOver(e, idx)}
                      onDrop={(e) => handleThumbDrop(e, idx)}
                      onDragEnd={handleThumbDragEnd}
                      className={`studio-presenter-grid-card is-theme-${theme} ${
                        idx === safeIndex ? 'is-active' : ''
                      } ${isDragging ? 'is-dragging' : ''} ${dropClass}`}
                      onClick={() => {
                        setIndex(idx)
                        setGridView(false)
                      }}
                    >
                      <div className="studio-presenter-grid-head">
                        <span className="studio-presenter-grid-num">{padNum(idx + 1)}</span>
                        <div
                          className="studio-presenter-grid-acts"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            className="studio-presenter-thumb-act"
                            onClick={() => handleDuplicateSlide(idx)}
                            title="Duplicate slide (Ctrl+D)"
                            aria-label="Duplicate slide"
                          >
                            <CopyIcon size={11} />
                          </button>
                          <button
                            type="button"
                            className="studio-presenter-thumb-act is-danger"
                            disabled={deckSlides.length <= 1}
                            onClick={() => handleDeleteSlide(idx)}
                            title="Delete slide"
                            aria-label="Delete slide"
                          >
                            <TrashIcon size={11} />
                          </button>
                        </div>
                      </div>
                      <h3 className="studio-presenter-grid-title">{s.title || 'Untitled slide'}</h3>
                      <p className="studio-presenter-grid-preview">
                        {(s.bodyMarkdown || '').replace(/```[\s\S]*?```/g, '[Visual diagram]').replace(/[#*_`]/g, '').slice(0, 150)}
                      </p>
                    </div>
                  )
                })}
              </div>
            </div>
          ) : (
            <div ref={stageRef} className="studio-presenter-stage">
              {deckSlides.length > 1 && !editMode ? (
                <button
                  type="button"
                  className="studio-presenter-edge-nav is-prev"
                  disabled={safeIndex <= 0}
                  onClick={() => setIndex((i) => Math.max(0, i - 1))}
                  title="Previous slide (←)"
                  aria-label="Previous slide"
                >
                  <ArrowLeftIcon size={16} />
                </button>
              ) : null}

              <div
                className="studio-presenter-canvas-shell"
                style={{
                  width: `${Math.round(1280 * stageScale)}px`,
                  height: `${Math.round(720 * stageScale)}px`,
                }}
              >
                <article
                  key={`${safeIndex}-${editMode ? 'edit' : 'view'}`}
                  className={`studio-presenter-canvas is-theme-${theme} ${isCoverSlide ? 'is-cover' : ''} ${editMode ? 'is-editing' : ''}`}
                  style={{
                    transform: `scale(${stageScale})`,
                  }}
                >
              <div className="studio-presenter-canvas-inner">
                <div className="studio-presenter-canvas-head">
                  <div className="studio-presenter-head-row">
                    <span className="studio-presenter-slide-kicker">
                      {isCoverSlide ? deckTitle : `Slide ${padNum(safeIndex + 1)}`}
                    </span>
                    {editMode ? (
                      <div className="studio-presenter-edit-tools">
                        <button
                          type="button"
                          className="studio-presenter-mini-btn"
                          onClick={() => fileInputRef.current?.click()}
                        >
                          {current.imageSrc ? 'Replace Image' : '+ Add Image'}
                        </button>
                        {current.imageSrc ? (
                          <button
                            type="button"
                            className="studio-presenter-mini-btn is-danger"
                            onClick={() => updateCurrentSlide({ imageSrc: undefined }, true)}
                          >
                            Remove Image
                          </button>
                        ) : null}
                      </div>
                    ) : null}
                  </div>

                  {editMode ? (
                    <input
                      type="text"
                      className="studio-presenter-title-input"
                      value={current.title}
                      onChange={(e) => updateCurrentSlide({ title: e.target.value })}
                      placeholder="Slide title…"
                      aria-label="Slide title"
                    />
                  ) : (
                    <h1
                      className="studio-presenter-slide-title"
                      onDoubleClick={() => setEditMode(true)}
                      title="Double-click to edit slide"
                    >
                      {current.title}
                    </h1>
                  )}
                </div>

                {!isCoverSlide ? <div className="studio-presenter-rule" aria-hidden="true" /> : null}

                {editMode ? (
                  <div
                    className={`studio-presenter-edit-body ${current.imageSrc ? 'is-two-col' : ''}`}
                  >
                    <textarea
                      className="studio-presenter-body-textarea"
                      value={current.bodyMarkdown}
                      onChange={(e) => updateCurrentSlide({ bodyMarkdown: e.target.value })}
                      placeholder="Write bullets (- Point one), paragraphs, or Markdown tables…"
                      aria-label="Slide content"
                    />
                    {current.imageSrc ? (
                      <div className="studio-presenter-slide-media">
                        <button
                          type="button"
                          className="studio-presenter-slide-img-btn"
                          onClick={() => setZoomedImg(current.imageSrc ?? null)}
                          title="Click to zoom image"
                        >
                          <img
                            src={current.imageSrc}
                            alt={current.title}
                            className="studio-presenter-slide-img"
                          />
                        </button>
                      </div>
                    ) : null}
                  </div>
                ) : (
                  <div className="studio-presenter-slide-body-viewport">
                    <div
                      className={`studio-presenter-slide-body ${
                        hasVisualImage && hasProseOrBlocks ? 'is-two-col' : ''
                      }`}
                    >
                      {hasProseOrBlocks ? (
                        <div className="studio-presenter-slide-content">
                          <ContentBlocks blocks={blocks} streaming={false} />
                        </div>
                      ) : null}
                      {current.imageSrc ? (
                        <div className="studio-presenter-slide-media">
                          <button
                            type="button"
                            className="studio-presenter-slide-img-btn"
                            onClick={() => setZoomedImg(current.imageSrc ?? null)}
                            title="Click to zoom image"
                          >
                            <img
                              src={current.imageSrc}
                              alt={current.title}
                              className="studio-presenter-slide-img"
                            />
                          </button>
                        </div>
                      ) : null}
                    </div>
                  </div>
                )}

                  <footer className="studio-presenter-canvas-foot">
                    <span>{deckTitle}</span>
                    <span className="studio-presenter-canvas-folio">
                      {padNum(safeIndex + 1)} / {padNum(deckSlides.length)}
                    </span>
                  </footer>
                </div>
              </article>
              </div>

            {deckSlides.length > 1 && !editMode ? (
              <button
                type="button"
                className="studio-presenter-edge-nav is-next"
                disabled={safeIndex >= deckSlides.length - 1}
                onClick={() => setIndex((i) => Math.min(deckSlides.length - 1, i + 1))}
                title="Next slide (→ or Space)"
                aria-label="Next slide"
              >
                <ArrowRightIcon size={16} />
              </button>
            ) : null}
          </div>
          )}

          {/* Presentation Copilot Bar (exact width matched to 1280×720 scaled slide) */}
          <form className="studio-presenter-agent-bar" onSubmit={handleAgentSubmit}>
            <div
              className="studio-presenter-agent-input-wrap"
              style={{ width: `${Math.round(1280 * stageScale)}px` }}
            >
              <input
                type="text"
                className="studio-presenter-agent-input"
                value={agentPrompt}
                onChange={(e) => {
                  setAgentPrompt(clampPromptInput(e.target.value))
                  if (agentError) setAgentError(null)
                }}
                placeholder={
                  agentBusy
                    ? 'Updating presentation…'
                    : 'Ask to edit any slide or the whole deck (e.g. "tighten slides 1–3", "add a closing slide")…'
                }
                disabled={agentBusy || savingPptx}
                aria-label="Ask presentation assistant"
              />
              {agentError ? (
                <span className="studio-presenter-agent-pill is-err" title={agentError}>
                  {agentError}
                </span>
              ) : agentStatus ? (
                <span className="studio-presenter-agent-pill is-ok">{agentStatus}</span>
              ) : null}
              {undoSnapshot && !agentBusy ? (
                <button
                  type="button"
                  className="studio-presenter-agent-undo"
                  onClick={handleUndoAgentEdit}
                  title="Undo last change (Ctrl+Z)"
                >
                  Undo
                </button>
              ) : null}
              <button
                type="submit"
                className="studio-presenter-agent-send"
                disabled={agentBusy || savingPptx || !agentPrompt.trim()}
              >
                {agentBusy ? 'Working…' : 'Send'}
              </button>
            </div>
          </form>

          {showNotes ? (
            <div className="studio-presenter-notes">
              <div className="studio-presenter-notes-head">
                <span className="studio-presenter-notes-label">Speaker Notes</span>
                <button
                  type="button"
                  className="studio-presenter-notes-close"
                  onClick={() => setShowNotes(false)}
                  aria-label="Hide speaker notes"
                >
                  <CloseIcon size={12} />
                </button>
              </div>
              <textarea
                className="studio-presenter-notes-input"
                value={current.speakerNotes}
                onChange={(e) => updateCurrentSlide({ speakerNotes: e.target.value })}
                placeholder="Add speaker notes for this slide (included in PowerPoint Presenter View)…"
                rows={2}
              />
            </div>
          ) : null}
        </div>
      </div>

      {/* Bottom Progress & Navigation */}
      <footer className="studio-presenter-foot">
        <div className="studio-presenter-progress">
          <div className="studio-presenter-progress-fill" style={{ width: `${progressPct}%` }} />
        </div>
        <div className="studio-presenter-nav">
          <button
            type="button"
            className="studio-presenter-nav-btn"
            disabled={safeIndex <= 0}
            onClick={() => setIndex((i) => Math.max(0, i - 1))}
            title="Previous slide (←)"
          >
            <ArrowLeftIcon size={13} />
            <span>Previous</span>
          </button>

          <div className="studio-presenter-dots">
            {deckSlides.map((s, idx) => (
              <button
                key={idx}
                type="button"
                className={`studio-presenter-dot ${idx === safeIndex ? 'is-active' : ''}`}
                onClick={() => setIndex(idx)}
                title={`${padNum(idx + 1)}. ${s.title}`}
                aria-label={`Go to slide ${idx + 1}`}
              />
            ))}
          </div>

          <div className="studio-presenter-foot-right">
            <button
              type="button"
              className="studio-presenter-timer"
              onClick={() => setElapsedSec(0)}
              title="Presentation timer — click to reset"
            >
              {padNum(Math.floor(elapsedSec / 60))}:{padNum(elapsedSec % 60)}
            </button>
            <button
              type="button"
              className="studio-presenter-nav-btn is-primary"
              disabled={safeIndex >= deckSlides.length - 1}
              onClick={() => setIndex((i) => Math.min(deckSlides.length - 1, i + 1))}
              title="Next slide (→ or Space)"
            >
              <span>Next</span>
              <ArrowRightIcon size={13} />
            </button>
          </div>
        </div>
      </footer>

      <FigureLightbox
        src={zoomedImg}
        title={current.title || deckTitle}
        onClose={() => setZoomedImg(null)}
      />
    </div>,
    document.body,
  )
}
