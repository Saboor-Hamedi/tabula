import { Fragment, useMemo, useState } from 'react'
import { parseInlineMarkdown } from '../../../core/parsing/inlineMarkdown'
import type { Flashcard } from '../../../core/studio/studioUtils'
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  CheckIcon,
  RefreshIcon,
  SparklesIcon,
} from '../../common/Icons'

function renderInline(text: string) {
  const tokens = parseInlineMarkdown(text)
  return tokens.map((tok, i) => {
    if (tok.type === 'strong') return <strong key={i}>{tok.value}</strong>
    if (tok.type === 'em') return <em key={i}>{tok.value}</em>
    if (tok.type === 'code') return <code key={i}>{tok.value}</code>
    return <Fragment key={i}>{tok.value}</Fragment>
  })
}

/**
 * Compact block + inline Markdown renderer for Study Cards / Quiz answers.
 * Supports bold, italic, inline code, bullet lists, numbered lists, and paragraphs.
 */
function CardMarkdown({ content }: { content: string }) {
  const blocks = useMemo(() => {
    const lines = content.replace(/\r\n/g, '\n').split('\n')
    const out: Array<
      | { kind: 'p'; text: string }
      | { kind: 'ul'; items: string[] }
      | { kind: 'ol'; items: string[] }
    > = []

    let pBuf: string[] = []
    let listKind: 'ul' | 'ol' | null = null
    let listItems: string[] = []

    const flushP = () => {
      if (pBuf.length > 0) {
        out.push({ kind: 'p', text: pBuf.join(' ').trim() })
        pBuf = []
      }
    }
    const flushList = () => {
      if (listKind && listItems.length > 0) {
        out.push({ kind: listKind, items: listItems })
      }
      listKind = null
      listItems = []
    }

    for (const rawLine of lines) {
      const line = rawLine.trim()
      if (!line) {
        flushP()
        flushList()
        continue
      }
      const ulMatch = /^[-*•]\s+(.+)$/.exec(line)
      if (ulMatch) {
        flushP()
        if (listKind !== 'ul') {
          flushList()
          listKind = 'ul'
        }
        listItems.push(ulMatch[1])
        continue
      }
      const olMatch = /^\d+[.)]\s+(.+)$/.exec(line)
      if (olMatch) {
        flushP()
        if (listKind !== 'ol') {
          flushList()
          listKind = 'ol'
        }
        listItems.push(olMatch[1])
        continue
      }
      const headingMatch = /^#{1,4}\s+(.+)$/.exec(line)
      flushList()
      pBuf.push(headingMatch ? `**${headingMatch[1]}**` : line)
    }

    flushP()
    flushList()
    return out
  }, [content])

  return (
    <div className="studio-card-md">
      {blocks.map((block, idx) => {
        if (block.kind === 'ul') {
          return (
            <ul key={idx}>
              {block.items.map((item, j) => (
                <li key={j}>{renderInline(item)}</li>
              ))}
            </ul>
          )
        }
        if (block.kind === 'ol') {
          return (
            <ol key={idx}>
              {block.items.map((item, j) => (
                <li key={j}>{renderInline(item)}</li>
              ))}
            </ol>
          )
        }
        return <p key={idx}>{renderInline(block.text)}</p>
      })}
    </div>
  )
}

export interface FlashcardsDeckProps {
  cards: Flashcard[]
  isStreaming: boolean
  onGenerateCards: () => void
}

/**
 * Interactive study flashcards deck rendered directly inside the Studio right
 * sidebar. Auto-populates from generated Flashcards / FAQ / Study Guide outputs.
 */
