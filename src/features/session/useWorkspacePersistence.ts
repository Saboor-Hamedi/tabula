import { useEffect, type MutableRefObject } from 'react'
import {
  saveActiveSessionId,
  saveGeneralChatMessages,
  savePersistedSession,
} from '../../core/storage/persistence'
import { saveWorkspaceCache } from '../../core/storage/workspaceCache'
import type { ChatMessage, DatasetDigest, Session, ToolTraceEntry } from '../../core/types'

interface WorkspacePersistenceInput {
  ready: MutableRefObject<boolean>
  scope: string | null
  sessions: Session[]
  activeSessionId: string | null
  messagesBySession: Record<string, ChatMessage[]>
  tracesBySession: Record<string, ToolTraceEntry[]>
  digestBySession: Record<string, DatasetDigest>
  isStreaming: boolean
}

/**
 * Debounced durable persistence plus the synchronous first-paint mirror.
 * Keeping this in a hook stops the provider from growing another responsibility.
 */
export function useWorkspacePersistence({
  ready,
  scope,
  sessions,
  activeSessionId,
  messagesBySession,
  tracesBySession,
  digestBySession,
  isStreaming,
}: WorkspacePersistenceInput): void {
  useEffect(() => {
    if (!scope || isStreaming) return
    if (ready.current || sessions.length > 0) {
      saveWorkspaceCache(
        {
          sessions,
          activeSessionId,
          messagesBySession,
          digestBySession,
        },
        scope,
      )
    }
    if (!ready.current) return
    const timer = window.setTimeout(() => {
      // O(1) dirty-only persistence: only write the active session so thousands of
      // stored sessions never cause O(N) IndexedDB writes or UI lag.
      const activeSession = activeSessionId
        ? sessions.find((s) => s.id === activeSessionId)
        : null
      if (activeSession) {
        void savePersistedSession(
          {
            id: activeSession.id,
            session: activeSession,
            messages: messagesBySession[activeSession.id] ?? [],
            traces: tracesBySession[activeSession.id] ?? [],
            digest: digestBySession[activeSession.id],
            updatedAt: Date.now(),
          },
          scope,
        ).catch(() => undefined)
      }
      const generalMsgs = messagesBySession['__general_chat__']
      if (Array.isArray(generalMsgs) && generalMsgs.length > 0) {
        void saveGeneralChatMessages(generalMsgs, scope).catch(() => undefined)
      }
    }, 150)
    return () => window.clearTimeout(timer)
  }, [
    activeSessionId,
    digestBySession,
    isStreaming,
    messagesBySession,
    ready,
    scope,
    sessions,
    tracesBySession,
  ])

  useEffect(() => {
    if (!ready.current || !scope) return
    void saveActiveSessionId(activeSessionId, scope).catch(() => undefined)
  }, [activeSessionId, ready, scope])
}
