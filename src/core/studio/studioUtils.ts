import type { ChatMessage } from '../types'
import type { SlideLayoutType } from './slideLayouts'

export type StudioDepth = 'concise' | 'standard' | 'deep'
export type StudioTone = 'executive' | 'academic' | 'simple' | 'technical'
export type StudioCategory = 'all' | 'reports' | 'learn' | 'visual'
export type StudioOutputKind =
  | 'report'
  | 'briefing'
  | 'slides'
  | 'study'
  | 'flashcards'
  | 'quiz'
  | 'faq'
  | 'mindmap'
  | 'chart'
  | 'timeline'
  | 'comparison'
  | 'audio'
  | 'general'

export interface StudioCustomizeOptions {
  depth: StudioDepth
  tone: StudioTone
  language: string
  focus: string
  selectedSources: string[]
  hasDocs: boolean
  hasTables: boolean
}

export interface StudioTemplate {
  id: string
  title: string
  subtitle: string
  category: Exclude<StudioCategory, 'all'>
  kind: StudioOutputKind
  buildBody: (ctx: { hasDocs: boolean; hasTables: boolean; focus: string }) => string
}

export interface Flashcard {
  id: string
  front: string
  back: string
  sourceMessageId: string
}

export const STUDIO_LANGUAGES = ['English', 'Bahasa Indonesia', 'Chinese'] as const

export type StudioLanguage = (typeof STUDIO_LANGUAGES)[number]

const STUDIO_LANGUAGE_BCP47: Record<string, string> = {
  english: 'en-US',
  'bahasa indonesia': 'id-ID',
  indonesian: 'id-ID',
  chinese: 'zh-CN',
}

export function studioLanguageToBcp47(lang: string): 'en-US' | 'id-ID' | 'zh-CN' {
  const key = (lang || '').trim().toLowerCase()
  if (key.includes('indonesia') || key === 'id' || key === 'id-id') return 'id-ID'
  if (key.includes('chinese') || key === 'zh' || key === 'zh-cn') return 'zh-CN'
  return 'en-US'
}

/**
 * Detects whether a spoken script is English (`en-US`), Bahasa Indonesia (`id-ID`),
 * or Chinese (`zh-CN`), falling back to the user's selected Studio language.
 */
export function detectSpeechLang(text: string, preferredLanguage?: string): 'en-US' | 'id-ID' | 'zh-CN' {
  const sample = (text || '').slice(0, 1200)
  if (sample.trim().length >= 8) {
    if (/[\u4e00-\u9fff]/.test(sample)) return 'zh-CN'

    const lower = ` ${sample.toLowerCase()} `
    const idHits = (
      lower.match(
        /\b(yang|dan|untuk|dengan|dalam|tidak|adalah|dari|pada|ini|itu|kita|dapat|secara|atau|oleh|akan|lebih|sebagai|karena|harus|belajar|pembelajaran|bahwa|tentang|merupakan)\b/g,
      ) || []
    ).length
    const enHits = (
      lower.match(
        /\b(the|and|that|with|from|this|have|your|into|their|about|which|would|there|should|because|through|learning|between|summary)\b/g,
      ) || []
    ).length

    if (idHits >= 3 && idHits > enHits) return 'id-ID'
    if (enHits >= 3 && enHits >= idHits) return 'en-US'
  }

  const prefKey = (preferredLanguage || '').trim().toLowerCase()
  if (prefKey && STUDIO_LANGUAGE_BCP47[prefKey]) {
    return STUDIO_LANGUAGE_BCP47[prefKey] as 'en-US' | 'id-ID' | 'zh-CN'
  }
  return 'en-US'
}

/**
 * Picks the highest-quality native voice for `en-US`, `id-ID`, or `zh-CN`,
 * strongly preferring Natural / Neural / Google / Online voices and avoiding
 * robotic legacy desktop SAPI voices whenever a better voice is installed.
 */
