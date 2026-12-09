const SITE_ORIGIN = 'https://www.luminatabula.com'
const DEFAULT_IMAGE = `${SITE_ORIGIN}/og-preview.png`
const DEFAULT_TITLE = 'Lumina Tabula — Interactive Data Analysis Report'
const DEFAULT_DESC =
  'Private, on-device spreadsheet analysis. Drop in any Excel or CSV file and get instant charts, tables, and executive reports — your files never leave your device.'

const ID_RE = /^[a-z0-9_-]{4,32}$/i

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function sanitizeImageUrl(raw) {
  if (typeof raw !== 'string') return DEFAULT_IMAGE
  const trimmed = raw.trim()
  if (!trimmed) return DEFAULT_IMAGE
  if (trimmed.startsWith('/')) {
    return `${SITE_ORIGIN}${trimmed}`
  }
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol === 'https:') {
      return parsed.toString()
    }
  } catch {
    // ignore data: URIs or malformed URLs for social crawlers
  }
  return DEFAULT_IMAGE
}

function buildExcerpt(content, datasetName) {
  const cleaned = String(content ?? '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)]\([^)]*\)/g, '$1')
    .replace(/^\|.*\|$/gm, ' ')
    .replace(/[#*_>`~|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

  if (!cleaned) {
    return datasetName
      ? `Interactive analysis report for ${datasetName} — created with Lumina Tabula.`
      : DEFAULT_DESC
  }

  const maxLen = 165
  if (cleaned.length <= maxLen) return cleaned
  return `${cleaned.slice(0, maxLen - 1).trimEnd()}…`
}

function renderHtml({ title, description, image, url, type = 'article' }) {
  const t = escapeHtml(title)
  const d = escapeHtml(description)
  const img = escapeHtml(image)
  const u = escapeHtml(url)
  const ogType = escapeHtml(type)

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <title>${t}</title>
    <meta name="description" content="${d}" />
    <link rel="canonical" href="${u}" />
    <meta property="og:type" content="${ogType}" />
    <meta property="og:site_name" content="Lumina Tabula" />
    <meta property="og:title" content="${t}" />
    <meta property="og:description" content="${d}" />
    <meta property="og:image" content="${img}" />
    <meta property="og:image:alt" content="${t}" />
    <meta property="og:url" content="${u}" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${t}" />
    <meta name="twitter:description" content="${d}" />
    <meta name="twitter:image" content="${img}" />
  </head>
  <body>
    <main>
      <h1>${t}</h1>
      <p>${d}</p>
      <p><a href="${u}">Open interactive report on Lumina Tabula</a></p>
    </main>
  </body>
</html>`
}

export default async function handler(req, res) {
  res.setHeader('Content-Type', 'text/html; charset=utf-8')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('X-Frame-Options', 'DENY')
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin')
  res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=3600')

  const rawId = Array.isArray(req.query?.id) ? req.query.id[0] : req.query?.id
  const id = typeof rawId === 'string' ? rawId.trim() : ''

  if (!ID_RE.test(id)) {
    res.status(200).send(
      renderHtml({
        title: DEFAULT_TITLE,
        description: DEFAULT_DESC,
        image: DEFAULT_IMAGE,
        url: SITE_ORIGIN,
        type: 'website',
      }),
    )
    return
  }

  const canonicalUrl = `${SITE_ORIGIN}/share/${encodeURIComponent(id)}`
  const supabaseUrl = (process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '').replace(/\/+$/, '')
  const supabaseKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    ''

  if (!supabaseUrl || !supabaseKey) {
    res.status(200).send(
      renderHtml({
        title: DEFAULT_TITLE,
        description: DEFAULT_DESC,
        image: DEFAULT_IMAGE,
        url: canonicalUrl,
      }),
    )
    return
  }

  try {
    const endpoint =
      `${supabaseUrl}/rest/v1/shared_reports` +
      `?select=id,title,dataset_name,content,images,password_hash` +
      `&id=eq.${encodeURIComponent(id)}` +
      `&limit=1`

    const headers = {
      apikey: supabaseKey,
      Accept: 'application/json',
    }
    if (!supabaseKey.startsWith('sb_')) {
      headers.Authorization = `Bearer ${supabaseKey}`
    }

    const response = await fetch(endpoint, { headers })

    if (!response.ok) {
      throw new Error(`Supabase REST returned ${response.status}`)
    }

    const rows = await response.json()
    const report = Array.isArray(rows) ? rows[0] : null

    if (!report) {
      res.status(200).send(
        renderHtml({
          title: DEFAULT_TITLE,
          description: DEFAULT_DESC,
          image: DEFAULT_IMAGE,
          url: canonicalUrl,
          type: 'website',
        }),
      )
      return
    }

    const title = report.title ? `${report.title} — Lumina Tabula` : DEFAULT_TITLE
    const isProtected = Boolean(report.password_hash)
    const description = isProtected
      ? 'Protected analysis report on Lumina Tabula. Open the link and enter the passcode to view.'
      : buildExcerpt(report.content, report.dataset_name)

    let image = DEFAULT_IMAGE
    if (!isProtected && Array.isArray(report.images) && report.images.length > 0) {
      const httpIdx = report.images.findIndex(
        (src) => typeof src === 'string' && /^https:\/\//i.test(src.trim()),
      )
      if (httpIdx >= 0) {
        image = sanitizeImageUrl(report.images[httpIdx])
      } else {
        const dataIdx = report.images.findIndex(
          (src) => typeof src === 'string' && /^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(src.trim()),
        )
        if (dataIdx >= 0) {
          image = `${SITE_ORIGIN}/api/share-image?id=${encodeURIComponent(id)}&i=${dataIdx}`
        }
      }
    }

    res.status(200).send(
      renderHtml({
        title,
        description,
        image,
        url: canonicalUrl,
      }),
    )
  } catch {
    res.status(200).send(
      renderHtml({
        title: DEFAULT_TITLE,
        description: DEFAULT_DESC,
        image: DEFAULT_IMAGE,
        url: canonicalUrl,
      }),
    )
  }
}
