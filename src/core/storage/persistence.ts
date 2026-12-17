import type { ChatMessage, DatasetDigest, DocumentFileKind, Session, ToolTraceEntry } from '../types'
import { getWorkspaceScope, workspaceDbName } from './scope'

const DB_VERSION = 2
const SESSION_STORE = 'sessions'
const FILE_STORE = 'files'
const META_STORE = 'meta'
const SESSION_FILES_STORE = 'session_files'
const DOC_EMBEDDINGS_STORE = 'doc_embeddings'
const ACTIVE_SESSION_KEY = 'active-session-id'
const GENERAL_CHAT_KEY = 'general-chat-messages'

/** Persisted embedded document chunk record stored in IndexedDB. */
export interface PersistedDocChunkRecord {
  id: string
  sessionId: string
  sessionFileKey: string
  fileKey: string
  fileName: string
  fileType: DocumentFileKind
  chunkIndex: number
  page: number
  heading?: string
  text: string
  charCount: number
  wordCount: number
  vector: number[]
  termFreqs: Record<string, number>
  tokenCount: number
  savedAt: number
}

/** A complete, serializable snapshot of one dataset session. */
export interface PersistedSessionRecord {
  id: string
  session: Session
  messages: ChatMessage[]
  traces: ToolTraceEntry[]
  digest?: DatasetDigest
  updatedAt: number
}

/** Shape returned when the app starts and asks for its previous workspace. */
export interface PersistedWorkspace {
  sessions: PersistedSessionRecord[]
  activeSessionId: string | null
  generalMessages: ChatMessage[]
}

const databasePromises = new Map<string, Promise<IDBDatabase | null>>()
const openDatabases = new Map<string, IDBDatabase>()

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed.'))
  })
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve()
    transaction.onerror = () => reject(transaction.error ?? new Error('IndexedDB transaction failed.'))
    transaction.onabort = () => reject(transaction.error ?? new Error('IndexedDB transaction aborted.'))
  })
}

/** Opens (and upgrades) the account-scoped IndexedDB database used for workspace recovery. */
function openDatabase(explicitScope?: string | null): Promise<IDBDatabase | null> {
  const scope = explicitScope === undefined ? getWorkspaceScope() : explicitScope
  if (!scope) return Promise.resolve(null)

  const dbName = workspaceDbName(scope)
  const existing = databasePromises.get(dbName)
  if (existing) return existing

  const promise = new Promise<IDBDatabase | null>((resolve) => {
    if (typeof indexedDB === 'undefined') {
      resolve(null)
      return
    }

    const request = indexedDB.open(dbName, DB_VERSION)

    request.onupgradeneeded = () => {
      const database = request.result
      if (!database.objectStoreNames.contains(SESSION_STORE)) {
        database.createObjectStore(SESSION_STORE, { keyPath: 'id' })
      }
      if (!database.objectStoreNames.contains(FILE_STORE)) {
        database.createObjectStore(FILE_STORE, { keyPath: 'id' })
      }
      if (!database.objectStoreNames.contains(META_STORE)) {
        database.createObjectStore(META_STORE, { keyPath: 'key' })
      }
      if (!database.objectStoreNames.contains(SESSION_FILES_STORE)) {
        const sfStore = database.createObjectStore(SESSION_FILES_STORE, { keyPath: 'id' })
        sfStore.createIndex('by_session', 'sessionId', { unique: false })
      }
      if (!database.objectStoreNames.contains(DOC_EMBEDDINGS_STORE)) {
        const embStore = database.createObjectStore(DOC_EMBEDDINGS_STORE, { keyPath: 'id' })
        embStore.createIndex('by_session', 'sessionId', { unique: false })
        embStore.createIndex('by_session_file', 'sessionFileKey', { unique: false })
      }
    }

    request.onsuccess = () => {
      openDatabases.set(dbName, request.result)
      resolve(request.result)
    }
    request.onerror = () => resolve(null)
    request.onblocked = () => resolve(null)
  })

  databasePromises.set(dbName, promise)
  return promise
}

/** Closes cached IndexedDB connections (called on sign-out). */
export function resetDatabaseConnections(): void {
  for (const db of openDatabases.values()) {
    try {
      db.close()
    } catch {
      // Ignore close failures during sign-out cleanup.
    }
  }
  openDatabases.clear()
  databasePromises.clear()
}

