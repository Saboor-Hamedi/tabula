import { searchWeb } from '../server/webIntel.mjs'

export default async function handler(req, res) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Cache-Control', 'no-store')

  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed.' })
    return
  }

  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body ?? {})
  const query = typeof body?.query === 'string' ? body.query.trim() : ''
  if (!query) {
    res.status(400).json({ error: 'A non-empty "query" string is required.' })
    return
  }

  try {
    const result = await searchWeb({
      query,
      mode: body?.mode,
      region: body?.region,
      limit: body?.limit,
    })
    res.status(200).json(result)
  } catch (error) {
    res.status(502).json({ error: error instanceof Error ? error.message : 'Web search failed.' })
  }
}
