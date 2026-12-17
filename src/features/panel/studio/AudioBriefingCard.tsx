import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import {
  detectSpeechLang,
  extractOutputTitle,
  pickBestVoiceForLang,
  splitSpeechSentences,
  stripMarkdownForSpeech,
  studioLanguageToBcp47,
  type StudioLanguage,
} from '../../../core/studio/studioUtils'
import { translateAudioScriptWithAgent } from '../../../core/studio/translateAudioScript'
import type { ChatMessage, ModelId } from '../../../core/types'
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  PlayIcon,
  StopIcon,
} from '../../common/Icons'

const SPEEDS = [0.9, 1, 1.25, 1.5] as const

const AUDIO_LANG_OPTIONS: ReadonlyArray<{ id: StudioLanguage; short: string; label: string }> = [
  { id: 'English', short: 'EN', label: 'English' },
  { id: 'Bahasa Indonesia', short: 'ID', label: 'Bahasa Indonesia' },
  { id: 'Chinese', short: '中文', label: 'Chinese' },
]

export type AudioPlaybackStatus = 'idle' | 'playing' | 'paused'

export interface AudioBriefingCardProps {
  targetMessage: ChatMessage | null
  isStreaming: boolean
  preferredLanguage?: string
  model: ModelId
  onLanguageChange?: (lang: StudioLanguage) => void
  onGenerateBriefing: () => void
  autoPlaySignal?: number
  stopSignal?: number
  onPlaybackChange?: (state: { messageId: string | null; status: AudioPlaybackStatus }) => void
}

function normalizeStudioLanguage(lang?: string): StudioLanguage {
  const key = (lang || '').trim().toLowerCase()
  if (key.includes('indonesia') || key === 'id') return 'Bahasa Indonesia'
  if (key.includes('chinese') || key === 'zh') return 'Chinese'
  return 'English'
}

/**
 * Audio Overview player with:
 * - True voice-synced progress (character-weighted + `onboundary` word tracking + smooth fallback)
 * - Stable, non-shrinking card layout across language switches, translation, and play/stop
 * - DeepSeek-powered 3-language support (English, Bahasa Indonesia, Chinese)
 */