export function pickBestVoiceForLang(
  voices: SpeechSynthesisVoice[],
  langTag: string,
): SpeechSynthesisVoice | null {
  if (voices.length === 0) return null
  const norm = langTag.toLowerCase().replace('_', '-')
  const base = norm.split('-')[0]

  const rankVoice = (v: SpeechSynthesisVoice): number => {
    const vLang = (v.lang || '').toLowerCase().replace('_', '-')
    const vBase = vLang.split('-')[0]
    let score = 0
    if (vLang === norm) score += 100
    else if (vBase === base) score += 60
    else return -1

    const name = (v.name || '').toLowerCase()
    if (name.includes('natural') || name.includes('neural')) score += 40
    if (name.includes('google')) score += 32
    if (name.includes('online')) score += 24
    if (name.includes('samantha') || name.includes('enhanced') || name.includes('premium')) score += 20
    // Deprioritize robotic legacy Windows SAPI desktop voices
    if (
      name.includes('microsoft david') ||
      name.includes('microsoft zira') ||
      name.includes('microsoft mark')
    ) {
      score -= 35
    }
    if (v.default) score += 3
    return score
  }

  let best: SpeechSynthesisVoice | null = null
  let bestScore = -1000
  for (const v of voices) {
    const s = rankVoice(v)
    if (s >= 0 && s > bestScore) {
      bestScore = s
      best = v
    }
  }
  return best
}

