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
const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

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

function resolveRegion(region) {
  const key = String(region ?? '').trim().toLowerCase()
  if (!key || key === 'global' || key === 'world') {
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
      error: `Website returned HTTP ${res.status}. Some websites block automated scraping or require login.`,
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

async function searchTavily(query, mode, limit, apiKey) {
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
export async function searchWeb({ query, mode = 'web', region = '', limit = 8 }) {
  const cleanQuery = String(query ?? '').trim()
  if (!cleanQuery) {
    throw new Error('A search query is required.')
  }

  const startedAt = Date.now()
  const safeLimit = Math.max(2, Math.min(12, Number(limit) || 8))
  const safeMode = mode === 'trends' || mode === 'news' ? mode : 'web'
  const regionInfo = resolveRegion(region)

  // Prefer Tavily if configured on the server
  const tavilyKey = String(process.env.TAVILY_API_KEY ?? '').trim()
  if (tavilyKey) {
    try {
      const tavily = await searchTavily(cleanQuery, safeMode, safeLimit, tavilyKey)
      if (tavily && tavily.results.length > 0) {
        return {
          query: cleanQuery,
          mode: safeMode,
          region: regionInfo.name,
          provider: 'tavily',
          elapsedMs: Date.now() - startedAt,
          answer: tavily.answer,
          results: tavily.results,
        }
      }
    } catch {
      // Fall back cleanly to built-in engines
    }
  }

  // Built-in zero-config engines (Google News RSS + DuckDuckGo HTML)
  let results = []
  if (safeMode === 'trends' || safeMode === 'news') {
    const [newsResults, webResults] = await Promise.all([
      searchGoogleNewsRss(cleanQuery, regionInfo, Math.ceil(safeLimit * 0.7)).catch(() => []),
      searchDuckDuckGo(cleanQuery, regionInfo, Math.ceil(safeLimit * 0.5)).catch(() => []),
    ])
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

  return {
    query: cleanQuery,
    mode: safeMode,
    region: regionInfo.name,
    provider: safeMode === 'trends' || safeMode === 'news' ? 'google-news+duckduckgo' : 'duckduckgo',
    elapsedMs: Date.now() - startedAt,
    resultCount: deduped.length,
    results: deduped,
  }
}
