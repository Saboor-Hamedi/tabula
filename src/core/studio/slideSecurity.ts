import type { SlideItem } from './studioUtils'

export const ALLOWED_SLIDE_IMAGE_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
])

export const MAX_SLIDE_IMAGE_BYTES = 5 * 1024 * 1024 // 5 MB
export const MAX_SLIDE_TITLE_CHARS = 240
export const MAX_SLIDE_BODY_CHARS = 12000
export const MAX_SLIDE_NOTES_CHARS = 4000
export const MAX_DECK_AGENT_OPS = 20

const SAFE_DATA_IMAGE_RE = /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[a-z0-9+/=\s]+$/i
const SAFE_HTTPS_URL_RE = /^https:\/\/[^\s"'<>]+$/i
const SAFE_BLOB_URL_RE = /^blob:[^\s"'<>]+$/i

/**
 * Validates an uploaded image file before reading it into the presentation.
 * Explicitly blocks SVG uploads (which can carry embedded scripts) and oversized files.
 */
export function validateSlideImageFile(file: File): { ok: boolean; error?: string } {
  const mime = (file.type || '').toLowerCase().trim()
  if (!ALLOWED_SLIDE_IMAGE_MIME_TYPES.has(mime)) {
    return {
      ok: false,
      error: 'Please upload a PNG, JPG, WebP, or GIF image.',
    }
  }
  if (file.size <= 0) {
    return { ok: false, error: 'Selected image file is empty.' }
  }
  if (file.size > MAX_SLIDE_IMAGE_BYTES) {
    return {
      ok: false,
      error: 'Image must be 5 MB or smaller.',
    }
  }
  return { ok: true }
}

/**
 * Runtime guard for any slide image source loaded from storage, uploads, or chat messages.
 * Blocks `data:image/svg+xml`, `data:text/html`, `javascript:`, `file:`, and `attachment:`.
 */
export function isSafeSlideImageSrc(src: unknown): src is string {
  if (typeof src !== 'string') return false
  const trimmed = src.trim()
  if (!trimmed || trimmed.length > 7_500_000) return false
  return (
    SAFE_DATA_IMAGE_RE.test(trimmed) ||
    SAFE_HTTPS_URL_RE.test(trimmed) ||
    SAFE_BLOB_URL_RE.test(trimmed)
  )
}

/**
 * Strips potentially dangerous HTML tags, event handlers, and executable URI schemes
 * from slide text fields without altering legitimate Markdown or math syntax.
 */
export function sanitizeSlideText(input: string, maxLength = MAX_SLIDE_BODY_CHARS): string {
  if (typeof input !== 'string') return ''
  return input
    .replace(/<\s*(?:script|iframe|object|embed|svg|math|link|meta|base|form|style)\b[\s\S]*?>[\s\S]*?<\s*\/\s*(?:script|iframe|object|embed|svg|math|form|style)\s*>/gi, '')
    .replace(/<\s*\/?\s*(?:script|iframe|object|embed|svg|math|link|meta|base|form|style)\b[^>]*>/gi, '')
    .replace(/\bon[a-z]{2,24}\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(?:javascript|vbscript)\s*:/gi, '')
    .replace(/data\s*:\s*(?:text\/html|image\/svg\+xml)/gi, '')
    .slice(0, maxLength)
}

/**
 * Sanitizes an entire SlideItem (used when hydrating from storage or applying agent ops).
 */
export function sanitizeSlideItem(slide: SlideItem): SlideItem {
  return {
    ...slide,
    title: sanitizeSlideText(slide.title ?? '', MAX_SLIDE_TITLE_CHARS),
    bodyMarkdown: sanitizeSlideText(slide.bodyMarkdown ?? '', MAX_SLIDE_BODY_CHARS),
    speakerNotes: sanitizeSlideText(slide.speakerNotes ?? '', MAX_SLIDE_NOTES_CHARS),
    imageSrc: isSafeSlideImageSrc(slide.imageSrc) ? slide.imageSrc : undefined,
  }
}
