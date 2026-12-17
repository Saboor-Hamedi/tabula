import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type DragEvent, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import {
  exportSlidesAsPptx,
  pickPptxSaveHandle,
  type PresentationTheme,
} from '../../../core/export/exportPptx'
import { exportSlidesAsPdf, pickSlidesPdfSaveHandle } from '../../../core/export/exportSlidesPdf'
import { parseMessageContent } from '../../../core/parsing/parseMessage'
import { applyDeckOps, editSlideWithAgent } from '../../../core/studio/editSlideWithAgent'
import {
  analyzeSlideLayout,
  type ResolvedLayoutKind,
  type ResolvedSlideLayout,
  type SlideLayoutType,
} from '../../../core/studio/slideLayouts'

const LAYOUT_BADGE_LABELS: Record<ResolvedLayoutKind, string> = {
  cover: 'Cover',
  'section-divider': 'Section',
  'kpi-grid': 'KPI',
  'big-stat': 'Stat',
  'cards-grid': 'Cards',
  timeline: 'Timeline',
  comparison: 'Compare',
  quote: 'Quote',
  'split-visual': 'Visual',
  'split-visual-left': 'Visual',
  table: 'Table',
  standard: 'Editorial',
}

const layoutCache = new WeakMap<SlideItem, { key: string; layout: ResolvedSlideLayout }>()
import { sanitizeSlideItem, validateSlideImageFile } from '../../../core/studio/slideSecurity'
import {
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
  TrashIcon,
} from '../../common/Icons'
import { useSessionState } from '../../SessionProvider'
import { SlideLayoutCanvas } from './SlideLayoutCanvas'
import { SlideTemplateDrawer, type TemplateApplyScope } from './SlideTemplateDrawer'

export interface SlidePresenterModalProps {
  sessionId?: string
  deckId?: string
  deckTitle: string
  slides: SlideItem[]
  initialUiState?: Partial<PersistedPresentationSession>
  onClose: () => void
}

const MAX_UNDO_HISTORY = 30

interface DeckSnapshot {
  slides: SlideItem[]
  index: number
}