export function FlashcardsDeck({
  cards,
  isStreaming,
  onGenerateCards,
}: FlashcardsDeckProps) {
  const [order, setOrder] = useState<number[] | null>(null)
  const [index, setIndex] = useState(0)
  const [flipped, setFlipped] = useState(false)
  const [mastered, setMastered] = useState<Record<string, boolean>>({})

  const orderedCards = useMemo(() => {
    if (!order || order.length !== cards.length) return cards
    return order.map((i) => cards[i]).filter((c): c is Flashcard => Boolean(c))
  }, [cards, order])

  const safeIndex = orderedCards.length > 0 ? Math.min(index, orderedCards.length - 1) : 0
  const current = orderedCards[safeIndex] ?? null

  const masteredCount = useMemo(
    () => orderedCards.reduce((acc, c) => acc + (mastered[c.id] ? 1 : 0), 0),
    [orderedCards, mastered],
  )

  const handlePrev = () => {
    if (orderedCards.length <= 1) return
    setFlipped(false)
    setIndex((prev) => (prev - 1 + orderedCards.length) % orderedCards.length)
  }

  const handleNext = () => {
    if (orderedCards.length <= 1) return
    setFlipped(false)
    setIndex((prev) => (prev + 1) % orderedCards.length)
  }

  const handleShuffle = () => {
    if (cards.length <= 1) return
    const nextOrder = cards.map((_, i) => i)
    for (let i = nextOrder.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1))
      const tmp = nextOrder[i]
      nextOrder[i] = nextOrder[j]
      nextOrder[j] = tmp
    }
    setOrder(nextOrder)
    setIndex(0)
    setFlipped(false)
  }

  const toggleMastered = () => {
    if (!current) return
    setMastered((prev) => ({ ...prev, [current.id]: !prev[current.id] }))
  }

  if (orderedCards.length === 0) {
    return (
      <div className="studio-deck-empty">
        <p className="studio-deck-empty-text">
          Turn your documents and data into interactive flip-cards for active recall.
        </p>
        <button
          type="button"
          className="studio-deck-gen-btn"
          disabled={isStreaming}
          onClick={onGenerateCards}
        >
          <SparklesIcon size={12} />
          <span>Generate Study Flashcards</span>
        </button>
      </div>
    )
  }

  const isMastered = current ? Boolean(mastered[current.id]) : false
  const masteryPct = Math.round((masteredCount / orderedCards.length) * 100)

  return (
    <div className="studio-deck">
      <div className="studio-deck-meta">
        <span className="studio-deck-counter">
          Card {safeIndex + 1} / {orderedCards.length}
        </span>
        <span className="studio-deck-mastery">
          {masteredCount}/{orderedCards.length} mastered
        </span>
      </div>

      <div className="studio-deck-bar">
        <div className="studio-deck-bar-fill" style={{ width: `${masteryPct}%` }} />
      </div>

      {current ? (
        <button
          type="button"
          className={`studio-flashcard ${flipped ? 'is-flipped' : ''} ${isMastered ? 'is-mastered' : ''}`}
          onClick={() => setFlipped((f) => !f)}
          aria-label={flipped ? 'Show question' : 'Reveal answer'}
        >
          <span className="studio-flashcard-side">
            {flipped ? 'Answer' : 'Question'}
          </span>
          <div className="studio-flashcard-text">
            <CardMarkdown content={flipped ? current.back : current.front} />
          </div>
          <span className="studio-flashcard-hint">
            {flipped ? 'Click to see question' : 'Click to flip'}
          </span>
        </button>
      ) : null}

      <div className="studio-deck-controls">
        <button
          type="button"
          className="studio-deck-icon-btn"
          onClick={handlePrev}
          disabled={orderedCards.length <= 1}
          title="Previous card"
          aria-label="Previous card"
        >
          <ArrowLeftIcon size={13} />
        </button>
        <button
          type="button"
          className={`studio-deck-know-btn ${isMastered ? 'is-active' : ''}`}
          onClick={toggleMastered}
          title="Mark card as mastered"
        >
          <CheckIcon size={12} />
          <span>{isMastered ? 'Mastered' : 'Got it'}</span>
        </button>
        <button
          type="button"
          className="studio-deck-icon-btn"
          onClick={handleShuffle}
          disabled={orderedCards.length <= 1}
          title="Shuffle deck"
          aria-label="Shuffle deck"
        >
          <RefreshIcon size={12} />
        </button>
        <button
          type="button"
          className="studio-deck-icon-btn"
          onClick={handleNext}
          disabled={orderedCards.length <= 1}
          title="Next card"
          aria-label="Next card"
        >
          <ArrowRightIcon size={13} />
        </button>
      </div>
    </div>
  )
}