export const STUDIO_TEMPLATES: readonly StudioTemplate[] = [
  {
    id: 'executive-report',
    title: 'Executive Report',
    subtitle: 'Full analysis, tables & takeaways',
    category: 'reports',
    kind: 'report',
    buildBody: ({ hasDocs, hasTables, focus }) =>
      `Create a comprehensive, publication-grade Executive Report${focus ? ` focused on: ${focus}` : ''}. Structure it with an Executive Summary, followed by themed sections that interleave clear narrative analysis, clean Markdown tables${hasTables ? ', and supporting visuals placed inside their matching sections (never bunched at the top)' : ''}${hasDocs ? ' with exact page citations' : ''}, Strategic Implications, and Actionable Recommendations.`,
  },
  {
    id: 'briefing-doc',
    title: 'Briefing Doc',
    subtitle: 'Crisp 1-page decision brief',
    category: 'reports',
    kind: 'briefing',
    buildBody: ({ hasDocs, focus }) =>
      `Write a crisp, high-signal 1-page Briefing Document${focus ? ` focused on: ${focus}` : ''}: headline verdict, top 5 key takeaways with bold lead-ins, critical numbers, and immediate next steps${hasDocs ? ' (cite exact page numbers)' : ''}.`,
  },
  {
    id: 'slide-deck',
    title: 'Slide Deck',
    subtitle: '8–10 slides + speaker notes',
    category: 'reports',
    kind: 'slides',
    buildBody: ({ hasDocs, focus }) =>
      `Create an 8-slide Presentation Deck${focus ? ` on: ${focus}` : ''}. Format each slide as its own \`## Slide N: <Title>\` section and **interleave visuals, Markdown tables, and explanations slide-by-slide** (NEVER put all figures at the top before the slides). Every slide MUST fit cleanly on one 16:9 screen with ZERO scrolling: keep each slide concise (3–4 short bullets max, compact 3–4 column × 4–5 row tables, compact 4–6 node diagrams). Do NOT put page number citations on the slides themselves; place brief **Speaker Notes** under each slide${hasDocs ? ' (you may note page references in Speaker Notes only)' : ''}.`,
  },
  {
    id: 'risks-actions',
    title: 'Risks & Actions',
    subtitle: 'Gaps, risks & prioritized plan',
    category: 'reports',
    kind: 'report',
    buildBody: ({ hasDocs, focus }) =>
      `Audit the current sources${focus ? ` regarding ${focus}` : ''} for key risks, blind spots, anomalies, and opportunities. Present a prioritized Action Plan table (Action, Priority, Expected Impact, Owner/Step)${hasDocs ? ' citing exact page numbers' : ''}.`,
  },
  {
    id: 'study-guide',
    title: 'Study Guide',
    subtitle: 'Core concepts, glossary & quiz',
    category: 'learn',
    kind: 'study',
    buildBody: ({ hasDocs, focus }) =>
      `Build a structured Study Guide${focus ? ` focused on: ${focus}` : ''}: core principles explained clearly, a Key Terms & Concepts glossary table, section takeaways, and 6 review questions with concise answers${hasDocs ? ' and exact page citations' : ''}.`,
  },
  {
    id: 'flashcards',
    title: 'Flashcards',
    subtitle: 'Interactive Q&A study deck',
    category: 'learn',
    kind: 'flashcards',
    buildBody: ({ hasDocs, focus }) =>
      `Create 10 high-yield Study Flashcards${focus ? ` covering: ${focus}` : ' covering the most important concepts, facts, and metrics in our sources'}. Format EVERY card strictly as:\n\n**Card N**\n**Front:** <clear, concise question or prompt>\n**Back:** <accurate, self-contained answer${hasDocs ? ' with page citation' : ''}>`,
  },
  {
    id: 'practice-quiz',
    title: 'Practice Quiz',
    subtitle: 'Multiple-choice + answer key',
    category: 'learn',
    kind: 'quiz',
    buildBody: ({ hasDocs, focus }) =>
      `Create an 8-question Practice Quiz${focus ? ` testing: ${focus}` : ''} with 6 multiple-choice questions (A–D) and 2 short-answer questions, followed by a clearly separated Answer Key with brief explanations${hasDocs ? ' and exact page citations' : ''}.`,
  },
  {
    id: 'faq',
    title: 'FAQ & Key Q&A',
    subtitle: 'Top 10 questions answered',
    category: 'learn',
    kind: 'faq',
    buildBody: ({ hasDocs, focus }) =>
      `Generate a thorough FAQ covering the 10 most important questions a stakeholder or reader would ask${focus ? ` about ${focus}` : ''}. Format each item as **Q:** and **A:** with concrete evidence${hasDocs ? ' and exact page citations' : ''}.`,
  },
  {
    id: 'mind-map',
    title: 'Mind Map',
    subtitle: 'Visual concept map diagram',
    category: 'visual',
    kind: 'mindmap',
    buildBody: ({ focus }) =>
      `Create a clear, hierarchical Mermaid \`mindmap\` diagram${focus ? ` centered on: ${focus}` : ' mapping the core themes, sub-topics, and key takeaways across our workspace sources'}, followed by a concise 4-bullet synthesis.`,
  },
  {
    id: 'visual-chart',
    title: 'Visual Chart',
    subtitle: 'Chart or visual flow diagram',
    category: 'visual',
    kind: 'chart',
    buildBody: ({ hasTables, focus }) =>
      hasTables
        ? `Analyze the most insightful quantitative breakdown${focus ? ` for ${focus}` : ''}, render a crisp full-width visual chart with exact 1-decimal labels, and explain what the visual reveals.`
        : `Create a clean, well-structured Mermaid visual diagram (flowchart or chart)${focus ? ` illustrating ${focus}` : ' illustrating the core framework and relationships in our sources'}, followed by a concise explanation.`,
  },
  {
    id: 'timeline',
    title: 'Timeline',
    subtitle: 'Chronological events & trends',
    category: 'visual',
    kind: 'timeline',
    buildBody: ({ hasDocs, hasTables, focus }) =>
      `Extract and build a clear chronological Timeline${focus ? ` focused on: ${focus}` : ''} presented as a structured Markdown table (Period/Date, Milestone/Trend, Key Metric/Detail, Impact)${hasTables ? ' plus a trend summary' : ''}${hasDocs ? ' with exact page citations' : ''}.`,
  },
  {
    id: 'comparison',
    title: 'Compare Matrix',
    subtitle: 'Side-by-side comparison table',
    category: 'visual',
    kind: 'comparison',
    buildBody: ({ hasDocs, focus }) =>
      `Create a clean side-by-side Comparison Matrix table${focus ? ` comparing: ${focus}` : ' comparing the main segments, methods, options, or themes in the current workspace'}, highlighting strengths, trade-offs, exact metrics, and a clear verdict${hasDocs ? ' with page citations' : ''}.`,
  },
]

const DEPTH_INSTRUCTIONS: Record<StudioDepth, string> = {
  concise: 'Keep it concise, scannable, and high-signal (tight bullets, no fluff).',
  standard: '',
  deep: 'Go deep and thorough — include nuanced details, supporting evidence, edge cases, and structured breakdowns.',
}

const TONE_INSTRUCTIONS: Record<StudioTone, string> = {
  executive: '',
  academic: 'Use a rigorous, analytical academic tone with precise terminology and evidence-backed claims.',
  simple: 'Explain in plain, accessible everyday language that a complete beginner can immediately grasp.',
  technical: 'Use a precise, detail-oriented specialist tone focusing on mechanics, exact numbers, and methodology.',
}

