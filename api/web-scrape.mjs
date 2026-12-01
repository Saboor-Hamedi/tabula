import { scrapeWebsite } from '../server/webIntel.mjs'

export default async function handler(req, res) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Cache-Control', 'no-store')

  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed.' })
    return
  }

  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body ?? {})
  const url = typeof body?.url === 'string' ? body.url.trim() : ''
  if (!url) {
    res.status(400).json({ error: 'A non-empty "url" string is required.' })
    return
  }

  try {
    const result = await scrapeWebsite({
      url,
      focus: typeof body?.focus === 'string' ? body.focus : undefined,
      maxChars: body?.maxChars,
    })
    res.status(200).json(result)
  } catch (error) {
    res.status(400).json({ error: error instanceof Error ? error.message : 'Website scraping failed.' })
  }
}
