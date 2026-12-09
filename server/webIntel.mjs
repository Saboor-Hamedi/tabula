import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'

/**
 * Server-side web intelligence engine for Lumina Tabula:
 * - `searchWeb`: live web search, competitor discovery & regional market trends
 * - `scrapeWebsite`: SSRF-safe website scraper extracting clean text, HTML tables,
 *   JSON-LD product/pricing metadata, headings, and CSV/JSON feeds.
 */

const FETCH_TIMEOUT_MS = 12_000
const MAX_HTML_BYTES = 2.5 * 1024 * 1024
const MAX_REDIRECTS = 4
const TREND_FRESH_TTL_MS = 10 * 60 * 1000 // 10 minutes fresh
const TREND_STALE_TTL_MS = 2 * 60 * 60 * 1000 // 2 hours stale fallback on upstream error/429
const TREND_BACKOFF_MS = 5 * 60 * 1000 // 5 minutes circuit-breaker cooldown on 429/5xx
const MAX_TREND_CACHE_ENTRIES = 120
const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

/**
 * Million-user scale protection for public trend feeds:
 * - Bounded SWR cache (10m fresh / 2h stale fallback)
 * - Singleflight in-flight coalescing (10,000 concurrent users -> 1 upstream fetch)
 * - Per-provider circuit breaker on HTTP 429/5xx
 */
const trendFeedCache = new Map()
const trendInFlight = new Map()
const trendBackoffUntil = new Map()

export function resetTrendCaches() {
  trendFeedCache.clear()
  trendInFlight.clear()
  trendBackoffUntil.clear()
}

export async function fetchWithTrendCache(cacheKey, fetcher, options = {}) {
  const now = options.now ?? Date.now()
  const freshTtlMs = options.freshTtlMs ?? TREND_FRESH_TTL_MS
  const staleTtlMs = options.staleTtlMs ?? TREND_STALE_TTL_MS
  const backoffMs = options.backoffMs ?? TREND_BACKOFF_MS

  const cached = trendFeedCache.get(cacheKey)
  if (cached && now - cached.fetchedAt < freshTtlMs) {
    return cached.data
  }

  // If circuit breaker is open, serve stale cache (if within 2h) without hammering upstream
  const backoffUntil = trendBackoffUntil.get(cacheKey) ?? 0
  if (now < backoffUntil) {
    if (cached && now - cached.fetchedAt < staleTtlMs) return cached.data
    return []
  }

  // Singleflight: coalesce concurrent misses into one shared upstream request
  const existing = trendInFlight.get(cacheKey)
  if (existing) {
    return existing
  }

  const promise = (async () => {
    try {
      const fresh = await fetcher()
      if (Array.isArray(fresh) && fresh.length > 0) {
        if (trendFeedCache.size >= MAX_TREND_CACHE_ENTRIES && !trendFeedCache.has(cacheKey)) {
          const oldestKey = trendFeedCache.keys().next().value
          if (oldestKey !== undefined) trendFeedCache.delete(oldestKey)
        }
        trendFeedCache.set(cacheKey, { data: fresh, fetchedAt: Date.now() })
        trendBackoffUntil.delete(cacheKey)
        return fresh
      }
      // Empty response: serve stale data if still valid
      if (cached && Date.now() - cached.fetchedAt < staleTtlMs) {
        return cached.data
      }
      return []
    } catch {
      trendBackoffUntil.set(cacheKey, Date.now() + backoffMs)
      if (cached && Date.now() - cached.fetchedAt < staleTtlMs) {
        return cached.data
      }
      return []
    } finally {
      trendInFlight.delete(cacheKey)
    }
  })()

  trendInFlight.set(cacheKey, promise)
  return promise
}

const REGION_MAP = {
  id: { gl: 'ID', hl: 'en-ID', ceid: 'ID:en', ddg: 'id-en', name: 'Indonesia' },
  indonesia: { gl: 'ID', hl: 'en-ID', ceid: 'ID:en', ddg: 'id-en', name: 'Indonesia' },
  us: { gl: 'US', hl: 'en-US', ceid: 'US:en', ddg: 'us-en', name: 'United States' },
  usa: { gl: 'US', hl: 'en-US', ceid: 'US:en', ddg: 'us-en', name: 'United States' },
  uk: { gl: 'GB', hl: 'en-GB', ceid: 'GB:en', ddg: 'uk-en', name: 'United Kingdom' },
  gb: { gl: 'GB', hl: 'en-GB', ceid: 'GB:en', ddg: 'uk-en', name: 'United Kingdom' },
  sg: { gl: 'SG', hl: 'en-SG', ceid: 'SG:en', ddg: 'sg-en', name: 'Singapore' },
  singapore: { gl: 'SG', hl: 'en-SG', ceid: 'SG:en', ddg: 'sg-en', name: 'Singapore' },
  my: { gl: 'MY', hl: 'en-MY', ceid: 'MY:en', ddg: 'my-en', name: 'Malaysia' },
  malaysia: { gl: 'MY', hl: 'en-MY', ceid: 'MY:en', ddg: 'my-en', name: 'Malaysia' },
  au: { gl: 'AU', hl: 'en-AU', ceid: 'AU:en', ddg: 'au-en', name: 'Australia' },
  australia: { gl: 'AU', hl: 'en-AU', ceid: 'AU:en', ddg: 'au-en', name: 'Australia' },
  in: { gl: 'IN', hl: 'en-IN', ceid: 'IN:en', ddg: 'in-en', name: 'India' },
  india: { gl: 'IN', hl: 'en-IN', ceid: 'IN:en', ddg: 'in-en', name: 'India' },
  jp: { gl: 'JP', hl: 'en-JP', ceid: 'JP:en', ddg: 'jp-jp', name: 'Japan' },
  japan: { gl: 'JP', hl: 'en-JP', ceid: 'JP:en', ddg: 'jp-jp', name: 'Japan' },
  de: { gl: 'DE', hl: 'de', ceid: 'DE:de', ddg: 'de-de', name: 'Germany' },
  germany: { gl: 'DE', hl: 'de', ceid: 'DE:de', ddg: 'de-de', name: 'Germany' },
  fr: { gl: 'FR', hl: 'fr', ceid: 'FR:fr', ddg: 'fr-fr', name: 'France' },
  france: { gl: 'FR', hl: 'fr', ceid: 'FR:fr', ddg: 'fr-fr', name: 'France' },
  ca: { gl: 'CA', hl: 'en-CA', ceid: 'CA:en', ddg: 'ca-en', name: 'Canada' },
  canada: { gl: 'CA', hl: 'en-CA', ceid: 'CA:en', ddg: 'ca-en', name: 'Canada' },
  ph: { gl: 'PH', hl: 'en-PH', ceid: 'PH:en', ddg: 'ph-en', name: 'Philippines' },
  philippines: { gl: 'PH', hl: 'en-PH', ceid: 'PH:en', ddg: 'ph-en', name: 'Philippines' },
  th: { gl: 'TH', hl: 'en-TH', ceid: 'TH:en', ddg: 'th-en', name: 'Thailand' },
  thailand: { gl: 'TH', hl: 'en-TH', ceid: 'TH:en', ddg: 'th-en', name: 'Thailand' },
  vn: { gl: 'VN', hl: 'en-VN', ceid: 'VN:en', ddg: 'vn-en', name: 'Vietnam' },
  vietnam: { gl: 'VN', hl: 'en-VN', ceid: 'VN:en', ddg: 'vn-en', name: 'Vietnam' },
}

