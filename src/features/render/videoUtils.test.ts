import { describe, expect, it } from 'vitest'
import { parseVideoUrl } from './videoUtils'

describe('parseVideoUrl', () => {
  it('parses standard YouTube watch URLs with HD thumbnail and privacy embed', () => {
    const parsed = parseVideoUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s')
    expect(parsed).not.toBeNull()
    expect(parsed?.platform).toBe('youtube')
    expect(parsed?.videoId).toBe('dQw4w9WgXcQ')
    expect(parsed?.thumbnailUrl).toBe('https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg')
    expect(parsed?.embedUrl).toContain('youtube-nocookie.com/embed/dQw4w9WgXcQ')
    expect(parsed?.isShort).toBe(false)
  })

  it('parses youtu.be short links and YouTube Shorts', () => {
    const shortLink = parseVideoUrl('https://youtu.be/abcDEF123_-')
    expect(shortLink?.videoId).toBe('abcDEF123_-')
    expect(shortLink?.platform).toBe('youtube')

    const ytShort = parseVideoUrl('https://youtube.com/shorts/abcDEF123_-')
    expect(ytShort?.videoId).toBe('abcDEF123_-')
    expect(ytShort?.isShort).toBe(true)
  })

  it('parses TikTok video URLs with creator handle and video ID', () => {
    const parsed = parseVideoUrl('https://www.tiktok.com/@luminadata/video/7345678901234567890')
    expect(parsed).not.toBeNull()
    expect(parsed?.platform).toBe('tiktok')
    expect(parsed?.authorHandle).toBe('@luminadata')
    expect(parsed?.videoId).toBe('7345678901234567890')
    expect(parsed?.embedUrl).toBe('https://www.tiktok.com/embed/v2/7345678901234567890')
  })

  it('returns null for non-video links and invalid protocols', () => {
    expect(parseVideoUrl('https://example.com/article')).toBeNull()
    expect(parseVideoUrl('https://www.youtube.com/@channelname')).toBeNull()
    expect(parseVideoUrl('javascript:alert(1)')).toBeNull()
  })
})
