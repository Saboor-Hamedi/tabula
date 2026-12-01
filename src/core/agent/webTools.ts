import type { ToolResultPayload } from '../types'

/**
 * Client-side web intelligence tool executors (`search_web` & `scrape_website`).
 *
 * Kept separate from DuckDB/Python tool logic for clean separation of concerns,
 * bounded in-memory caching, and consistent error handling.
 */

const WEB_CACHE_LIMIT = 40
const webSearchCache = new Map<string, ToolResultPayload>()
const webScrapeCache = new Map<string, ToolResultPayload>()

function setBoundedCache(
  cache: Map<string, ToolResultPayload>,
  key: string,
  value: ToolResultPayload,
): ToolResultPayload {
  if (cache.size >= WEB_CACHE_LIMIT) {
    const oldest = cache.keys().next().value
    if (oldest !== undefined) cache.delete(oldest)
  }
  cache.set(key, value)
  return value
}

function readCleanString(record: Record<string, unknown>, key: string): string | null {
  const value = record[key]
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : null
}

async function postWebEndpoint(
  endpoint: string,
  body: Record<string, unknown>,
  fallbackError: string,
): Promise<ToolResultPayload> {
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  const payload = (await response.json().catch(() => null)) as ToolResultPayload | null
  if (!response.ok || !payload) {
    return {
      error:
        typeof payload?.error === 'string'
          ? payload.error
          : `${fallbackError} (HTTP ${response.status}).`,
    }
  }
  return payload
}

export async function runSearchWebTool(args: Record<string, unknown>): Promise<ToolResultPayload> {
  const query = readCleanString(args, 'query')
  if (!query) {
    return { error: 'The "query" argument is required and must be a non-empty string.' }
  }

  const mode = readCleanString(args, 'mode') ?? 'web'
  const region = readCleanString(args, 'region') ?? ''
  const rawLimit = typeof args.limit === 'number' && Number.isFinite(args.limit) ? args.limit : 8
  const limit = Math.max(2, Math.min(12, Math.round(rawLimit)))

  const cacheKey = `${mode}|${region.toLowerCase()}|${limit}|${query.toLowerCase()}`
  const cached = webSearchCache.get(cacheKey)
  if (cached) return { ...cached, cached: true }

  const data = await postWebEndpoint(
    '/api/web/search',
    { query, mode, region, limit },
    'Web search failed',
  )
  if (data.error) return data
  return setBoundedCache(webSearchCache, cacheKey, data)
}

export async function runScrapeWebsiteTool(args: Record<string, unknown>): Promise<ToolResultPayload> {
  const url = readCleanString(args, 'url')
  if (!url) {
    return { error: 'The "url" argument is required and must be a valid website URL.' }
  }

  const focus = readCleanString(args, 'focus') ?? undefined
  const cacheKey = `${url.toLowerCase()}|${(focus ?? '').toLowerCase()}`
  const cached = webScrapeCache.get(cacheKey)
  if (cached) return { ...cached, cached: true }

  const data = await postWebEndpoint(
    '/api/web/scrape',
    { url, focus },
    'Website scrape failed',
  )
  if (data.error) return data
  return setBoundedCache(webScrapeCache, cacheKey, data)
}
