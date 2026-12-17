import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import {
  extractOutputTitle,
  splitSpeechSentences,
  stripMarkdownForSpeech,
} from '../../../core/studio/studioUtils'
import type { ChatMessage } from '../../../core/types'
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  PlayIcon,
  SparklesIcon,
  StopIcon,
} from '../../common/Icons'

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
 * Speech Synthesis API. Supports voice selection, playback speed, clickable
 * progress-bar seek, sentence skip, and on-demand spoken script generation.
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
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([])
  const [selectedVoiceURI, setSelectedVoiceURI] = useState<string>('')

  const speed = SPEEDS[speedIndex]
  const activeRunIdRef = useRef(0)
  const chunkIndexRef = useRef(0)
  const speedRef = useRef<number>(speed)
  const voiceURIRef = useRef<string>(selectedVoiceURI)
  const voicesRef = useRef<SpeechSynthesisVoice[]>(voices)
  const chunksRef = useRef<string[]>([])
  const lastPlaySignalRef = useRef(autoPlaySignal)
  const lastStopSignalRef = useRef(stopSignal)

  useEffect(() => {
    speedRef.current = speed
  }, [speed])

  useEffect(() => {
    voiceURIRef.current = selectedVoiceURI
  }, [selectedVoiceURI])

  useEffect(() => {
    voicesRef.current = voices
  }, [voices])

  // Load browser speech voices (handles async Chrome/Edge voiceschanged event)
  useEffect(() => {
    if (!speechSupported) return
    const loadVoices = () => {
      try {
        const list = window.speechSynthesis.getVoices() || []
        if (list.length > 0) {
          // Dedupe by voiceURI and keep up to 16 crisp voices
          const seen = new Set<string>()
          const unique = list.filter((v) => {
            if (!v.voiceURI || seen.has(v.voiceURI)) return false
            seen.add(v.voiceURI)
            return true
          })
          setVoices(unique.slice(0, 16))
        }
      } catch {
        // Ignore browser voice load errors
      }
    }
    loadVoices()
    window.speechSynthesis.addEventListener?.('voiceschanged', loadVoices)
    return () => {
      window.speechSynthesis.removeEventListener?.('voiceschanged', loadVoices)
    }
  }, [speechSupported])

  const targetContent = targetMessage?.content ?? ''

  const chunks = useMemo(() => {
    if (!targetContent) return []
    return splitSpeechSentences(stripMarkdownForSpeech(targetContent))
  }, [targetContent])

  useEffect(() => {
    chunksRef.current = chunks
  }, [chunks])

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
        if (voiceURIRef.current) {
          const picked = voicesRef.current.find((v) => v.voiceURI === voiceURIRef.current)
          if (picked) utterance.voice = picked
        }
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

  // Play ONLY when the user explicitly triggers a new play signal (never on new responses or HMR)
  useEffect(() => {
    if (autoPlaySignal <= lastPlaySignalRef.current) return
    lastPlaySignalRef.current = autoPlaySignal
    const currentChunks = chunksRef.current
    if (currentChunks.length > 0 && speechSupported) {
      const id = window.setTimeout(() => speakFrom(0, currentChunks), 0)
      return () => window.clearTimeout(id)
    }
    return undefined
  }, [autoPlaySignal, speakFrom, speechSupported])

  // Stop ONLY when the user explicitly triggers a new stop signal
  useEffect(() => {
    if (stopSignal <= lastStopSignalRef.current) return
    lastStopSignalRef.current = stopSignal
    const id = window.setTimeout(() => stopPlayback(), 0)
    return () => window.clearTimeout(id)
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

  const handleVoiceChange = (uri: string) => {
    setSelectedVoiceURI(uri)
    voiceURIRef.current = uri
    if (status === 'playing' && chunks.length > 0) {
      speakFrom(chunkIndexRef.current, chunks)
    }
  }

  const handleSeekClick = (e: MouseEvent<HTMLDivElement>) => {
    if (chunks.length === 0 || !speechSupported) return
    const rect = e.currentTarget.getBoundingClientRect()
    const ratio = Math.max(0, Math.min(0.999, (e.clientX - rect.left) / Math.max(1, rect.width)))
    const nextIdx = Math.floor(ratio * chunks.length)
    speakFrom(nextIdx, chunks)
  }

  const handleStepSentence = (delta: -1 | 1) => {
    if (chunks.length === 0 || !speechSupported) return
    const nextIdx = Math.max(0, Math.min(chunks.length - 1, chunkIndexRef.current + delta))
    speakFrom(nextIdx, chunks)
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
          <div className="studio-audio-seek-row">
            <button
              type="button"
              className="studio-audio-skip"
              onClick={() => handleStepSentence(-1)}
              disabled={chunkIndex <= 0}
              title="Previous sentence"
              aria-label="Previous sentence"
            >
              <ArrowLeftIcon size={10} />
            </button>
            <div
              className="studio-audio-progress-track is-seekable"
              onClick={handleSeekClick}
              role="slider"
              aria-label="Audio progress"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={progressPct}
              title="Click to seek"
            >
              <div className="studio-audio-progress-fill" style={{ width: `${progressPct}%` }} />
            </div>
            <button
              type="button"
              className="studio-audio-skip"
              onClick={() => handleStepSentence(1)}
              disabled={chunkIndex >= chunks.length - 1}
              title="Next sentence"
              aria-label="Next sentence"
            >
              <ArrowRightIcon size={10} />
            </button>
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
          <SparklesIcon size={11} />
          <span>{chunks.length > 0 ? 'New Script' : 'Generate Audio'}</span>
        </button>

        {speechSupported && voices.length > 0 ? (
          <select
            className="studio-voice-select"
            value={selectedVoiceURI}
            onChange={(e) => handleVoiceChange(e.target.value)}
            aria-label="Select voice"
            title="Select speech voice"
          >
            <option value="">Default voice</option>
            {voices.map((v) => (
              <option key={v.voiceURI} value={v.voiceURI}>
                {v.name.replace(/Microsoft |Google /g, '').slice(0, 24)}
              </option>
            ))}
          </select>
        ) : !speechSupported ? (
          <span className="studio-audio-note">Speech unavailable</span>
        ) : null}
      </div>
    </div>
  )
}
