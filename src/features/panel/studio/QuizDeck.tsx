import { Fragment, useEffect, useMemo, useState } from 'react'
import { parseInlineMarkdown } from '../../../core/parsing/inlineMarkdown'
import {
  deleteQuizProgress,
  loadQuizProgress,
  saveQuizProgress,
  type PersistedQuizProgress,
  type QuizChoice,
} from '../../../core/studio/studioStorage'
import type { QuizQuestion } from '../../../core/studio/studioUtils'
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  CheckIcon,
  CloseIcon,
  RefreshIcon,
  SparklesIcon,
} from '../../common/Icons'

const EMPTY_QUIZ_STATE: PersistedQuizProgress = {
  index: 0,
  answers: {},
  showSummary: false,
}

function renderInline(text: string) {
  const safe = typeof text === 'string' ? text : String(text ?? '')
  const tokens = parseInlineMarkdown(safe)
  return tokens.map((tok, i) => {
    if (tok.type === 'strong') return <strong key={i}>{tok.value}</strong>
    if (tok.type === 'em') return <em key={i}>{tok.value}</em>
    if (tok.type === 'code') return <code key={i}>{tok.value}</code>
    return <Fragment key={i}>{tok.value}</Fragment>
  })
}

export interface QuizDeckProps {
  sessionId: string
  questions: QuizQuestion[]
  isStreaming: boolean
  onGenerateQuiz: () => void
}

/**
 * Interactive Practice Quiz widget rendered inside the Studio sidebar.
 * Persists selected answers, question index, and completion state to localStorage,
 * with unmistakable right/wrong visual feedback and an end-of-quiz results summary.
 */
