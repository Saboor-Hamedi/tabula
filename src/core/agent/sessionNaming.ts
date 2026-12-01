/**
 * Smart ChatGPT-style session title generator.
 *
 * Produces clean, concise, human-readable titles from the user's opening prompt
 * (including pasted URLs, greetings, and long multi-sentence queries) while
 * safely clamping characters and stripping control noise.
 */

const MAX_TITLE_CHARS = 44

const GREETING_ONLY_RE =
  /^(?:hi+|hey+|hello+|yo+|hola|halo|hai|assalam\w*|good\s+(?:morning|afternoon|evening)|greetings|test|testing|ok|okay|thanks|thank\s+you)[\s!.,?]*$/i

const LEADING_FILLER_RE =
  /^(?:(?:please|can\s+you|could\s+you|would\s+you|i\s+want\s+(?:you\s+)?to|i\s+need\s+(?:you\s+)?to|help\s+me(?:\s+to)?|tell\s+me|show\s+me|give\s+me|let'?s)\s+)+/i

const GENERIC_TITLES = new Set(['new conversation', 'new chat', 'untitled'])

const SMALL_WORDS = new Set(['a', 'an', 'and', 'as', 'at', 'by', 'for', 'from', 'in', 'of', 'on', 'or', 'the', 'to', 'vs', 'with'])

export function isGenericSessionTitle(title: string | null | undefined): boolean {
  const clean = String(title ?? '').trim().toLowerCase()
  return clean.length === 0 || GENERIC_TITLES.has(clean)
}

function clampOnWordBoundary(text: string, maxChars = MAX_TITLE_CHARS): string {
  if (text.length <= maxChars) return text
  const slice = text.slice(0, maxChars - 1)
  const lastSpace = slice.lastIndexOf(' ')
  const cut = lastSpace >= Math.floor(maxChars * 0.55) ? slice.slice(0, lastSpace) : slice
  return `${cut.replace(/[\s,.:;-]+$/, '')}…`
}

function toSmartTitleCase(text: string): string {
  const words = text.split(/\s+/).filter(Boolean)
  return words
    .map((word, index) => {
      // Preserve intentional acronyms / uppercase identifiers like SQL, CSV, IDR, Q3
      if (/^[A-Z0-9]{2,}$/.test(word) || /[A-Z].*[A-Z]/.test(word)) return word
      const lower = word.toLowerCase()
      if (index > 0 && SMALL_WORDS.has(lower)) return lower
      return lower.charAt(0).toUpperCase() + lower.slice(1)
    })
    .join(' ')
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
        return clampOnWordBoundary(`${prettyBrand} ${toSmartTitleCase(prettyPath)} Analysis`)
      }
    }
    return clampOnWordBoundary(`${prettyBrand} Website Analysis`)
  } catch {
    return null
  }
}

export function generateSmartSessionTitle(rawPrompt: string): string {
  const cleaned = String(rawPrompt ?? '')
    .replace(/[\u0000-\u001F\u007F]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

  if (!cleaned || GREETING_ONLY_RE.test(cleaned)) {
    return 'New Conversation'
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
    return urlTitle ?? 'New Conversation'
  }

  const firstClause = withoutUrls.split(/[.!?\n]+/)[0]?.trim() || withoutUrls
  const titled = toSmartTitleCase(firstClause)
  return clampOnWordBoundary(titled || urlTitle || 'New Conversation')
}
