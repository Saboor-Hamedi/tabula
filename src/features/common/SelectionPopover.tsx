import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  lookupDictionaryWord,
  normalizeLookupWord,
  translateText,
  TRANSLATION_LANGUAGES,
  type DictionaryEntry,
} from '../../core/dictionary/lookupWord'
import { CheckIcon, CloseIcon, CopyIcon, GlobeIcon, SendIcon } from './Icons'
import type { TextSelectionAnchor } from './useTextSelection'

const LANG_STORAGE_KEY = 'tabula:translate-lang'

function getStoredLang(): string {
  try {
    return window.localStorage.getItem(LANG_STORAGE_KEY) || 'en'
  } catch {
    return 'en'
  }
}

export interface SelectionPopoverProps {
  selection: TextSelectionAnchor | null
  onClose: () => void
  onReply: (selectedText: string) => void
  /** Optional label for the reply button (default: "Reply"). */
  replyLabel?: string
}

/**
 * Reusable floating selection toolbar + Oxford-style Dictionary & Translation dropdown.
 *
 * Works identically over assistant chat responses and inside the Document Preview Modal.
 */
export function SelectionPopover({
  selection,
  onClose,
  onReply,
  replyLabel = 'Reply',
}: SelectionPopoverProps) {
  const [mode, setMode] = useState<'bar' | 'dictionary'>('bar')
  const [activeTerm, setActiveTerm] = useState('')
  const [targetLang, setTargetLang] = useState<string>(getStoredLang)
  const [dictEntry, setDictEntry] = useState<DictionaryEntry | null>(null)
  const [translation, setTranslation] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [copied, setCopied] = useState(false)
  const abortRef = useRef<AbortController | null>(null)

  // Reset mode whenever a brand-new selection appears
  useEffect(() => {
    setMode('bar')
    setActiveTerm(selection?.text ?? '')
    setDictEntry(null)
    setTranslation(null)
    setLoading(false)
    abortRef.current?.abort()
  }, [selection?.text, selection?.rect.top, selection?.rect.left])

  const runLookup = useCallback(async (term: string, lang: string) => {
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    setLoading(true)
    setDictEntry(null)
    setTranslation(null)

    try {
      const [entry, translated] = await Promise.all([
        lookupDictionaryWord(term, controller.signal),
        lang !== 'en' ? translateText(term, lang, controller.signal) : Promise.resolve(null),
      ])
      if (controller.signal.aborted) return
      setDictEntry(entry)
      setTranslation(translated)
    } catch {
      // Aborted or offline
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false)
      }
    }
  }, [])

  useEffect(() => {
    if (mode !== 'dictionary' || !activeTerm) return
    void runLookup(activeTerm, targetLang)
    return () => abortRef.current?.abort()
  }, [activeTerm, mode, runLookup, targetLang])

  const handleLanguageChange = (nextLang: string) => {
    setTargetLang(nextLang)
    try {
      window.localStorage.setItem(LANG_STORAGE_KEY, nextLang)
    } catch {
      // Ignore storage errors
    }
  }

  const handlePlayAudio = (url: string) => {
    try {
      const audio = new Audio(url)
      void audio.play().catch(() => undefined)
    } catch {
      // Ignore audio failures
    }
  }

  const handleCopy = async () => {
    if (!selection?.text) return
    try {
      await navigator.clipboard.writeText(selection.text)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1200)
    } catch {
      // Ignore clipboard errors
    }
  }

  const positionStyle = useMemo(() => {
    if (!selection || typeof window === 'undefined') return {}
    const vw = window.innerWidth
    const vh = window.innerHeight
    const centerX = selection.rect.left + selection.rect.width / 2
    const popWidth = mode === 'dictionary' ? 372 : 240
    const left = Math.min(Math.max(12, centerX - popWidth / 2), vw - popWidth - 12)

    if (mode === 'dictionary') {
      const spaceBelow = vh - selection.rect.bottom
      const preferBelow = spaceBelow >= 280 || selection.rect.top < 260
      const top = preferBelow
        ? Math.min(selection.rect.bottom + 10, vh - 360)
        : Math.max(12, selection.rect.top - 360)
      return { left: `${left}px`, top: `${Math.max(12, top)}px`, width: `${popWidth}px` }
    }

    const top =
      selection.rect.top > 56
        ? selection.rect.top - 44
        : Math.min(selection.rect.bottom + 8, vh - 48)
    return { left: `${left}px`, top: `${top}px` }
  }, [mode, selection])

  if (!selection || typeof document === 'undefined') return null

  const isSingleWord = Boolean(normalizeLookupWord(activeTerm))

  return createPortal(
    <div
      className={`selection-popover ${mode === 'dictionary' ? 'is-dictionary' : 'is-bar'}`}
      style={positionStyle}
      role="dialog"
      aria-label={mode === 'dictionary' ? 'Dictionary and translation' : 'Text selection actions'}
      onMouseDown={(e) => e.stopPropagation()}
    >
      {mode === 'bar' ? (
        <div className="selection-bar">
          <button
            type="button"
            className="selection-bar-btn"
            onClick={() => {
              onReply(selection.text)
              onClose()
            }}
            title="Reply on this selection"
          >
            <SendIcon size={11} />
            <span>{replyLabel}</span>
          </button>
          <span className="selection-bar-sep" aria-hidden />
          <button
            type="button"
            className="selection-bar-btn"
            onClick={() => {
              setActiveTerm(selection.text)
              setMode('dictionary')
            }}
            title="Meaning, synonyms, examples & translation"
          >
            <GlobeIcon size={11} />
            <span>Translate</span>
          </button>
          <span className="selection-bar-sep" aria-hidden />
          <button
            type="button"
            className="selection-bar-btn is-icon"
            onClick={() => void handleCopy()}
            title="Copy"
            aria-label="Copy selected text"
          >
            {copied ? <CheckIcon size={11} /> : <CopyIcon size={11} />}
          </button>
        </div>
      ) : (
        <div className="selection-dict-card">
          <div className="selection-dict-body">
            <div className="selection-dict-top">
              <div className="selection-dict-term-wrap">
                <strong className="selection-dict-word" title={activeTerm}>
                  {dictEntry?.word || (activeTerm.length > 34 ? `${activeTerm.slice(0, 33)}…` : activeTerm)}
                </strong>
                {dictEntry?.phonetic ? (
                  <span className="selection-dict-phonetic">{dictEntry.phonetic}</span>
                ) : null}
                {dictEntry?.audioUrl ? (
                  <button
                    type="button"
                    className="selection-dict-audio-btn"
                    onClick={() => handlePlayAudio(dictEntry.audioUrl!)}
                    title="Pronounce"
                    aria-label="Listen to pronunciation"
                  >
                    <svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                      <polygon points="3 6 6 6 9.5 3 9.5 13 6 10 3 10" />
                      <path d="M12 5.5a3.5 3.5 0 0 1 0 5" />
                    </svg>
                  </button>
                ) : null}
              </div>

              <div className="selection-dict-top-actions">
                <select
                  className="selection-dict-lang"
                  value={targetLang}
                  onChange={(e) => handleLanguageChange(e.target.value)}
                  aria-label="Target language"
                >
                  {TRANSLATION_LANGUAGES.map((lang) => (
                    <option key={lang.code} value={lang.code}>
                      {lang.label}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="selection-dict-close"
                  onClick={onClose}
                  aria-label="Close"
                  title="Close"
                >
                  <CloseIcon size={12} />
                </button>
              </div>
            </div>

            {loading ? (
              <div className="selection-dict-loading">
                <span className="spinner spinner-small" aria-hidden />
                <span>Looking up…</span>
              </div>
            ) : (
              <>
                {translation ? (
                  <div className="selection-dict-translation">
                    <p className="selection-dict-trans-text">{translation}</p>
                  </div>
                ) : null}

                {dictEntry && dictEntry.meanings.length > 0 ? (
                  <div className="selection-dict-meanings">
                    {dictEntry.meanings.map((meaning) => (
                      <section key={meaning.partOfSpeech} className="selection-dict-meaning">
                        <span className="selection-dict-pos">{meaning.partOfSpeech}</span>
                        <ol className="selection-dict-defs">
                          {meaning.definitions.slice(0, 3).map((def, idx) => (
                            <li key={idx}>
                              <span className="selection-dict-def-text">{def.definition}</span>
                              {def.example ? (
                                <span className="selection-dict-example">“{def.example}”</span>
                              ) : null}
                            </li>
                          ))}
                        </ol>
                        {meaning.synonyms.length > 0 ? (
                          <div className="selection-dict-syns">
                            {meaning.synonyms.slice(0, 6).map((syn) => (
                              <button
                                key={syn}
                                type="button"
                                className="selection-dict-syn-pill"
                                onClick={() => setActiveTerm(syn)}
                                title={`Look up "${syn}"`}
                              >
                                {syn}
                              </button>
                            ))}
                          </div>
                        ) : null}
                      </section>
                    ))}
                  </div>
                ) : !translation ? (
                  <p className="selection-dict-empty">
                    {isSingleWord
                      ? `No dictionary entry for "${activeTerm}". Pick a language above to translate.`
                      : 'Choose a language above to translate this phrase.'}
                  </p>
                ) : null}
              </>
            )}
          </div>
        </div>
      )}
    </div>,
    document.body,
  )
}
