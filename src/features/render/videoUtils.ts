/**
 * Video URL parser for rich YouTube & TikTok thumbnail cards in agent responses.
 */

export type VideoPlatform = 'youtube' | 'tiktok'

export interface ParsedVideoLink {
  platform: VideoPlatform
  videoId: string
  url: string
  thumbnailUrl: string | null
  embedUrl: string
  authorHandle: string | null
  isShort: boolean
}

const YOUTUBE_ID_RE = /^[a-zA-Z0-9_-]{11}$/

export function parseVideoUrl(rawHref?: string | null): ParsedVideoLink | null {
  if (!rawHref || typeof rawHref !== 'string') return null
  let parsed: URL
  try {
    parsed = new URL(rawHref.trim())
  } catch {
    return null
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null
  const host = parsed.hostname.toLowerCase().replace(/^www\./, '')

  // YouTube: youtube.com/watch?v=..., youtu.be/..., youtube.com/shorts/..., youtube.com/embed/...
  if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'youtu.be') {
    let videoId: string | null = null
    let isShort = false

    if (host === 'youtu.be') {
      const seg = parsed.pathname.split('/').filter(Boolean)[0] ?? ''
      if (YOUTUBE_ID_RE.test(seg)) videoId = seg
    } else if (parsed.pathname === '/watch') {
      const v = parsed.searchParams.get('v') ?? ''
      if (YOUTUBE_ID_RE.test(v)) videoId = v
    } else if (parsed.pathname.startsWith('/shorts/')) {
      const seg = parsed.pathname.split('/').filter(Boolean)[1] ?? ''
      if (YOUTUBE_ID_RE.test(seg)) {
        videoId = seg
        isShort = true
      }
    } else if (parsed.pathname.startsWith('/embed/')) {
      const seg = parsed.pathname.split('/').filter(Boolean)[1] ?? ''
      if (YOUTUBE_ID_RE.test(seg)) videoId = seg
    }

    if (!videoId) return null

    return {
      platform: 'youtube',
      videoId,
      url: parsed.toString(),
      thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
      embedUrl: `https://www.youtube-nocookie.com/embed/${videoId}?autoplay=1&rel=0`,
      authorHandle: null,
      isShort,
    }
  }

  // TikTok: tiktok.com/@handle/video/1234567890...
  if (host === 'tiktok.com' || host === 'm.tiktok.com') {
    const match = parsed.pathname.match(/^\/(@[^/]+)\/video\/(\d+)/i)
    if (!match) return null
    const authorHandle = match[1]
    const videoId = match[2]
    return {
      platform: 'tiktok',
      videoId,
      url: parsed.toString(),
      thumbnailUrl: null, // Enriched asynchronously via TikTok public oEmbed
      embedUrl: `https://www.tiktok.com/embed/v2/${videoId}`,
      authorHandle,
      isShort: true,
    }
  }

  return null
}
