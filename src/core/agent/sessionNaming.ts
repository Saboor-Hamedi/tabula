/**
 * Smart ChatGPT-style session title generator.
 *
 * Produces clean, concise, human-readable 3-to-5-word titles from either the
 * user's opening prompt or (when the opening prompt is a greeting / single word
 * like "Hello") from the assistant's first response. Never outputs "Hello",
 * "New Conversation", or a single-word title.
 */

const MAX_TITLE_CHARS = 48
const MIN_TITLE_WORDS = 3
const MAX_TITLE_WORDS = 5

const GREETING_ONLY_RE =
  /^(?:hi+|hey+|hello+|yo+|hola|halo|hai|assalam\w*|good\s+(?:morning|afternoon|evening)|greetings|test|testing|ok|okay|thanks|thank\s+you)[\s!.,?]*$/i

const LEADING_FILLER_RE =
  /^(?:(?:please|can\s+you|could\s+you|would\s+you|i\s+want\s+(?:you\s+)?to|i\s+need\s+(?:you\s+)?to|help\s+me(?:\s+to)?|tell\s+me|show\s+me|give\s+me|let'?s)\s+)+/i

const RESPONSE_GREETING_PREFIX_RE =
  /^(?:(?:hi|hello|hey|welcome|greetings|sure|certainly|absolutely|of\s+course|happy\s+to\s+help|great\s+question|good\s+(?:morning|afternoon|evening))[^.!?\n]*[.!?]\s*)+/i

const RESPONSE_INTRO_FILLER_RE =
  /^(?:(?:i(?:'m|\s+am)\s+(?:lumina\s+tabula|your|here\s+to)|i\s+can\s+help(?:\s+you)?(?:\s+with|\s+to)?|here(?:'s|\s+is|\s+are)|let\s+me|you\s+can\s+(?:drop|upload|ask|paste|start(?:\s+by)?)|to\s+get\s+started,?\s*|ready\s+to\s+(?:help|analyze|turn))\s+)+/i

const GENERIC_TITLES = new Set([
  'new conversation',
  'new chat',
  'new session',
  'untitled',
  'session',
  'chat',
])

const SMALL_WORDS = new Set([
  'a', 'an', 'and', 'as', 'at', 'by', 'for', 'from', 'in', 'of', 'on', 'or', 'the', 'to', 'vs', 'with',
])

const TRAILING_STOP_WORDS = new Set([
  ...SMALL_WORDS,
  'is', 'are', 'was', 'were', 'be', 'been', 'being', 'can', 'could', 'will', 'would', 'should',
  'your', 'you', 'my', 'our', 'their', 'this', 'that', 'these', 'those', 'it', 'its', 'into', 'about',
])

const FALLBACK_SESSION_TITLE = 'Workspace Data Analytics Session'

export function isGenericSessionTitle(title: string | null | undefined): boolean {
  const clean = String(title ?? '').trim()
  if (!clean) return true
  const lower = clean.toLowerCase()
  if (GENERIC_TITLES.has(lower) || GREETING_ONLY_RE.test(lower)) return true
  // Keep real uploaded filenames like "sales.csv" or "Q1_report.xlsx"
  if (/\.(csv|xlsx|xls)$/i.test(clean)) return false
  // Single-word titles (e.g. "Hello", "Test", "Data") should be upgraded to 3-5 words
  const words = clean.split(/\s+/).filter(Boolean)
  return words.length < 2
}

function clampOnWordBoundary(text: string, maxChars = MAX_TITLE_CHARS): string {
  if (text.length <= maxChars) return text
  const slice = text.slice(0, maxChars - 1)
  const lastSpace = slice.lastIndexOf(' ')
  const cut = lastSpace >= Math.floor(maxChars * 0.55) ? slice.slice(0, lastSpace) : slice
  return cut.replace(/[\s,.:;-]+$/, '')
}

function toSmartTitleCase(words: string[]): string {
  return words
    .map((word, index) => {
      // Preserve intentional acronyms / uppercase identifiers like SQL, CSV, IDR, Q3, KPI
      if (/^[A-Z0-9]{2,}$/.test(word) || /[A-Z].*[A-Z]/.test(word)) return word
      const lower = word.toLowerCase()
      if (index > 0 && SMALL_WORDS.has(lower)) return lower
      return lower.charAt(0).toUpperCase() + lower.slice(1)
    })
    .join(' ')
}

function cleanToTitleWords(raw: string): string[] {
  const cleaned = raw
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/https?:\/\/[^\s]+/gi, ' ')
    .replace(/\bwww\.[^\s]+/gi, ' ')
    .replace(/[*_~#>|]+/g, ' ')
    .replace(/[\u0000-\u001F\u007F]+/g, ' ')
    .replace(/[^a-zA-Z0-9&%$+\-/'"\s]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

  if (!cleaned) return []

  const words = cleaned
    .split(/\s+/)
    .map((w) => w.replace(/^['"-]+|['"-]+$/g, ''))
    .filter((w) => w.length > 0 && !/^(?:hi+|hey+|hello+|welcome|lumina|tabula)$/i.test(w))

  // Trim up to MAX_TITLE_WORDS and strip trailing stop words
  const sliced = words.slice(0, MAX_TITLE_WORDS)
  while (sliced.length > MIN_TITLE_WORDS && TRAILING_STOP_WORDS.has(sliced[sliced.length - 1].toLowerCase())) {
    sliced.pop()
  }
  while (sliced.length > 0 && TRAILING_STOP_WORDS.has(sliced[0].toLowerCase()) && sliced.length > MIN_TITLE_WORDS) {
    sliced.shift()
  }
  return sliced
}

function finalizeWordRange(words: string[], fallback = FALLBACK_SESSION_TITLE): string {
  const filtered = words.filter(Boolean)
  if (filtered.length === 0) return fallback
  // Never allow a single-word title
  if (filtered.length === 1) {
    if (GREETING_ONLY_RE.test(filtered[0])) return fallback
    return clampOnWordBoundary(toSmartTitleCase([filtered[0], 'Data', 'Analysis']))
  }
  if (filtered.length === 2) {
    return clampOnWordBoundary(toSmartTitleCase([...filtered, 'Analysis']))
  }
  return clampOnWordBoundary(toSmartTitleCase(filtered.slice(0, MAX_TITLE_WORDS)))
}

function extractUrlTitle(raw: string): string | null {
  const match = /(?:https?:\/\/[^\s<>"'`]+|\bwww\.[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:\/[^\s<>"'`]*)?)/i.exec(raw)
  if (!match) return null
  const urlStr = /^https?:\/\//i.test(match[0]) ? match[0] : `https://${match[0]}`
  try {
    const parsed = new URL(urlStr.replace(/[),.;!?]+$/, ''))
    const host = parsed.hostname.replace(/^www\./i, '')
    const brand = host.split('.')[0] || host
    const pathSeg = parsed.pathname
      .split('/')
      .map((s) => s.trim())
      .filter((s) => s.length > 0 && !/^(en|id|index|home|html)$/i.test(s))[0]
    const prettyBrand = brand.charAt(0).toUpperCase() + brand.slice(1)
    if (pathSeg) {
      const prettyPath = pathSeg.replace(/[-_]+/g, ' ').replace(/\.[a-z0-9]{2,5}$/i, '').trim()
      if (prettyPath.length > 0 && prettyPath.length <= 20) {
        return finalizeWordRange([prettyBrand, ...prettyPath.split(/\s+/), 'Website', 'Analysis'])
      }
    }
    return finalizeWordRange([prettyBrand, 'Website', 'Data', 'Analysis'])
  } catch {
    return null
  }
}

/**
 * Generates an initial session title from the user's opening prompt.
 * For greetings or single-word prompts (e.g. "Hello"), returns "New Session"
 * so the caller upgrades it to a clean 3-5 word title once the agent responds.
 */
export function generateSmartSessionTitle(rawPrompt: string): string {
  const cleaned = String(rawPrompt ?? '')
    .replace(/[\u0000-\u001F\u007F]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

  if (!cleaned || GREETING_ONLY_RE.test(cleaned)) {
    return 'New Session'
  }

  const urlTitle = extractUrlTitle(cleaned)
  if (urlTitle && cleaned.length < 140 && /^(?:scrape|check|analyze|analyse|open|visit|fetch|look\s+at)?\s*(?:https?:\/\/|www\.)/i.test(cleaned)) {
    return urlTitle
  }

  const withoutUrls = cleaned
    .replace(/https?:\/\/[^\s]+/gi, '')
    .replace(/\bwww\.[^\s]+/gi, '')
    .replace(LEADING_FILLER_RE, '')
    .replace(/^[`"'#*>\-:\s]+|[`"'?!.,;:\s]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim()

  if (!withoutUrls) {
    return urlTitle ?? 'New Session'
  }

  const firstClause = withoutUrls.split(/[.!?\n]+/)[0]?.trim() || withoutUrls
  const words = cleanToTitleWords(firstClause)
  // Single-word opening prompt -> defer naming to the agent's response
  if (words.length < 2) {
    return urlTitle ?? 'New Session'
  }
  return finalizeWordRange(words)
}

/**
 * Generates a clean 3-to-5-word session title from the assistant's response.
 * Used when the user opened with a greeting ("Hello") or a single word.
 */
export function generateSessionTitleFromResponse(
  agentResponse: string,
  userPrompt?: string,
): string {
  const raw = String(agentResponse ?? '').trim()
  if (!raw) {
    const promptCandidate = userPrompt ? generateSmartSessionTitle(userPrompt) : ''
    return !isGenericSessionTitle(promptCandidate) ? promptCandidate : FALLBACK_SESSION_TITLE
  }

  // 1. Prefer a clean markdown heading if present and non-generic
  const headingMatch = /^#{1,3}\s+(.+)$/m.exec(raw)
  if (headingMatch?.[1]) {
    const headingWords = cleanToTitleWords(headingMatch[1])
    if (headingWords.length >= MIN_TITLE_WORDS) {
      return finalizeWordRange(headingWords)
    }
  }

  // 2. Prefer a strong bold headline phrase (e.g. **Sales & Market Analysis**)
  const boldMatches = Array.from(raw.matchAll(/\*\*([^*\n]{6,60})\*\*/g))
  for (const match of boldMatches) {
    const candidate = match[1].replace(RESPONSE_INTRO_FILLER_RE, '').trim()
    const boldWords = cleanToTitleWords(candidate)
    if (boldWords.length >= MIN_TITLE_WORDS) {
      return finalizeWordRange(boldWords)
    }
  }

  // 3. Otherwise strip greetings & intro filler from the response prose
  const stripped = raw
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(RESPONSE_GREETING_PREFIX_RE, '')
    .replace(RESPONSE_INTRO_FILLER_RE, '')
    .trim()

  const sentences = stripped
    .split(/(?:[.!?\n]+|(?:\s+—\s+))/)
    .map((s) => s.replace(RESPONSE_INTRO_FILLER_RE, '').trim())
    .filter((s) => s.length >= 10)

  for (const sentence of sentences) {
    const words = cleanToTitleWords(sentence)
    if (words.length >= MIN_TITLE_WORDS) {
      return finalizeWordRange(words)
    }
  }

  // 4. Fallback: use any 2+ meaningful words from stripped response, or clean default
  const fallbackWords = cleanToTitleWords(stripped)
  if (fallbackWords.length >= 2) {
    return finalizeWordRange(fallbackWords)
  }

  return FALLBACK_SESSION_TITLE
}