const DIRECT_PUBLICATION_RULE =
  'IMPORTANT: Write directly as a finished, publication-ready human document starting immediately with the `# Title` heading. Do NOT write any preamble, process narration, or first-person meta-commentary (never say "I\'ll map...", "Let me pull...", "I found...", "Here is your...", or "Based on my search..."). Run any needed lookups silently before writing the title.'

export function buildStudioPrompt(
  template: StudioTemplate,
  options: StudioCustomizeOptions,
): string {
  const parts: string[] = [
    template.buildBody({
      hasDocs: options.hasDocs,
      hasTables: options.hasTables,
      focus: options.focus.trim(),
    }),
  ]

  if (options.selectedSources.length > 0) {
    parts.push(`Focus specifically on these sources: ${options.selectedSources.join(', ')}.`)
  }

  const depthNote = DEPTH_INSTRUCTIONS[options.depth]
  if (depthNote) parts.push(depthNote)

  const toneNote = TONE_INSTRUCTIONS[options.tone]
  if (toneNote) parts.push(toneNote)

  if (options.language && options.language !== 'English') {
    parts.push(
      `Write 100% of the response—including the title, section headings, table headers, and examples—strictly in natural, fluent ${options.language}. Translate concepts from English sources into ${options.language} and do NOT mix English sentences or phrases into the output.`,
    )
  }

  parts.push(DIRECT_PUBLICATION_RULE)

  return parts.join(' ')
}

export function buildAudioBriefingPrompt(options: StudioCustomizeOptions): string {
  const focus = options.focus.trim()
  const parts: string[] = [
    `Create an engaging Audio Briefing Script${focus ? ` focused on: ${focus}` : ' summarizing the most important insights from our workspace sources'}.`,
    'Write it as natural, clear spoken narration (2–4 minutes of reading time) with a strong opening hook, 3–4 smooth thematic segments, concrete numbers or examples, and a memorable closing takeaway. Avoid raw tables or code blocks so it reads effortlessly aloud.',
  ]
  if (options.selectedSources.length > 0) {
    parts.push(`Focus specifically on these sources: ${options.selectedSources.join(', ')}.`)
  }
  if (options.language && options.language !== 'English') {
    parts.push(
      `Write 100% of the spoken script—including the title, transitions, terms, and examples—strictly in natural, fluent ${options.language}. Translate all concepts from English sources into ${options.language} so a native speaker can read it aloud seamlessly without switching back to English.`,
    )
  }
  parts.push(DIRECT_PUBLICATION_RULE)
  return parts.join(' ')
}

