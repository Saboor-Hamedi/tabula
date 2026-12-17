import { useEffect, useMemo, useRef, useState } from 'react'
import {
  exportAnalysisAsDoc,
  exportAnalysisAsPdf,
  exportAnalysisAsText,
  saveFullChatReportPdf,
} from '../../core/export/exportFormats'
import {
  clearOpenPresentation,
  loadOpenPresentation,
  type PersistedPresentationSession,
} from '../../core/studio/studioStorage'
import {
  buildAudioBriefingPrompt,
  buildStudioPrompt,
  classifyOutputKind,
  extractFlashcardsFromMessages,
  extractOutputTitle,
  extractQuizQuestionsFromMessages,
  extractSlidesFromMessage,
  OUTPUT_KIND_LABEL,
  STUDIO_LANGUAGES,
  STUDIO_TEMPLATES,
  type SlideItem,
  type StudioCategory,
  type StudioDepth,
  type StudioTemplate,
  type StudioTone,
} from '../../core/studio/studioUtils'
import type { ChatMessage, Session } from '../../core/types'
import { formatTime } from '../../core/utils/format'
import {
  ActivityIcon,
  BarChartIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  CopyIcon,
  DownloadIcon,
  FileIcon,
  PlayIcon,
  SearchIcon,
  SlidersIcon,
  SparklesIcon,
  StopIcon,
  TableIcon,
  ZapIcon,
} from '../common/Icons'
import { useSessionActions, useSessionState } from '../SessionProvider'
import { AudioBriefingCard, type AudioPlaybackStatus } from './studio/AudioBriefingCard'
import { FlashcardsDeck } from './studio/FlashcardsDeck'
import { QuizDeck } from './studio/QuizDeck'
import { SlidePresenterModal } from './studio/SlidePresenterModal'

const PINNED_STORAGE_PREFIX = 'tabula.studio.pinned.'