export function AudioBriefingCard({
  targetMessage,
  isStreaming,
  preferredLanguage = 'English',
  model,
  onLanguageChange,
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
  const [progressPct, setProgressPct] = useState(0)
  const [speedIndex, setSpeedIndex] = useState(1) // 1.0x
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([])
  const [translating, setTranslating] = useState(false)
  const [translatedCache, setTranslatedCache] = useState<Record<string, string>>({})

  const activeLang: StudioLanguage = normalizeStudioLanguage(preferredLanguage)
  const activeBcp47 = studioLanguageToBcp47(activeLang)
  const speed = SPEEDS[speedIndex]

  const activeRunIdRef = useRef(0)
  const chunkIndexRef = useRef(0)
  const speedRef = useRef<number>(speed)
  const voicesRef = useRef<SpeechSynthesisVoice[]>(voices)
  const activeBcp47Ref = useRef(activeBcp47)
  const chunksRef = useRef<string[]>([])
  const progressTimerRef = useRef<number | null>(null)
  const lastPlaySignalRef = useRef(autoPlaySignal)
  const lastStopSignalRef = useRef(stopSignal)

  useEffect(() => {
    speedRef.current = speed
  }, [speed])

  useEffect(() => {
    voicesRef.current = voices
  }, [voices])

  useEffect(() => {
    activeBcp47Ref.current = activeBcp47
  }, [activeBcp47])

  const clearProgressTimer = useCallback(() => {
    if (progressTimerRef.current !== null) {
      window.clearInterval(progressTimerRef.current)
      progressTimerRef.current = null
    }
  }, [])

  // Silently load all system/browser voices behind the scenes (no legacy voice dropdown exposed)
  useEffect(() => {
    if (!speechSupported) return
    const loadVoices = () => {
      try {
        const list = window.speechSynthesis.getVoices() || []
        if (list.length > 0) {
          const seen = new Set<string>()
          const unique = list.filter((v) => {
            if (!v.voiceURI || seen.has(v.voiceURI)) return false
            seen.add(v.voiceURI)
            return true
          })
          setVoices(unique)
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
  const targetId = targetMessage?.id ?? ''
  const cacheKey = targetId ? `${targetId}::${activeLang}` : ''
  const detectedSourceBcp47 = useMemo(() => detectSpeechLang(targetContent), [targetContent])

  const effectiveText = useMemo(() => {
    if (!targetContent) return ''
    if (cacheKey && translatedCache[cacheKey]) return translatedCache[cacheKey]
    return targetContent
  }, [cacheKey, targetContent, translatedCache])

  const chunks = useMemo(() => {
    if (!effectiveText) return []
    return splitSpeechSentences(stripMarkdownForSpeech(effectiveText))
  }, [effectiveText])

  useEffect(() => {
    chunksRef.current = chunks
  }, [chunks])

  const title = useMemo(
    () => (targetMessage ? extractOutputTitle(targetMessage) : 'Audio Overview'),
    [targetMessage],
  )

  const stopPlayback = useCallback(() => {
    activeRunIdRef.current += 1
    clearProgressTimer()
    if (speechSupported) {
      try {
        window.speechSynthesis.cancel()
      } catch {
        // Ignore browser speech cancel errors
      }
    }
    chunkIndexRef.current = 0
    setChunkIndex(0)
    setProgressPct(0)
    setStatus('idle')
  }, [clearProgressTimer, speechSupported])

  const speakFrom = useCallback(
    (startIdx: number, list: string[], langTagOverride?: 'en-US' | 'id-ID' | 'zh-CN') => {
      if (!speechSupported || list.length === 0) return
      activeRunIdRef.current += 1
      clearProgressTimer()
      const runId = activeRunIdRef.current

      try {
        window.speechSynthesis.cancel()
      } catch {
        // Ignore
      }

      const lang = langTagOverride ?? activeBcp47Ref.current

      // Precompute character offsets so progress is strictly proportional to spoken text
      const offsets: number[] = []
      let totalChars = 0
      for (const sentence of list) {
        offsets.push(totalChars)
        totalChars += Math.max(1, sentence.length)
      }
      const safeTotal = Math.max(1, totalChars)

      const speakNext = (idx: number) => {
        if (activeRunIdRef.current !== runId) return
        clearProgressTimer()

        if (idx >= list.length) {
          chunkIndexRef.current = 0
          setChunkIndex(0)
          setProgressPct(100)
          setStatus('idle')
          window.setTimeout(() => {
            if (activeRunIdRef.current === runId) setProgressPct(0)
          }, 450)
          return
        }

        chunkIndexRef.current = idx
        setChunkIndex(idx)
        setStatus('playing')

        const sentence = list[idx]
        const baseChars = offsets[idx] ?? 0
        setProgressPct(Math.min(99, (baseChars / safeTotal) * 100))

        const utterance = new SpeechSynthesisUtterance(sentence)
        utterance.rate = speedRef.current
        const bestVoice = pickBestVoiceForLang(voicesRef.current, lang)
        if (bestVoice) {
          utterance.voice = bestVoice
          utterance.lang = bestVoice.lang || lang
        } else {
          utterance.lang = lang
        }

        let gotBoundary = false
        const startedAt = Date.now()
        // Smooth fallback estimator when a voice does not emit onboundary events
        const charsPerSec = (lang === 'zh-CN' ? 4.8 : 13.5) * speedRef.current

        utterance.onboundary = (ev) => {
          if (activeRunIdRef.current !== runId) return
          if (typeof ev.charIndex === 'number' && ev.charIndex >= 0) {
            gotBoundary = true
            const pct = Math.min(99.5, ((baseChars + ev.charIndex) / safeTotal) * 100)
            setProgressPct(pct)
          }
        }

        progressTimerRef.current = window.setInterval(() => {
          if (activeRunIdRef.current !== runId) {
            clearProgressTimer()
            return
          }
          if (gotBoundary || window.speechSynthesis.paused) return
          const elapsedSec = (Date.now() - startedAt) / 1000
          const estChars = Math.min(sentence.length * 0.94, elapsedSec * charsPerSec)
          const pct = Math.min(99.2, ((baseChars + estChars) / safeTotal) * 100)
          setProgressPct(pct)
        }, 120)

        utterance.onend = () => {
          if (activeRunIdRef.current !== runId) return
          clearProgressTimer()
          const endPct = Math.min(100, ((baseChars + sentence.length) / safeTotal) * 100)
          setProgressPct(endPct)
          speakNext(idx + 1)
        }
        utterance.onerror = () => {
          if (activeRunIdRef.current !== runId) return
          clearProgressTimer()
          setStatus('idle')
        }
        window.speechSynthesis.speak(utterance)
      }

      speakNext(startIdx)
    },
    [clearProgressTimer, speechSupported],
  )

  const ensureLanguageAndPlay = useCallback(
    async (targetLang: StudioLanguage, startIdx = 0) => {
      if (!speechSupported || !targetContent) return
      const targetBcp47 = studioLanguageToBcp47(targetLang)
      const key = targetId ? `${targetId}::${targetLang}` : ''

      if (detectedSourceBcp47 === targetBcp47) {
        const list = splitSpeechSentences(stripMarkdownForSpeech(targetContent))
        speakFrom(startIdx, list, targetBcp47)
        return
      }
      if (key && translatedCache[key]) {
        const list = splitSpeechSentences(stripMarkdownForSpeech(translatedCache[key]))
        speakFrom(startIdx, list, targetBcp47)
        return
      }

      stopPlayback()
      setTranslating(true)
      try {
        const translated = await translateAudioScriptWithAgent({
          sourceText: targetContent,
          targetLanguage: targetLang,
          model,
        })
        if (translated) {
          if (key) {
            setTranslatedCache((prev) => ({ ...prev, [key]: translated }))
          }
          const list = splitSpeechSentences(stripMarkdownForSpeech(translated))
          speakFrom(0, list, targetBcp47)
        }
      } catch {
        const list = splitSpeechSentences(stripMarkdownForSpeech(targetContent))
        speakFrom(0, list, targetBcp47)
      } finally {
        setTranslating(false)
      }
    },
    [
      detectedSourceBcp47,
      model,
      speakFrom,
      speechSupported,
      stopPlayback,
      targetContent,
      targetId,
      translatedCache,
    ],
  )

  useEffect(() => {
    return () => {
      activeRunIdRef.current += 1
      clearProgressTimer()
      if (speechSupported) {
        try {
          window.speechSynthesis.cancel()
        } catch {
          // Ignore
        }
      }
    }
  }, [clearProgressTimer, speechSupported, targetMessage?.id])

  useEffect(() => {
    onPlaybackChange?.({ messageId: targetMessage?.id ?? null, status })
  }, [onPlaybackChange, status, targetMessage?.id])

  useEffect(() => {
    if (autoPlaySignal <= lastPlaySignalRef.current) return
    lastPlaySignalRef.current = autoPlaySignal
    if (targetContent && speechSupported) {
      const id = window.setTimeout(() => {
        void ensureLanguageAndPlay(activeLang, 0)
      }, 0)
      return () => window.clearTimeout(id)
    }
    return undefined
  }, [activeLang, autoPlaySignal, ensureLanguageAndPlay, speechSupported, targetContent])

  useEffect(() => {
    if (stopSignal <= lastStopSignalRef.current) return
    lastStopSignalRef.current = stopSignal
    const id = window.setTimeout(() => stopPlayback(), 0)
    return () => window.clearTimeout(id)
  }, [stopPlayback, stopSignal])

  const handleTogglePlay = () => {
    if (!speechSupported || chunks.length === 0 || translating) return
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
    void ensureLanguageAndPlay(
      activeLang,
      chunkIndexRef.current < chunks.length ? chunkIndexRef.current : 0,
    )
  }

  const handleCycleSpeed = () => {
    const nextIdx = (speedIndex + 1) % SPEEDS.length
    setSpeedIndex(nextIdx)
    speedRef.current = SPEEDS[nextIdx]
    if (status === 'playing' && chunks.length > 0) {
      speakFrom(chunkIndexRef.current, chunks)
    }
  }

  const handleSelectAudioLang = (lang: StudioLanguage) => {
    onLanguageChange?.(lang)
    activeBcp47Ref.current = studioLanguageToBcp47(lang)
    if (status === 'playing' || status === 'paused') {
      void ensureLanguageAndPlay(lang, 0)
    }
  }

  const handleSeekClick = (e: MouseEvent<HTMLDivElement>) => {
    if (chunks.length === 0 || !speechSupported || translating) return
    const rect = e.currentTarget.getBoundingClientRect()
    const ratio = Math.max(0, Math.min(0.999, (e.clientX - rect.left) / Math.max(1, rect.width)))
    // Seek proportionally by character offset so click position matches voice position
    let total = 0
    for (const c of chunks) total += Math.max(1, c.length)
    const targetChar = ratio * total
    let acc = 0
    let targetIdx = 0
    for (let i = 0; i < chunks.length; i++) {
      acc += Math.max(1, chunks[i].length)
      if (acc >= targetChar) {
        targetIdx = i
        break
      }
    }
    speakFrom(targetIdx, chunks)
  }

  const handleStepSentence = (delta: -1 | 1) => {
    if (chunks.length === 0 || !speechSupported || translating) return
    const nextIdx = Math.max(0, Math.min(chunks.length - 1, chunkIndexRef.current + delta))
    speakFrom(nextIdx, chunks)
  }

  const displayCaption = translating
    ? `Preparing ${activeLang} narration…`
    : status !== 'idle' && chunks[chunkIndex]
      ? chunks[chunkIndex]
      : chunks.length > 0
        ? `Ready · ${chunks.length} segments · ${activeLang}`
        : 'Generate a spoken briefing of your sources'

  return (
    <div className={`studio-audio-bar ${status === 'playing' ? 'is-playing' : ''}`}>
      <div className="studio-audio-row">
        <button
          type="button"
          className="studio-audio-play-btn"
          disabled={!speechSupported || chunks.length === 0 || translating}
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
            <PlayIcon size={10} />
          )}
        </button>

        <div className="studio-audio-copy">
          <span className="studio-audio-heading" title={title}>
            {chunks.length > 0 ? title : 'Audio Briefing'}
          </span>
          <span className="studio-audio-sub" title={displayCaption}>
            {displayCaption}
          </span>
        </div>

        <div className="studio-audio-right">
          {chunks.length > 0 && speechSupported ? (
            <button
              type="button"
              className="studio-audio-mini-btn"
              onClick={handleCycleSpeed}
              title="Playback speed"
            >
              {speed}×
            </button>
          ) : null}
          {status !== 'idle' ? (
            <button
              type="button"
              className="studio-audio-mini-btn"
              onClick={stopPlayback}
              title="Stop audio"
              aria-label="Stop audio"
            >
              <StopIcon size={10} />
            </button>
          ) : null}
        </div>
      </div>

      {/* Always-mounted progress track so switching languages / stopping NEVER shrinks the card */}
      <div className="studio-audio-scrubber">
        <div className="studio-audio-seek-row">
          <button
            type="button"
            className="studio-audio-skip"
            onClick={() => handleStepSentence(-1)}
            disabled={chunks.length === 0 || chunkIndex <= 0 || translating}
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
            aria-valuenow={Math.round(progressPct)}
            title="Click to seek"
          >
            <div
              className="studio-audio-progress-fill"
              style={{ width: `${Math.max(0, Math.min(100, progressPct))}%` }}
            />
          </div>
          <button
            type="button"
            className="studio-audio-skip"
            onClick={() => handleStepSentence(1)}
            disabled={chunks.length === 0 || chunkIndex >= chunks.length - 1 || translating}
            title="Next sentence"
            aria-label="Next sentence"
          >
            <ArrowRightIcon size={10} />
          </button>
        </div>
      </div>

      <div className="studio-audio-toolbar">
        <button
          type="button"
          className="studio-audio-script-btn"
          disabled={isStreaming || translating}
          onClick={onGenerateBriefing}
          title="Generate a fresh spoken briefing script"
        >
          {chunks.length > 0 ? 'New script' : 'Generate script'}
        </button>

        {speechSupported ? (
          <div className="studio-audio-lang-group" role="group" aria-label="Audio language">
            {AUDIO_LANG_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                className={`studio-audio-lang-btn ${activeLang === opt.id ? 'is-active' : ''}`}
                disabled={translating}
                onClick={() => handleSelectAudioLang(opt.id)}
                title={opt.label}
              >
                {opt.short}
              </button>
            ))}
          </div>
        ) : (
          <span className="studio-audio-note">Speech unavailable</span>
        )}
      </div>
    </div>
  )
}
