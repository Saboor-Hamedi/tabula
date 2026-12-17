import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type ReactNode,
  type WheelEvent,
} from 'react'
import type { ChatMessage } from '../../../core/types'
import { ChevronDownIcon, UploadIcon } from '../../common/Icons'
import { ErrorBoundary } from '../../common/ErrorBoundary'
import { SelectionPopover } from '../../common/SelectionPopover'
import { useTextSelection } from '../../common/useTextSelection'
import { useSessionActions, useSessionState } from '../../SessionProvider'
import { Composer } from '../../composer/Composer'
import { Bubble } from './Bubble'
import { Welcome } from './Welcome'

/**
 * Chat panel.
 *
 * Layout contract: `.chat-column` is the single width reference. The transcript
 * and the composer both live inside it, so every assistant response is exactly
 * as wide as the composer. Nothing in here sets its own max-width.
 *
 * Scrolling: the transcript follows the stream only while the user is already at
 * the bottom. Scroll up during a response and it stays put, so reading earlier
 * output is never interrupted.
 */

const STICK_THRESHOLD = 48
const SCROLL_BTN_THRESHOLD = 220
const VIRTUALIZE_THRESHOLD = 36
const VIRTUAL_OVERSCAN = 6

function estimateMessageHeight(message: ChatMessage): number {
  if (message.role === 'user') return 68
  const len = typeof message.content === 'string' ? message.content.length : 0
  const hasImages = Array.isArray(message.images) && message.images.length > 0
  const base = Math.min(720, Math.max(150, Math.ceil(len / 3.8)))
  return base + (hasImages ? 280 : 0)
}

function findFirstVisibleMessage(offsets: number[], scrollTop: number): number {
  let low = 0
  let high = Math.max(0, offsets.length - 2)
  while (low < high) {
    const mid = (low + high) >>> 1
    if (offsets[mid + 1] <= scrollTop) {
      low = mid + 1
    } else {
      high = mid
    }
  }
  return low
}

function MeasuredMessageRow({
  id,
  onMeasure,
  children,
}: {
  id: string
  onMeasure: (id: string, height: number) => void
  children: ReactNode
}) {
  const rowRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = rowRef.current
    if (!el) return
    const report = () => {
      const h = el.getBoundingClientRect().height
      if (h > 0) onMeasure(id, Math.ceil(h))
    }
    report()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(report)
    ro.observe(el)
    return () => ro.disconnect()
  }, [id, onMeasure])

  return <div ref={rowRef}>{children}</div>
}

function hasDraggedFiles(event: DragEvent<HTMLDivElement>): boolean {
  const types = event.dataTransfer?.types
  if (!types) return false
  // OS file drops are handled globally by AppShell across workspace + both sidebars;
  // Panel handles internal session-card drags to attach existing sessions.
  return Array.from(types).includes('application/x-tabula-session-id')
}