function resolveRegion(region, queryHint = '') {
  const key = String(region ?? '').trim().toLowerCase()
  if (!key || key === 'global' || key === 'world') {
    // Auto-infer region from query text if user asked e.g. "trending in Indonesia"
    const lowerQuery = String(queryHint ?? '').toLowerCase()
    for (const [k, info] of Object.entries(REGION_MAP)) {
      if (k.length >= 4 && new RegExp(`\\b${k}\\b`, 'i').test(lowerQuery)) {
        return info
      }
    }
    return { gl: 'US', hl: 'en-US', ceid: 'US:en', ddg: 'wt-wt', name: 'Global' }
  }
  if (REGION_MAP[key]) return REGION_MAP[key]
  if (/^[a-z]{2}$/.test(key)) {
    const upper = key.toUpperCase()
    return { gl: upper, hl: `en-${upper}`, ceid: `${upper}:en`, ddg: `${key}-en`, name: upper }
  }
  return { gl: 'US', hl: 'en-US', ceid: 'US:en', ddg: 'wt-wt', name: String(region).trim() }
}

/** Checks whether an IPv4 or IPv6 address belongs to a private, loopback, or reserved range. */
export function isPrivateIp(ip) {
  const cleaned = String(ip ?? '').trim().toLowerCase()
  if (!cleaned) return true

  // Handle IPv4-mapped IPv6 addresses like ::ffff:127.0.0.1
  const mappedMatch = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(cleaned)
  const target = mappedMatch ? mappedMatch[1] : cleaned

  const version = isIP(target)
  if (version === 4) {
    const parts = target.split('.').map((n) => Number.parseInt(n, 10))
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) return true
    const [a, b] = parts
    if (a === 0 || a === 10 || a === 127) return true
    if (a === 169 && b === 254) return true
    if (a === 172 && b >= 16 && b <= 31) return true
    if (a === 192 && b === 168) return true
    if (a === 100 && b >= 64 && b <= 127) return true
    if (a >= 224) return true
    return false
  }

  if (version === 6) {
    if (target === '::' || target === '::1') return true
    if (target.startsWith('fc') || target.startsWith('fd')) return true
    if (target.startsWith('fe8') || target.startsWith('fe9') || target.startsWith('fea') || target.startsWith('feb')) {
      return true
    }
    return false
  }

  return true
}

/** Validates a URL is public HTTP(S) and its DNS resolution does not point to private IPs. */
export async function assertSafePublicUrl(rawUrl) {
  const trimmed = String(rawUrl ?? '').trim()
  if (!trimmed) throw new Error('A valid website URL is required.')
  const hasAnyScheme = /^[a-z][a-z0-9+.-]*:/i.test(trimmed)
  const withScheme = hasAnyScheme ? trimmed : `https://${trimmed}`

  let parsed
  try {
    parsed = new URL(withScheme)
  } catch {
    throw new Error(`Invalid URL: "${trimmed}"`)
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http:// and https:// URLs are supported.')
  }

  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '')
  if (
    !hostname ||
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname === 'metadata.google.internal'
  ) {
    throw new Error('Scraping local or internal hostnames is not allowed.')
  }

  if (isIP(hostname)) {
    if (isPrivateIp(hostname)) {
      throw new Error('Scraping private or loopback IP addresses is not allowed.')
    }
    return parsed
  }

  let addresses
  try {
    addresses = await lookup(hostname, { all: true })
  } catch {
    throw new Error(`Could not resolve domain "${hostname}".`)
  }

  if (!Array.isArray(addresses) || addresses.length === 0) {
    throw new Error(`Domain "${hostname}" returned no IP addresses.`)
  }
  for (const addr of addresses) {
    if (isPrivateIp(addr.address)) {
      throw new Error('Target domain resolves to a private or restricted IP address.')
    }
  }

  return parsed
}

