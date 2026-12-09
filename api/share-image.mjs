/**
 * Serves embedded base64 chart / 3D figure images from `public.shared_reports`
 * as real HTTP `image/*` responses so WhatsApp, LinkedIn, X, and Slack render
 * the report's actual figure in link preview cards (`og:image`).
 *
 * GET /api/share-image?id=<id>&i=0
 */

const ID_RE = /^[a-z0-9_-]{4,32}$/i
const DATA_URL_RE = /^data:(image\/(?:png|jpeg|jpg|webp|gif));base64,([A-Za-z0-9+/=\s]+)$/i

function buildSupabaseHeaders(key) {
  const headers = {
    apikey: key,
    Accept: 'application/json',
  }
  if (!key.startsWith('sb_')) {
    headers.Authorization = `Bearer ${key}`
  }
  return headers
}

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.status(405).end()
    return
  }

  const rawId = Array.isArray(req.query?.id) ? req.query.id[0] : req.query?.id
  const id = typeof rawId === 'string' ? rawId.trim() : ''
  const rawIdx = Array.isArray(req.query?.i) ? req.query.i[0] : req.query?.i
  const index = Math.max(0, Math.min(5, Number.parseInt(String(rawIdx ?? '0'), 10) || 0))

  if (!ID_RE.test(id)) {
    res.status(400).end()
    return
  }

  const supabaseUrl = (process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '').replace(/\/+$/, '')
  const supabaseKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    ''

  if (!supabaseUrl || !supabaseKey) {
    res.status(404).end()
    return
  }

  try {
    const endpoint =
      `${supabaseUrl}/rest/v1/shared_reports` +
      `?select=images,password_hash` +
      `&id=eq.${encodeURIComponent(id)}` +
      `&limit=1`

    const response = await fetch(endpoint, { headers: buildSupabaseHeaders(supabaseKey) })
    if (!response.ok) {
      res.status(404).end()
      return
    }

    const rows = await response.json()
    const report = Array.isArray(rows) ? rows[0] : null
    if (!report || report.password_hash || !Array.isArray(report.images)) {
      res.status(404).end()
      return
    }

    const rawImage = report.images[index]
    if (typeof rawImage !== 'string') {
      res.status(404).end()
      return
    }

    const match = DATA_URL_RE.exec(rawImage.trim())
    if (!match) {
      res.status(404).end()
      return
    }

    const mime = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase()
    const buffer = Buffer.from(match[2].replace(/\s+/g, ''), 'base64')

    res.setHeader('Content-Type', mime)
    res.setHeader('Content-Length', String(buffer.length))
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Cache-Control', 'public, max-age=86400, s-maxage=86400, stale-while-revalidate=604800')
    res.status(200).send(buffer)
  } catch {
    res.status(500).end()
  }
}