/** Loads every session snapshot and the previously selected session for the active account. */
export async function loadPersistedWorkspace(
  scope?: string | null,
): Promise<PersistedWorkspace> {
  const database = await openDatabase(scope)
  if (!database) return { sessions: [], activeSessionId: null, generalMessages: [] }

  try {
    const transaction = database.transaction([SESSION_STORE, META_STORE], 'readonly')
    const sessionsRequest = transaction.objectStore(SESSION_STORE).getAll()
    const activeRequest = transaction.objectStore(META_STORE).get(ACTIVE_SESSION_KEY)
    const generalRequest = transaction.objectStore(META_STORE).get(GENERAL_CHAT_KEY)
    const [records, active, general] = await Promise.all([
      requestToPromise(sessionsRequest) as Promise<PersistedSessionRecord[]>,
      requestToPromise(activeRequest) as Promise<{ key: string; value: string } | undefined>,
      requestToPromise(generalRequest) as Promise<{ key: string; value: ChatMessage[] } | undefined>,
    ])
    await transactionDone(transaction)

    const sorted = records
      .filter((record) => record?.session?.id)
      .sort((left, right) => right.session.uploadedAt - left.session.uploadedAt)

    return {
      sessions: sorted,
      activeSessionId:
        active && sorted.some((record) => record.session.id === active.value)
          ? active.value
          : (sorted[0]?.session.id ?? null),
      generalMessages: Array.isArray(general?.value) ? general.value : [],
    }
  } catch {
    return { sessions: [], activeSessionId: null, generalMessages: [] }
  }
}

/** Saves pre-upload general chat messages so refreshing never clears them. */
export async function saveGeneralChatMessages(
  messages: ChatMessage[],
  scope?: string | null,
): Promise<void> {
  const database = await openDatabase(scope)
  if (!database) return

  try {
    const transaction = database.transaction(META_STORE, 'readwrite')
    transaction.objectStore(META_STORE).put({ key: GENERAL_CHAT_KEY, value: messages })
    await transactionDone(transaction)
  } catch {
    // Ignore storage quota failures.
  }
}

/** Persists a session snapshot after uploads, answers, or trace updates. */
export async function savePersistedSession(
  record: PersistedSessionRecord,
  scope?: string | null,
): Promise<void> {
  const database = await openDatabase(scope)
  if (!database) return

  try {
    const transaction = database.transaction(SESSION_STORE, 'readwrite')
    transaction.objectStore(SESSION_STORE).put({ ...record, updatedAt: Date.now() })
    await transactionDone(transaction)
  } catch {
    // Persistence is best-effort: the app must keep working in private browsing modes.
  }
}

/** Stores the original file so it can be reopened without asking for it again. */
export async function saveSessionFile(
  sessionId: string,
  file: File,
  scope?: string | null,
): Promise<void> {
  const database = await openDatabase(scope)
  if (!database) return

  try {
    const transaction = database.transaction(FILE_STORE, 'readwrite')
    transaction.objectStore(FILE_STORE).put({
      id: sessionId,
      name: file.name,
      type: file.type,
      size: file.size,
      blob: file,
      savedAt: Date.now(),
    })
    await transactionDone(transaction)
  } catch {
    // Ignore storage quota failures. The session still works for this tab.
  }
}

/** Restores the original file as a browser File object. */
export async function loadSessionFile(
  sessionId: string,
  scope?: string | null,
): Promise<File | null> {
  const database = await openDatabase(scope)
  if (!database) return null

  try {
    const transaction = database.transaction(FILE_STORE, 'readonly')
    const record = (await requestToPromise(
      transaction.objectStore(FILE_STORE).get(sessionId),
    )) as { name?: string; type?: string; blob?: Blob } | undefined
    await transactionDone(transaction)

    if (!record?.blob) return null
    return new File([record.blob], record.name ?? 'dataset', {
      type: record.type ?? 'application/octet-stream',
    })
  } catch {
    return null
  }
}

/** Removes a session snapshot, its stored files, and all document embeddings in one transaction. */
export async function deletePersistedSession(
  sessionId: string,
  scope?: string | null,
): Promise<void> {
  const database = await openDatabase(scope)
  if (!database) return

  try {
    const stores = [SESSION_STORE, FILE_STORE]
    if (database.objectStoreNames.contains(SESSION_FILES_STORE)) stores.push(SESSION_FILES_STORE)
    if (database.objectStoreNames.contains(DOC_EMBEDDINGS_STORE)) stores.push(DOC_EMBEDDINGS_STORE)

    const transaction = database.transaction(stores, 'readwrite')
    transaction.objectStore(SESSION_STORE).delete(sessionId)
    transaction.objectStore(FILE_STORE).delete(sessionId)

    const deleteBySessionIndex = (storeName: string) => {
      if (!database.objectStoreNames.contains(storeName)) return
      const store = transaction.objectStore(storeName)
      if (!store.indexNames.contains('by_session')) return
      const req = store.index('by_session').openKeyCursor(IDBKeyRange.only(sessionId))
      req.onsuccess = () => {
        const cursor = req.result
        if (cursor) {
          store.delete(cursor.primaryKey)
          cursor.continue()
        }
      }
    }

    deleteBySessionIndex(SESSION_FILES_STORE)
    deleteBySessionIndex(DOC_EMBEDDINGS_STORE)

    await transactionDone(transaction)
  } catch {
    // Deleting from the in-memory app remains the source of truth for this tab.
  }
}