/** Fetches a public URL safely, re-validating every redirect hop and enforcing size limits. */
async function safeFetchText(rawUrl, options = {}) {
  let currentUrl = await assertSafePublicUrl(rawUrl)
  const timeoutMs = options.timeoutMs ?? FETCH_TIMEOUT_MS
  const maxBytes = options.maxBytes ?? MAX_HTML_BYTES

  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const res = await fetch(currentUrl.toString(), {
      method: 'GET',
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        'user-agent': USER_AGENT,
        accept:
          options.accept ??
          'text/html,application/xhtml+xml,application/xml;q=0.9,application/json;q=0.8,text/csv;q=0.8,*/*;q=0.5',
        'accept-language': 'en-US,en;q=0.9,id;q=0.8',
      },
    })

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location')
      if (!location) {
        throw new Error(`Redirect (${res.status}) with no Location header.`)
      }
      const nextUrl = new URL(location, currentUrl).toString()
      currentUrl = await assertSafePublicUrl(nextUrl)
      continue
    }

    const contentType = String(res.headers.get('content-type') ?? '').toLowerCase()
    const reader = res.body?.getReader()
    if (!reader) {
      const text = await res.text()
      return {
        ok: res.ok,
        status: res.status,
        finalUrl: currentUrl.toString(),
        contentType,
        text: text.slice(0, maxBytes),
      }
    }

    const chunks = []
    let total = 0
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (value) {
        total += value.byteLength
        if (total > maxBytes) {
          const keep = maxBytes - (total - value.byteLength)
          if (keep > 0) chunks.push(value.slice(0, keep))
          await reader.cancel().catch(() => {})
          break
        }
        chunks.push(value)
      }
    }

    const combined = Buffer.concat(chunks.map((c) => Buffer.from(c)))
    return {
      ok: res.ok,
      status: res.status,
      finalUrl: currentUrl.toString(),
      contentType,
      text: combined.toString('utf8'),
    }
  }

  throw new Error('Too many redirects while fetching URL.')
}

const NAMED_ENTITIES = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '–',
  mdash: '—',
  rsquo: '’',
  lsquo: '‘',
  rdquo: '”',
  ldquo: '“',
  bull: '•',
  copy: '©',
  reg: '®',
  trade: '™',
  euro: '€',
  pound: '£',
  yen: '¥',
}

export function decodeHtmlEntities(input) {
  return String(input ?? '').replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (match, entity) => {
    if (entity.startsWith('#x') || entity.startsWith('#X')) {
      const code = Number.parseInt(entity.slice(2), 16)
      return Number.isFinite(code) ? String.fromCodePoint(code) : match
    }
    if (entity.startsWith('#')) {
      const code = Number.parseInt(entity.slice(1), 10)
      return Number.isFinite(code) ? String.fromCodePoint(code) : match
    }
    return NAMED_ENTITIES[entity.toLowerCase()] ?? match
  })
}

function stripTags(html) {
  return decodeHtmlEntities(
    String(html ?? '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim(),
  )
}

function extractMeta(html, attrName, attrValue) {
  const escaped = attrValue.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const re1 = new RegExp(
    `<meta[^>]*\\b${attrName}\\s*=\\s*["']${escaped}["'][^>]*\\bcontent\\s*=\\s*["']([^"']+)["'][^>]*>`,
    'i',
  )
  const m1 = re1.exec(html)
  if (m1?.[1]) return decodeHtmlEntities(m1[1].trim())

  const re2 = new RegExp(
    `<meta[^>]*\\bcontent\\s*=\\s*["']([^"']+)["'][^>]*\\b${attrName}\\s*=\\s*["']${escaped}["'][^>]*>`,
    'i',
  )
  const m2 = re2.exec(html)
  return m2?.[1] ? decodeHtmlEntities(m2[1].trim()) : ''
}

function extractJsonLd(html) {
  const items = []
  const re = /<script[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi
  let match
  while ((match = re.exec(html)) !== null && items.length < 15) {
    const raw = match[1]?.trim()
    if (!raw) continue
    try {
      const parsed = JSON.parse(raw)
      const list = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.['@graph'])
          ? parsed['@graph']
          : [parsed]

      for (const node of list) {
        if (!node || typeof node !== 'object') continue
        const type = Array.isArray(node['@type']) ? node['@type'].join(', ') : String(node['@type'] ?? '')
        const name = typeof node.name === 'string' ? node.name.trim() : ''
        const desc = typeof node.description === 'string' ? node.description.trim().slice(0, 220) : ''
        const offers = node.offers
        let price = null
        let currency = null
        if (offers && typeof offers === 'object') {
          const offer = Array.isArray(offers) ? offers[0] : offers
          if (offer?.price !== undefined) price = String(offer.price)
          else if (offer?.lowPrice !== undefined) price = `${offer.lowPrice}-${offer.highPrice ?? ''}`
          if (offer?.priceCurrency) currency = String(offer.priceCurrency)
        }
        const rating = node.aggregateRating?.ratingValue
          ? `${node.aggregateRating.ratingValue} (${node.aggregateRating.reviewCount ?? node.aggregateRating.ratingCount ?? '?'} reviews)`
          : null

        if (name || price || type) {
          const compact = { type: type || 'Thing' }
          if (name) compact.name = name
          if (price) compact.price = currency ? `${currency} ${price}` : price
          if (rating) compact.rating = rating
          if (desc) compact.description = desc
          items.push(compact)
        }
      }
    } catch {
      // Ignore malformed JSON-LD blocks
    }
  }
  return items.slice(0, 15)
}

function extractHtmlTables(html) {
  const tables = []
  const tableRe = /<table\b[^>]*>([\s\S]*?)<\/table>/gi
  let tableMatch
  while ((tableMatch = tableRe.exec(html)) !== null && tables.length < 6) {
    const block = tableMatch[1]
    const rows = []
    const rowRe = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi
    let rowMatch
    while ((rowMatch = rowRe.exec(block)) !== null && rows.length < 45) {
      const cells = []
      const cellRe = /<(t[hd])\b[^>]*>([\s\S]*?)<\/\1>/gi
      let cellMatch
      while ((cellMatch = cellRe.exec(rowMatch[1])) !== null && cells.length < 16) {
        cells.push(stripTags(cellMatch[2]).slice(0, 120))
      }
      if (cells.length > 0 && cells.some((c) => c.length > 0)) {
        rows.push(cells)
      }
    }
    if (rows.length >= 2) {
      tables.push({
        headers: rows[0],
        rows: rows.slice(1, 36),
        totalRows: rows.length - 1,
      })
    }
  }
  return tables
}

function extractHeadings(html) {
  const headings = []
  const seen = new Set()
  const re = /<h([1-3])\b[^>]*>([\s\S]*?)<\/h\1>/gi
  let match
  while ((match = re.exec(html)) !== null && headings.length < 25) {
    const text = stripTags(match[2]).slice(0, 140)
    if (text && !seen.has(text.toLowerCase())) {
      seen.add(text.toLowerCase())
      headings.push(text)
    }
  }
  return headings
}

function extractLinks(html, baseUrl) {
  const links = []
  const seen = new Set()
  const re = /<a\b[^>]*href\s*=\s*["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi
  let match
  while ((match = re.exec(html)) !== null && links.length < 18) {
    const href = match[1]?.trim()
    const label = stripTags(match[2]).slice(0, 90)
    if (!href || !label || href.startsWith('javascript:') || href.startsWith('mailto:')) continue
    try {
      const absolute = new URL(href, baseUrl).toString()
      if (!/^https?:\/\//i.test(absolute)) continue
      if (seen.has(absolute)) continue
      seen.add(absolute)
      links.push({ label, url: absolute })
    } catch {
      // Skip invalid href
    }
  }
  return links
}

function extractCleanText(html, maxChars) {
  const cleaned = String(html ?? '')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|svg|template|iframe)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<\/(p|div|section|article|li|tr|h[1-6]|br|blockquote)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')

  const decoded = decodeHtmlEntities(cleaned)
  const lines = decoded
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter((line) => line.length > 0)

  const joined = lines.join('\n')
  return joined.length > maxChars ? `${joined.slice(0, maxChars)}\n… [truncated]` : joined
}

function extractPriceSignals(text) {
  const matches = []
  const seen = new Set()
  const re = /(?:Rp\.?\s?\d{1,3}(?:[.,]\d{3})+|\bIDR\s?\d{1,3}(?:[.,]\d{3})+|\$\s?\d+(?:[.,]\d{2})?|€\s?\d+(?:[.,]\d{2})?|£\s?\d+(?:[.,]\d{2})?|\bRM\s?\d+(?:[.,]\d{2})?|\bS\$\s?\d+(?:[.,]\d{2})?)/gi
  let m
  while ((m = re.exec(text)) !== null && matches.length < 25) {
    const val = m[0].replace(/\s+/g, ' ').trim()
    if (!seen.has(val)) {
      seen.add(val)
      matches.push(val)
    }
  }
  return matches
}

/** Extracts candidate product/plan + price pairs from adjacent lines in scraped text. */
function extractOfferPairs(text) {
  const lines = String(text ?? '')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && l.length <= 160)
  const priceRe =
    /(?:Rp\.?\s?\d{1,3}(?:[.,]\d{3})+|\bIDR\s?\d{1,3}(?:[.,]\d{3})+|\$\s?\d+(?:[.,]\d{2})?|€\s?\d+(?:[.,]\d{2})?|£\s?\d+(?:[.,]\d{2})?|\bRM\s?\d+(?:[.,]\d{2})?|\bS\$\s?\d+(?:[.,]\d{2})?)/i

  const pairs = []
  const seen = new Set()
  for (let i = 0; i < lines.length && pairs.length < 30; i += 1) {
    const match = priceRe.exec(lines[i])
    if (!match) continue
    const price = match[0].replace(/\s+/g, ' ').trim()
    const inlineLabel = lines[i].replace(match[0], '').replace(/^[\s\-:|•–—]+|[\s\-:|•–—]+$/g, '').trim()
    const label =
      inlineLabel.length >= 2
        ? inlineLabel
        : i > 0 && !priceRe.test(lines[i - 1])
          ? lines[i - 1]
          : ''
    if (!label) continue
    const key = `${label.toLowerCase()}|${price.toLowerCase()}`
    if (seen.has(key)) continue
    seen.add(key)
    pairs.push({ item: label.slice(0, 100), price })
  }
  return pairs
}

function parseSimpleCsv(text) {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 51)
  if (lines.length < 2) return null
  const delimiter = lines[0].includes('\t') ? '\t' : ','
  const splitLine = (line) =>
    line
      .split(delimiter)
      .map((cell) => cell.trim().replace(/^"|"$/g, '').slice(0, 120))
      .slice(0, 20)
  const headers = splitLine(lines[0])
  const rows = lines.slice(1).map(splitLine)
  return { headers, rows, totalRows: rows.length }
}

