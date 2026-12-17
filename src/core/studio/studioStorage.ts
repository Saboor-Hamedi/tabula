import type { SlideItem } from './studioUtils'

const DB_NAME = 'tabula-studio-v1'
const DB_VERSION = 1
const STORE_NAME = 'studio_kv'

export type QuizChoice = 'A' | 'B' | 'C' | 'D'

export interface PersistedQuizProgress {
  index: number
  answers: Record<string, QuizChoice>
  showSummary?: boolean
}

let dbPromise: Promise<IDBDatabase | null> | null = null

function openStudioDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || typeof indexedDB === 'undefined') {
    return Promise.resolve(null)
  }
  if (!dbPromise) {
    dbPromise = new Promise((resolve) => {
      try {
        const req = indexedDB.open(DB_NAME, DB_VERSION)
        req.onupgradeneeded = () => {
          const db = req.result
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            db.createObjectStore(STORE_NAME)
          }
        }
        req.onsuccess = () => resolve(req.result)
        req.onerror = () => resolve(null)
      } catch {
        resolve(null)
      }
    })
  }
  return dbPromise
}

async function idbGet<T>(key: string): Promise<T | null> {
  const db = await openStudioDb()
  if (!db) return null
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly')
      const req = tx.objectStore(STORE_NAME).get(key)
      req.onsuccess = () => resolve((req.result as T | undefined) ?? null)
      req.onerror = () => resolve(null)
    } catch {
      resolve(null)
    }
  })
}

async function idbSet<T>(key: string, value: T): Promise<void> {
  const db = await openStudioDb()
  if (!db) return
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite')
      tx.objectStore(STORE_NAME).put(value, key)
      tx.oncomplete = () => resolve()
      tx.onerror = () => resolve()
    } catch {
      resolve()
    }
  })
}

async function idbDelete(key: string): Promise<void> {
  const db = await openStudioDb()
  if (!db) return
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite')
      tx.objectStore(STORE_NAME).delete(key)
      tx.oncomplete = () => resolve()
      tx.onerror = () => resolve()
    } catch {
      resolve()
    }
  })
}

function migrateLegacyLocalStorage<T>(legacyKey: string): T | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = window.localStorage.getItem(legacyKey)
    if (!raw) return null
    window.localStorage.removeItem(legacyKey)
    return JSON.parse(raw) as T
  } catch {
    return null
  }
}

/* ── Slide Deck Persistence (IndexedDB) ───────────────────────────────────── */

export async function loadStudioDeck(deckId: string): Promise<SlideItem[] | null> {
  if (!deckId) return null
  const key = `deck:${deckId}`
  const existing = await idbGet<SlideItem[]>(key)
  if (Array.isArray(existing) && existing.length > 0) return existing

  // Transparently migrate any legacy localStorage deck once
  const legacy = migrateLegacyLocalStorage<SlideItem[]>(`tabula.studio.deck.${deckId}`)
  if (Array.isArray(legacy) && legacy.length > 0) {
    await idbSet(key, legacy)
    return legacy
  }
  return null
}

export async function saveStudioDeck(deckId: string, slides: SlideItem[]): Promise<void> {
  if (!deckId) return
  await idbSet(`deck:${deckId}`, slides)
}

export async function deleteStudioDeck(deckId: string): Promise<void> {
  if (!deckId) return
  await idbDelete(`deck:${deckId}`)
  try {
    window.localStorage.removeItem(`tabula.studio.deck.${deckId}`)
  } catch {
    // Ignore
  }
}

/* ── Practice Quiz Persistence (IndexedDB) ────────────────────────────────── */

export async function loadQuizProgress(
  sessionId: string,
  sourceMessageId: string,
): Promise<PersistedQuizProgress | null> {
  if (!sessionId || !sourceMessageId) return null
  const key = `quiz:${sessionId}:${sourceMessageId}`
  const existing = await idbGet<PersistedQuizProgress>(key)
  if (existing && typeof existing === 'object') return existing

  const legacy = migrateLegacyLocalStorage<PersistedQuizProgress>(
    `tabula.studio.quiz.${sessionId}.${sourceMessageId}`,
  )
  if (legacy && typeof legacy === 'object') {
    await idbSet(key, legacy)
    return legacy
  }
  return null
}

export async function saveQuizProgress(
  sessionId: string,
  sourceMessageId: string,
  state: PersistedQuizProgress,
): Promise<void> {
  if (!sessionId || !sourceMessageId) return
  await idbSet(`quiz:${sessionId}:${sourceMessageId}`, state)
}

export async function deleteQuizProgress(
  sessionId: string,
  sourceMessageId: string,
): Promise<void> {
  if (!sessionId || !sourceMessageId) return
  await idbDelete(`quiz:${sessionId}:${sourceMessageId}`)
  try {
    window.localStorage.removeItem(`tabula.studio.quiz.${sessionId}.${sourceMessageId}`)
  } catch {
    // Ignore
  }
}

/* ── Open Presentation Session State (IndexedDB) ──────────────────────────── */

export interface PersistedPresentationSession {
  deckId: string
  deckTitle: string
  slideIndex: number
  theme: 'studio' | 'paper' | 'warm' | 'ink'
  editMode: boolean
  showNotes: boolean
  showRail: boolean
}

export async function loadOpenPresentation(
  sessionId: string,
): Promise<PersistedPresentationSession | null> {
  if (!sessionId) return null
  const saved = await idbGet<PersistedPresentationSession>(`presenter:${sessionId}`)
  if (!saved || typeof saved !== 'object' || !saved.deckId) return null
  return saved
}

export async function saveOpenPresentation(
  sessionId: string,
  state: PersistedPresentationSession,
): Promise<void> {
  if (!sessionId || !state.deckId) return
  await idbSet(`presenter:${sessionId}`, state)
}

export async function clearOpenPresentation(sessionId: string): Promise<void> {
  if (!sessionId) return
  await idbDelete(`presenter:${sessionId}`)
}