/** Remembers which session should reopen after a refresh. */
export async function saveActiveSessionId(
  sessionId: string | null,
  scope?: string | null,
): Promise<void> {
  const database = await openDatabase(scope)
  if (!database) return

  try {
    const transaction = database.transaction(META_STORE, 'readwrite')
    const store = transaction.objectStore(META_STORE)
    if (sessionId) {
      store.put({ key: ACTIVE_SESSION_KEY, value: sessionId })
    } else {
      store.delete(ACTIVE_SESSION_KEY)
    }
    await transactionDone(transaction)
  } catch {
    // Active-session persistence is optional.
  }
}

/** Clears every stored row for the active account. Used when the final session is deleted. */
export async function clearPersistedWorkspace(scope?: string | null): Promise<void> {
  const database = await openDatabase(scope)
  if (!database) return

  try {
    const stores = [SESSION_STORE, FILE_STORE, META_STORE]
    if (database.objectStoreNames.contains(SESSION_FILES_STORE)) stores.push(SESSION_FILES_STORE)
    if (database.objectStoreNames.contains(DOC_EMBEDDINGS_STORE)) stores.push(DOC_EMBEDDINGS_STORE)
    const transaction = database.transaction(stores, 'readwrite')
    for (const storeName of stores) {
      transaction.objectStore(storeName).clear()
    }
    await transactionDone(transaction)
  } catch {
    // Ignore cleanup failures.
  }
}

export function normalizeSessionFileKey(fileName: string): string {
  return fileName.trim().toLowerCase()
}

/** Persists an attached file (CSV, XLSX, PDF, DOCX, DOC) under a session without overwriting siblings. */
export async function saveSessionAttachedFile(
  sessionId: string,
  file: File,
  scope?: string | null,
): Promise<void> {
  const database = await openDatabase(scope)
  if (!database || !database.objectStoreNames.contains(SESSION_FILES_STORE)) return

  try {
    const fileKey = normalizeSessionFileKey(file.name)
    const transaction = database.transaction(SESSION_FILES_STORE, 'readwrite')
    transaction.objectStore(SESSION_FILES_STORE).put({
      id: `${sessionId}::${fileKey}`,
      sessionId,
      fileKey,
      name: file.name,
      type: file.type,
      size: file.size,
      blob: file,
      savedAt: Date.now(),
    })
    await transactionDone(transaction)
  } catch {
    // Ignore storage quota failures.
  }
}

/** Loads all persisted attached files for a session (for multi-file reload recovery). */
export async function loadSessionAttachedFiles(
  sessionId: string,
  scope?: string | null,
): Promise<File[]> {
  const database = await openDatabase(scope)
  if (!database || !database.objectStoreNames.contains(SESSION_FILES_STORE)) return []

  try {
    const transaction = database.transaction(SESSION_FILES_STORE, 'readonly')
    const store = transaction.objectStore(SESSION_FILES_STORE)
    const records = (await requestToPromise(
      store.index('by_session').getAll(IDBKeyRange.only(sessionId)),
    )) as Array<{ name?: string; type?: string; blob?: Blob }>
    await transactionDone(transaction)

    return records
      .filter((r) => Boolean(r?.blob))
      .map(
        (r) =>
          new File([r.blob!], r.name ?? 'file', {
            type: r.type ?? 'application/octet-stream',
          }),
      )
  } catch {
    return []
  }
}

/** Loads one persisted attached file by filename for a session. */
export async function loadSessionAttachedFile(
  sessionId: string,
  fileName: string,
  scope?: string | null,
): Promise<File | null> {
  const database = await openDatabase(scope)
  if (!database || !database.objectStoreNames.contains(SESSION_FILES_STORE)) return null

  try {
    const fileKey = normalizeSessionFileKey(fileName)
    const transaction = database.transaction(SESSION_FILES_STORE, 'readonly')
    const record = (await requestToPromise(
      transaction.objectStore(SESSION_FILES_STORE).get(`${sessionId}::${fileKey}`),
    )) as { name?: string; type?: string; blob?: Blob } | undefined
    await transactionDone(transaction)

    if (!record?.blob) return null
    return new File([record.blob], record.name ?? fileName, {
      type: record.type ?? 'application/octet-stream',
    })
  } catch {
    return null
  }
}

