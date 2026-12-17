import { lazy, type ComponentType } from 'react'

const RELOAD_GUARD_KEY = 'tabula.chunkReloadAt'
const RELOAD_COOLDOWN_MS = 15_000

export function isStaleChunkError(err: unknown): boolean {
  const message =
    err instanceof Error
      ? err.message
      : typeof err === 'string'
        ? err
        : ''
  return /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|ChunkLoadError/i.test(
    message,
  )
}

/**
 * Reloads the page at most once per cooldown window when a new deployment
 * invalidates previously hashed JS chunk URLs in an open browser tab.
 */
export function reloadOnceForStaleChunk(): boolean {
  try {
    const lastRaw = window.sessionStorage.getItem(RELOAD_GUARD_KEY)
    const last = lastRaw ? Number(lastRaw) : 0
    if (Number.isFinite(last) && Date.now() - last < RELOAD_COOLDOWN_MS) {
      return false
    }
    window.sessionStorage.setItem(RELOAD_GUARD_KEY, String(Date.now()))
  } catch {
    // sessionStorage unavailable; still attempt a clean reload once
  }
  window.location.reload()
  return true
}

/**
 * Drop-in replacement for `React.lazy` that transparently recovers from
 * post-deploy stale chunk errors by reloading to fetch the latest `index.html`.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function lazyWithRetry<T extends ComponentType<any>>(
  factory: () => Promise<{ default: T }>,
) {
  return lazy(async () => {
    try {
      return await factory()
    } catch (err) {
      if (isStaleChunkError(err) && reloadOnceForStaleChunk()) {
        // Hold suspension while the browser reloads to avoid flashing an error
        return await new Promise<{ default: T }>(() => undefined)
      }
      throw err
    }
  })
}