/**
 * Scrapes a public website URL and returns structured data (title, metadata,
 * HTML tables, JSON-LD product/pricing items, headings, price signals, and text).
 */
function formatWebsiteError(status, finalUrl) {
  let host = 'this website'
  try {
    host = new URL(finalUrl).hostname.replace(/^www\./i, '') || host
  } catch {
    // keep default
  }
  if (status === 404 || status === 410) {
    return `That page could not be found on ${host}. The link may have moved or been removed — try the homepage or a web search instead.`
  }
  if (status === 401 || status === 403) {
    return `${host} requires signing in or does not allow direct page previews. Try searching for public info about it instead.`
  }
  if (status === 429) {
    return `${host} is temporarily busy and limiting requests. Please try again in a moment.`
  }
  if (status >= 500) {
    return `${host} is temporarily unavailable right now. Please try again shortly.`
  }
  return `Could not open that page on ${host} right now. Please check the link or try a web search instead.`
}

export async function scrapeWebsite({ url, focus, maxChars = 7500 }) {
  const startedAt = Date.now()
  const safeMaxChars = Math.max(1200, Math.min(16_000, Number(maxChars) || 7500))
  const res = await safeFetchText(url)
  const elapsedMs = Date.now() - startedAt

  if (!res.ok) {
    return {
      url: res.finalUrl,
      status: res.status,
      elapsedMs,
      error: formatWebsiteError(res.status, res.finalUrl),
    }
  }

  // Handle JSON endpoints directly
  if (res.contentType.includes('application/json')) {
    try {
      const parsed = JSON.parse(res.text)
      const snippet = JSON.stringify(parsed, null, 2).slice(0, safeMaxChars)
      return {
        url: res.finalUrl,
        status: res.status,
        contentType: 'json',
        elapsedMs,
        focus: focus || undefined,
        text: snippet,
      }
    } catch {
      // Fall through to plain text
    }
  }

  // Handle CSV / TSV files directly
  if (res.contentType.includes('text/csv') || res.contentType.includes('tab-separated-values')) {
    const parsedTable = parseSimpleCsv(res.text)
    return {
      url: res.finalUrl,
      status: res.status,
      contentType: 'csv',
      elapsedMs,
      focus: focus || undefined,
      tables: parsedTable ? [parsedTable] : [],
      text: res.text.slice(0, safeMaxChars),
    }
  }

  // Default: HTML extraction
  const html = res.text
  const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)
  const title = titleMatch?.[1] ? stripTags(titleMatch[1]).slice(0, 200) : ''
  const description =
    extractMeta(html, 'name', 'description') ||
    extractMeta(html, 'property', 'og:description') ||
    ''
  const siteName = extractMeta(html, 'property', 'og:site_name') || ''
  const headings = extractHeadings(html)
  const tables = extractHtmlTables(html)
  const structuredData = extractJsonLd(html)
  const links = extractLinks(html, res.finalUrl)
  const text = extractCleanText(html, safeMaxChars)
  const priceSignals = extractPriceSignals(text)
  const offerPairs = extractOfferPairs(text)

  return {
    url: res.finalUrl,
    status: res.status,
    contentType: 'html',
    elapsedMs,
    title: title || new URL(res.finalUrl).hostname,
    siteName: siteName || undefined,
    description: description || undefined,
    focus: focus || undefined,
    headings,
    structuredData: structuredData.length > 0 ? structuredData : undefined,
    tables: tables.length > 0 ? tables : undefined,
    offerPairs: offerPairs.length > 0 ? offerPairs : undefined,
    priceSignals: priceSignals.length > 0 ? priceSignals : undefined,
    links: links.length > 0 ? links : undefined,
    text,
  }
}

