/**
 * Clean short-link persistence for `/share/:id` reports.
 *
 * POST /api/share        -> stores a shared report snapshot under its short 10-char ID
 * GET  /api/share?id=... -> retrieves the shared report snapshot by ID
 *
 * Persists to Supabase (`public.shared_reports`) when configured, with an
 * in-memory fallback cache for local development / warm serverless instances.
 */

const ID_RE = /^[a-z0-9_-]{4,32}$/i
const MAX_CONTENT_CHARS = 120_000
const MAX_IMAGES = 6
const MEMORY_MAX_ITEMS = 200

/** In-memory LRU fallback for dev or before the Supabase table is created. */
const memoryStore = new Map()

function rememberLocally(payload) {
  if (memoryStore.size >= MEMORY_MAX_ITEMS) {
    const oldestKey = memoryStore.keys().next().value
    if (oldestKey) memoryStore.delete(oldestKey)
  }
  memoryStore.set(payload.id, payload)
}

function buildSupabaseHeaders(key, extra = {}) {
  const headers = {
    apikey: key,
    ...extra,
  }
  // Supabase's new `sb_secret_...` / `sb_publishable_...` keys are opaque API keys,
  // not JWTs — sending them in `Authorization: Bearer` makes PostgREST reject them.
  if (!key.startsWith('sb_')) {
    headers.Authorization = `Bearer ${key}`
  }
  return headers
}
function getSupabaseConfig() {
  const url = (process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '').replace(/\/+$/, '')
  const key =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    ''
  return url && key ? { url, key } : null
}

async function readJsonBody(req) {
  if (req.body && typeof req.body === 'object') return req.body
  if (typeof req.body === 'string') {
    try {
      return JSON.parse(req.body)
    } catch {
      return null
    }
  }
  return await new Promise((resolve) => {
    let raw = ''
    req.on('data', (chunk) => {
      raw += chunk
      if (raw.length > 4_000_000) resolve(null)
    })
    req.on('end', () => {
      try {
        resolve(JSON.parse(raw))
      } catch {
        resolve(null)
      }
    })
    req.on('error', () => resolve(null))
  })
}

export default async function handler(req, res) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('X-Content-Type-Options', 'nosniff')

  const sb = getSupabaseConfig()

  if (req.method === 'POST') {
    const body = await readJsonBody(req)
    const id = typeof body?.id === 'string' ? body.id.trim() : ''
    const title = typeof body?.title === 'string' ? body.title.trim().slice(0, 140) : ''
    const content = typeof body?.content === 'string' ? body.content.slice(0, MAX_CONTENT_CHARS) : ''

    if (!ID_RE.test(id) || !title || !content) {
      res.status(400).json({ error: 'Invalid shared report payload.' })
      return
    }

    const payload = {
      id,
      title,
      datasetName: typeof body.datasetName === 'string' ? body.datasetName.slice(0, 140) : null,
      content,
      images: Array.isArray(body.images)
        ? body.images.filter((i) => typeof i === 'string' && i.length < 1_200_000).slice(0, MAX_IMAGES)
        : [],
      createdAt: typeof body.createdAt === 'number' ? body.createdAt : Date.now(),
      passwordHash: typeof body.passwordHash === 'string' ? body.passwordHash.slice(0, 128) : null,
    }

    rememberLocally(payload)

    let persisted = false
    if (sb) {
      try {
        const response = await fetch(`${sb.url}/rest/v1/shared_reports`, {
          method: 'POST',
          headers: buildSupabaseHeaders(sb.key, {
            'Content-Type': 'application/json',
            Prefer: 'resolution=merge-duplicates,return=minimal',
          }),
          body: JSON.stringify({
            id: payload.id,
            title: payload.title,
            dataset_name: payload.datasetName,
            content: payload.content,
            images: payload.images,
            password_hash: payload.passwordHash,
            created_at: new Date(payload.createdAt).toISOString(),
          }),
        })
        persisted = response.ok
      } catch {
        persisted = false
      }
    }

    res.status(200).json({ ok: true, id: payload.id, persisted })
    return
  }

  if (req.method === 'GET') {
    const rawId = Array.isArray(req.query?.id) ? req.query.id[0] : req.query?.id
    const id = typeof rawId === 'string' ? rawId.trim() : ''
    if (!ID_RE.test(id)) {
      res.status(400).json({ error: 'Invalid report id.' })
      return
    }

    res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=3600')

    if (sb) {
      try {
        const endpoint =
          `${sb.url}/rest/v1/shared_reports` +
          `?select=id,title,dataset_name,content,images,password_hash,created_at` +
          `&id=eq.${encodeURIComponent(id)}` +
          `&limit=1`
        const response = await fetch(endpoint, {
          headers: buildSupabaseHeaders(sb.key, {
            Accept: 'application/json',
          }),
        })
        if (response.ok) {
          const rows = await response.json()
          const row = Array.isArray(rows) ? rows[0] : null
          if (row && typeof row.content === 'string') {
            res.status(200).json({
              id: row.id,
              title: row.title,
              datasetName: row.dataset_name ?? null,
              content: row.content,
              images: Array.isArray(row.images) ? row.images : [],
              passwordHash: row.password_hash ?? null,
              createdAt: row.created_at ? Date.parse(row.created_at) : Date.now(),
            })
            return
          }
        }
      } catch {
        // Fall through to in-memory cache
      }
    }

    const cached = memoryStore.get(id)
    if (cached) {
      res.status(200).json(cached)
      return
    }

    res.status(404).json({ error: 'Report not found.' })
    return
  }

  res.status(405).json({ error: 'Method not allowed.' })
}