function MiniSlidePreview({
  kind,
  hasVisual,
  imageSrc,
}: {
  kind: ResolvedLayoutKind
  hasVisual: boolean
  imageSrc?: string
}) {
  if (kind === 'cover' || kind === 'section-divider') {
    return (
      <div className={`studio-mini-canvas ${kind === 'section-divider' ? 'is-tinted' : ''}`} aria-hidden="true">
        <span className="studio-mini-bar-left" />
        <span className="studio-mini-line is-title" />
        <span className="studio-mini-line is-sub" />
      </div>
    )
  }
  if (kind === 'kpi-grid' || kind === 'cards-grid') {
    return (
      <div className="studio-mini-canvas is-cards" aria-hidden="true">
        <span className="studio-mini-card" />
        <span className="studio-mini-card" />
        <span className="studio-mini-card" />
      </div>
    )
  }
  if (kind === 'comparison' || kind === 'big-stat') {
    return (
      <div className="studio-mini-canvas is-two" aria-hidden="true">
        <span className="studio-mini-card is-accent" />
        <span className="studio-mini-card" />
      </div>
    )
  }
  if (kind === 'timeline') {
    return (
      <div className="studio-mini-canvas is-timeline" aria-hidden="true">
        <span className="studio-mini-dot" />
        <span className="studio-mini-dot" />
        <span className="studio-mini-dot" />
      </div>
    )
  }
  if (kind === 'quote') {
    return (
      <div className="studio-mini-canvas is-quote" aria-hidden="true">
        <span className="studio-mini-quote-box" />
      </div>
    )
  }
  if (kind === 'table') {
    return (
      <div className="studio-mini-canvas is-table" aria-hidden="true">
        <span className="studio-mini-row is-head" />
        <span className="studio-mini-row" />
        <span className="studio-mini-row" />
      </div>
    )
  }
  if (hasVisual) {
    return (
      <div className="studio-mini-canvas is-split" aria-hidden="true">
        <div className="studio-mini-lines">
          <span className="studio-mini-line" />
          <span className="studio-mini-line is-short" />
        </div>
        {imageSrc ? (
          <img src={imageSrc} alt="" className="studio-mini-img" />
        ) : (
          <span className="studio-mini-visual-box" />
        )}
      </div>
    )
  }
  return (
    <div className="studio-mini-canvas is-prose" aria-hidden="true">
      <span className="studio-mini-line" />
      <span className="studio-mini-line is-short" />
      <span className="studio-mini-line is-med" />
    </div>
  )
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
  const [sourceEditMode, setSourceEditMode] = useState(false)
  const [showDesignDrawer, setShowDesignDrawer] = useState(false)
  const [templateScope, setTemplateScope] = useState<TemplateApplyScope>('all')
  const [gridView, setGridView] = useState(false)
  const [showNotes, setShowNotes] = useState(() => Boolean(initialUiState?.showNotes))
  const [showRail, setShowRail] = useState(() => initialUiState?.showRail ?? true)
  const [theme, setTheme] = useState<PresentationTheme>(() => initialUiState?.theme ?? 'studio')
  const [isFullscreen, setIsFullscreen] = useState(false)
  const [fsHudVisible, setFsHudVisible] = useState(true)
  const [laserOn, setLaserOn] = useState(false)
  const [laserPos, setLaserPos] = useState<{ x: number; y: number } | null>(null)
  const [elapsedSec, setElapsedSec] = useState(0)
  const [savingPptx, setSavingPptx] = useState(false)
  const [savedPptx, setSavedPptx] = useState(false)
  const [savingPdf, setSavingPdf] = useState(false)
  const [savedPdf, setSavedPdf] = useState(false)
  const [dragFromIdx, setDragFromIdx] = useState<number | null>(null)
  const [dropTarget, setDropTarget] = useState<{ idx: number; pos: 'above' | 'below' } | null>(null)
  const [agentPrompt, setAgentPrompt] = useState('')
  const [agentBusy, setAgentBusy] = useState(false)
  const [agentError, setAgentError] = useState<string | null>(null)
  const [agentStatus, setAgentStatus] = useState<string | null>(null)
  const [historyPast, setHistoryPast] = useState<DeckSnapshot[]>([])
  const [historyFuture, setHistoryFuture] = useState<DeckSnapshot[]>([])
  const [zoomedImg, setZoomedImg] = useState<string | null>(null)
  const [stageScale, setStageScale] = useState(0.76)
  const rootRef = useRef<HTMLDivElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const saveTimerRef = useRef<number | null>(null)
  const fsHudTimerRef = useRef<number | null>(null)
  const lastHistoryPushRef = useRef<number>(0)

  // Real 16:9 1280×720 PowerPoint slide canvas scaling (zero scrollbars, exact slide proportions)
  useEffect(() => {
    if (gridView) return
    const el = stageRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const updateScale = () => {
      const padX = isFullscreen ? 24 : 112
      const padY = isFullscreen ? 24 : 20
      const availW = Math.max(320, el.clientWidth - padX)
      const availH = Math.max(180, el.clientHeight - padY)
      const maxScale = isFullscreen ? 1.6 : 1
      const next = Math.max(0.35, Math.min(maxScale, availW / 1280, availH / 720))
      setStageScale((prev) => (Math.abs(prev - next) > 0.005 ? next : prev))
    }
    updateScale()
    const ro = new ResizeObserver(updateScale)
    ro.observe(el)
    return () => ro.disconnect()
  }, [editMode, gridView, showDesignDrawer, showNotes, showRail, isFullscreen])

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
      setDeckSlides(saved.map(sanitizeSlideItem))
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
    (
      updater: (prev: SlideItem[]) => SlideItem[],
      immediate = true,
      recordHistory: boolean | 'debounced' = true,
    ) => {
      setDeckSlides((prev) => {
        if (recordHistory) {
          const now = Date.now()
          const shouldPush =
            recordHistory === true || now - lastHistoryPushRef.current > 1100
          if (shouldPush) {
            lastHistoryPushRef.current = now
            const snap: DeckSnapshot = { slides: prev.map((s) => ({ ...s })), index: safeIndex }
            setHistoryPast((past) => [...past.slice(-(MAX_UNDO_HISTORY - 1)), snap])
            setHistoryFuture([])
          }
        }
        const next = updater(prev).map((s, i) => ({ ...s, index: i }))
        persistSlidesAsync(next, immediate)
        return next
      })
    },
    [persistSlidesAsync, safeIndex],
  )

  const updateCurrentSlide = useCallback(
    (patch: Partial<SlideItem>, immediate = false) => {
      commitSlides(
        (prev) => prev.map((s, idx) => (idx === safeIndex ? { ...s, ...patch } : s)),
        immediate,
        immediate ? true : 'debounced',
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
    [commitSlides, deckSlides],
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

  const handleAttachImage = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    const check = validateSlideImageFile(file)
    if (!check.ok) {
      setAgentError(check.error || 'Unsupported image file.')
      return
    }
    setAgentError(null)
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        updateCurrentSlide({ imageSrc: reader.result }, true)
      }
    }
    reader.readAsDataURL(file)
  }

  const handleTryTemplate = useCallback(
    (nextLayout: SlideLayoutType) => {
      if (!current) return
      const resolved = nextLayout === 'auto' ? undefined : nextLayout
      if (templateScope === 'all') {
        // Apply this single template cleanly across ALL slides without touching any text/data/images
        commitSlides((prev) => prev.map((s) => ({ ...s, layout: resolved })), true)
      } else {
        // Apply only to the currently selected slide
        updateCurrentSlide({ layout: resolved }, true)
      }
    },
    [commitSlides, current, templateScope, updateCurrentSlide],
  )

  const blocks = useMemo(
    () => (current ? parseMessageContent(current.bodyMarkdown) : []),
    [current],
  )

  const resolvedLayouts = useMemo<ResolvedSlideLayout[]>(() => {
    const out: ResolvedSlideLayout[] = []
    const total = deckSlides.length
    for (let i = 0; i < total; i++) {
      const slide = deckSlides[i]
      const prevKind = i > 0 ? out[i - 1].kind : null
      const cacheKey = `${i}:${total}:${prevKind ?? ''}`
      const hit = layoutCache.get(slide)
      if (hit && hit.key === cacheKey) {
        out.push(hit.layout)
      } else {
        const computed = analyzeSlideLayout(slide, i, total, prevKind)
        layoutCache.set(slide, { key: cacheKey, layout: computed })
        out.push(computed)
      }
    }
    return out
  }, [deckSlides])

  const currentLayout = resolvedLayouts[safeIndex] ?? null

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

    try {
      const result = await editSlideWithAgent({
        instruction: check.sanitized,
        deckTitle,
        slides: deckSlides,
        activeIndex: targetIdx,
        activeTheme: theme,
        resolvedLayoutKinds: resolvedLayouts.map((l) => l.kind),
        messages,
        model,
      })

      const applied = applyDeckOps(deckSlides, result.ops, targetIdx)
      commitSlides(() => applied.slides, true)
      setIndex(applied.nextIndex)
      if (applied.theme) {
        setTheme(applied.theme)
      }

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

  const handleAutoPolishDeck = () => {
    void runAgentSlideEdit(
      'Polish every slide in this deck so it fits cleanly with zero text overflow or clipping: tighten wordy paragraphs into concise scannable points, move detailed context into speaker notes, and balance visual templates cleanly across slides.',
    )
  }

  const handleUndo = useCallback(() => {
    if (historyPast.length === 0) return
    const prevSnap = historyPast[historyPast.length - 1]
    const currentSnap: DeckSnapshot = {
      slides: deckSlides.map((s) => ({ ...s })),
      index: safeIndex,
    }
    setHistoryPast((past) => past.slice(0, -1))
    setHistoryFuture((future) => [currentSnap, ...future.slice(0, MAX_UNDO_HISTORY - 1)])
    commitSlides(() => prevSnap.slides, true, false)
    setIndex(prevSnap.index)
    setAgentStatus('Undone')
    window.setTimeout(() => setAgentStatus(null), 1500)
  }, [commitSlides, deckSlides, historyPast, safeIndex])

  const handleRedo = useCallback(() => {
    if (historyFuture.length === 0) return
    const nextSnap = historyFuture[0]
    const currentSnap: DeckSnapshot = {
      slides: deckSlides.map((s) => ({ ...s })),
      index: safeIndex,
    }
    setHistoryFuture((future) => future.slice(1))
    setHistoryPast((past) => [...past.slice(-(MAX_UNDO_HISTORY - 1)), currentSnap])
    commitSlides(() => nextSnap.slides, true, false)
    setIndex(nextSnap.index)
    setAgentStatus('Redone')
    window.setTimeout(() => setAgentStatus(null), 1500)
  }, [commitSlides, deckSlides, historyFuture, safeIndex])

  const handleSavePptx = async () => {
    if (savingPptx || savingPdf || deckSlides.length === 0) return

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

  const handleSavePdf = async () => {
    if (savingPdf || savingPptx || deckSlides.length === 0) return
    const picked = await pickSlidesPdfSaveHandle(deckTitle)
    if (picked === 'aborted') return

    setSavingPdf(true)
    setAgentError(null)
    try {
      const ok = await exportSlidesAsPdf(deckTitle, deckSlides, theme, picked)
      if (ok) {
        setSavedPdf(true)
        window.setTimeout(() => setSavedPdf(false), 2200)
      }
    } catch (err) {
      setAgentError(err instanceof Error ? err.message : 'Could not save PDF file.')
    } finally {
      setSavingPdf(false)
    }
  }

  useEffect(() => {
    const onFsChange = () => {
      const active = Boolean(document.fullscreenElement)
      setIsFullscreen(active)
      if (!active) {
        setLaserOn(false)
        setLaserPos(null)
      } else {
        setFsHudVisible(true)
      }
    }
    document.addEventListener('fullscreenchange', onFsChange)
    return () => document.removeEventListener('fullscreenchange', onFsChange)
  }, [])

  const handleFullscreenMouseMove = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (!isFullscreen) return
      if (laserOn) {
        setLaserPos({ x: e.clientX, y: e.clientY })
      }
      setFsHudVisible(true)
      if (fsHudTimerRef.current !== null) {
        window.clearTimeout(fsHudTimerRef.current)
      }
      fsHudTimerRef.current = window.setTimeout(() => {
        setFsHudVisible(false)
      }, 2200)
    },
    [isFullscreen, laserOn],
  )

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

      // Ctrl+Z / Cmd+Z (Undo) and Ctrl+Y / Cmd+Shift+Z (Redo) when not typing
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        if (historyPast.length > 0) {
          e.preventDefault()
          handleUndo()
        }
        return
      }
      if (
        (e.ctrlKey || e.metaKey) &&
        (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z'))
      ) {
        if (historyFuture.length > 0) {
          e.preventDefault()
          handleRedo()
        }
        return
      }

      if (e.key.toLowerCase() === 'l' && isFullscreen) {
        setLaserOn((v) => !v)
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
      } else if (e.key.toLowerCase() === 't') {
        setShowDesignDrawer((d) => !d)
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
    handleRedo,
    handleUndo,
    historyFuture.length,
    historyPast.length,
    isFullscreen,
    safeIndex,
    toggleFullscreen,
    zoomedImg,
  ])

  if (!current) return null

  const progressPct = Math.round(((safeIndex + 1) / deckSlides.length) * 100)
  const isCoverSlide = currentLayout?.kind === 'cover'
  const isSectionDivider = currentLayout?.kind === 'section-divider'

  return createPortal(
    <div
      ref={rootRef}
      className={`studio-presenter-overlay ${isFullscreen ? 'is-fullscreen' : ''} ${laserOn ? 'is-laser-active' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label={`Presenting ${deckTitle}`}
      onMouseMove={handleFullscreenMouseMove}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        style={{ display: 'none' }}
        onChange={handleAttachImage}
      />

      {/* Top Bar (hidden in true Fullscreen Presenter Mode) */}
      {!isFullscreen ? (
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
          <button
            type="button"
            className={`studio-presenter-pill ${showDesignDrawer ? 'is-active' : ''}`}
            onClick={() => setShowDesignDrawer((d) => !d)}
            title="Templates & Themes (T)"
          >
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <rect x="3" y="3" width="8" height="8" rx="1.5" />
              <rect x="13" y="3" width="8" height="5" rx="1.5" />
              <rect x="13" y="10" width="8" height="11" rx="1.5" />
              <rect x="3" y="13" width="8" height="8" rx="1.5" />
            </svg>
            <span>Templates</span>
          </button>

          {/* Edit / Present Mode Switch */}
          <div className="studio-presenter-theme-group" role="group" aria-label="Presentation mode">
            <button
              type="button"
              className={`studio-presenter-theme-btn ${!editMode ? 'is-active' : ''}`}
              onClick={() => {
                setEditMode(false)
                setSourceEditMode(false)
              }}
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

          <button
            type="button"
            className={`studio-presenter-pill ${showNotes ? 'is-active' : ''}`}
            onClick={() => setShowNotes((s) => !s)}
            title="Toggle speaker notes (N)"
          >
            <FileIcon size={12} />
            <span>Notes</span>
          </button>

          <button
            type="button"
            className="studio-presenter-pill"
            disabled={savingPdf || savingPptx}
            onClick={() => void handleSavePdf()}
            title="Save 16:9 presentation as PDF"
          >
            {savedPdf ? <CheckIcon size={12} /> : <DownloadIcon size={12} />}
            <span>{savingPdf ? 'Saving…' : savedPdf ? 'Saved .pdf' : 'PDF'}</span>
          </button>

          <button
            type="button"
            className="studio-presenter-pptx-btn"
            disabled={savingPptx || savingPdf}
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
      ) : null}

      {/* Main Workspace: Slide Rail + 16:9 Canvas */}
      <div className="studio-presenter-workspace">
        {showRail && !isFullscreen ? (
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
                const slideKind = resolvedLayouts[idx]?.kind ?? 'standard'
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
                    className={`studio-presenter-thumb-wrap is-theme-${theme} ${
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
                        <span className="studio-presenter-thumb-kind">
                          {LAYOUT_BADGE_LABELS[slideKind]}
                        </span>
                        <span
                          className="studio-presenter-thumb-grip"
                          title="Drag to reorder"
                          aria-hidden="true"
                        >
                          ⋮⋮
                        </span>
                      </span>
                      <MiniSlidePreview
                        kind={slideKind}
                        hasVisual={Boolean(
                          resolvedLayouts[idx]?.hasDiagram || resolvedLayouts[idx]?.hasImage,
                        )}
                        imageSrc={s.imageSrc}
                      />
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
                      <MiniSlidePreview
                        kind={resolvedLayouts[idx]?.kind ?? 'standard'}
                        hasVisual={Boolean(
                          resolvedLayouts[idx]?.hasDiagram || resolvedLayouts[idx]?.hasImage,
                        )}
                        imageSrc={s.imageSrc}
                      />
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
            <div className="studio-presenter-stage-col">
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
                    key={`${safeIndex}-${sourceEditMode ? 'src' : 'canvas'}`}
                    className={`studio-presenter-canvas is-theme-${theme} is-layout-${currentLayout?.kind ?? 'standard'} ${isCoverSlide ? 'is-cover' : ''} ${isSectionDivider ? 'is-section-divider' : ''} ${editMode ? 'is-editing' : ''}`}
                    style={{
                      transform: `scale(${stageScale})`,
                    }}
                  >
                    {/* Subtle architectural canvas watermarks (z-index 0, consistent across every slide) */}
                    {isSectionDivider ? (
                      <span className="slide-canvas-watermark" aria-hidden="true">
                        {padNum(safeIndex + 1)}
                      </span>
                    ) : isCoverSlide ? (
                      <>
                        <div className="slide-cover-grid-accent" aria-hidden="true" />
                        <span className="slide-canvas-watermark is-subtle" aria-hidden="true">
                          {padNum(safeIndex + 1)}
                        </span>
                      </>
                    ) : currentLayout?.kind === 'quote' ? (
                      <span className="slide-canvas-watermark is-quote-glyph" aria-hidden="true">
                        “
                      </span>
                    ) : null}

                    <div className="studio-presenter-canvas-inner">
                      <div className="studio-presenter-canvas-head">
                        <div className="studio-presenter-head-row">
                          <span className="studio-presenter-slide-kicker">
                            {isCoverSlide
                              ? deckTitle
                              : isSectionDivider
                                ? `Section ${padNum(safeIndex + 1)}`
                                : `Slide ${padNum(safeIndex + 1)}`}
                          </span>
                        </div>

                        {editMode ? (
                          <input
                            type="text"
                            className="studio-presenter-slide-title is-editable-title"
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

                      {!isCoverSlide && !isSectionDivider ? (
                        <div className="studio-presenter-rule" aria-hidden="true">
                          <span className="studio-presenter-rule-accent" />
                        </div>
                      ) : null}

                      {editMode && sourceEditMode ? (
                        <div
                          className={`studio-presenter-edit-body ${current.imageSrc ? 'is-two-col' : ''}`}
                        >
                          <textarea
                            className="studio-presenter-body-textarea"
                            value={current.bodyMarkdown}
                            onChange={(e) => updateCurrentSlide({ bodyMarkdown: e.target.value })}
                            placeholder="Write bullets (- Point one), paragraphs, tables, or diagrams…"
                            aria-label="Slide source"
                          />
                          {current.imageSrc ? (
                            <div className="studio-presenter-slide-media is-photo-frame">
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
                          {currentLayout ? (
                            <SlideLayoutCanvas
                              layout={currentLayout}
                              blocks={blocks}
                              imageSrc={current.imageSrc}
                              title={current.title}
                              editMode={editMode}
                              onChangeMarkdown={(nextMd) =>
                                updateCurrentSlide({ bodyMarkdown: nextMd })
                              }
                              onZoomImage={(src) => setZoomedImg(src)}
                              onReplaceImage={() => fileInputRef.current?.click()}
                              onRemoveImage={() =>
                                updateCurrentSlide({ imageSrc: undefined }, true)
                              }
                              onOpenSource={() => setSourceEditMode(true)}
                            />
                          ) : null}
                        </div>
                      )}

                      <footer className="studio-presenter-canvas-foot">
                        <span className="studio-presenter-canvas-foot-title">{deckTitle}</span>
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
            </div>
          )}

          {/* Presentation Copilot Bar (hidden in Fullscreen) */}
          {!isFullscreen ? (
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
                disabled={agentBusy || savingPptx || savingPdf}
                aria-label="Ask presentation assistant"
              />
              {agentError ? (
                <span className="studio-presenter-agent-pill is-err" title={agentError}>
                  {agentError}
                </span>
              ) : agentStatus ? (
                <span className="studio-presenter-agent-pill is-ok">{agentStatus}</span>
              ) : null}
              {historyPast.length > 0 && !agentBusy ? (
                <button
                  type="button"
                  className="studio-presenter-agent-undo"
                  onClick={handleUndo}
                  title="Undo (Ctrl+Z)"
                >
                  Undo
                </button>
              ) : null}
              {historyFuture.length > 0 && !agentBusy ? (
                <button
                  type="button"
                  className="studio-presenter-agent-undo"
                  onClick={handleRedo}
                  title="Redo (Ctrl+Y)"
                >
                  Redo
                </button>
              ) : null}
              <button
                type="submit"
                className="studio-presenter-agent-send"
                disabled={agentBusy || savingPptx || savingPdf || !agentPrompt.trim()}
              >
                {agentBusy ? 'Working…' : 'Send'}
              </button>
            </div>
          </form>
          ) : null}

          {showNotes && !isFullscreen ? (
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

        {showDesignDrawer && !isFullscreen ? (
          <SlideTemplateDrawer
            activeLayout={current.layout ?? 'auto'}
            activeTheme={theme}
            templateScope={templateScope}
            hasImage={Boolean(current.imageSrc)}
            editMode={editMode}
            sourceEditMode={sourceEditMode}
            autoPolishing={agentBusy}
            onChangeScope={setTemplateScope}
            onSelectLayout={handleTryTemplate}
            onSelectTheme={setTheme}
            onAttachImage={() => fileInputRef.current?.click()}
            onRemoveImage={() => updateCurrentSlide({ imageSrc: undefined }, true)}
            onToggleSourceEdit={() => setSourceEditMode((s) => !s)}
            onAutoPolishDeck={handleAutoPolishDeck}
            onClose={() => setShowDesignDrawer(false)}
          />
        ) : null}
      </div>

      {/* True Fullscreen Fade-In Presenter HUD + Optional Laser Pointer */}
      {isFullscreen ? (
        <>
          <div className={`studio-fs-hud ${fsHudVisible ? 'is-visible' : ''}`}>
            <button
              type="button"
              className="studio-fs-hud-btn"
              disabled={safeIndex <= 0}
              onClick={() => setIndex((i) => Math.max(0, i - 1))}
              title="Previous slide (←)"
            >
              <ArrowLeftIcon size={13} />
            </button>
            <span className="studio-fs-hud-counter">
              {padNum(safeIndex + 1)} / {padNum(deckSlides.length)}
            </span>
            <button
              type="button"
              className="studio-fs-hud-btn"
              disabled={safeIndex >= deckSlides.length - 1}
              onClick={() => setIndex((i) => Math.min(deckSlides.length - 1, i + 1))}
              title="Next slide (→)"
            >
              <ArrowRightIcon size={13} />
            </button>
            <span className="studio-fs-hud-sep" aria-hidden="true" />
            <button
              type="button"
              className={`studio-fs-hud-btn ${laserOn ? 'is-active' : ''}`}
              onClick={() => setLaserOn((v) => !v)}
              title="Toggle laser pointer (L)"
            >
              <span className="studio-fs-laser-icon" aria-hidden="true" />
              <span>Laser</span>
            </button>
            <button
              type="button"
              className="studio-fs-hud-btn"
              onClick={toggleFullscreen}
              title="Exit fullscreen (F)"
            >
              Exit
            </button>
          </div>
          {laserOn && laserPos ? (
            <div
              className="studio-fs-laser-dot"
              style={{ transform: `translate3d(${laserPos.x}px, ${laserPos.y}px, 0)` }}
              aria-hidden="true"
            />
          ) : null}
        </>
      ) : (
      /* Bottom Progress & Navigation */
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
      )}

      <FigureLightbox
        src={zoomedImg}
        title={current.title || deckTitle}
        onClose={() => setZoomedImg(null)}
      />
    </div>,
    document.body,
  )
}