function unwrapDuckDuckGoUrl(rawHref) {
  const href = decodeHtmlEntities(String(rawHref ?? '').trim())
  if (!href) return ''
  try {
    const full = href.startsWith('//') ? `https:${href}` : href.startsWith('/') ? `https://duckduckgo.com${href}` : href
    const parsed = new URL(full)
    const uddg = parsed.searchParams.get('uddg')
    if (uddg) return uddg
    return full
  } catch {
    return href
  }
}

async function searchDuckDuckGo(query, regionInfo, limit) {
  const params = new URLSearchParams({ q: query })
  if (regionInfo.ddg && regionInfo.ddg !== 'wt-wt') {
    params.set('kl', regionInfo.ddg)
  }

  const res = await fetch(`https://html.duckduckgo.com/html/?${params.toString()}`, {
    method: 'GET',
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    headers: {
      'user-agent': USER_AGENT,
      accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
      'accept-language': 'en-US,en;q=0.9',
    },
  })

  if (!res.ok) return []
  const html = await res.text()
  const results = []
  const seen = new Set()

  // Parse organic result blocks from DuckDuckGo HTML
  const linkRe = /<a[^>]*class="[^"]*result__a[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi
  const snippetRe = /<(?:a|div)[^>]*class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/(?:a|div)>/gi

  const links = []
  let m
  while ((m = linkRe.exec(html)) !== null) {
    links.push({ url: unwrapDuckDuckGoUrl(m[1]), title: stripTags(m[2]) })
  }
  const snippets = []
  while ((m = snippetRe.exec(html)) !== null) {
    snippets.push(stripTags(m[1]))
  }

  for (let i = 0; i < links.length && results.length < limit; i += 1) {
    const item = links[i]
    if (!item.url || !/^https?:\/\//i.test(item.url) || !item.title) continue
    if (seen.has(item.url)) continue
    seen.add(item.url)
    let domain = ''
    try {
      domain = new URL(item.url).hostname.replace(/^www\./, '')
    } catch {
      domain = ''
    }
    results.push({
      title: item.title.slice(0, 180),
      url: item.url,
      source: domain || 'Web',
      snippet: (snippets[i] ?? '').slice(0, 320),
      kind: 'web',
    })
  }

  return results
}

async function searchGoogleNewsRss(query, regionInfo, limit) {
  const params = new URLSearchParams({
    q: query,
    hl: regionInfo.hl,
    gl: regionInfo.gl,
    ceid: regionInfo.ceid,
  })

  const res = await fetch(`https://news.google.com/rss/search?${params.toString()}`, {
    method: 'GET',
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    headers: {
      'user-agent': USER_AGENT,
      accept: 'application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.8',
    },
  })

  if (!res.ok) return []
  const xml = await res.text()
  const results = []
  const itemRe = /<item>([\s\S]*?)<\/item>/gi
  let match
  while ((match = itemRe.exec(xml)) !== null && results.length < limit) {
    const block = match[1]
    const rawTitle = /<title>([\s\S]*?)<\/title>/i.exec(block)?.[1] ?? ''
    const rawLink = /<link>([\s\S]*?)<\/link>/i.exec(block)?.[1] ?? ''
    const rawPubDate = /<pubDate>([\s\S]*?)<\/pubDate>/i.exec(block)?.[1] ?? ''
    const rawSource = /<source[^>]*>([\s\S]*?)<\/source>/i.exec(block)?.[1] ?? ''

    const title = decodeHtmlEntities(rawTitle.replace(/<!\[CDATA\[|\]\]>/g, '')).trim()
    const url = decodeHtmlEntities(rawLink.replace(/<!\[CDATA\[|\]\]>/g, '')).trim()
    const source = decodeHtmlEntities(rawSource.replace(/<!\[CDATA\[|\]\]>/g, '')).trim()
    const publishedAt = rawPubDate.trim()

    if (!title || !url) continue
    results.push({
      title: title.slice(0, 200),
      url,
      source: source || 'Google News',
      publishedAt: publishedAt || undefined,
      snippet: source ? `${source}${publishedAt ? ` · ${publishedAt}` : ''}` : publishedAt,
      kind: 'trend',
    })
  }
  return results
}

function readXmlTag(block, tagName) {
  const re = new RegExp(`<${tagName}[^>]*>([\\s\\S]*?)<\\/${tagName}>`, 'i')
  const match = re.exec(block)
  if (!match?.[1]) return ''
  return decodeHtmlEntities(match[1].replace(/<!\[CDATA\[|\]\]>/g, '')).trim()
}

/** Parses Google Trends live RSS XML into ranked trending topics with traffic volume. */
export function parseGoogleTrendsRss(xml, limit = 15) {
  const trends = []
  const itemRe = /<item>([\s\S]*?)<\/item>/gi
  let match
  while ((match = itemRe.exec(String(xml ?? ''))) !== null && trends.length < limit) {
    const block = match[1]
    const topic = readXmlTag(block, 'title')
    if (!topic) continue
    const traffic = readXmlTag(block, 'ht:approx_traffic') || undefined
    const publishedAt = readXmlTag(block, 'pubDate') || undefined
    const newsTitle = readXmlTag(block, 'ht:news_item_title') || undefined
    const newsUrl = readXmlTag(block, 'ht:news_item_url') || readXmlTag(block, 'link') || undefined
    const newsSource = readXmlTag(block, 'ht:news_item_source') || 'Google Trends'

    trends.push({
      rank: trends.length + 1,
      topic: topic.slice(0, 140),
      traffic,
      publishedAt,
      headline: newsTitle ? newsTitle.slice(0, 180) : undefined,
      url: newsUrl && /^https?:\/\//i.test(newsUrl) ? newsUrl : `https://trends.google.com/trends/explore?q=${encodeURIComponent(topic)}`,
      source: newsSource,
    })
  }
  return trends
}

async function fetchGoogleTrendsRss(regionInfo, limit = 15) {
  const geo = regionInfo.gl || 'US'
  const items = await fetchWithTrendCache(`gtrends:${geo}`, async () => {
    const url = `https://trends.google.com/trending/rss?geo=${encodeURIComponent(geo)}`
    const res = await fetch(url, {
      method: 'GET',
      signal: AbortSignal.timeout(8_000),
      headers: {
        'user-agent': USER_AGENT,
        accept: 'application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.8',
      },
    })
    if (res.status === 429 || res.status >= 500) {
      throw new Error(`Google Trends HTTP ${res.status}`)
    }
    if (!res.ok) return []
    const xml = await res.text()
    return parseGoogleTrendsRss(xml, 20)
  })
  return items.slice(0, limit)
}

/** Parses live X/Twitter country trend lists from Trends24 / GetDayTrends HTML. */
export function parseSocialTrendsHtml(html, sourceName = 'Trends24', limit = 15) {
  const raw = String(html ?? '')
  const trends = []
  const seen = new Set()

  // Trends24 format: first <ol class="trend-card__list"> holds the most recent hour
  const listMatch = /<ol[^>]*class="[^"]*trend-card__list[^"]*"[^>]*>([\s\S]*?)<\/ol>/i.exec(raw)
  const targetBlock = listMatch?.[1] ?? raw

  const liRe = /<li\b[^>]*>([\s\S]*?)<\/li>/gi
  let m
  while ((m = liRe.exec(targetBlock)) !== null && trends.length < limit) {
    const li = m[1]
    const anchorMatch = /<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/i.exec(li)
    if (!anchorMatch) continue
    const href = decodeHtmlEntities(anchorMatch[1]).trim()
    const tag = stripTags(anchorMatch[2]).slice(0, 100)
    if (!tag || tag.length < 2) continue
    const key = tag.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)

    const volMatch =
      /<span[^>]*class="[^"]*(?:tweet-count|count|volume)[^"]*"[^>]*>([\s\S]*?)<\/span>/i.exec(li)
    const volume = volMatch?.[1] ? stripTags(volMatch[1]).slice(0, 30) : undefined
    const url = /^https?:\/\//i.test(href)
      ? href
      : `https://x.com/search?q=${encodeURIComponent(tag)}`

    trends.push({
      rank: trends.length + 1,
      tag,
      volume: volume || undefined,
      url,
      source: sourceName,
    })
  }

  // Fallback for GetDayTrends table rows (<td class="main"><a ...>Tag</a>...</td>)
  if (trends.length === 0) {
    const tdRe = /<td[^>]*class="[^"]*main[^"]*"[^>]*>[\s\S]*?<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>([\s\S]*?)<\/td>/gi
    while ((m = tdRe.exec(raw)) !== null && trends.length < limit) {
      const tag = stripTags(m[2]).slice(0, 100)
      if (!tag || seen.has(tag.toLowerCase())) continue
      seen.add(tag.toLowerCase())
      const volMatch = /(\d[\d.,]*\s*[KMB]?\+?\s*tweets?)/i.exec(stripTags(m[3]))
      trends.push({
        rank: trends.length + 1,
        tag,
        volume: volMatch?.[1] || undefined,
        url: `https://x.com/search?q=${encodeURIComponent(tag)}`,
        source: sourceName,
      })
    }
  }

  return trends
}