export function extractOutputTitle(message: ChatMessage): string {
  const raw = (message.content || '').trim()
  const headingMatch = /^#{1,4}\s+(.+)$/m.exec(raw)
  if (headingMatch?.[1]) {
    return headingMatch[1].replace(/[*_`]/g, '').trim().slice(0, 64)
  }
  const firstLine = raw.split('\n').find((l) => l.trim().length > 0) ?? 'Generated Output'
  return firstLine.replace(/[*_`#>]/g, '').trim().slice(0, 64)
}

export function classifyOutputKind(message: ChatMessage): StudioOutputKind {
  const text = (message.content || '').slice(0, 800).toLowerCase()
  if (/\*\*front:\*\*|\bflashcards?\b/.test(text)) return 'flashcards'
  if (/\bmindmap\b|\bmind map\b/.test(text)) return 'mindmap'
  if (/\bpractice quiz\b|\banswer key\b|\bmultiple[- ]choice\b/.test(text)) return 'quiz'
  if (/\baudio briefing\b|\bspoken narration\b/.test(text)) return 'audio'
  if (/\bslide\s+1\b|\bslide deck\b|\bpresentation deck\b/.test(text)) return 'slides'
  if (/\bstudy guide\b|\bglossary\b/.test(text)) return 'study'
  if (/\bfaq\b|\bfrequently asked\b/.test(text)) return 'faq'
  if (/\btimeline\b|\bchronological\b/.test(text)) return 'timeline'
  if (/\bcomparison matrix\b|\bside-by-side\b/.test(text)) return 'comparison'
  if (/\bbriefing doc\b|\bdecision brief\b/.test(text)) return 'briefing'
  if (/```(?:chart|mermaid|vega)/i.test(message.content || '')) return 'chart'
  if (/\bexecutive report\b|\bexecutive summary\b/.test(text)) return 'report'
  return 'general'
}

export const OUTPUT_KIND_LABEL: Record<StudioOutputKind, string> = {
  report: 'Report',
  briefing: 'Brief',
  slides: 'Slides',
  study: 'Study',
  flashcards: 'Cards',
  quiz: 'Quiz',
  faq: 'FAQ',
  mindmap: 'Map',
  chart: 'Visual',
  timeline: 'Timeline',
  comparison: 'Matrix',
  audio: 'Audio',
  general: 'Output',
}

/**
 * Strips markdown formatting, code fences, table pipes, URLs, and citation
 * tags so browser text-to-speech reads cleanly and naturally.
 */
export function stripMarkdownForSpeech(markdown: string): string {
  if (!markdown) return ''
  return markdown
    // Remove fenced code blocks (mermaid, charts, json, etc.)
    .replace(/```[\s\S]*?```/g, ' ')
    // Remove inline code backticks
    .replace(/`([^`]+)`/g, '$1')
    // Convert markdown links [label](url) -> label
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    // Remove standalone URLs
    .replace(/https?:\/\/\S+/g, '')
    // Remove table separator rows
    .replace(/^\|?[\s:-]+\|[\s|:-]*$/gm, ' ')
    // Replace table pipes with pauses
    .replace(/\|/g, ', ')
    // Remove markdown headings, blockquotes, list bullets
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s*>\s?/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '')
    // Remove bold/italic markers
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/_([^_]+)_/g, '$1')
    // Remove horizontal rules
    .replace(/^---+$/gm, ' ')
    // Collapse whitespace
    .replace(/\n{2,}/g, '. ')
    .replace(/\n/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .replace(/\.\s*\./g, '.')
    .trim()
}

/**
 * Splits cleaned speech text into medium-length chunks (~180-260 chars) on
 * sentence boundaries so Web Speech API plays smoothly without Chrome's
 * long-utterance cutoff bug and supports accurate progress tracking.
 */
export function splitSpeechSentences(text: string): string[] {
  const cleaned = text.trim()
  if (!cleaned) return []

  const rawSentences = cleaned
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0)

  const chunks: string[] = []
  let buffer = ''

  for (const sentence of rawSentences) {
    if (!buffer) {
      buffer = sentence
      continue
    }
    if (buffer.length + sentence.length + 1 <= 220) {
      buffer = `${buffer} ${sentence}`
    } else {
      chunks.push(buffer)
      buffer = sentence
    }
  }
  if (buffer) chunks.push(buffer)
  return chunks
}

/**
 * Extracts interactive flashcards from assistant messages in the current
 * session. Supports:
 * 1. Explicit **Front:** ... **Back:** ... pairs
 * 2. Explicit **Q:** ... **A:** ... or **Question N:** ... **Answer:** ... pairs
 */
export function extractFlashcardsFromMessages(messages: ChatMessage[]): Flashcard[] {
  const cards: Flashcard[] = []
  const seenFronts = new Set<string>()

  // Scan newest messages first so fresh Flashcard generations appear at the top
  const assistantMessages = [...messages]
    .filter((m) => m.role === 'assistant' && !m.error && (m.content?.length ?? 0) > 40)
    .reverse()

  const normalizeCardMarkdown = (raw: string): string =>
    raw
      .replace(/\r\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim()

  const addCard = (frontRaw: string, backRaw: string, messageId: string) => {
    const front = normalizeCardMarkdown(frontRaw)
    const back = normalizeCardMarkdown(backRaw)
    if (front.length < 4 || back.length < 4) return
    const key = front.replace(/[*_`]/g, '').replace(/\s+/g, ' ').toLowerCase().slice(0, 80)
    if (seenFronts.has(key)) return
    seenFronts.add(key)
    cards.push({
      id: `${messageId}-card-${cards.length + 1}`,
      front,
      back,
      sourceMessageId: messageId,
    })
  }

  for (const msg of assistantMessages) {
    const content = msg.content || ''

    // Pattern 1: **Front:** / **Front**: ... **Back:** / **Back**: ...
    const frontBackRegex =
      /\*{0,2}Front\*{0,2}:\*{0,2}\s*([\s\S]+?)\n+\s*\*{0,2}Back\*{0,2}:\*{0,2}\s*([\s\S]+?)(?=\n+\s*(?:\*{0,2}(?:Card\s+\d+|Front\*{0,2}:)|#{1,4}\s)|$)/gi
    let match: RegExpExecArray | null
    while ((match = frontBackRegex.exec(content)) !== null) {
      addCard(match[1], match[2], msg.id)
    }

    // Pattern 2: **Q1:** / **Q:** / **Question 1:** ... **A:** / **Answer:** ...
    const qaRegex =
      /\*{0,2}(?:Q(?:uestion)?\s*\d*)\*{0,2}:\*{0,2}\s*([\s\S]+?)\n+\s*\*{0,2}(?:A(?:nswer)?\s*\d*)\*{0,2}:\*{0,2}\s*([\s\S]+?)(?=\n+\s*(?:\*{0,2}Q(?:uestion)?\s*\d*\*{0,2}:|#{1,4}\s)|$)/gi
    while ((match = qaRegex.exec(content)) !== null) {
      addCard(match[1], match[2], msg.id)
    }

    if (cards.length >= 24) break
  }

  return cards.slice(0, 24)
}

export interface QuizOption {
  label: 'A' | 'B' | 'C' | 'D'
  text: string
}

export interface QuizQuestion {
  id: string
  number: number
  question: string
  options: QuizOption[]
  correctLabel: 'A' | 'B' | 'C' | 'D' | null
  explanation: string
  sourceMessageId: string
}

export interface SlideItem {
  index: number
  title: string
  bodyMarkdown: string
  speakerNotes: string
  imageSrc?: string
  layout?: SlideLayoutType
}

/**
 * Removes inline document page citations (e.g. "(Page 12)", "(Pages 4–6)",
 * "[p. 14]", "— Page 8") so presentation slides stay clean and executive-ready.
 */
export function stripPageCitationsForSlides(text: string): string {
  return (text || '')
    // Parenthetical or bracketed page citations: (Page 12), (Pages 4-6), (p. 12; pp. 14-15), [Page 3]
    .replace(
      /\s*[([][^()[\]]*?\b(?:pages?|pp?\.)\s*\d+(?:\s*[-–—]\s*\d+)?[^()[\]]*?[)\]]/gi,
      '',
    )
    // Markdown links pointing to tabula doc pages
    .replace(/\[([^\]]*?(?:pages?|pp?\.)\s*\d+[^\]]*)\]\(https:\/\/tabula\.doc\/page\/[^)]+\)/gi, '')
    // Trailing/inline bare citations like "— Page 12" or ", p. 4" or "Pages 4-6"
    .replace(/(?:\s*[,;—–-]\s*|\s+)\*{0,2}(?:pages?|pp?\.)\s*\d+(?:\s*[-–—]\s*\d+)?\*{0,2}\b/gi, '')
    // Clean up empty punctuation artifacts left behind
    .replace(/\(\s*\)|\[\s*\]/g, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/[ \t]+([.,;:!?])/g, '$1')
    .trim()
}

/**
 * Extracts interactive multiple-choice quiz questions and their Answer Key
 * from assistant messages in the current session.
 */
export function extractQuizQuestionsFromMessages(messages: ChatMessage[]): QuizQuestion[] {
  const assistantMessages = [...messages]
    .filter((m) => m.role === 'assistant' && !m.error && (m.content?.length ?? 0) > 80)
    .reverse()

  for (const msg of assistantMessages) {
    const content = (msg.content || '').replace(/\r\n/g, '\n')
    // Split off Answer Key section if present
    const keySplitIdx = content.search(
      /^#{1,4}\s*(?:Answer\s+Key|Answers)\b|\*{2}(?:Answer\s+Key|Answers):?\*{2}/im,
    )
    const bodyPart = keySplitIdx >= 0 ? content.slice(0, keySplitIdx) : content
    const keyPart = keySplitIdx >= 0 ? content.slice(keySplitIdx) : ''

    // Parse answer key entries across common formats:
    // - "1. **B** — Explanation..." / "1) B: Explanation..." / "1. **B**"
    // - "1. Answer: **B** — Explanation..."
    // - Markdown tables: "| 1 | **B** | Explanation... |"
    const answersByNum = new Map<number, { label: 'A' | 'B' | 'C' | 'D'; explanation: string }>()
    if (keyPart) {
      const keyLines = keyPart.split('\n')
      for (const rawLine of keyLines) {
        const trimmed = rawLine.trim()
        if (!trimmed) continue

        // Table row format: | 1 | **B** | Explanation |
        if (trimmed.startsWith('|')) {
          const cells = trimmed
            .split('|')
            .map((c) => c.trim())
            .filter((c) => c.length > 0)
          if (cells.length >= 2) {
            const numMatch = /^(?:Q(?:uestion)?\s*)?(\d+)\b/i.exec(cells[0].replace(/[*`]/g, ''))
            const ansMatch = /^\*{0,2}(?:Answer\s*:\s*)?([ABCD])\b/i.exec(
              cells[1].replace(/[*`()]/g, '').trim(),
            )
            if (numMatch && ansMatch) {
              const num = Number(numMatch[1])
              const label = ansMatch[1].toUpperCase() as 'A' | 'B' | 'C' | 'D'
              const explanation = cells.slice(2).join(' — ').trim()
              if (Number.isFinite(num)) {
                answersByNum.set(num, { label, explanation })
              }
            }
          }
          continue
        }

        // Standard numbered/bulleted answer key line (linear-time, no overlapping quantifiers)
        const clean = trimmed.replace(/^[-*]\s+/, '').replace(/^\*\*/, '')
        const m =
          /^(?:Q(?:uestion)?\s*)?(\d+)\s*[.):]\s*(?:\*\*\s*)?(?:Answer\s*:\s*)?(?:\*\*\s*)?([ABCD])(?:\*\*)?(?:[.)]|\s*[-—–:]\s*|\s+|$)(.*)$/i.exec(
            clean,
          )
        if (m) {
          const num = Number(m[1])
          const label = m[2].toUpperCase() as 'A' | 'B' | 'C' | 'D'
          const explanation = (m[3] || '').replace(/^\s*[-—–:]\s*/, '').trim()
          if (Number.isFinite(num)) {
            answersByNum.set(num, { label, explanation })
          }
        }
      }
    }

    // Parse numbered questions with A/B/C/D options
    const questions: QuizQuestion[] = []
    const lines = bodyPart.split('\n')
    let currentNum = 0
    let currentQ: string[] = []
    let currentOptions: QuizOption[] = []
    let inlineAns: { label: 'A' | 'B' | 'C' | 'D'; explanation: string } | null = null

    const flushQuestion = () => {
      if (currentQ.length > 0 && currentOptions.length >= 2) {
        const num = currentNum || questions.length + 1
        const ans = answersByNum.get(num) ?? inlineAns
        const seenLabels = new Set<string>()
        const uniqueOptions = currentOptions.filter((o) => {
          if (seenLabels.has(o.label)) return false
          seenLabels.add(o.label)
          return true
        })
        if (uniqueOptions.length >= 2) {
          questions.push({
            id: `${msg.id}-quiz-${num}`,
            number: num,
            question: currentQ.join(' ').trim(),
            options: uniqueOptions,
            correctLabel: ans?.label ?? null,
            explanation: ans?.explanation ?? '',
            sourceMessageId: msg.id,
          })
        }
      }
      currentNum = 0
      currentQ = []
      currentOptions = []
      inlineAns = null
    }

    for (const rawLine of lines) {
      const line = rawLine.trim()
      if (!line) continue

      // Inline answer right beneath options (e.g. "**Answer:** B — ...")
      if (currentOptions.length >= 2) {
        const inlineMatch =
          /^(?:\*{0,2})(?:Correct\s+)?Answer\s*:?\s*\*{0,2}\s*([ABCD])(?:\*\*)?(?:[.)]|\s*[-—–:]\s*|\s+|$)(.*)$/i.exec(
            line,
          )
        if (inlineMatch) {
          inlineAns = {
            label: inlineMatch[1].toUpperCase() as 'A' | 'B' | 'C' | 'D',
            explanation: (inlineMatch[2] || '').replace(/^\s*[-—–:]\s*/, '').trim(),
          }
          continue
        }
      }

      const optMatch =
        /^(?:[-*]\s*)?\*{0,2}([ABCD])\*{0,2}[.)]\*{0,2}\s+(.+)$/.exec(line)
      if (optMatch && currentQ.length > 0) {
        currentOptions.push({
          label: optMatch[1].toUpperCase() as 'A' | 'B' | 'C' | 'D',
          text: optMatch[2].trim(),
        })
        continue
      }

      const qMatch =
        /^(?:#{2,4}\s*)?(?:\*{0,2}(?:Question\s*)?(\d+)[.):]\*{0,2})\s+(.+)$/i.exec(line)
      if (qMatch) {
        flushQuestion()
        currentNum = Number(qMatch[1])
        currentQ = [qMatch[2].trim()]
        continue
      }

      if (currentQ.length > 0 && currentOptions.length === 0 && !/^#{1,4}\s/.test(line)) {
        currentQ.push(line)
      }
    }
    flushQuestion()

    if (questions.length >= 2) {
      return questions.slice(0, 15)
    }
  }

  return []
}

function collectMessageImages(message: ChatMessage): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  const add = (src: unknown) => {
    if (typeof src !== 'string') return
    const clean = src.trim()
    if (!clean || seen.has(clean)) return
    if (/^(?:data:image\/|https?:\/\/|blob:|\/)/i.test(clean)) {
      seen.add(clean)
      out.push(clean)
    }
  }
  if (Array.isArray(message.codeSteps)) {
    for (const step of message.codeSteps) {
      if (Array.isArray(step.images)) {
        for (const img of step.images) add(img)
      }
    }
  }
  if (Array.isArray(message.images)) {
    for (const img of message.images) add(img)
  }
  return out
}

/**
 * Splits a generated Slide Deck (or report) message into clean presentation slides
 * with stripped page citations, distributed figures/images, and separate speaker notes.
 */
export function extractSlidesFromMessage(message: ChatMessage): SlideItem[] {
  const content = (message.content || '').replace(/\r\n/g, '\n').trim()
  if (!content) return []

  const lines = content.split('\n')
  const rawSlides: Array<{ title: string; lines: string[] }> = []
  let inFence = false

  for (const line of lines) {
    if (/^\s*```/.test(line)) inFence = !inFence
    const slideHeading = !inFence ? /^#{2,3}\s+(.+)$/.exec(line) : null
    if (slideHeading) {
      const title = stripPageCitationsForSlides(slideHeading[1].replace(/[*_`]/g, '').trim())
      rawSlides.push({ title, lines: [] })
    } else if (rawSlides.length > 0) {
      rawSlides[rawSlides.length - 1].lines.push(line)
    }
  }

  let slides: SlideItem[]

  if (rawSlides.length === 0) {
    const headingMatch = /^#\s+(.+)$/m.exec(content)
    const fallbackTitle = stripPageCitationsForSlides(
      headingMatch ? headingMatch[1].replace(/[*_`]/g, '').trim() : extractOutputTitle(message),
    )
    const body = headingMatch ? content.replace(/^#\s+.+\n?/, '').trim() : content
    slides = [
      {
        index: 0,
        title: fallbackTitle,
        bodyMarkdown: stripPageCitationsForSlides(body),
        speakerNotes: '',
      },
    ]
  } else {
    slides = rawSlides.map((raw, idx) => {
      const joined = raw.lines.join('\n').trim()
      const notesMatch =
        /(?:^|\n)\s*(?:#{3,4}\s*|\*{0,2})Speaker\s+Notes\*{0,2}:?\*{0,2}\s*([\s\S]*)$/i.exec(
          joined,
        )
      const speakerNotes = notesMatch ? notesMatch[1].trim() : ''
      const rawBody = notesMatch ? joined.slice(0, notesMatch.index).trim() : joined
      return {
        index: idx,
        title: raw.title,
        bodyMarkdown: stripPageCitationsForSlides(rawBody),
        speakerNotes,
      }
    })
  }

  // Distribute message figures/charts cleanly across slides (skipping cover slide when possible)
  const msgImages = collectMessageImages(message)
  if (msgImages.length > 0 && slides.length > 0) {
    const startSlot = slides.length > 2 ? 1 : 0
    const available = Math.max(1, slides.length - startSlot)
    msgImages.forEach((src, imgIdx) => {
      const targetIdx = Math.min(
        slides.length - 1,
        startSlot + Math.floor(((imgIdx + 0.5) * available) / msgImages.length),
      )
      if (!slides[targetIdx].imageSrc) {
        slides[targetIdx] = { ...slides[targetIdx], imageSrc: src }
      } else {
        const emptySlot = slides.findIndex((s, i) => i >= startSlot && !s.imageSrc)
        if (emptySlot >= 0) {
          slides[emptySlot] = { ...slides[emptySlot], imageSrc: src }
        }
      }
    })
  }

  return slides
}
