import type { ChatMessage, DatasetDigest, Session } from '../types'
import { getWorkspaceScope, workspaceCacheKey } from './scope'

/**
 * Tiny synchronous mirror of the account-scoped workspace.
 *
 * IndexedDB holds the durable copy, but it is async. Reading this cache on the
 * very first render means a refresh paints the previous dataset and transcript
 * immediately instead of flashing the empty upload screen while DuckDB warms up.
 */

const CACHE_VERSION = 1
const MAX_CACHED_SESSIONS = 40
const MAX_CACHED_MESSAGES_PER_SESSION = 20

export interface WorkspaceCache {
  version: number
  sessions: Session[]
  activeSessionId: string | null
  messagesBySession: Record<string, ChatMessage[]>
  digestBySession: Record<string, DatasetDigest>
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

/** Reads the last synchronous workspace mirror for the current account. Invalid data is ignored. */
export function readWorkspaceCache(explicitScope?: string | null): WorkspaceCache | null {
  const scope = explicitScope === undefined ? getWorkspaceScope() : explicitScope
  if (!scope) return null

  try {
    const raw = window.localStorage.getItem(workspaceCacheKey(scope))
    if (!raw) return null

    const parsed: unknown = JSON.parse(raw)
    if (!isRecord(parsed) || parsed.version !== CACHE_VERSION) return null
    if (!Array.isArray(parsed.sessions)) return null

    return {
      version: CACHE_VERSION,
      sessions: parsed.sessions as Session[],
      activeSessionId:
        typeof parsed.activeSessionId === 'string' ? parsed.activeSessionId : null,
      messagesBySession: isRecord(parsed.messagesBySession)
        ? (parsed.messagesBySession as Record<string, ChatMessage[]>)
        : {},
      digestBySession: isRecord(parsed.digestBySession)
        ? (parsed.digestBySession as Record<string, DatasetDigest>)
        : {},
    }
  } catch {
    return null
  }
}

/** Writes a bounded lightweight mirror so localStorage stays fast even with thousands of sessions in IndexedDB. */
export function saveWorkspaceCache(
  cache: Omit<WorkspaceCache, 'version'>,
  explicitScope?: string | null,
): void {
  const scope = explicitScope === undefined ? getWorkspaceScope() : explicitScope
  if (!scope) return

  try {
    const active = cache.activeSessionId
      ? cache.sessions.find((s) => s.id === cache.activeSessionId)
      : undefined
    const recent = cache.sessions.slice(0, MAX_CACHED_SESSIONS)
    const boundedSessions =
      active && !recent.some((s) => s.id === active.id)
        ? [active, ...recent.slice(0, MAX_CACHED_SESSIONS - 1)]
        : recent

    const allowedIds = new Set(boundedSessions.map((s) => s.id))
    const boundedMessages: Record<string, ChatMessage[]> = {}
    for (const id of allowedIds) {
      const list = cache.messagesBySession[id]
      if (Array.isArray(list) && list.length > 0) {
        // Keep full messages for the active session and compact slice for others
        const limit = id === cache.activeSessionId ? MAX_CACHED_MESSAGES_PER_SESSION : 4
        boundedMessages[id] = list.slice(-limit)
      }
    }
    const boundedDigests: Record<string, DatasetDigest> = {}
    for (const id of allowedIds) {
      if (cache.digestBySession[id]) {
        boundedDigests[id] = cache.digestBySession[id]
      }
    }

    window.localStorage.setItem(
      workspaceCacheKey(scope),
      JSON.stringify({
        version: CACHE_VERSION,
        sessions: boundedSessions,
        activeSessionId: cache.activeSessionId,
        messagesBySession: boundedMessages,
        digestBySession: boundedDigests,
      }),
    )
  } catch {
    // The cache is an optimization; quota failures must never break the app.
  }
}

export function clearWorkspaceCache(explicitScope?: string | null): void {
  const scope = explicitScope === undefined ? getWorkspaceScope() : explicitScope
  if (!scope) return

  try {
    window.localStorage.removeItem(workspaceCacheKey(scope))
  } catch {
    // Ignore private-browsing failures.
  }
}