async function fetchLiveSocialTrends(regionInfo, limit = 15) {
  const slug =
    regionInfo.name === 'Global'
      ? ''
      : regionInfo.name.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z-]/g, '')

  const items = await fetchWithTrendCache(`social:${slug || 'global'}`, async () => {
    const candidates = [
      {
        name: 'Trends24 (X/Twitter)',
        url: slug ? `https://trends24.in/${slug}/` : 'https://trends24.in/',
      },
      {
        name: 'GetDayTrends (X/Twitter)',
        url: slug ? `https://getdaytrends.com/${slug}/` : 'https://getdaytrends.com/',
      },
    ]

    let lastStatusError = null
    for (const candidate of candidates) {
      try {
        const res = await fetch(candidate.url, {
          method: 'GET',
          signal: AbortSignal.timeout(7_000),
          headers: {
            'user-agent': USER_AGENT,
            accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
            'accept-language': 'en-US,en;q=0.9',
          },
        })
        if (res.status === 429 || res.status >= 500) {
          lastStatusError = new Error(`${candidate.name} HTTP ${res.status}`)
          continue
        }
        if (!res.ok) continue
        const html = await res.text()
        const parsed = parseSocialTrendsHtml(html, candidate.name, 20)
        if (parsed.length > 0) return parsed
      } catch (err) {
        lastStatusError = err
      }
    }

    if (lastStatusError) throw lastStatusError
    return []
  })

  return items.slice(0, limit)
}

