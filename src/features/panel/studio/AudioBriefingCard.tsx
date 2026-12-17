import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  extractOutputTitle,
  splitSpeechSentences,
  stripMarkdownForSpeech,
} from '../../../core/studio/studioUtils'
import type { ChatMessage } from '../../../core/types'
import { PlayIcon, SparklesIcon, StopIcon } from '../../common/Icons'

const SPEEDS = [0.9, 1, 1.25, 1.5] as const

export type AudioPlaybackStatus = 'idle' | 'playing' | 'paused'

export interface AudioBriefingCardProps {
  targetMessage: ChatMessage | null
  isStreaming: boolean
  onGenerateBriefing: () => void
  autoPlaySignal?: number
  stopSignal?: number
  onPlaybackChange?: (state: { messageId: string | null; status: AudioPlaybackStatus }) => void
}

/**
 * NotebookLM-style Audio Overview player powered by the browser's built-in
 * Speech Synthesis API. Plays any Studio output or generates a dedicated
 * spoken briefing script on demand.
 */
export function AudioBriefingCard({
  targetMessage,
  isStreaming,
  onGenerateBriefing,
  autoPlaySignal = 0,
  stopSignal = 0,
  onPlaybackChange,
}: AudioBriefingCardProps) {
  const speechSupported =
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof SpeechSynthesisUtterance !== 'undefined'

  const [status, setStatus] = useState<AudioPlaybackStatus>('idle')
  const [chunkIndex, setChunkIndex] = useState(0)
  const [speedIndex, setSpeedIndex] = useState(1) // 1.0x

  const speed = SPEEDS[speedIndex]
  const activeRunIdRef = useRef(0)
  const chunkIndexRef = useRef(0)
  const speedRef = useRef<number>(speed)

  useEffect(() => {
    speedRef.current = speed
  }, [speed])

  const targetContent = targetMessage?.content ?? ''

  const chunks = useMemo(() => {
    if (!targetContent) return []
    return splitSpeechSentences(stripMarkdownForSpeech(targetContent))
  }, [targetContent])

  const title = useMemo(
    () => (targetMessage ? extractOutputTitle(targetMessage) : 'Audio Overview'),
    [targetMessage],
  )

  const stopPlayback = useCallback(() => {
    activeRunIdRef.current += 1
    if (speechSupported) {
      try {
        window.speechSynthesis.cancel()
      } catch {
        // Ignore browser speech cancel errors
      }
    }
    chunkIndexRef.current = 0
    setChunkIndex(0)
    setStatus('idle')
  }, [speechSupported])

  const speakFrom = useCallback(
    (startIdx: number, list: string[]) => {
      if (!speechSupported || list.length === 0) return
      activeRunIdRef.current += 1
      const runId = activeRunIdRef.current

      try {
        window.speechSynthesis.cancel()
      } catch {
        // Ignore
      }

      const speakNext = (idx: number) => {
        if (activeRunIdRef.current !== runId) return
        if (idx >= list.length) {
          chunkIndexRef.current = 0
          setChunkIndex(0)
          setStatus('idle')
          return
        }

        chunkIndexRef.current = idx
        setChunkIndex(idx)
        setStatus('playing')

        const utterance = new SpeechSynthesisUtterance(list[idx])
        utterance.rate = speedRef.current
        utterance.onend = () => {
          if (activeRunIdRef.current !== runId) return
          speakNext(idx + 1)
        }
        utterance.onerror = () => {
          if (activeRunIdRef.current !== runId) return
          setStatus('idle')
        }
        window.speechSynthesis.speak(utterance)
      }

      speakNext(startIdx)
    },
    [speechSupported],
  )

  // Stop cleanly when unmounting or switching target message
  useEffect(() => {
    return () => {
      activeRunIdRef.current += 1
      if (speechSupported) {
        try {
          window.speechSynthesis.cancel()
        } catch {
          // Ignore
        }
      }
    }
  }, [speechSupported, targetMessage?.id])

  // Notify parent so individual Studio Output rows can show Play vs Stop state
  useEffect(() => {
    onPlaybackChange?.({ messageId: targetMessage?.id ?? null, status })
  }, [onPlaybackChange, status, targetMessage?.id])

  // Auto-play when user clicks "Listen" on a specific Studio output
  useEffect(() => {
    if (autoPlaySignal > 0 && chunks.length > 0 && speechSupported) {
      const id = window.setTimeout(() => speakFrom(0, chunks), 0)
      return () => window.clearTimeout(id)
    }
    return undefined
  }, [autoPlaySignal, chunks, speakFrom, speechSupported])

  // Stop immediately when user clicks "Stop" on an individual Studio output row
  useEffect(() => {
    if (stopSignal > 0) {
      const id = window.setTimeout(() => stopPlayback(), 0)
      return () => window.clearTimeout(id)
    }
    return undefined
  }, [stopPlayback, stopSignal])

  const handleTogglePlay = () => {
    if (!speechSupported || chunks.length === 0) return
    if (status === 'playing') {
      try {
        window.speechSynthesis.pause()
        setStatus('paused')
      } catch {
        stopPlayback()
      }
      return
    }
    if (status === 'paused') {
      try {
        window.speechSynthesis.resume()
        setStatus('playing')
      } catch {
        speakFrom(chunkIndexRef.current, chunks)
      }
      return
    }
    speakFrom(chunkIndexRef.current < chunks.length ? chunkIndexRef.current : 0, chunks)
  }

  const handleCycleSpeed = () => {
    const nextIdx = (speedIndex + 1) % SPEEDS.length
    setSpeedIndex(nextIdx)
    speedRef.current = SPEEDS[nextIdx]
    if (status === 'playing' && chunks.length > 0) {
      speakFrom(chunkIndexRef.current, chunks)
    }
  }

  const progressPct =
    chunks.length > 0
      ? status === 'idle'
        ? 0
        : Math.min(100, Math.round(((chunkIndex + 1) / chunks.length) * 100))
      : 0

  return (
    <div className={`studio-audio-card ${status === 'playing' ? 'is-playing' : ''}`}>
      <div className="studio-audio-top">
        <div className="studio-audio-meta">
          <span className="studio-audio-badge">
            {status === 'playing' ? 'Playing' : status === 'paused' ? 'Paused' : 'Audio Overview'}
          </span>
          <span className="studio-audio-title" title={title}>
            {chunks.length > 0 ? title : 'Spoken briefing of your sources'}
          </span>
        </div>

        <div className="studio-audio-controls">
          {chunks.length > 0 && speechSupported ? (
            <>
              <button
                type="button"
                className="studio-audio-speed"
                onClick={handleCycleSpeed}
                title="Playback speed"
                aria-label={`Playback speed ${speed}x`}
              >
                {speed}×
              </button>
              <button
                type="button"
                className="studio-audio-play"
                onClick={handleTogglePlay}
                title={status === 'playing' ? 'Pause audio' : 'Listen aloud'}
                aria-label={status === 'playing' ? 'Pause audio' : 'Play audio'}
              >
                {status === 'playing' ? (
                  <span className="studio-pause-bars" aria-hidden="true">
                    <span />
                    <span />
                  </span>
                ) : (
                  <PlayIcon size={11} />
                )}
              </button>
              {status !== 'idle' ? (
                <button
                  type="button"
                  className="studio-audio-stop"
                  onClick={stopPlayback}
                  title="Stop audio"
                  aria-label="Stop audio"
                >
                  <StopIcon size={11} />
                </button>
              ) : null}
            </>
          ) : null}
        </div>
      </div>

      {chunks.length > 0 && status !== 'idle' ? (
        <div className="studio-audio-progress-wrap">
          <div className="studio-audio-progress-track">
            <div className="studio-audio-progress-fill" style={{ width: `${progressPct}%` }} />
          </div>
          <p className="studio-audio-caption" title={chunks[chunkIndex]}>
            {chunks[chunkIndex]}
          </p>
        </div>
      ) : null}

      <div className="studio-audio-foot">
        <button
          type="button"
          className="studio-audio-gen-btn"
          disabled={isStreaming}
          onClick={onGenerateBriefing}
          title="Generate a dedicated spoken-style audio briefing script"
        >
          <SparklesIcon size={12} />
          <span>{chunks.length > 0 ? 'New Audio Script' : 'Generate Audio Brief'}</span>
        </button>
        {!speechSupported ? (
          <span className="studio-audio-note">Speech playback unavailable in this browser</span>
        ) : chunks.length > 0 ? (
          <span className="studio-audio-note">
            ~{Math.max(1, Math.round((chunks.join(' ').split(/\s+/).length || 1) / (155 * speed)))} min
          </span>
        ) : null}
      </div>
    </div>
  )
}
