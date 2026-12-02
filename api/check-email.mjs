/**
 * Checks whether an email address is registered in Supabase before sending a
 * password reset email.
 *
 * POST /api/check-email  { "email": "user@example.com" }
 * -> 200 { "registered": true | false | null }
 */

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function getSupabaseConfig() {
  const url = (process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '').replace(/\/+$/, '')
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || ''
  const anonKey = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || ''
  if (!url || (!serviceKey && !anonKey)) return null
  return { url, serviceKey, anonKey }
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
      if (raw.length > 16_384) resolve(null)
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

async function checkProfilesTable(url, apiKey, email) {
  const endpoint = `${url}/rest/v1/profiles?email=ilike.${encodeURIComponent(email)}&select=id&limit=1`
  const res = await fetch(endpoint, {
    headers: {
      apikey: apiKey,
      Authorization: `Bearer ${apiKey}`,
    },
  })
  if (!res.ok) return null
  const rows = await res.json().catch(() => null)
  if (!Array.isArray(rows)) return null
  return rows.length > 0
}

async function checkAuthAdminUsers(url, serviceKey, email) {
  const endpoint = `${url}/auth/v1/admin/users?filter=${encodeURIComponent(email)}&page=1&per_page=50`
  const res = await fetch(endpoint, {
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
    },
  })
  if (!res.ok) return null
  const data = await res.json().catch(() => null)
  const users = Array.isArray(data?.users) ? data.users : Array.isArray(data) ? data : null
  if (!users) return null
  return users.some((u) => typeof u?.email === 'string' && u.email.toLowerCase() === email)
}

export default async function handler(req, res) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('X-Content-Type-Options', 'nosniff')

  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed.' })
    return
  }

  const body = await readJsonBody(req)
  const rawEmail = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : ''
  if (!rawEmail || !EMAIL_RE.test(rawEmail)) {
    res.status(400).json({ error: 'Please enter a valid email address.', registered: false })
    return
  }

  const sb = getSupabaseConfig()
  if (!sb) {
    res.status(200).json({ registered: null })
    return
  }

  try {
    // 1. With service role key we have authoritative access to both auth.users and profiles.
    if (sb.serviceKey) {
      const inProfiles = await checkProfilesTable(sb.url, sb.serviceKey, rawEmail)
      if (inProfiles === true) {
        res.status(200).json({ registered: true })
        return
      }
      const inAuth = await checkAuthAdminUsers(sb.url, sb.serviceKey, rawEmail)
      if (typeof inAuth === 'boolean') {
        res.status(200).json({ registered: inAuth })
        return
      }
      if (inProfiles === false) {
        res.status(200).json({ registered: false })
        return
      }
    }

    // 2. Fallback to anon key on profiles if RLS allows email lookup.
    if (sb.anonKey) {
      const inProfiles = await checkProfilesTable(sb.url, sb.anonKey, rawEmail)
      if (inProfiles === true) {
        res.status(200).json({ registered: true })
        return
      }
    }
  } catch {
    // Fall through with unknown status so network blips don't lock out valid users
  }

  res.status(200).json({ registered: null })
}
