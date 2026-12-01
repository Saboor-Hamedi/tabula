/**
 * Client-side prompt length & security guard.
 *
 * Enforces the 300-word / 3,000-character cap and blocks pasted hacking links,
 * script/HTML injection, dangerous URI schemes, and BiDi spoofing characters.
 * The same rules are also enforced server-side in `deepseek-proxy`.
 */

export const MAX_PROMPT_WORDS = 300
export const MAX_PROMPT_CHARS = 3000

const INVISIBLE_CONTROL_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2066-\u2069]/g

const DANGEROUS_SCHEME_OR_XSS_RE =
  /(?:javascript:|vbscript:|file:\/\/|data:text\/html|<\s*\/?\s*(?:script|iframe|object|embed|svg|img|link|meta)\b|on(?:error|load|click|mouseover|focus)\s*=|\beval\s*\(|document\.cookie|window\.location)/i

const INTERNAL_HOST_OR_IP_RE =
  /\b(?:127\.\d{1,3}\.\d{1,3}\.\d{1,3}|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|169\.254\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}|0\.0\.0\.0|localhost)(?::\d+)?(?:\/[^\s]*)?/i

const PUBLIC_URL_CANDIDATE_RE =
  /(?:https?:\/\/[^\s<>"'`]+|\bwww\.[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:\/[^\s<>"'`]*)?)/gi

const MAX_URLS_PER_PROMPT = 5

function isBlockedHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '')
  if (!host || !host.includes('.')) return true
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal'
  ) {
    return true
  }
  // Reject IPv4 literals pointing to private, loopback, link-local, or reserved ranges
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host)
  if (ipv4) {
    const [a, b] = [Number(ipv4[1]), Number(ipv4[2])]
    if (a === 0 || a === 10 || a === 127 || a >= 224) return true
    if (a === 169 && b === 254) return true
    if (a === 172 && b >= 16 && b <= 31) return true
    if (a === 192 && b === 168) return true
    if (a === 100 && b >= 64 && b <= 127) return true
  }
  // Reject IPv6 loopback / unique-local / link-local
  if (host.includes(':')) {
    if (host === '::1' || host === '::' || host.startsWith('fc') || host.startsWith('fd') || host.startsWith('fe8') || host.startsWith('fe9') || host.startsWith('fea') || host.startsWith('feb')) {
      return true
    }
  }
  return false
}

/**
 * Validates any pasted website URLs in a user prompt.
 * Public HTTP(S) websites are allowed for scraping/benchmarking; internal/SSRF
 * targets, private IPs, embedded credentials, and malformed URLs are blocked.
 */
export function validatePromptUrls(text: string): string | null {
  if (INTERNAL_HOST_OR_IP_RE.test(text)) {
    return 'Localhost and private/internal network links are not allowed.'
  }

  const matches = text.match(PUBLIC_URL_CANDIDATE_RE)
  if (!matches || matches.length === 0) return null

  if (matches.length > MAX_URLS_PER_PROMPT) {
    return `Please include at most ${MAX_URLS_PER_PROMPT} website URLs per message.`
  }

  for (const raw of matches) {
    const cleaned = raw.replace(/[),.;!?]+$/, '')
    const normalized = /^https?:\/\//i.test(cleaned) ? cleaned : `https://${cleaned}`
    let parsed: URL
    try {
      parsed = new URL(normalized)
    } catch {
      return `Invalid website URL: "${cleaned}". Please paste a valid public https:// link.`
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return 'Only public http:// and https:// website links are allowed.'
    }
    if (parsed.username || parsed.password) {
      return 'Website URLs containing embedded credentials are not allowed.'
    }
    if (isBlockedHostname(parsed.hostname)) {
      return `Website "${parsed.hostname}" is not a valid public domain.`
    }
  }

  return null
}

export function stripUnsafeControls(text: string): string {
  return text.replace(INVISIBLE_CONTROL_RE, '')
}

export function countWords(text: string): number {
  const trimmed = text.trim()
  if (!trimmed) return 0
  return trimmed.split(/\s+/).length
}

/**
 * Truncates text cleanly to at most `maxWords` words and `maxChars` characters,
 * preserving trailing whitespace when the user is still under the word limit.
 */
export function clampPromptInput(
  raw: string,
  maxWords = MAX_PROMPT_WORDS,
  maxChars = MAX_PROMPT_CHARS,
): string {
  const cleaned = stripUnsafeControls(raw)
  const charClamped = cleaned.length > maxChars ? cleaned.slice(0, maxChars) : cleaned

  const words = charClamped.trim().split(/\s+/).filter(Boolean)
  if (words.length <= maxWords) {
    return charClamped
  }

  // Match up to the Nth word boundary while preserving original spacing/newlines.
  let seen = 0
  let inWord = false
  for (let i = 0; i < charClamped.length; i += 1) {
    const isSpace = /\s/.test(charClamped[i])
    if (!isSpace && !inWord) {
      seen += 1
      if (seen > maxWords) {
        return charClamped.slice(0, i).trimEnd()
      }
      inWord = true
    } else if (isSpace) {
      inWord = false
    }
  }

  return charClamped
}

export interface PromptValidationResult {
  ok: boolean
  sanitized: string
  wordCount: number
  error: string | null
}

export function validateUserPrompt(raw: string): PromptValidationResult {
  const sanitized = stripUnsafeControls(raw).trim()
  const wordCount = countWords(sanitized)

  if (!sanitized) {
    return { ok: false, sanitized, wordCount: 0, error: null }
  }

  if (wordCount > MAX_PROMPT_WORDS) {
    return {
      ok: false,
      sanitized,
      wordCount,
      error: `Questions are limited to ${MAX_PROMPT_WORDS} words (currently ${wordCount}).`,
    }
  }

  if (sanitized.length > MAX_PROMPT_CHARS) {
    return {
      ok: false,
      sanitized,
      wordCount,
      error: `Message is too long. Please keep it under ${MAX_PROMPT_CHARS.toLocaleString()} characters.`,
    }
  }

  if (DANGEROUS_SCHEME_OR_XSS_RE.test(sanitized)) {
    return {
      ok: false,
      sanitized,
      wordCount,
      error: 'Unsafe scripts or code links are not allowed. Please ask in plain English.',
    }
  }

  const urlError = validatePromptUrls(sanitized)
  if (urlError) {
    return {
      ok: false,
      sanitized,
      wordCount,
      error: urlError,
    }
  }

  return { ok: true, sanitized, wordCount, error: null }
}
