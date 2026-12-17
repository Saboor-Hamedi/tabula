import type { ChatMessage } from '../types'

/**
 * Lightweight, zero-latency session memory that learns from what the user says,
 * how they react (corrections, praise, verbosity feedback), and standing rules
 * across the entire conversation — even when older turns are compacted.
 */

export type VerbosityPreference = 'concise' | 'detailed' | 'balanced'

export interface ConversationUserSignals {
  verbosity: VerbosityPreference
  formatPreferences: string[]
  corrections: string[]
  standingRules: string[]
  positiveFeedback: boolean
  nonEnglishHint: string | null
  turnCount: number
}

const CONCISE_RE =
  /\b(keep it short|be brief|briefly|concise|tl;?dr|just the numbers|too long|shorter|bullet points only|short answer|summary only|straight to the point|singkat|ringkas)\b/i

const DETAILED_RE =
  /\b(detailed|deep dive|comprehensive|thorough|full report|in[- ]depth|step by step|explain everything|elaborate|more detail|too short|go deeper|lengkap|mendalam)\b/i

const CORRECTION_RE =
  /(?:^(?:no[,.!\s]|nope|wrong|actually|wait|not quite|stop|please don't|don't)\b|\b(?:that's wrong|that is wrong|you missed|you forgot|not what i asked|instead of|focus on|only show|exclude |don't include|do not include|stop showing|too vague|too generic|re-?check|double[- ]check|salah|bukan itu|jangan)\b)/i

const STANDING_RULE_RE =
  /\b(always |never |from now on|every time|remember to|make sure to|going forward|use (?:idr|usd|eur|gbp|sgd|myr|rp)|selalu |jangan pernah )\b/i

const POSITIVE_RE =
  /\b(perfect|great job|awesome|love that|love this|exactly what i|spot on|keep this format|same format|do the same|bagus|mantap|keren)\b/i

function cleanSnippet(text: string, maxLen = 140): string {
  const oneLine = text.replace(/\s+/g, ' ').trim()
  return oneLine.length > maxLen ? `${oneLine.slice(0, maxLen - 1)}…` : oneLine
}

function detectNonEnglishHint(latestUserTexts: string[]): string | null {
  const sample = latestUserTexts.slice(-2).join(' ')
  if (!sample.trim()) return null
  if (/[\u0600-\u06FF]{4,}/.test(sample)) return 'Arabic'
  if (/[\u4E00-\u9FFF]{3,}/.test(sample)) return 'Chinese'
  if (/[\u3040-\u30FF]{3,}/.test(sample)) return 'Japanese'
  if (/[\uAC00-\uD7AF]{3,}/.test(sample)) return 'Korean'
  if (/[\u0400-\u04FF]{4,}/.test(sample)) return 'Cyrillic/Russian'
  if (
    /\b(tolong|analisa|analisis|bandingkan|ringkasan|laporan|berapa|bagaimana|penjualan|dokumen|data ini)\b/i.test(
      sample,
    )
  ) {
    return 'Indonesian'
  }
  return null
}

/**
 * Scans the full session's user messages + current prompt to extract durable
 * user preferences, corrections, standing rules, and reaction signals.
 */
export function analyzeConversationSignals(
  history: readonly ChatMessage[],
  currentUserText: string,
): ConversationUserSignals {
  const userTexts = [
    ...history
      .filter((m) => m.role === 'user' && typeof m.content === 'string' && m.content.trim().length > 0)
      .map((m) => m.content.trim()),
    ...(currentUserText.trim() ? [currentUserText.trim()] : []),
  ]

  let verbosity: VerbosityPreference = 'balanced'
  const formatSet = new Set<string>()
  const corrections: string[] = []
  const standingRules: string[] = []
  let positiveFeedback = false

  for (const text of userTexts) {
    if (CONCISE_RE.test(text)) {
      verbosity = 'concise'
    } else if (DETAILED_RE.test(text)) {
      verbosity = 'detailed'
    }

    if (/\b(chart|plot|graph|visualiz|bar chart|line chart|pie chart|grafik)\b/i.test(text)) {
      formatSet.add('visual charts/plots')
    }
    if (/\b(table|side[- ]by[- ]side|comparison matrix|tabel)\b/i.test(text)) {
      formatSet.add('clean comparison tables')
    }
    if (/\b(action items|recommendations|next steps|rekomendasi)\b/i.test(text)) {
      formatSet.add('actionable recommendations')
    }
    if (/\b(cite|citation|page number|quote|exact clause|sumber|halaman)\b/i.test(text)) {
      formatSet.add('exact page/source citations')
    }

    if (CORRECTION_RE.test(text)) {
      corrections.push(cleanSnippet(text))
    }
    if (STANDING_RULE_RE.test(text)) {
      standingRules.push(cleanSnippet(text))
    }
    if (POSITIVE_RE.test(text)) {
      positiveFeedback = true
    }
  }

  return {
    verbosity,
    formatPreferences: Array.from(formatSet).slice(0, 4),
    corrections: Array.from(new Set(corrections)).slice(-4),
    standingRules: Array.from(new Set(standingRules)).slice(-4),
    positiveFeedback,
    nonEnglishHint: detectNonEnglishHint(userTexts),
    turnCount: userTexts.length,
  }
}

/** Formats learned user preferences and reaction memory into a compact prompt block. */
export function formatUserSignalsForPrompt(signals: ConversationUserSignals): string {
  const lines: string[] = []

  if (signals.verbosity === 'concise') {
    lines.push('- **Preferred depth**: User prefers concise, high-signal answers — avoid long filler paragraphs.')
  } else if (signals.verbosity === 'detailed') {
    lines.push('- **Preferred depth**: User prefers thorough, deep-dive analysis with full supporting evidence.')
  }

  if (signals.nonEnglishHint) {
    lines.push(`- **Language**: Mirror the user's language (${signals.nonEnglishHint}) naturally in headings, prose, and table labels.`)
  }

  if (signals.formatPreferences.length > 0) {
    lines.push(`- **Preferred outputs**: ${signals.formatPreferences.join(', ')}.`)
  }

  if (signals.standingRules.length > 0) {
    lines.push('- **Standing user instructions from this session**:')
    for (const rule of signals.standingRules) {
      lines.push(`  - "${rule}"`)
    }
  }

  if (signals.corrections.length > 0) {
    lines.push('- **User corrections / pushback to honor immediately (never repeat these mistakes)**:')
    for (const corr of signals.corrections) {
      lines.push(`  - "${corr}"`)
    }
  }

  if (signals.positiveFeedback) {
    lines.push('- **Positive reaction**: User responded positively to the recent answer style — maintain this clarity and structure.')
  }

  if (lines.length === 0) return ''
  return `\n## Adaptive User & Reaction Memory (Learned from This Session)\n${lines.join('\n')}\n`
}