async function searchYouTubeDirect(query, regionInfo, limit = 6) {
  const clean = String(query ?? '').trim()
  if (!clean) return []
  try {
    const gl = regionInfo?.gl || 'US'
    const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(clean)}&hl=en&gl=${encodeURIComponent(gl)}`
    const res = await fetch(url, {
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      headers: {
        'User-Agent': USER_AGENT,
        'Accept-Language': 'en-US,en;q=0.9',
      },
    })
    if (!res.ok) return []
    const html = await res.text()
    const marker = 'var ytInitialData = '
    const startIdx = html.indexOf(marker)
    if (startIdx < 0) return []
    const jsonStart = startIdx + marker.length
    const endIdx = html.indexOf(';</script>', jsonStart)
    if (endIdx < 0) return []
    const data = JSON.parse(html.slice(jsonStart, endIdx))

    const videos = []
    const seenIds = new Set()
    const walk = (node) => {
      if (!node || typeof node !== 'object' || videos.length >= limit) return
      if (node.videoRenderer && typeof node.videoRenderer.videoId === 'string') {
        const vr = node.videoRenderer
        const videoId = vr.videoId
        if (/^[a-zA-Z0-9_-]{11}$/.test(videoId) && !seenIds.has(videoId)) {
          seenIds.add(videoId)
          const title =
            vr.title?.runs?.map((r) => r.text).join('') ||
            vr.title?.simpleText ||
            'YouTube Video'
          const author =
            vr.ownerText?.runs?.[0]?.text ||
            vr.longBylineText?.runs?.[0]?.text ||
            'YouTube'
          const views = vr.shortViewCountText?.simpleText || vr.viewCountText?.simpleText || ''
          const duration = vr.lengthText?.simpleText || ''
          const publishedAt = vr.publishedTimeText?.simpleText || undefined
          const snippetParts = [author, views, duration].filter(Boolean)
          videos.push({
            title: String(title).slice(0, 180),
            url: `https://www.youtube.com/watch?v=${videoId}`,
            source: 'youtube.com',
            platform: 'youtube',
            videoId,
            author,
            thumbnail: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
            snippet: snippetParts.join(' · '),
            publishedAt,
            kind: 'video',
          })
        }
        return
      }
      if (Array.isArray(node)) {
        for (const item of node) walk(item)
      } else {
        for (const val of Object.values(node)) {
          if (val && typeof val === 'object') walk(val)
        }
      }
    }
    walk(data)
    return videos
  } catch {
    return []
  }
}

async function searchTavily(query, mode, limit, apiKey, extraOptions = {}) {
  const res = await fetch('https://api.tavily.com/search', {
    method: 'POST',
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      api_key: apiKey,
      query,
      topic: mode === 'trends' || mode === 'news' ? 'news' : 'general',
      max_results: limit,
      include_answer: true,
      ...extraOptions,
    }),
  })
  if (!res.ok) return null
  const data = await res.json().catch(() => null)
  if (!Array.isArray(data?.results)) return null
  return {
    answer: typeof data.answer === 'string' ? data.answer : undefined,
    results: data.results.slice(0, limit).map((r) => ({
      title: String(r.title ?? '').slice(0, 180),
      url: String(r.url ?? ''),
      source: (() => {
        try {
          return new URL(r.url).hostname.replace(/^www\./, '')
        } catch {
          return 'Web'
        }
      })(),
      snippet: String(r.content ?? '').slice(0, 360),
      publishedAt: r.published_date || undefined,
      kind: mode === 'trends' || mode === 'news' ? 'trend' : 'web',
    })),
  }
}

/**
 * Searches the live web and/or regional news & market trends.
 */
function extractVideoMeta(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return null
  let parsed
  try {
    parsed = new URL(rawUrl.trim())
  } catch {
    return null
  }
  const host = parsed.hostname.toLowerCase().replace(/^www\./, '')
  if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'youtu.be') {
    let videoId = null
    if (host === 'youtu.be') {
      videoId = parsed.pathname.split('/').filter(Boolean)[0] ?? null
    } else if (parsed.pathname === '/watch') {
      videoId = parsed.searchParams.get('v')
    } else if (parsed.pathname.startsWith('/shorts/') || parsed.pathname.startsWith('/embed/')) {
      videoId = parsed.pathname.split('/').filter(Boolean)[1] ?? null
    }
    if (videoId && /^[a-zA-Z0-9_-]{11}$/.test(videoId)) {
      return {
        platform: 'youtube',
        videoId,
        thumbnail: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
      }
    }
  }
  if (host === 'tiktok.com' || host === 'm.tiktok.com') {
    const match = parsed.pathname.match(/^\/(@[^/]+)\/video\/(\d+)/i)
    if (match) {
      return {
        platform: 'tiktok',
        authorHandle: match[1],
        videoId: match[2],
        thumbnail: null,
      }
    }
  }
  return null
}

async function enrichVideoResults(items) {
  return Promise.all(
    items.map(async (item) => {
      const meta = extractVideoMeta(item.url)
      if (!meta) return item
      if (meta.platform === 'youtube') {
        return { ...item, platform: 'youtube', videoId: meta.videoId, thumbnail: meta.thumbnail }
      }
      // Best-effort TikTok public oEmbed thumbnail enrichment
      try {
        const controller = new AbortController()
        const timer = setTimeout(() => controller.abort(), 2500)
        const res = await fetch(
          `https://www.tiktok.com/oembed?url=${encodeURIComponent(item.url)}`,
          { signal: controller.signal, headers: { 'User-Agent': USER_AGENT } },
        ).finally(() => clearTimeout(timer))
        if (res.ok) {
          const data = await res.json()
          return {
            ...item,
            platform: 'tiktok',
            videoId: meta.videoId,
            author: data?.author_name || meta.authorHandle,
            thumbnail: data?.thumbnail_url || null,
            title: item.title || data?.title || `TikTok ${meta.authorHandle}`,
          }
        }
      } catch {
        // Keep base metadata cleanly
      }
      return {
        ...item,
        platform: 'tiktok',
        videoId: meta.videoId,
        author: meta.authorHandle,
      }
    }),
  )
}