function loadPinnedIds(sessionId: string): string[] {
  try {
    const raw = window.localStorage.getItem(`${PINNED_STORAGE_PREFIX}${sessionId}`)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

function savePinnedIds(sessionId: string, ids: string[]): void {
  try {
    window.localStorage.setItem(`${PINNED_STORAGE_PREFIX}${sessionId}`, JSON.stringify(ids))
  } catch {
    // Ignore storage quota errors
  }
}

function iconForTemplate(tpl: StudioTemplate) {
  switch (tpl.id) {
    case 'executive-report':
    case 'slide-deck':
      return FileIcon
    case 'briefing-doc':
    case 'risks-actions':
      return ZapIcon
    case 'study-guide':
    case 'flashcards':
    case 'practice-quiz':
      return SparklesIcon
    case 'faq':
      return SearchIcon
    case 'timeline':
      return ActivityIcon
    case 'comparison':
      return TableIcon
    case 'mind-map':
    case 'visual-chart':
      return BarChartIcon
    default:
      return FileIcon
  }
}

const CATEGORIES: Array<{ id: StudioCategory; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'reports', label: 'Reports' },
  { id: 'learn', label: 'Learn' },
  { id: 'visual', label: 'Visual' },
]

const DEPTH_OPTIONS: Array<{ id: StudioDepth; label: string }> = [
  { id: 'concise', label: 'Concise' },
  { id: 'standard', label: 'Standard' },
  { id: 'deep', label: 'Deep' },
]

const TONE_OPTIONS: Array<{ id: StudioTone; label: string }> = [
  { id: 'executive', label: 'Executive' },
  { id: 'academic', label: 'Academic' },
  { id: 'simple', label: 'Simple' },
  { id: 'technical', label: 'Technical' },
]

export interface StudioPanelProps {
  onSwitchToChat?: () => void
}

/**
 * NotebookLM-style Studio panel for the right sidebar.
 *
 * Includes:
 * - Audio Overview player (real Web Speech API playback + spoken briefing script generator)
 * - Customizable 12-template generator grid (Reports, Learn, Visual) with Depth, Tone,
 *   Language, Focus, and per-file Source Scope checkboxes
 * - Interactive Study Flashcards deck built directly into the sidebar
 * - 1-click Full Report export (PDF / Word / TXT / Markdown)
 * - Searchable, pinnable Studio Outputs library with Listen, Copy, Jump, and PDF download
 */
export function StudioPanel({ onSwitchToChat }: StudioPanelProps) {
  const { activeSession, messages, isStreaming, pythonResult } = useSessionState()
  const { sendMessage } = useSessionActions()

  const sessionId = activeSession?.id ?? 'default'

  // Customize controls
  const [category, setCategory] = useState<StudioCategory>('all')
  const [customizeOpen, setCustomizeOpen] = useState(false)
  const [customFocus, setCustomFocus] = useState('')
  const [depth, setDepth] = useState<StudioDepth>('standard')
  const [tone, setTone] = useState<StudioTone>('executive')
  const [language, setLanguage] = useState<string>('English')
  const [excludedSources, setExcludedSources] = useState<Record<string, boolean>>({})

  // Interactive deck toggles (collapsed until user opens or items exist)
  const [deckOpen, setDeckOpen] = useState(false)
  const [quizOpen, setQuizOpen] = useState(false)
  const [presentingDeck, setPresentingDeck] = useState<{
    id: string
    title: string
    slides: SlideItem[]
    initialUi?: PersistedPresentationSession
  } | null>(null)
  const restoredSessionRef = useRef<string | null>(null)

  // Restore Presentation Mode automatically after a page refresh if the user left it open
  useEffect(() => {
    if (!sessionId || messages.length === 0) return
    if (restoredSessionRef.current === sessionId) return
    let cancelled = false
    void loadOpenPresentation(sessionId).then((saved) => {
      if (cancelled) return
      restoredSessionRef.current = sessionId
      if (!saved) return
      const matched = messages.find((m) => m.id === saved.deckId)
      if (!matched) return
      const slides = extractSlidesFromMessage(matched)
      if (slides.length === 0) return
      setPresentingDeck({
        id: matched.id,
        title: saved.deckTitle || extractOutputTitle(matched),
        slides,
        initialUi: saved,
      })
    })
    return () => {
      cancelled = true
    }
  }, [messages, sessionId])

  // Audio Overview state
  const [audioTargetId, setAudioTargetId] = useState<string | null>(null)
  const [audioPlaySignal, setAudioPlaySignal] = useState(0)
  const [audioStopSignal, setAudioStopSignal] = useState(0)
  const [audioPlayback, setAudioPlayback] = useState<{
    messageId: string | null
    status: AudioPlaybackStatus
  }>({ messageId: null, status: 'idle' })

  // Outputs library state
  const [outputSearch, setOutputSearch] = useState('')
  const [pinnedOnly, setPinnedOnly] = useState(false)
  const [pinnedBySession, setPinnedBySession] = useState<Record<string, string[]>>({})
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [exporting, setExporting] = useState<string | null>(null)
  const [exportedKey, setExportedKey] = useState<string | null>(null)

  const pinnedIds = useMemo(
    () => pinnedBySession[sessionId] ?? loadPinnedIds(sessionId),
    [pinnedBySession, sessionId],
  )
  const pinnedSet = useMemo(() => new Set(pinnedIds), [pinnedIds])

  const userTables = useMemo(
    () => (activeSession?.tables ?? []).filter((t) => !t.generated),
    [activeSession?.tables],
  )
  const docs = useMemo(() => activeSession?.documents ?? [], [activeSession?.documents])
  const hasDocs = docs.length > 0
  const hasTables = userTables.length > 0

  const allSources = useMemo(() => {
    const list: Array<{ key: string; name: string; kind: 'doc' | 'table' }> = []
    for (const d of docs) {
      list.push({ key: `doc:${d.key}`, name: d.fileName, kind: 'doc' })
    }
    for (const t of userTables) {
      const label = t.sourceFile || t.name
      if (!list.some((item) => item.name === label)) {
        list.push({ key: `tbl:${t.name}`, name: label, kind: 'table' })
      }
    }
    return list
  }, [docs, userTables])

  const selectedSourceNames = useMemo(() => {
    if (allSources.length <= 1) return []
    const active = allSources.filter((s) => !excludedSources[s.key])
    // If all are selected, return empty (means "all sources")
    if (active.length === allSources.length) return []
    return active.map((s) => s.name)
  }, [allSources, excludedSources])

  const filteredTemplates = useMemo(
    () =>
      category === 'all'
        ? STUDIO_TEMPLATES
        : STUDIO_TEMPLATES.filter((t) => t.category === category),
    [category],
  )

  const generatedOutputs = useMemo(
    () =>
      messages
        .filter((m) => m.role === 'assistant' && !m.error && (m.content?.trim().length ?? 0) > 80)
        .slice(-24)
        .reverse(),
    [messages],
  )

  const filteredOutputs = useMemo(() => {
    const q = outputSearch.trim().toLowerCase()
    const list = generatedOutputs.filter((msg) => {
      if (pinnedOnly && !pinnedSet.has(msg.id)) return false
      if (!q) return true
      const title = extractOutputTitle(msg).toLowerCase()
      const kind = OUTPUT_KIND_LABEL[classifyOutputKind(msg)].toLowerCase()
      return title.includes(q) || kind.includes(q)
    })
    // Float pinned items to top while preserving recency order
    return [...list].sort((a, b) => {
      const ap = pinnedSet.has(a.id) ? 1 : 0
      const bp = pinnedSet.has(b.id) ? 1 : 0
      return bp - ap
    })
  }, [generatedOutputs, outputSearch, pinnedOnly, pinnedSet])

  const flashcards = useMemo(() => extractFlashcardsFromMessages(messages), [messages])
  const showDeckBody = deckOpen || flashcards.length > 0

  const quizQuestions = useMemo(() => extractQuizQuestionsFromMessages(messages), [messages])
  const showQuizBody = quizOpen || quizQuestions.length > 0

  const audioTargetMessage = useMemo(() => {
    if (audioTargetId) {
      const found = generatedOutputs.find((m) => m.id === audioTargetId)
      if (found) return found
    }
    return generatedOutputs[0] ?? null
  }, [audioTargetId, generatedOutputs])

  const resolveSession = (): Session =>
    activeSession ?? {
      id: 'studio-export',
      fileName: 'Tabula_Studio_Report',
      fileType: 'chat',
      fileSize: 0,
      uploadedAt: Date.now(),
      schemaName: 'main',
      tables: [],
      primaryTable: null,
    }

  const customizeOptions = {
    depth,
    tone,
    language,
    focus: customFocus,
    selectedSources: selectedSourceNames,
    hasDocs,
    hasTables,
  }

  const activeCustomizeCount =
    (depth !== 'standard' ? 1 : 0) +
    (tone !== 'executive' ? 1 : 0) +
    (language !== 'English' ? 1 : 0) +
    (selectedSourceNames.length > 0 ? 1 : 0)

  const handleRunTemplate = (tpl: StudioTemplate) => {
    if (isStreaming) return
    const prompt = buildStudioPrompt(tpl, customizeOptions)
    setCustomFocus('')
    onSwitchToChat?.()
    void sendMessage(prompt)
  }

  const handleGenerateAudioBrief = () => {
    if (isStreaming) return
    const prompt = buildAudioBriefingPrompt(customizeOptions)
    setCustomFocus('')
    setAudioTargetId(null)
    onSwitchToChat?.()
    void sendMessage(prompt)
  }

  const handleGenerateFlashcards = () => {
    const tpl = STUDIO_TEMPLATES.find((t) => t.id === 'flashcards')
    if (tpl) handleRunTemplate(tpl)
  }

  const handleGenerateQuiz = () => {
    const tpl = STUDIO_TEMPLATES.find((t) => t.id === 'practice-quiz')
    if (tpl) handleRunTemplate(tpl)
  }

  const handlePresentDeck = (msg: ChatMessage) => {
    const slides = extractSlidesFromMessage(msg)
    if (slides.length === 0) return
    setPresentingDeck({ id: msg.id, title: extractOutputTitle(msg), slides })
  }

  const toggleSource = (key: string) => {
    setExcludedSources((prev) => ({ ...prev, [key]: !prev[key] }))
  }

  const togglePin = (messageId: string) => {
    const next = pinnedSet.has(messageId)
      ? pinnedIds.filter((id) => id !== messageId)
      : [messageId, ...pinnedIds]
    setPinnedBySession((prev) => ({ ...prev, [sessionId]: next }))
    savePinnedIds(sessionId, next)
  }

  const handleToggleOutputAudio = (messageId: string) => {
    const isActiveHere =
      audioPlayback.messageId === messageId && audioPlayback.status !== 'idle'
    if (isActiveHere) {
      setAudioStopSignal((n) => n + 1)
      return
    }
    setAudioTargetId(messageId)
    setAudioPlaySignal((n) => n + 1)
  }

  const handleCopyOutput = async (msg: ChatMessage) => {
    try {
      await navigator.clipboard.writeText(msg.content || '')
      setCopiedId(msg.id)
      window.setTimeout(() => setCopiedId(null), 1600)
    } catch {
      // Ignore clipboard permission errors
    }
  }

  const handleExportAllPdf = async () => {
    if (exporting || messages.length === 0) return
    setExporting('pdf')
    try {
      const { saved } = await saveFullChatReportPdf(resolveSession(), messages, pythonResult)
      if (saved) {
        setExportedKey('pdf')
        window.setTimeout(() => setExportedKey(null), 2000)
      }
    } finally {
      setExporting(null)
    }
  }

  const handleExportAllDocx = async () => {
    if (exporting || messages.length === 0) return
    setExporting('docx')
    try {
      await exportAnalysisAsDoc(resolveSession(), messages, pythonResult)
      setExportedKey('docx')
      window.setTimeout(() => setExportedKey(null), 2000)
    } finally {
      setExporting(null)
    }
  }

  const handleExportAllTxt = () => {
    if (exporting || messages.length === 0) return
    setExporting('txt')
    try {
      exportAnalysisAsText(resolveSession(), messages, pythonResult)
      setExportedKey('txt')
      window.setTimeout(() => setExportedKey(null), 2000)
    } finally {
      setExporting(null)
    }
  }

  const handleExportAllMarkdown = () => {
    if (exporting || messages.length === 0) return
    setExporting('md')
    try {
      const session = resolveSession()
      const md = messages
        .filter((m) => (m.content?.trim().length ?? 0) > 0)
        .map((m) => `## ${m.role === 'user' ? 'Prompt' : extractOutputTitle(m)}\n\n${m.content}`)
        .join('\n\n---\n\n')
      const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      const base = (session.fileName || 'Tabula_Report').replace(/\.[^.]+$/, '')
      a.download = `${base}_report.md`
      a.click()
      URL.revokeObjectURL(url)
      setExportedKey('md')
      window.setTimeout(() => setExportedKey(null), 1800)
    } finally {
      setExporting(null)
    }
  }

  const handleExportSingleOutput = async (message: ChatMessage) => {
    if (exporting) return
    setExporting(message.id)
    try {
      const title = extractOutputTitle(message)
      await exportAnalysisAsPdf(
        { ...resolveSession(), fileName: title },
        [message],
        null,
        undefined,
        { includeUserPrompts: true },
      )
      setExportedKey(message.id)
      window.setTimeout(() => setExportedKey(null), 1800)
    } finally {
      setExporting(null)
    }
  }

  const scrollToMessage = (messageId: string) => {
    onSwitchToChat?.()
    window.requestAnimationFrame(() => {
      const el = document.querySelector<HTMLElement>(
        `.message-assistant[data-message-id="${messageId}"]`,
      )
      el?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    })
  }

  const contextSummary = (() => {
    const parts: string[] = []
    if (docs.length > 0) parts.push(`${docs.length} doc${docs.length === 1 ? '' : 's'}`)
    if (userTables.length > 0) parts.push(`${userTables.length} table${userTables.length === 1 ? '' : 's'}`)
    if (parts.length === 0) return 'Workspace chat'
    return parts.join(' · ')
  })()

  return (
    <div className="studio-panel">
      {/* 1. Audio Overview */}
      <AudioBriefingCard
        targetMessage={audioTargetMessage}
        isStreaming={isStreaming}
        onGenerateBriefing={handleGenerateAudioBrief}
        autoPlaySignal={audioPlaySignal}
        stopSignal={audioStopSignal}
        onPlaybackChange={setAudioPlayback}
      />

      {/* 2. Create Generators */}
      <div className="studio-section">
        <div className="studio-section-head">
          <span className="studio-section-title">Create</span>
          <div className="studio-head-right">
            <button
              type="button"
              className={`studio-customize-toggle ${customizeOpen || activeCustomizeCount > 0 ? 'is-active' : ''}`}
              onClick={() => setCustomizeOpen((o) => !o)}
              title="Customize depth, tone, language & source scope"
              aria-expanded={customizeOpen}
            >
              <SlidersIcon size={11} />
              <span>Style</span>
              {activeCustomizeCount > 0 ? (
                <span className="studio-dot-count">{activeCustomizeCount}</span>
              ) : null}
            </button>
          </div>
        </div>

        {customizeOpen ? (
          <div className="studio-customize-drawer">
            <div className="studio-cust-row">
              <span className="studio-cust-label">Depth</span>
              <div className="studio-seg-group is-three">
                {DEPTH_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    className={`studio-seg-btn ${depth === opt.id ? 'is-active' : ''}`}
                    onClick={() => setDepth(opt.id)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="studio-cust-row">
              <span className="studio-cust-label">Tone</span>
              <div className="studio-seg-group is-two-by-two">
                {TONE_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    className={`studio-seg-btn ${tone === opt.id ? 'is-active' : ''}`}
                    onClick={() => setTone(opt.id)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="studio-cust-row is-inline">
              <label className="studio-cust-label" htmlFor="studio-lang-select">
                Language
              </label>
              <select
                id="studio-lang-select"
                className="studio-lang-select"
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
              >
                {STUDIO_LANGUAGES.map((lang) => (
                  <option key={lang} value={lang}>
                    {lang}
                  </option>
                ))}
              </select>
            </div>

            {allSources.length > 1 ? (
              <div className="studio-cust-row">
                <span className="studio-cust-label">Sources ({allSources.length})</span>
                <div className="studio-source-checks">
                  {allSources.map((src) => {
                    const checked = !excludedSources[src.key]
                    return (
                      <label key={src.key} className="studio-source-check">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleSource(src.key)}
                        />
                        <span title={src.name}>{src.name}</span>
                      </label>
                    )
                  })}
                </div>
              </div>
            ) : null}
          </div>
        ) : null}

        <input
          type="text"
          className="studio-focus-input"
          value={customFocus}
          onChange={(e) => setCustomFocus(e.target.value)}
          placeholder={`Focus (${contextSummary})…`}
          aria-label="Optional report focus"
        />

        <div className="studio-cat-pills" role="tablist" aria-label="Studio categories">
          {CATEGORIES.map((c) => (
            <button
              key={c.id}
              type="button"
              role="tab"
              aria-selected={category === c.id}
              className={`studio-cat-pill ${category === c.id ? 'is-active' : ''}`}
              onClick={() => setCategory(c.id)}
            >
              {c.label}
            </button>
          ))}
        </div>

        <div className="studio-grid">
          {filteredTemplates.map((tpl) => {
            const Icon = iconForTemplate(tpl)
            return (
              <button
                key={tpl.id}
                type="button"
                className="studio-card"
                disabled={isStreaming}
                onClick={() => handleRunTemplate(tpl)}
                title={`${tpl.title} — ${tpl.subtitle}`}
              >
                <span className="studio-card-icon">
                  <Icon size={13} />
                </span>
                <span className="studio-card-title">{tpl.title}</span>
              </button>
            )
          })}
        </div>
      </div>

      {/* 3. Interactive Study Flashcards */}
      <div className="studio-section">
        <div className="studio-section-head">
          <button
            type="button"
            className="studio-collapsible-head"
            onClick={() => setDeckOpen((o) => !o)}
            aria-expanded={showDeckBody}
          >
            <span className="studio-collapsible-left">
              {showDeckBody ? <ChevronDownIcon size={12} /> : <ChevronRightIcon size={12} />}
              <span className="studio-section-title">Study Cards</span>
            </span>
          </button>
          {flashcards.length > 0 ? (
            <span className="studio-count-badge">{flashcards.length}</span>
          ) : (
            <button
              type="button"
              className="studio-inline-action"
              disabled={isStreaming}
              onClick={handleGenerateFlashcards}
              title="Generate interactive study flashcards from your sources"
            >
              <SparklesIcon size={11} />
              <span>Generate</span>
            </button>
          )}
        </div>

        {showDeckBody ? (
          <FlashcardsDeck
            cards={flashcards}
            isStreaming={isStreaming}
            onGenerateCards={handleGenerateFlashcards}
          />
        ) : null}
      </div>

      {/* 3b. Interactive Practice Quiz */}
      <div className="studio-section">
        <div className="studio-section-head">
          <button
            type="button"
            className="studio-collapsible-head"
            onClick={() => setQuizOpen((o) => !o)}
            aria-expanded={showQuizBody}
          >
            <span className="studio-collapsible-left">
              {showQuizBody ? <ChevronDownIcon size={12} /> : <ChevronRightIcon size={12} />}
              <span className="studio-section-title">Practice Quiz</span>
            </span>
          </button>
          {quizQuestions.length > 0 ? (
            <span className="studio-count-badge">{quizQuestions.length}</span>
          ) : (
            <button
              type="button"
              className="studio-inline-action"
              disabled={isStreaming}
              onClick={handleGenerateQuiz}
              title="Generate an interactive multiple-choice practice quiz"
            >
              <SparklesIcon size={11} />
              <span>Generate</span>
            </button>
          )}
        </div>

        {showQuizBody ? (
          <QuizDeck
            sessionId={sessionId}
            questions={quizQuestions}
            isStreaming={isStreaming}
            onGenerateQuiz={handleGenerateQuiz}
          />
        ) : null}
      </div>

      {/* 4. Export Report */}
      <div className="studio-section">
        <div className="studio-section-head">
          <span className="studio-section-title">Export Report</span>
        </div>
        <div className="studio-export-row is-grid-2x2">
          <button
            type="button"
            className="studio-export-btn is-primary"
            disabled={messages.length === 0 || exporting !== null}
            onClick={() => void handleExportAllPdf()}
            title="Save entire chat (tables, charts & images) as a clean PDF"
          >
            {exportedKey === 'pdf' ? <CheckIcon size={12} /> : <DownloadIcon size={12} />}
            <span>{exporting === 'pdf' ? 'Saving…' : exportedKey === 'pdf' ? 'Saved' : 'PDF'}</span>
          </button>
          <button
            type="button"
            className="studio-export-btn"
            disabled={messages.length === 0 || exporting !== null}
            onClick={() => void handleExportAllDocx()}
            title="Export report as Word (.docx)"
          >
            {exportedKey === 'docx' ? <CheckIcon size={12} /> : <DownloadIcon size={12} />}
            <span>{exporting === 'docx' ? 'Saving…' : 'Word'}</span>
          </button>
          <button
            type="button"
            className="studio-export-btn"
            disabled={messages.length === 0 || exporting !== null}
            onClick={handleExportAllMarkdown}
            title="Export report as Markdown (.md)"
          >
            {exportedKey === 'md' ? <CheckIcon size={12} /> : <DownloadIcon size={12} />}
            <span>Markdown</span>
          </button>
          <button
            type="button"
            className="studio-export-btn"
            disabled={messages.length === 0 || exporting !== null}
            onClick={handleExportAllTxt}
            title="Export report as plain text (.txt)"
          >
            {exportedKey === 'txt' ? <CheckIcon size={12} /> : <DownloadIcon size={12} />}
            <span>Text</span>
          </button>
        </div>
      </div>

      {/* 5. Studio Outputs Library */}
      <div className="studio-section">
        <div className="studio-section-head">
          <span className="studio-section-title">Studio Outputs</span>
          <div className="studio-head-right">
            {pinnedIds.length > 0 ? (
              <button
                type="button"
                className={`studio-pin-filter ${pinnedOnly ? 'is-active' : ''}`}
                onClick={() => setPinnedOnly((p) => !p)}
              >
                Pinned ({pinnedIds.length})
              </button>
            ) : null}
            {generatedOutputs.length > 0 ? (
              <span className="studio-count-badge">{generatedOutputs.length}</span>
            ) : null}
          </div>
        </div>

        {generatedOutputs.length > 3 ? (
          <div className="studio-output-search-wrap">
            <SearchIcon size={12} className="studio-output-search-icon" />
            <input
              type="text"
              className="studio-output-search"
              value={outputSearch}
              onChange={(e) => setOutputSearch(e.target.value)}
              placeholder="Filter outputs…"
              aria-label="Filter studio outputs"
            />
          </div>
        ) : null}

        {filteredOutputs.length === 0 ? (
          <div className="studio-empty">
            {generatedOutputs.length === 0
              ? 'Pick any tool above to generate a report, deck, study guide, or mind map.'
              : 'No matching outputs.'}
          </div>
        ) : (
          <div className="studio-outputs-list">
            {filteredOutputs.map((msg) => {
              const title = extractOutputTitle(msg)
              const kind = classifyOutputKind(msg)
              const isPinned = pinnedSet.has(msg.id)
              const isRowAudioActive =
                audioPlayback.messageId === msg.id && audioPlayback.status !== 'idle'
              return (
                <div key={msg.id} className="studio-output-item">
                  <button
                    type="button"
                    className={`studio-output-present-col ${kind === 'slides' ? 'is-slides' : ''}`}
                    onClick={() => handlePresentDeck(msg)}
                    title={`Present "${title}" full-screen`}
                    aria-label={`Present ${title} full-screen`}
                  >
                    <svg
                      width="15"
                      height="15"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.9"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <rect x="2" y="3" width="20" height="14" rx="2.2" />
                      <polygon points="10 7.5 15.5 10 10 12.5 10 7.5" fill="currentColor" stroke="none" />
                      <line x1="8" y1="21" x2="16" y2="21" />
                      <line x1="12" y1="17" x2="12" y2="21" />
                    </svg>
                  </button>
                  <div
                    role="button"
                    tabIndex={0}
                    className={`studio-output-row ${isPinned ? 'is-pinned' : ''}`}
                    onClick={() => scrollToMessage(msg.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        scrollToMessage(msg.id)
                      }
                    }}
                    title={`Jump to "${title}"`}
                  >
                    <div className="studio-output-main">
                      <span className="studio-output-title">{title}</span>
                    </div>
                    <div className="studio-output-bottom">
                      <span className="studio-output-meta">
                        <span className="studio-kind-pill">{OUTPUT_KIND_LABEL[kind]}</span>
                        <span>{formatTime(msg.createdAt)}</span>
                      </span>
                      <div className="studio-output-actions">
                        <button
                          type="button"
                          className={`studio-output-dl ${isPinned ? 'is-pinned' : ''}`}
                          onClick={(e) => {
                            e.stopPropagation()
                            togglePin(msg.id)
                          }}
                          title={isPinned ? 'Unpin output' : 'Pin output'}
                          aria-label={isPinned ? `Unpin ${title}` : `Pin ${title}`}
                        >
                          <span className="studio-star-glyph" aria-hidden="true">
                            {isPinned ? '★' : '☆'}
                          </span>
                        </button>
                        <button
                          type="button"
                          className={`studio-output-dl ${isRowAudioActive ? 'is-audio-active' : ''}`}
                          onClick={(e) => {
                            e.stopPropagation()
                            handleToggleOutputAudio(msg.id)
                          }}
                          title={isRowAudioActive ? 'Stop audio' : 'Listen aloud'}
                          aria-label={
                            isRowAudioActive ? `Stop audio for ${title}` : `Listen to ${title}`
                          }
                        >
                          {isRowAudioActive ? <StopIcon size={10} /> : <PlayIcon size={10} />}
                        </button>
                        <button
                          type="button"
                          className="studio-output-dl"
                          onClick={(e) => {
                            e.stopPropagation()
                            void handleCopyOutput(msg)
                          }}
                          title="Copy output text"
                          aria-label={`Copy ${title}`}
                        >
                          {copiedId === msg.id ? <CheckIcon size={11} /> : <CopyIcon size={11} />}
                        </button>
                        <button
                          type="button"
                          className="studio-output-dl"
                          disabled={exporting !== null}
                          onClick={(e) => {
                            e.stopPropagation()
                            void handleExportSingleOutput(msg)
                          }}
                          title="Download as PDF"
                          aria-label={`Download ${title} as PDF`}
                        >
                          {exportedKey === msg.id ? (
                            <CheckIcon size={11} />
                          ) : (
                            <DownloadIcon size={11} />
                          )}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>
      {presentingDeck ? (
        <SlidePresenterModal
          sessionId={sessionId}
          deckId={presentingDeck.id}
          deckTitle={presentingDeck.title}
          slides={presentingDeck.slides}
          initialUiState={presentingDeck.initialUi}
          onClose={() => {
            void clearOpenPresentation(sessionId)
            setPresentingDeck(null)
          }}
        />
      ) : null}
    </div>
  )
}
