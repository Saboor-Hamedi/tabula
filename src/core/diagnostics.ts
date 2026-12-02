/**
 * Lightweight crash & workspace error diagnostics.
 *
 * The app is local-first, so errors are kept in session storage for the current
 * tab, exposed reactively to the workspace header error dropdown, and mirrored
 * to the console with a stable shape.
 */

import { TELEMETRY_ENDPOINT } from './config'
import { getTelemetryEnabled } from './storage/settings'

const STORAGE_KEY = 'data-agent:diagnostics'
const MAX_STORED_EVENTS = 40

const BENIGN_ERROR_PATTERNS = [
  /ResizeObserver loop completed with undelivered notifications/i,
  /ResizeObserver loop limit exceeded/i,
]

export function isBenignBrowserError(error: unknown): boolean {
  const message =
    error instanceof Error
      ? error.message
      : typeof error === 'string'
        ? error
        : String(error ?? '')
  return BENIGN_ERROR_PATTERNS.some((pattern) => pattern.test(message))
}

export interface DiagnosticEvent {
  id: string
  at: string
  source: 'boundary' | 'promise' | 'window' | 'workspace' | 'upload' | 'chat'
  message: string
  stack: string | null
  context: Record<string, unknown>
}

type DiagnosticsListener = () => void
const listeners = new Set<DiagnosticsListener>()

function notifyListeners(): void {
  for (const listener of listeners) {
    try {
      listener()
    } catch {
      // Never let a listener failure cascade.
    }
  }
}

export function subscribeDiagnostics(listener: DiagnosticsListener): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function readEvents(): DiagnosticEvent[] {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as DiagnosticEvent[]) : []
  } catch {
    return []
  }
}

function writeEvents(events: DiagnosticEvent[]): void {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(events.slice(-MAX_STORED_EVENTS)))
  } catch {
    // Diagnostics are best-effort.
  }
}

export function reportDiagnostic(
  error: unknown,
  source: DiagnosticEvent['source'],
  context: Record<string, unknown> = {},
): DiagnosticEvent | null {
  if (isBenignBrowserError(error)) {
    return null
  }
  const normalized = error instanceof Error ? error : new Error(String(error))
  const event: DiagnosticEvent = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    at: new Date().toISOString(),
    source,
    message: normalized.message || 'Unexpected error',
    stack: normalized.stack ?? null,
    context,
  }

  const events = readEvents()
  events.push(event)
  writeEvents(events)
  notifyListeners()

  console.error(`[Lumina Tabula:${source}]`, normalized, context)

  if (TELEMETRY_ENDPOINT && getTelemetryEnabled()) {
    void fetch(TELEMETRY_ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(event),
      keepalive: true,
    }).catch(() => undefined)
  }

  return event
}

export function getDiagnostics(): DiagnosticEvent[] {
  return readEvents()
}

export function removeDiagnostic(id: string): void {
  const next = readEvents().filter((item) => item.id !== id)
  writeEvents(next)
  notifyListeners()
}

export function clearDiagnostics(): void {
  try {
    sessionStorage.removeItem(STORAGE_KEY)
  } catch {
    // Ignore private-browsing failures.
  }
  notifyListeners()
}

/** Installs global handlers once, from the app entry point. */
export function installGlobalErrorHandlers(): () => void {
  const handleError = (event: ErrorEvent) => {
    const candidate = event.error ?? event.message
    if (isBenignBrowserError(candidate) || isBenignBrowserError(event.message)) {
      event.stopImmediatePropagation?.()
      return
    }
    reportDiagnostic(candidate, 'window', {
      filename: event.filename,
      line: event.lineno,
      column: event.colno,
    })
  }

  const handleRejection = (event: PromiseRejectionEvent) => {
    if (isBenignBrowserError(event.reason)) {
      return
    }
    reportDiagnostic(event.reason, 'promise')
  }

  window.addEventListener('error', handleError)
  window.addEventListener('unhandledrejection', handleRejection)

  return () => {
    window.removeEventListener('error', handleError)
    window.removeEventListener('unhandledrejection', handleRejection)
  }
}
