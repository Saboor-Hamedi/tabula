import { memo, useEffect, useState, type ReactNode } from 'react'
import { ExternalIcon } from '../common/Icons'
import type { ParsedVideoLink } from './videoUtils'

interface TikTokOEmbed {
  title?: string
  author_name?: string
  thumbnail_url?: string
}

const tiktokMetaCache = new Map<string, TikTokOEmbed | null>()

async function fetchTikTokMeta(url: string): Promise<TikTokOEmbed | null> {
  if (tiktokMetaCache.has(url)) return tiktokMetaCache.get(url) ?? null
  try {
    const res = await fetch(`https://www.tiktok.com/oembed?url=${encodeURIComponent(url)}`)
    if (!res.ok) {
      tiktokMetaCache.set(url, null)
      return null
    }
    const data = (await res.json()) as TikTokOEmbed
    tiktokMetaCache.set(url, data)
    return data
  } catch {
    tiktokMetaCache.set(url, null)
    return null
  }
}

function extractPlainLabel(children: ReactNode): string {
  if (typeof children === 'string' || typeof children === 'number') {
    return String(children).trim()
  }
  if (Array.isArray(children)) {
    return children.map(extractPlainLabel).join(' ').trim()
  }
  return ''
}

export interface VideoCardProps {
  video: ParsedVideoLink
  children?: ReactNode
}

export const VideoCard = memo(function VideoCard({ video, children }: VideoCardProps) {
  const [playing, setPlaying] = useState(false)
  const [thumbFailed, setThumbFailed] = useState(false)
  const [tiktokMeta, setTiktokMeta] = useState<TikTokOEmbed | null>(() =>
    video.platform === 'tiktok' ? (tiktokMetaCache.get(video.url) ?? null) : null,
  )

  useEffect(() => {
    if (video.platform !== 'tiktok') return
    if (tiktokMetaCache.has(video.url)) return
    let active = true
    void fetchTikTokMeta(video.url).then((meta) => {
      if (active && meta) setTiktokMeta(meta)
    })
    return () => {
      active = false
    }
  }, [video.platform, video.url])

  const rawLabel = extractPlainLabel(children)
  const isRawUrlLabel = /^https?:\/\//i.test(rawLabel)
  const displayTitle =
    (!isRawUrlLabel && rawLabel) ||
    tiktokMeta?.title ||
    (video.platform === 'youtube' ? 'YouTube Video' : `TikTok Video ${video.authorHandle ?? ''}`.trim())

  const thumbnailUrl =
    video.platform === 'youtube'
      ? video.thumbnailUrl
      : tiktokMeta?.thumbnail_url ?? null

  const authorText =
    video.platform === 'tiktok'
      ? tiktokMeta?.author_name || video.authorHandle || 'TikTok'
      : video.isShort
        ? 'YouTube Shorts'
        : 'YouTube'

  const platformLabel = video.platform === 'youtube' ? 'YouTube' : 'TikTok'

  return (
    <span className={`video-embed-card is-${video.platform}`}>
      {playing ? (
        <span className="video-embed-player-wrap">
          <iframe
            src={video.embedUrl}
            title={displayTitle}
            className="video-embed-iframe"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
            allowFullScreen
            loading="lazy"
          />
        </span>
      ) : (
        <span className="video-embed-row">
          <button
            type="button"
            className="video-embed-thumb-btn"
            onClick={() => setPlaying(true)}
            title={`Play ${displayTitle}`}
            aria-label={`Play ${displayTitle}`}
          >
            {thumbnailUrl && !thumbFailed ? (
              <img
                src={thumbnailUrl}
                alt={displayTitle}
                className="video-embed-thumb-img"
                loading="lazy"
                onError={() => setThumbFailed(true)}
              />
            ) : (
              <span className={`video-embed-thumb-fallback is-${video.platform}`}>
                <span className="video-embed-fallback-brand">{platformLabel}</span>
              </span>
            )}
            <span className="video-embed-play-badge" aria-hidden="true">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
                <polygon points="6 4 20 12 6 20 6 4" />
              </svg>
            </span>
          </button>

          <span className="video-embed-meta">
            <span className="video-embed-badges">
              <span className={`video-platform-pill is-${video.platform}`}>
                <span className="video-platform-dot" aria-hidden="true" />
                {platformLabel}
              </span>
              {authorText !== platformLabel ? (
                <span className="video-embed-author">{authorText}</span>
              ) : null}
            </span>

            <span className="video-embed-title">{displayTitle}</span>

            <span className="video-embed-actions">
              <button
                type="button"
                className="video-embed-action-btn is-primary"
                onClick={() => setPlaying(true)}
              >
                Play here
              </button>
              <a
                href={video.url}
                target="_blank"
                rel="noreferrer noopener"
                className="video-embed-action-btn"
              >
                <span>Open on {platformLabel}</span>
                <ExternalIcon size={11} />
              </a>
            </span>
          </span>
        </span>
      )}
    </span>
  )
})