export function Panel() {
  const { messages, isStreaming, streamingSessionId, activeSession, traces } = useSessionState()
  const { attachSessionFile, setReplyQuote } = useSessionActions()
  const scrollRef = useRef<HTMLDivElement>(null)
  const columnRef = useRef<HTMLDivElement>(null)
  const stickRef = useRef(true)
  const lastScrollTopRef = useRef(0)
  const isProgrammaticScrollRef = useRef(false)
  const programmaticTimerRef = useRef<number | null>(null)
  const pinRafRef = useRef<number | null>(null)
  const dragDepthRef = useRef(0)
  const lastSessionIdRef = useRef<string | null>(null)
  const prevMessageCountRef = useRef(0)
  const [dragging, setDragging] = useState(false)
  const [showScrollDown, setShowScrollDown] = useState(false)
  const [scrollTop, setScrollTop] = useState(0)
  const [viewportHeight, setViewportHeight] = useState(720)
  const [measureVersion, setMeasureVersion] = useState(0)
  const heightCacheRef = useRef<Map<string, number>>(new Map())
  const scrollRafRef = useRef<number | null>(null)

  const handleMeasureMessage = useCallback((id: string, height: number) => {
    const prev = heightCacheRef.current.get(id)
    if (prev !== undefined && Math.abs(prev - height) < 4) return
    heightCacheRef.current.set(id, height)
    setMeasureVersion((v) => v + 1)
  }, [])

  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const updateHeight = () => setViewportHeight(el.clientHeight || 720)
    updateHeight()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(updateHeight)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const currentScopeId = activeSession?.id ?? '__general__'
  const streamingHere = isStreaming && streamingSessionId === currentScopeId

  const activity = useMemo(() => {
    if (!streamingHere) return null
    const running = traces.find((trace) => trace.status === 'running')
    if (!running) return activeSession ? 'Writing analysis…' : 'Thinking…'
    const rawPurpose =
      typeof running.args?.purpose === 'string' && running.args.purpose.trim().length > 0
        ? running.args.purpose.trim()
        : null
    const purpose =
      rawPurpose && !/\b(python|duckdb|pyodide|sql|indexeddb|bm25|vector)\b/i.test(rawPurpose)
        ? rawPurpose
        : null
    if (running.toolName === 'inspect_schema') return 'Reading your file…'
    if (running.toolName === 'search_documents') return purpose ? `${purpose}…` : 'Searching your documents…'
    if (running.toolName === 'read_document') return purpose ? `${purpose}…` : 'Reading your document…'
    if (running.toolName === 'search_web') return purpose ? `${purpose}…` : 'Searching live web & trends…'
    if (running.toolName === 'scrape_website') return purpose ? `${purpose}…` : 'Gathering website data…'
    if (running.toolName === 'save_dataset') return purpose ? `${purpose}…` : 'Saving dataset to Excel…'
    if (running.toolName === 'run_python') {
      return purpose ? `${purpose}…` : 'Analyzing your data & building figures…'
    }
    return purpose ? `${purpose}…` : 'Calculating metrics…'
  }, [activeSession, streamingHere, traces])

  const cancelPinRaf = useCallback(() => {
    if (pinRafRef.current !== null) {
      window.cancelAnimationFrame(pinRafRef.current)
      pinRafRef.current = null
    }
  }, [])

  const pinToBottom = useCallback(() => {
    if (!stickRef.current) return
    if (pinRafRef.current !== null) return
    pinRafRef.current = window.requestAnimationFrame(() => {
      pinRafRef.current = null
      const el = scrollRef.current
      if (!el || !stickRef.current) return
      const target = el.scrollHeight - el.clientHeight
      if (target <= 0 || Math.abs(el.scrollTop - target) < 1) return
      isProgrammaticScrollRef.current = true
      el.scrollTop = el.scrollHeight
      lastScrollTopRef.current = el.scrollTop
      // Clear flag on the next frame after the synchronous scroll event fires
      window.requestAnimationFrame(() => {
        isProgrammaticScrollRef.current = false
      })
    })
  }, [])

  const handleWheel = useCallback(
    (event: WheelEvent<HTMLDivElement>) => {
      if (event.deltaY < 0) {
        // User explicitly scrolled up — immediately release auto-follow without fighting
        stickRef.current = false
        cancelPinRaf()
      }
    },
    [cancelPinRaf],
  )

  const handleScroll = useCallback(() => {
    const element = scrollRef.current
    if (!element) return
    const currentTop = element.scrollTop
    const distanceFromBottom = element.scrollHeight - currentTop - element.clientHeight

    // Only disengage auto-follow if the user actually moved scrollTop upward (not when content grows downward)
    if (!isProgrammaticScrollRef.current && currentTop < lastScrollTopRef.current - 6) {
      stickRef.current = false
      cancelPinRaf()
    } else if (distanceFromBottom <= STICK_THRESHOLD) {
      stickRef.current = true
    }

    lastScrollTopRef.current = currentTop
    setShowScrollDown(distanceFromBottom > SCROLL_BTN_THRESHOLD)

    if (messages.length > VIRTUALIZE_THRESHOLD && scrollRafRef.current === null) {
      scrollRafRef.current = window.requestAnimationFrame(() => {
        scrollRafRef.current = null
        if (scrollRef.current) {
          setScrollTop(scrollRef.current.scrollTop)
        }
      })
    }
  }, [cancelPinRaf, messages.length])

  const scrollToBottom = useCallback(
    (behavior: ScrollBehavior = 'smooth') => {
      const element = scrollRef.current
      if (!element) return
      cancelPinRaf()
      stickRef.current = true
      setShowScrollDown(false)
      isProgrammaticScrollRef.current = true
      if (programmaticTimerRef.current !== null) {
        window.clearTimeout(programmaticTimerRef.current)
      }
      if (behavior === 'smooth') {
        element.scrollTo({ top: element.scrollHeight, behavior: 'smooth' })
        programmaticTimerRef.current = window.setTimeout(() => {
          programmaticTimerRef.current = null
          isProgrammaticScrollRef.current = false
          if (scrollRef.current) {
            lastScrollTopRef.current = scrollRef.current.scrollTop
          }
        }, 320)
      } else {
        element.scrollTop = element.scrollHeight
        lastScrollTopRef.current = element.scrollTop
        isProgrammaticScrollRef.current = false
      }
    },
    [cancelPinRaf],
  )

  useEffect(() => {
    return () => {
      cancelPinRaf()
      if (programmaticTimerRef.current !== null) {
        window.clearTimeout(programmaticTimerRef.current)
      }
    }
  }, [cancelPinRaf])

  useEffect(() => {
    const element = scrollRef.current
    if (!element) return

    const isNewSession = currentScopeId !== lastSessionIdRef.current
    const isInitialMount = lastSessionIdRef.current === null
    const isNewUserMessage =
      messages.length > prevMessageCountRef.current &&
      messages[messages.length - 1]?.role === 'user'

    lastSessionIdRef.current = currentScopeId
    prevMessageCountRef.current = messages.length

    // Re-engage auto-follow when the user sends a new message or switches sessions
    if (isNewUserMessage || isNewSession || isInitialMount) {
      stickRef.current = true
    }

    if (!stickRef.current) return
    pinToBottom()
  }, [messages, streamingHere, currentScopeId, pinToBottom])

  // Follow live height growth (streaming tokens, tables, charts, images) cleanly at 60fps while stuck at bottom
  useEffect(() => {
    const column = columnRef.current
    const scroller = scrollRef.current
    if (!column || !scroller || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => {
      if (!stickRef.current) return
      pinToBottom()
    })
    ro.observe(column)
    return () => ro.disconnect()
  }, [pinToBottom])

  const isEmpty = messages.length === 0
  // Center the composer like Gemini on initial visit when there is no data and no chat yet.
  // Once the user starts chatting or uploads a dataset, dock the composer at the bottom.
  const isCenteredWelcome = isEmpty && !activeSession

  const handleDragEnter = (event: DragEvent<HTMLDivElement>) => {
    if (!hasDraggedFiles(event)) return
    event.preventDefault()
    dragDepthRef.current += 1
    setDragging(true)
  }

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    if (!hasDraggedFiles(event)) return
    event.preventDefault()
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = 'copy'
    }
    if (!dragging) setDragging(true)
  }

  const handleDragLeave = (event: DragEvent<HTMLDivElement>) => {
    if (!hasDraggedFiles(event)) return
    event.preventDefault()
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1)
    if (dragDepthRef.current === 0) {
      setDragging(false)
    }
  }

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    const draggedSessionId = event.dataTransfer.getData('application/x-tabula-session-id')
    if (!draggedSessionId) {
      // Let OS file drops bubble up to AppShell's single global drop handler
      // so dropped files are never ingested twice.
      dragDepthRef.current = 0
      setDragging(false)
      return
    }
    event.preventDefault()
    event.stopPropagation()
    dragDepthRef.current = 0
    setDragging(false)
    void attachSessionFile(draggedSessionId)
  }

  const dropHeadline = activeSession
    ? `Drop to attach into "${activeSession.fileName}"`
    : 'Drop your CSV, Excel, PDF, or Word file here'

  const shouldVirtualize = messages.length > VIRTUALIZE_THRESHOLD

  const virtualWindow = useMemo(() => {
    if (!shouldVirtualize) {
      return { startIdx: 0, endIdx: messages.length, topSpacer: 0, bottomSpacer: 0 }
    }
    const offsets = new Array<number>(messages.length + 1)
    offsets[0] = 0
    for (let i = 0; i < messages.length; i++) {
      const m = messages[i]
      const h = heightCacheRef.current.get(m.id) ?? estimateMessageHeight(m)
      offsets[i + 1] = offsets[i] + h
    }
    const totalHeight = offsets[messages.length]
    const firstVisible = findFirstVisibleMessage(offsets, scrollTop)
    const startIdx = Math.max(0, firstVisible - VIRTUAL_OVERSCAN)
    let endIdx = startIdx
    const bottomEdge = scrollTop + viewportHeight + VIRTUAL_OVERSCAN * 220
    while (endIdx < messages.length && offsets[endIdx] < bottomEdge) {
      endIdx += 1
    }
    // Always include the latest couple of messages when stuck at bottom or streaming
    if (stickRef.current || streamingHere) {
      endIdx = messages.length
    }
    const topSpacer = offsets[startIdx] ?? 0
    const bottomSpacer = Math.max(0, totalHeight - (offsets[endIdx] ?? totalHeight))
    return { startIdx, endIdx, topSpacer, bottomSpacer }
  }, [messages, measureVersion, scrollTop, shouldVirtualize, streamingHere, viewportHeight])

  const renderMessageAt = (message: ChatMessage, index: number) => {
    let retryPrompt: string | null = null
    if (message.role === 'assistant' && message.error) {
      for (let i = index - 1; i >= 0; i--) {
        const prev = messages[i]
        if (prev.role === 'user' && typeof prev.content === 'string' && prev.content.trim()) {
          retryPrompt = prev.content.trim()
          break
        }
      }
    }
    const node = (
      <ErrorBoundary key={message.id} inline panelName="Chat message" resetKey={message.content.length.toString()}>
        <Bubble
          message={message}
          streaming={
            streamingHere && index === messages.length - 1 && message.role === 'assistant'
          }
          isLatest={index === messages.length - 1}
          retryPrompt={retryPrompt}
          activity={activity}
          liveTraces={
            streamingHere && index === messages.length - 1 && message.role === 'assistant'
              ? traces
              : undefined
          }
          busy={isStreaming}
          datasetName={activeSession?.primaryTable ?? activeSession?.fileName ?? null}
        />
      </ErrorBoundary>
    )
    if (!shouldVirtualize) return node
    return (
      <MeasuredMessageRow key={message.id} id={message.id} onMeasure={handleMeasureMessage}>
        {node}
      </MeasuredMessageRow>
    )
  }

  const { selection: chatSelection, clearSelection: clearChatSelection } = useTextSelection(
    scrollRef,
    {
      withinSelector: '.message-assistant',
      disabled: isStreaming,
    },
  )

  return (
    <div
      className={`chat-panel ${isCenteredWelcome ? 'is-centered-welcome' : ''} ${dragging ? 'is-dragging' : ''}`}
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {dragging ? (
        <div className="chat-drop-overlay" role="status" aria-live="polite">
          <div className="chat-drop-card">
            <div className="chat-drop-icon" aria-hidden>
              <UploadIcon size={24} />
            </div>
            <p className="chat-drop-title">{dropHeadline}</p>
            <p className="chat-drop-sub">
              Supports .csv, .xlsx, .pdf, .docx, and .doc · Stored & embedded 100% locally
            </p>
          </div>
        </div>
      ) : null}

      <div
        className="chat-scroll"
        ref={scrollRef}
        onScroll={handleScroll}
        onWheel={handleWheel}
        tabIndex={-1}
        aria-label="Conversation responses"
      >
        <div className="chat-column" ref={columnRef}>
          {isCenteredWelcome ? null : isEmpty ? (
            <Welcome />
          ) : (
            <>
              {virtualWindow.topSpacer > 0 ? (
                <div style={{ height: `${virtualWindow.topSpacer}px`, flexShrink: 0 }} aria-hidden />
              ) : null}
              {messages
                .slice(virtualWindow.startIdx, virtualWindow.endIdx)
                .map((message, offsetIdx) =>
                  renderMessageAt(message, virtualWindow.startIdx + offsetIdx),
                )}
              {virtualWindow.bottomSpacer > 0 ? (
                <div style={{ height: `${virtualWindow.bottomSpacer}px`, flexShrink: 0 }} aria-hidden />
              ) : null}
            </>
          )}
        </div>
      </div>

      {showScrollDown && !isCenteredWelcome ? (
        <button
          type="button"
          className="chat-scroll-bottom-btn"
          onClick={() => scrollToBottom('smooth')}
          aria-label="Scroll to latest message"
          title="Scroll to bottom"
        >
          <ChevronDownIcon size={16} />
        </button>
      ) : null}

      <SelectionPopover
        selection={chatSelection}
        onClose={clearChatSelection}
        onReply={(selectedText) =>
          setReplyQuote({
            text: selectedText,
            source: 'assistant',
            label: 'your response',
          })
        }
      />

      <div className="chat-dock">
        <div className="chat-column">
          <Composer centered={isCenteredWelcome} />
        </div>
      </div>
    </div>
  )
}
