import { describe, expect, it } from 'vitest'
import type { ChatMessage } from '../types'
import {
  buildAudioBriefingPrompt,
  buildStudioPrompt,
  classifyOutputKind,
  extractFlashcardsFromMessages,
  extractQuizQuestionsFromMessages,
  extractSlidesFromMessage,
  splitSpeechSentences,
  stripMarkdownForSpeech,
  STUDIO_TEMPLATES,
} from './studioUtils'

function makeAssistantMessage(id: string, content: string): ChatMessage {
  return {
    id,
    role: 'assistant',
    content,
    createdAt: Date.now(),
  }
}

describe('studioUtils', () => {
  it('strips markdown syntax, code blocks, and table pipes cleanly for speech', () => {
    const md = [
      '# Executive Summary',
      '',
      '**Revenue** grew by `18.5%` in [Q4 Report](https://example.com/q4).',
      '',
      '```mermaid',
      'graph TD; A-->B;',
      '```',
      '',
      '| Metric | Value |',
      '| --- | --- |',
      '| Margin | 42% |',
    ].join('\n')

    const speech = stripMarkdownForSpeech(md)
    expect(speech).toContain('Executive Summary')
    expect(speech).toContain('Revenue grew by 18.5% in Q4 Report')
    expect(speech).not.toContain('```')
    expect(speech).not.toContain('graph TD')
    expect(speech).not.toContain('https://')
    expect(speech).not.toContain('|')
  })

  it('splits long speech text into sentence-bounded chunks', () => {
    const text =
      'First sentence is clear. Second sentence adds detail. Third sentence explains the revenue jump in Q4. Fourth sentence gives the regional breakdown across Europe and North America. Fifth sentence closes with a recommendation.'
    const chunks = splitSpeechSentences(text)
    expect(chunks.length).toBeGreaterThanOrEqual(1)
    expect(chunks.join(' ')).toBe(text)
  })

  it('extracts Front/Back and Q/A flashcards from assistant messages', () => {
    const msg1 = makeAssistantMessage(
      'm1',
      [
        '**Card 1**',
        '**Front:** What is spaced repetition?',
        '**Back:** Reviewing material at expanding intervals to strengthen long-term memory (Page 42).',
        '',
        '**Card 2**',
        '**Front:** What is **active recall**?',
        '**Back:** Retrieving information from memory without looking:\n- Strengthens retrieval pathways\n- Beats passive rereading',
      ].join('\n'),
    )
    const msg2 = makeAssistantMessage(
      'm2',
      [
        '**Q1:** Why did margin expand?',
        '**A1:** Lower fulfillment costs lifted gross margin by 3.2 points.',
      ].join('\n'),
    )

    const cards = extractFlashcardsFromMessages([msg1, msg2])
    expect(cards.length).toBe(3)
    expect(cards.some((c) => c.front.includes('spaced repetition'))).toBe(true)
    expect(cards.some((c) => c.front.includes('**active recall**') && c.back.includes('- Strengthens'))).toBe(true)
    expect(cards.some((c) => c.front.includes('Why did margin expand'))).toBe(true)
  })

  it('builds customized prompts with depth, tone, language, focus, and selected sources', () => {
    const tpl = STUDIO_TEMPLATES.find((t) => t.id === 'executive-report')!
    const prompt = buildStudioPrompt(tpl, {
      depth: 'deep',
      tone: 'academic',
      language: 'Spanish',
      focus: 'Q4 margins',
      selectedSources: ['Annual_Report.pdf', 'Q4_Sales.xlsx'],
      hasDocs: true,
      hasTables: true,
    })

    expect(prompt).toContain('Q4 margins')
    expect(prompt).toContain('Annual_Report.pdf, Q4_Sales.xlsx')
    expect(prompt).toContain('academic tone')
    expect(prompt).toContain('Go deep and thorough')
    expect(prompt).toContain('Spanish')
    expect(prompt).toContain('Do NOT write any preamble')
  })

  it('builds audio briefing prompt and classifies output kinds accurately', () => {
    const audioPrompt = buildAudioBriefingPrompt({
      depth: 'standard',
      tone: 'executive',
      language: 'English',
      focus: 'Chapter 2',
      selectedSources: [],
      hasDocs: true,
      hasTables: false,
    })
    expect(audioPrompt).toContain('Audio Briefing Script')
    expect(audioPrompt).toContain('Chapter 2')

    expect(classifyOutputKind(makeAssistantMessage('a', '**Front:** X\n**Back:** Y'))).toBe('flashcards')
    expect(classifyOutputKind(makeAssistantMessage('b', '# Mind Map\n```mermaid\nmindmap\n```'))).toBe('mindmap')
    expect(classifyOutputKind(makeAssistantMessage('c', '# Practice Quiz\nMultiple-choice questions'))).toBe('quiz')
  })

  it('extracts multiple-choice quiz questions with answer key and slides with speaker notes', () => {
    const quizMsg = makeAssistantMessage(
      'q1',
      [
        '# Practice Quiz',
        '',
        '1. Which technique strengthens long-term retention most?',
        'A) Passive rereading',
        'B) Spaced repetition',
        'C) Highlighting',
        'D) Skimming',
        '',
        '2. What is the Feynman Technique used for?',
        'A) Speed reading',
        'B) Exposing gaps by explaining simply',
        'C) Memorizing dates',
        'D) Taking verbatim notes',
        '',
        '### Answer Key',
        '1. **B** — Spacing reviews over time consolidates memory.',
        '2. **B** — Teaching in plain terms reveals understanding gaps.',
      ].join('\n'),
    )
    const questions = extractQuizQuestionsFromMessages([quizMsg])
    expect(questions.length).toBe(2)
    expect(questions[0].correctLabel).toBe('B')
    expect(questions[0].explanation).toContain('consolidates memory')
    expect(questions[1].options.length).toBe(4)

    // Table-based Answer Key & bare letter lines
    const tableQuizMsg = makeAssistantMessage(
      'q2',
      [
        '# Practice Quiz',
        '1. First question?',
        'A. Opt 1',
        'B. Opt 2',
        '2. Second question?',
        'A. Opt 1',
        'B. Opt 2',
        '',
        '## Answer Key',
        '| # | Answer | Rationale |',
        '|---|--------|-----------|',
        '| 1 | **A** | First rationale |',
        '| 2 | **B** | Second rationale |',
      ].join('\n'),
    )
    const tableQuestions = extractQuizQuestionsFromMessages([tableQuizMsg])
    expect(tableQuestions.length).toBe(2)
    expect(tableQuestions[0].correctLabel).toBe('A')
    expect(tableQuestions[0].explanation).toBe('First rationale')
    expect(tableQuestions[1].correctLabel).toBe('B')
    expect(tableQuestions[1].explanation).toBe('Second rationale')

    const slideMsg = makeAssistantMessage(
      's1',
      [
        '# Q4 Deck',
        '',
        '## Slide 1: Executive Summary',
        '- Revenue grew 18%',
        '- Margins expanded',
        '',
        '**Speaker Notes:** Emphasize Q4 momentum.',
        '',
        '## Slide 2: Next Steps',
        '- Expand EU channel',
      ].join('\n'),
    )
    const slides = extractSlidesFromMessage(slideMsg)
    expect(slides.length).toBe(2)
    expect(slides[0].title).toBe('Slide 1: Executive Summary')
    expect(slides[0].speakerNotes).toContain('Emphasize Q4 momentum')
    expect(slides[0].bodyMarkdown).not.toContain('Speaker Notes')
  })
})