export function QuizDeck({
  sessionId,
  questions,
  isStreaming,
  onGenerateQuiz,
}: QuizDeckProps) {
  const quizSourceId = questions[0]?.sourceMessageId ?? ''
  const storageKey = `${sessionId}:${quizSourceId}`

  const [stateByKey, setStateByKey] = useState<Record<string, PersistedQuizProgress>>({})

  useEffect(() => {
    if (!quizSourceId) return
    let cancelled = false
    void loadQuizProgress(sessionId, quizSourceId).then((saved) => {
      if (cancelled || !saved) return
      setStateByKey((prev) => (prev[storageKey] ? prev : { ...prev, [storageKey]: saved }))
    })
    return () => {
      cancelled = true
    }
  }, [quizSourceId, sessionId, storageKey])

  const activeState = stateByKey[storageKey] ?? EMPTY_QUIZ_STATE
  const { index, answers, showSummary = false } = activeState

  const updateQuizState = (updater: (prev: PersistedQuizProgress) => PersistedQuizProgress) => {
    setStateByKey((prev) => {
      const curr = prev[storageKey] ?? EMPTY_QUIZ_STATE
      const next = updater(curr)
      if (quizSourceId) {
        void saveQuizProgress(sessionId, quizSourceId, next)
      }
      return { ...prev, [storageKey]: next }
    })
  }

  const safeIndex = questions.length > 0 ? Math.min(index, questions.length - 1) : 0
  const current = questions[safeIndex] ?? null

  const { answeredCount, correctCount, gradedCount } = useMemo(() => {
    let answered = 0
    let correct = 0
    let graded = 0
    for (const q of questions) {
      const pick = answers[q.id]
      if (pick) {
        answered += 1
        if (q.correctLabel) {
          graded += 1
          if (pick === q.correctLabel) correct += 1
        }
      }
    }
    return { answeredCount: answered, correctCount: correct, gradedCount: graded }
  }, [answers, questions])

  if (questions.length === 0) {
    return (
      <div className="studio-deck-empty">
        <p className="studio-deck-empty-text">
          Test your understanding with interactive multiple-choice questions and instant feedback.
        </p>
        <button
          type="button"
          className="studio-deck-gen-btn"
          disabled={isStreaming}
          onClick={onGenerateQuiz}
        >
          <SparklesIcon size={12} />
          <span>Generate Practice Quiz</span>
        </button>
      </div>
    )
  }

  const allAnswered = answeredCount >= questions.length
  const picked = current ? answers[current.id] ?? null : null
  const isGraded = Boolean(picked && current?.correctLabel)
  const isPickedCorrect = Boolean(isGraded && picked === current?.correctLabel)
  const denom = gradedCount > 0 ? questions.length : answeredCount || questions.length
  const scorePct = denom > 0 ? Math.round((correctCount / denom) * 100) : 0
  const hasNext = safeIndex < questions.length - 1

  const handleSelect = (label: QuizChoice) => {
    if (!current) return
    if (current.correctLabel && answers[current.id]) return
    updateQuizState((prev) => ({
      ...prev,
      answers: { ...prev.answers, [current.id]: label },
    }))
  }

  const handleStep = (delta: -1 | 1) => {
    updateQuizState((prev) => ({
      ...prev,
      showSummary: false,
      index: (Math.min(prev.index, questions.length - 1) + delta + questions.length) % questions.length,
    }))
  }

  const handleJumpTo = (targetIdx: number) => {
    updateQuizState((prev) => ({
      ...prev,
      showSummary: false,
      index: Math.max(0, Math.min(questions.length - 1, targetIdx)),
    }))
  }

  const handleOpenSummary = () => {
    updateQuizState((prev) => ({ ...prev, showSummary: true }))
  }

  const handleReset = () => {
    if (quizSourceId) {
      void deleteQuizProgress(sessionId, quizSourceId)
    }
    setStateByKey((prev) => ({ ...prev, [storageKey]: EMPTY_QUIZ_STATE }))
  }

  if (showSummary) {
    const missedCount = Math.max(0, gradedCount - correctCount)
    const headline =
      gradedCount === 0
        ? 'Quiz Completed'
        : scorePct >= 85
          ? 'Excellent Mastery'
          : scorePct >= 60
            ? 'Solid Progress'
            : 'Room to Review'

    return (
      <div className="studio-deck">
        <div className="studio-quiz-summary">
          <div className="studio-quiz-summary-top">
            <span className="studio-quiz-summary-kicker">{headline}</span>
            <span className="studio-quiz-summary-pct">
              {gradedCount > 0 ? `${scorePct}%` : `${answeredCount}/${questions.length}`}
            </span>
          </div>

          <div className="studio-quiz-summary-stats">
            {gradedCount > 0 ? (
              <>
                <span className="studio-quiz-stat is-correct">
                  <CheckIcon size={11} />
                  {correctCount} correct
                </span>
                <span className="studio-quiz-stat is-wrong">
                  <CloseIcon size={11} />
                  {missedCount} missed
                </span>
              </>
            ) : (
              <span className="studio-quiz-stat">
                {answeredCount} of {questions.length} answered
              </span>
            )}
          </div>

          <div className="studio-quiz-review-pills">
            {questions.map((q, qIdx) => {
              const pick = answers[q.id]
              const ok = Boolean(pick && q.correctLabel && pick === q.correctLabel)
              const wrong = Boolean(pick && q.correctLabel && pick !== q.correctLabel)
              return (
                <button
                  key={q.id}
                  type="button"
                  className={`studio-quiz-review-pill ${
                    ok ? 'is-correct' : wrong ? 'is-wrong' : ''
                  }`}
                  onClick={() => handleJumpTo(qIdx)}
                  title={`Review Q${qIdx + 1}`}
                >
                  Q{qIdx + 1}
                </button>
              )
            })}
          </div>

          <div className="studio-quiz-summary-actions">
            <button
              type="button"
              className="studio-quiz-summary-btn is-primary"
              onClick={handleReset}
            >
              <RefreshIcon size={11} />
              <span>Retake Quiz</span>
            </button>
            <button
              type="button"
              className="studio-quiz-summary-btn"
              onClick={() => handleJumpTo(0)}
            >
              <span>Review</span>
            </button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="studio-deck">
      <div className="studio-deck-meta">
        <span className="studio-deck-counter">
          Q{safeIndex + 1} / {questions.length}
        </span>
        <div className="studio-deck-meta-right">
          <span className="studio-deck-mastery">
            Score: {correctCount}/{answeredCount || questions.length}
          </span>
          {allAnswered ? (
            <button
              type="button"
              className="studio-quiz-results-link"
              onClick={handleOpenSummary}
            >
              Results
            </button>
          ) : null}
        </div>
      </div>

      <div className="studio-deck-bar">
        <div className="studio-deck-bar-fill" style={{ width: `${scorePct}%` }} />
      </div>

      {current ? (
        <div className="studio-quiz-card">
          <div className="studio-quiz-question">{renderInline(current.question)}</div>
          <div className="studio-quiz-options">
            {current.options.map((opt, optIdx) => {
              const isSelected = picked === opt.label
              const isCorrectOpt = current.correctLabel === opt.label
              let stateClass = ''
              if (picked) {
                if (isGraded) {
                  if (isCorrectOpt) stateClass = 'is-correct'
                  else if (isSelected) stateClass = 'is-wrong'
                  else stateClass = 'is-dimmed'
                } else if (isSelected) {
                  stateClass = 'is-selected'
                }
              }
              return (
                <button
                  key={`${current.id}-${opt.label}-${optIdx}`}
                  type="button"
                  className={`studio-quiz-opt ${stateClass}`}
                  disabled={Boolean(picked && isGraded)}
                  onClick={() => handleSelect(opt.label)}
                >
                  <span className="studio-quiz-opt-key">{opt.label}</span>
                  <span className="studio-quiz-opt-text">{renderInline(opt.text)}</span>
                  {isGraded && isCorrectOpt ? (
                    <CheckIcon size={12} className="studio-quiz-opt-check" />
                  ) : isGraded && isSelected && !isCorrectOpt ? (
                    <CloseIcon size={12} className="studio-quiz-opt-wrong" />
                  ) : null}
                </button>
              )
            })}
          </div>

          {picked ? (
            <div
              className={`studio-quiz-feedback ${
                isGraded ? (isPickedCorrect ? 'is-correct' : 'is-wrong') : 'is-neutral'
              }`}
            >
              <div className="studio-quiz-verdict">
                {isGraded ? (
                  isPickedCorrect ? (
                    <>
                      <CheckIcon size={12} />
                      <span>Correct!</span>
                    </>
                  ) : (
                    <>
                      <CloseIcon size={12} />
                      <span>Incorrect · Answer: {current.correctLabel}</span>
                    </>
                  )
                ) : (
                  <span>Selected {picked} · Check Answer Key in chat</span>
                )}
              </div>
              {current.explanation ? (
                <div className="studio-quiz-explain-body">{renderInline(current.explanation)}</div>
              ) : null}
              {hasNext ? (
                <button
                  type="button"
                  className="studio-quiz-next-btn"
                  onClick={() => handleStep(1)}
                >
                  <span>Next Question</span>
                  <ArrowRightIcon size={11} />
                </button>
              ) : (
                <button
                  type="button"
                  className="studio-quiz-next-btn is-finish"
                  onClick={handleOpenSummary}
                >
                  <span>See Final Score</span>
                  <ArrowRightIcon size={11} />
                </button>
              )}
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="studio-deck-controls">
        <button
          type="button"
          className="studio-deck-icon-btn"
          onClick={() => handleStep(-1)}
          disabled={questions.length <= 1}
          title="Previous question"
          aria-label="Previous question"
        >
          <ArrowLeftIcon size={13} />
        </button>
        <button
          type="button"
          className="studio-deck-know-btn"
          onClick={handleReset}
          disabled={answeredCount === 0}
          title="Reset quiz answers"
        >
          <RefreshIcon size={11} />
          <span>Reset</span>
        </button>
        <button
          type="button"
          className="studio-deck-icon-btn"
          onClick={() => handleStep(1)}
          disabled={questions.length <= 1}
          title="Next question"
          aria-label="Next question"
        >
          <ArrowRightIcon size={13} />
        </button>
      </div>
    </div>
  )
}