export async function searchWeb({ query, mode = 'web', region = '', limit = 8 }) {
  const cleanQuery = String(query ?? '').trim()
  if (!cleanQuery) {
    throw new Error('A search query is required.')
  }

  const startedAt = Date.now()
  const safeLimit = Math.max(2, Math.min(12, Number(limit) || 8))
  const looksLikeVideoQuery = /\b(youtube|tiktok|video|videos|shorts|reels)\b/i.test(cleanQuery)
  const safeMode =
    mode === 'trends' || mode === 'news' || mode === 'videos'
      ? mode
      : looksLikeVideoQuery
        ? 'videos'
        : 'web'
  const regionInfo = resolveRegion(region, cleanQuery)

  // In trends mode, pull real-time Google Trends RSS + live X/Twitter country hashtags in parallel
  const liveTrendsPromise =
    safeMode === 'trends'
      ? Promise.all([
          fetchGoogleTrendsRss(regionInfo, 15).catch(() => []),
          fetchLiveSocialTrends(regionInfo, 15).catch(() => []),
        ])
      : Promise.resolve([[], []])

  // Prefer Tavily if configured on the server (skip early return for videos so direct YouTube + TikTok enrichment runs)
  const tavilyKey = String(process.env.TAVILY_API_KEY ?? '').trim()
  if (tavilyKey && safeMode !== 'videos') {
    try {
      const [tavily, [liveGoogleTrends, liveSocialTrends]] = await Promise.all([
        searchTavily(cleanQuery, safeMode, safeLimit, tavilyKey),
        liveTrendsPromise,
      ])
      if (tavily && tavily.results.length > 0) {
        return {
          query: cleanQuery,
          mode: safeMode,
          region: regionInfo.name,
          provider: 'tavily',
          elapsedMs: Date.now() - startedAt,
          answer: tavily.answer,
          ...(liveGoogleTrends.length > 0 ? { liveGoogleTrends } : {}),
          ...(liveSocialTrends.length > 0 ? { liveSocialTrends } : {}),
          results: tavily.results,
        }
      }
    } catch {
      // Fall back cleanly to built-in engines
    }
  }

  // Built-in zero-config engines (Google Trends RSS + Live X/Twitter + Google News RSS + DuckDuckGo HTML)
  let results = []
  let liveGoogleTrends = []
  let liveSocialTrends = []
  if (safeMode === 'videos') {
    const wantsTikTok = /\btiktok\b/i.test(cleanQuery)
    const wantsYouTube = /\byoutube|shorts\b/i.test(cleanQuery)
    const cleanTopic = cleanQuery
      .replace(/\b(youtube|tiktok|videos?|shorts|reels|search|find|links?)\b/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim() || cleanQuery

    const videoSearches = []
    if (wantsYouTube || !wantsTikTok) {
      videoSearches.push(
        searchYouTubeDirect(cleanTopic, regionInfo, Math.ceil(safeLimit * 0.7)).catch(() => []),
      )
    }
    if (wantsTikTok || !wantsYouTube) {
      if (tavilyKey) {
        videoSearches.push(
          searchTavily(`${cleanTopic} tiktok video`, 'web', Math.ceil(safeLimit * 0.6), tavilyKey, {
            include_domains: ['tiktok.com'],
          })
            .then((r) => r?.results ?? [])
            .catch(() => []),
        )
      }
      videoSearches.push(
        searchDuckDuckGo(`site:tiktok.com/*/video ${cleanTopic}`, regionInfo, Math.ceil(safeLimit * 0.6)).catch(
          () => [],
        ),
      )
      videoSearches.push(
        searchDuckDuckGo(`"tiktok.com/@" ${cleanTopic}`, regionInfo, Math.ceil(safeLimit * 0.5)).catch(
          () => [],
        ),
      )
    }
    const batches = await Promise.all(videoSearches)
    const combined = batches.flat()
    // Prioritize direct YouTube/TikTok watch URLs first
    const directVideos = combined.filter((item) => Boolean(extractVideoMeta(item.url)))
    const others = combined.filter((item) => !extractVideoMeta(item.url))
    results = [...directVideos, ...others]
  } else if (safeMode === 'trends' || safeMode === 'news') {
    const [newsResults, webResults, [googleTrends, socialTrends]] = await Promise.all([
      searchGoogleNewsRss(cleanQuery, regionInfo, Math.ceil(safeLimit * 0.7)).catch(() => []),
      searchDuckDuckGo(cleanQuery, regionInfo, Math.ceil(safeLimit * 0.5)).catch(() => []),
      liveTrendsPromise,
    ])
    liveGoogleTrends = googleTrends
    liveSocialTrends = socialTrends
    results = [...newsResults, ...webResults]
  } else {
    const webResults = await searchDuckDuckGo(cleanQuery, regionInfo, safeLimit).catch(() => [])
    if (webResults.length >= 3) {
      results = webResults
    } else {
      const newsFallback = await searchGoogleNewsRss(cleanQuery, regionInfo, safeLimit).catch(() => [])
      results = [...webResults, ...newsFallback]
    }
  }

  // Deduplicate by URL/title
  const seen = new Set()
  const deduped = []
  for (const item of results) {
    const key = (item.url || item.title).toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    deduped.push(item)
    if (deduped.length >= safeLimit) break
  }

  const enrichedResults = await enrichVideoResults(deduped)

  const providers = []
  if (liveGoogleTrends.length > 0) providers.push('google-trends-rss')
  if (liveSocialTrends.length > 0) providers.push('x-trends-live')
  providers.push(
    safeMode === 'videos'
      ? 'video-search+oembed'
      : safeMode === 'trends' || safeMode === 'news'
        ? 'google-news+duckduckgo'
        : 'duckduckgo',
  )

  return {
    query: cleanQuery,
    mode: safeMode,
    region: regionInfo.name,
    provider: providers.join('+'),
    elapsedMs: Date.now() - startedAt,
    resultCount: enrichedResults.length,
    ...(liveGoogleTrends.length > 0 ? { liveGoogleTrends } : {}),
    ...(liveSocialTrends.length > 0 ? { liveSocialTrends } : {}),
    results: enrichedResults,
  }
}
