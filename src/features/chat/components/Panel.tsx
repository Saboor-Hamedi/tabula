import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from 'react'
import { ChevronDownIcon, UploadIcon } from '../../common/Icons'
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

const STICK_THRESHOLD = 120
const SCROLL_BTN_THRESHOLD = 220

function hasDraggedFiles(event: DragEvent<HTMLDivElement>): boolean {
  const types = event.dataTransfer?.types
  if (!types) return false
  // OS file drops are handled globally by AppShell across workspace + both sidebars;
  // Panel handles internal session-card drags to attach existing sessions.
  return Array.from(types).includes('application/x-tabula-session-id')
}

export function Panel() {
  const { messages, isStreaming, streamingSessionId, activeSession, traces } = useSessionState()
  const { uploadFiles, attachSessionFile } = useSessionActions()
  const scrollRef = useRef<HTMLDivElement>(null)
  const stickRef = useRef(true)
  const dragDepthRef = useRef(0)
  const lastSessionIdRef = useRef<string | null>(null)
  const prevMessageCountRef = useRef(0)
  const [dragging, setDragging] = useState(false)
  const [showScrollDown, setShowScrollDown] = useState(false)

  const currentScopeId = activeSession?.id ?? '__general__'
  const streamingHere = isStreaming && streamingSessionId === currentScopeId

  const activity = useMemo(() => {
    if (!streamingHere) return null
    const running = traces.find((trace) => trace.status === 'running')
    if (!running) return activeSession ? 'Writing analysis…' : 'Thinking…'
    const purpose =
      typeof running.args?.purpose === 'string' && running.args.purpose.trim().length > 0
        ? running.args.purpose.trim()
        : null
    if (running.toolName === 'inspect_schema') return 'Inspecting table columns…'
    if (running.toolName === 'search_web') return purpose ? `${purpose}…` : 'Searching live web & trends…'
    if (running.toolName === 'scrape_website') return purpose ? `${purpose}…` : 'Scraping website data…'
    if (running.toolName === 'save_dataset') return purpose ? `${purpose}…` : 'Saving dataset to Excel…'
    if (running.toolName === 'run_python') {
      return purpose ? `${purpose}…` : 'Running code & building figures…'
    }
    return purpose ? `${purpose}…` : 'Calculating metrics…'
  }, [activeSession, streamingHere, traces])

  const handleScroll = useCallback(() => {
    const element = scrollRef.current
    if (!element) return
    const distanceFromBottom = element.scrollHeight - element.scrollTop - element.clientHeight
    stickRef.current = distanceFromBottom < STICK_THRESHOLD
    setShowScrollDown(distanceFromBottom > SCROLL_BTN_THRESHOLD)
  }, [])

  const scrollToBottom = useCallback(() => {
    const element = scrollRef.current
    if (!element) return
    stickRef.current = true
    setShowScrollDown(false)
    element.scrollTo({ top: element.scrollHeight, behavior: 'smooth' })
  }, [])

  useEffect(() => {
    if (!stickRef.current) return
    const element = scrollRef.current
    if (!element) return

    const isNewSession = currentScopeId !== lastSessionIdRef.current
    const isInitialMount = lastSessionIdRef.current === null
    const isNewMessage = messages.length > prevMessageCountRef.current

    lastSessionIdRef.current = currentScopeId
    prevMessageCountRef.current = messages.length

    // Instant snap on refresh, initial load, or session switch; smooth scroll only for newly added messages
    const behavior: ScrollBehavior =
      isInitialMount || isNewSession || streamingHere || !isNewMessage ? 'auto' : 'smooth'

    const frame = window.requestAnimationFrame(() => {
      element.scrollTo({
        top: element.scrollHeight,
        behavior,
      })
    })
    return () => window.cancelAnimationFrame(frame)
  }, [messages, streamingHere, currentScopeId])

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
    event.preventDefault()
    dragDepthRef.current = 0
    setDragging(false)
    const draggedSessionId = event.dataTransfer.getData('application/x-tabula-session-id')
    if (draggedSessionId) {
      void attachSessionFile(draggedSessionId)
      return
    }
    const files = Array.from(event.dataTransfer.files)
    if (files.length > 0) void uploadFiles(files)
  }

  const dropHeadline = activeSession
    ? `Drop to attach into "${activeSession.fileName}"`
    : 'Drop your CSV or Excel file here'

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
              Supports .csv and .xlsx · Analyzed 100% locally in your browser
            </p>
          </div>
        </div>
      ) : null}

      <div
        className="chat-scroll"
        ref={scrollRef}
        onScroll={handleScroll}
        tabIndex={-1}
        aria-label="Conversation responses"
      >
        <div className="chat-column">
          {isCenteredWelcome ? null : isEmpty ? (
            <Welcome />
          ) : (
            <>
              {messages.map((message, index) => {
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
                return (
                  <Bubble
                    key={message.id}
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
                )
              })}
            </>
          )}
        </div>
      </div>

      {showScrollDown && !isCenteredWelcome ? (
        <button
          type="button"
          className="chat-scroll-bottom-btn"
          onClick={scrollToBottom}
          aria-label="Scroll to latest message"
          title="Scroll to bottom"
        >
          <ChevronDownIcon size={16} />
        </button>
      ) : null}

      <div className="chat-dock">
        <div className="chat-column">
          <Composer centered={isCenteredWelcome} />
        </div>
      </div>
    </div>
  )
}
