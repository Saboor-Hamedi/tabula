/**
 * 1-Click Shareable Report Links (`/share/:id`).
 *
 * Produces clean, read-only shareable executive reports with optional passcode
 * protection. Stores a local snapshot by ID AND embeds a compact URL-safe
 * payload in `#r=...` so shared links open reliably across any device without
 * requiring extra backend setup.
 */

export interface SharedReportPayload {
  id: string
  title: string
  datasetName: string | null
  content: string
  images?: string[]
  createdAt: number
  /** SHA-256 hex digest when the author sets an optional passcode. */
  passwordHash?: string | null
}

const STORAGE_PREFIX = 'tabula:shared-report:'
const MAX_URL_IMAGES = 2
const MAX_URL_CONTENT_CHARS = 18_000

function generateShareId(): string {
  const bytes = new Uint8Array(6)
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes)
  } else {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256)
  }
  return Array.from(bytes, (b) => b.toString(36).padStart(2, '0'))
    .join('')
    .slice(0, 10)
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i])
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

function base64UrlToBytes(input: string): Uint8Array {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((input.length + 3) % 4)
  const binary = atob(padded)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i)
  }
  return bytes
}

export async function hashReportPasscode(passcode: string): Promise<string> {
  const normalized = passcode.trim()
  if (!normalized) return ''
  const data = new TextEncoder().encode(`tabula-share-v1:${normalized}`)
  if (typeof crypto !== 'undefined' && crypto.subtle?.digest) {
    const digest = await crypto.subtle.digest('SHA-256', data)
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
  }
  // Deterministic fallback for non-secure test environments
  let hash = 2166136261
  for (let i = 0; i < data.length; i++) {
    hash ^= data[i]
    hash = Math.imul(hash, 16777619)
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}

export function encodeSharedReportPayload(payload: SharedReportPayload): string {
  const compact: SharedReportPayload = {
    id: payload.id,
    title: payload.title.slice(0, 140),
    datasetName: payload.datasetName,
    content: payload.content.slice(0, MAX_URL_CONTENT_CHARS),
    // Keep URLs compact: omit very large base64 images from hash if huge (still kept in localStorage)
    images: (payload.images ?? []).filter((img) => img.length < 45_000).slice(0, MAX_URL_IMAGES),
    createdAt: payload.createdAt,
    passwordHash: payload.passwordHash ?? null,
  }
  const jsonBytes = new TextEncoder().encode(JSON.stringify(compact))
  return bytesToBase64Url(jsonBytes)
}

export function decodeSharedReportPayload(encoded: string): SharedReportPayload | null {
  try {
    const clean = encoded.trim()
    if (!clean) return null
    const bytes = base64UrlToBytes(clean)
    const parsed = JSON.parse(new TextDecoder().decode(bytes)) as Partial<SharedReportPayload>
    if (!parsed || typeof parsed.content !== 'string' || typeof parsed.title !== 'string') {
      return null
    }
    return {
      id: typeof parsed.id === 'string' ? parsed.id : 'shared',
      title: parsed.title,
      datasetName: typeof parsed.datasetName === 'string' ? parsed.datasetName : null,
      content: parsed.content,
      images: Array.isArray(parsed.images) ? parsed.images.filter((i): i is string => typeof i === 'string') : [],
      createdAt: typeof parsed.createdAt === 'number' ? parsed.createdAt : Date.now(),
      passwordHash: typeof parsed.passwordHash === 'string' ? parsed.passwordHash : null,
    }
  } catch {
    return null
  }
}

export function saveSharedReportLocally(payload: SharedReportPayload): void {
  try {
    localStorage.setItem(`${STORAGE_PREFIX}${payload.id}`, JSON.stringify(payload))
  } catch {
    // Storage quota optional
  }
}

export function loadSharedReport(id: string, hash: string): SharedReportPayload | null {
  // 1. Prefer full local copy if present (instant load + full-res images)
  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX}${id}`)
    if (raw) {
      const parsed = JSON.parse(raw) as SharedReportPayload
      if (parsed && typeof parsed.content === 'string') return parsed
    }
  } catch {
    // Ignore storage read errors
  }

  // 2. Backward compatibility for legacy links that embedded `#r=...`
  const hashMatch = /(?:^#|[&?])r=([^&]+)/.exec(hash || '')
  if (hashMatch?.[1]) {
    return decodeSharedReportPayload(decodeURIComponent(hashMatch[1]))
  }

  return null
}

/** Loads a shared report from local cache, cloud `/api/share`, or legacy hash. */
export async function loadSharedReportAsync(
  id: string,
  hash: string,
): Promise<SharedReportPayload | null> {
  const local = loadSharedReport(id, hash)
  if (local) return local

  if (!id || typeof fetch !== 'function') return null
  try {
    const response = await fetch(`/api/share?id=${encodeURIComponent(id)}`, {
      headers: { Accept: 'application/json' },
    })
    if (!response.ok) return null
    const parsed = (await response.json()) as Partial<SharedReportPayload>
    if (!parsed || typeof parsed.content !== 'string' || typeof parsed.title !== 'string') {
      return null
    }
    return {
      id: typeof parsed.id === 'string' ? parsed.id : id,
      title: parsed.title,
      datasetName: typeof parsed.datasetName === 'string' ? parsed.datasetName : null,
      content: parsed.content,
      images: Array.isArray(parsed.images)
        ? parsed.images.filter((i): i is string => typeof i === 'string')
        : [],
      createdAt: typeof parsed.createdAt === 'number' ? parsed.createdAt : Date.now(),
      passwordHash: typeof parsed.passwordHash === 'string' ? parsed.passwordHash : null,
    }
  } catch {
    return null
  }
}

export function deriveReportTitle(content: string, datasetName?: string | null): string {
  const headingMatch = /^#{1,3}\s+(.+)$/m.exec(content)
  if (headingMatch?.[1]) {
    const clean = headingMatch[1].replace(/[*_`]+/g, '').trim()
    if (clean.length >= 4) return clean.slice(0, 90)
  }
  if (datasetName) {
    return `${datasetName.replace(/\.(csv|xlsx|xls)$/i, '')} — Analysis Report`
  }
  return 'Executive Analysis Report'
}

export async function createShareableReport(input: {
  title: string
  datasetName?: string | null
  content: string
  images?: string[]
  passcode?: string
}): Promise<{ id: string; url: string; hasPassword: boolean }> {
  const id = generateShareId()
  const passwordHash = input.passcode?.trim()
    ? await hashReportPasscode(input.passcode)
    : null

  const payload: SharedReportPayload = {
    id,
    title: input.title.trim() || deriveReportTitle(input.content, input.datasetName),
    datasetName: input.datasetName ?? null,
    content: input.content,
    images: input.images,
    createdAt: Date.now(),
    passwordHash,
  }

  saveSharedReportLocally(payload)

  // Persist to backend so the clean short URL opens across devices
  let persisted = false
  if (typeof fetch === 'function') {
    try {
      const response = await fetch('/api/share', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      if (response.ok) {
        const body = (await response.json().catch(() => null)) as { persisted?: boolean } | null
        persisted = Boolean(body?.persisted)
      }
    } catch {
      // Offline / local fallback still works via localStorage
    }
  }

  const publicOrigin = (
    (import.meta.env?.VITE_PUBLIC_APP_URL as string | undefined)?.trim() ||
    'https://www.luminatabula.com'
  ).replace(/\/+$/, '')

  const isLocalhost =
    typeof window !== 'undefined' &&
    (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')

  const origin =
    typeof window === 'undefined'
      ? publicOrigin
      : isLocalhost && persisted
        ? publicOrigin
        : window.location.origin
  const url = `${origin}/share/${id}`

  return { id, url, hasPassword: Boolean(passwordHash) }
}

export function getPublicAppOrigin(): string {
  return (
    (import.meta.env?.VITE_PUBLIC_APP_URL as string | undefined)?.trim() ||
    'https://www.luminatabula.com'
  ).replace(/\/+$/, '')
}

export function getPublicShareUrl(id: string): string {
  return `${getPublicAppOrigin()}/share/${encodeURIComponent(id)}`
}

/**
 * Formats an assistant report into a concise, Slack/Email-ready executive brief
 * (strips raw code fences, Mermaid blocks, and wide markdown tables).
 */
export function formatExecutiveBrief(input: {
  title: string
  datasetName?: string | null
  content: string
  url?: string
}): string {
  const withoutBlocks = input.content
    .replace(/```[\s\S]*?```/g, '')
    .replace(/!\[[^\]]*]\([^)]*\)/g, '')

  const rawLines = withoutBlocks
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => {
      if (!line) return false
      // Skip raw markdown table rows and horizontal rules
      if (/^\|.*\|$/.test(line)) return false
      if (/^[-*_]{3,}$/.test(line)) return false
      return true
    })

  const bullets: string[] = []
  const paragraphs: string[] = []

  for (const line of rawLines) {
    if (/^#{1,6}\s+/.test(line)) continue
    const clean = line
      .replace(/\[([^\]]+)]\([^)]*\)/g, '$1')
      .replace(/\*\*(.+?)\*\*/g, '$1')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/^>\s*/, '')
      .trim()
    if (!clean || clean.length < 12) continue

    if (/^[-*•]\s+/.test(clean) || /^\d+\.\s+/.test(clean)) {
      const item = clean.replace(/^([-*•]|\d+\.)\s+/, '').trim()
      if (item && bullets.length < 5) bullets.push(`• ${item}`)
    } else if (paragraphs.length < 2) {
      paragraphs.push(clean)
    }
  }

  const lines: string[] = [input.title.trim() || 'Executive Analysis Report']
  if (input.datasetName) {
    lines.push(`Source: ${input.datasetName}`)
  }
  lines.push('')

  if (paragraphs.length > 0) {
    lines.push(paragraphs[0].slice(0, 320))
    lines.push('')
  }

  if (bullets.length > 0) {
    lines.push('Key Takeaways:')
    lines.push(...bullets)
    lines.push('')
  } else if (paragraphs.length > 1) {
    lines.push(paragraphs[1].slice(0, 320))
    lines.push('')
  }

  if (input.url) {
    lines.push(`Full interactive report: ${input.url}`)
  }

  return lines.join('\n').trim()
}