/** Deletes a single attached file from a session. */
export async function deleteSessionAttachedFile(
  sessionId: string,
  fileName: string,
  scope?: string | null,
): Promise<void> {
  const database = await openDatabase(scope)
  if (!database || !database.objectStoreNames.contains(SESSION_FILES_STORE)) return

  try {
    const fileKey = normalizeSessionFileKey(fileName)
    const transaction = database.transaction(SESSION_FILES_STORE, 'readwrite')
    transaction.objectStore(SESSION_FILES_STORE).delete(`${sessionId}::${fileKey}`)
    await transactionDone(transaction)
  } catch {
    // Ignore cleanup failures.
  }
}

/**
 * Atomically replaces all embedded chunks for a given (sessionId, fileKey) in IndexedDB.
 * Guarantees zero duplicate chunk rows if a document is re-uploaded.
 */
export async function saveDocumentEmbeddings(
  sessionId: string,
  fileKey: string,
  records: PersistedDocChunkRecord[],
  scope?: string | null,
): Promise<void> {
  const database = await openDatabase(scope)
  if (!database || !database.objectStoreNames.contains(DOC_EMBEDDINGS_STORE)) return

  const sessionFileKey = `${sessionId}::${fileKey}`
  try {
    const transaction = database.transaction(DOC_EMBEDDINGS_STORE, 'readwrite')
    const store = transaction.objectStore(DOC_EMBEDDINGS_STORE)

    // Delete any previous chunks for this exact session+file first
    if (store.indexNames.contains('by_session_file')) {
      const existingKeys = await requestToPromise(
        store.index('by_session_file').getAllKeys(IDBKeyRange.only(sessionFileKey)),
      )
      for (const key of existingKeys) {
        store.delete(key)
      }
    }

    for (const record of records) {
      store.put(record)
    }

    await transactionDone(transaction)
  } catch {
    // Best-effort durable persistence; in-memory cache still serves the active tab.
  }
}

/** Loads embedded chunks for a session (or one specific document within the session). */
export async function loadSessionDocumentEmbeddings(
  sessionId: string,
  scope?: string | null,
  fileKey?: string,
): Promise<PersistedDocChunkRecord[]> {
  const database = await openDatabase(scope)
  if (!database || !database.objectStoreNames.contains(DOC_EMBEDDINGS_STORE)) return []

  try {
    const transaction = database.transaction(DOC_EMBEDDINGS_STORE, 'readonly')
    const store = transaction.objectStore(DOC_EMBEDDINGS_STORE)
    const records = fileKey
      ? ((await requestToPromise(
          store.index('by_session_file').getAll(IDBKeyRange.only(`${sessionId}::${fileKey}`)),
        )) as PersistedDocChunkRecord[])
      : ((await requestToPromise(
          store.index('by_session').getAll(IDBKeyRange.only(sessionId)),
        )) as PersistedDocChunkRecord[])
    await transactionDone(transaction)

    return records.sort((a, b) =>
      a.fileKey === b.fileKey
        ? a.chunkIndex - b.chunkIndex
        : a.fileKey.localeCompare(b.fileKey),
    )
  } catch {
    return []
  }
}

/** Removes embedded chunks for one document (or all documents in a session). */
export async function deleteDocumentEmbeddings(
  sessionId: string,
  fileKey?: string,
  scope?: string | null,
): Promise<void> {
  const database = await openDatabase(scope)
  if (!database || !database.objectStoreNames.contains(DOC_EMBEDDINGS_STORE)) return

  try {
    const transaction = database.transaction(DOC_EMBEDDINGS_STORE, 'readwrite')
    const store = transaction.objectStore(DOC_EMBEDDINGS_STORE)
    const keys = fileKey
      ? await requestToPromise(
          store.index('by_session_file').getAllKeys(IDBKeyRange.only(`${sessionId}::${fileKey}`)),
        )
      : await requestToPromise(
          store.index('by_session').getAllKeys(IDBKeyRange.only(sessionId)),
        )
    for (const key of keys) {
      store.delete(key)
    }
    await transactionDone(transaction)
  } catch {
    // Ignore cleanup failures.
  }
}
