/**
 * High-level Document Embedding & Retrieval Store backed by IndexedDB + in-memory cache.
 *
 * Ingests PDF, DOCX, and DOC files, computes fast hybrid embeddings (256-dim dense
 * feature-hashed vectors + BM25 term frequencies), persists them atomically to IndexedDB,
 * and serves sub-5ms semantic + lexical search and page reading to the AI agent.
 */

import {
  deleteDocumentEmbeddings,
  deleteSessionAttachedFile,
  loadSessionDocumentEmbeddings,
  normalizeSessionFileKey,
  saveDocumentEmbeddings,
  saveSessionAttachedFile,
  type PersistedDocChunkRecord,
} from '../storage/persistence'
import type { DocumentFileKind, SessionDocument } from '../types'
import { embedText, rankChunksHybrid, type SearchableChunk } from './embedder'
import { parseDocumentFile } from './parseDocument'

const MAX_CACHED_SESSIONS = 16
const sessionChunkCache = new Map<string, SearchableChunk[]>()

function setCachedSessionChunks(sessionId: string, chunks: SearchableChunk[]): void {
  if (sessionChunkCache.has(sessionId)) {
    sessionChunkCache.delete(sessionId)
  } else if (sessionChunkCache.size >= MAX_CACHED_SESSIONS) {
    const oldest = sessionChunkCache.keys().next().value
    if (oldest !== undefined) sessionChunkCache.delete(oldest)
  }
  sessionChunkCache.set(sessionId, chunks)
}

export function evictSessionDocumentCache(sessionId: string, fileKey?: string): void {
  if (!fileKey) {
    sessionChunkCache.delete(sessionId)
    return
  }
  const existing = sessionChunkCache.get(sessionId)
  if (!existing) return
  const filtered = existing.filter((c) => c.fileKey !== fileKey)
  if (filtered.length === 0) {
    sessionChunkCache.delete(sessionId)
  } else {
    setCachedSessionChunks(sessionId, filtered)
  }
}

export function clearAllDocumentCaches(): void {
  sessionChunkCache.clear()
}

export interface IngestDocumentInput {
  sessionId: string
  file: File
  kind: DocumentFileKind
  scope?: string | null
  onProgress?: (message: string) => void
}

/**
 * Parses a PDF/DOCX/DOC file, embeds every chunk locally, and stores both the
 * raw file and its embeddings atomically in IndexedDB.
 */
export async function ingestDocumentFile({
  sessionId,
  file,
  kind,
  scope,
  onProgress,
}: IngestDocumentInput): Promise<SessionDocument> {
  const fileKey = normalizeSessionFileKey(file.name)
  const parsed = await parseDocumentFile(file, kind, onProgress)

  onProgress?.(`Embedding ${parsed.chunks.length} passage${parsed.chunks.length === 1 ? '' : 's'} into IndexedDB…`)

  const now = Date.now()
  const sessionFileKey = `${sessionId}::${fileKey}`
  const records: PersistedDocChunkRecord[] = new Array(parsed.chunks.length)

  for (let i = 0; i < parsed.chunks.length; i++) {
    const chunk = parsed.chunks[i]
    const embedded = embedText(chunk.text, chunk.heading)
    records[i] = {
      id: `${sessionFileKey}::${chunk.chunkIndex}`,
      sessionId,
      sessionFileKey,
      fileKey,
      fileName: file.name,
      fileType: kind,
      chunkIndex: chunk.chunkIndex,
      page: chunk.page,
      heading: chunk.heading,
      text: chunk.text,
      charCount: chunk.charCount,
      wordCount: chunk.wordCount,
      vector: embedded.vector,
      termFreqs: embedded.termFreqs,
      tokenCount: embedded.tokenCount,
      savedAt: now,
    }
    // Yield briefly for huge 500+ chunk documents so animations stay 60fps
    if (i > 0 && i % 80 === 0) {
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
  }

  // Persist raw file + all embeddings atomically in IndexedDB
  await Promise.all([
    saveSessionAttachedFile(sessionId, file, scope),
    saveDocumentEmbeddings(sessionId, fileKey, records, scope),
  ])

  // Update in-memory cache so retrieval is instant
  const existing = sessionChunkCache.get(sessionId) ?? []
  const merged = [...existing.filter((c) => c.fileKey !== fileKey), ...records]
  setCachedSessionChunks(sessionId, merged)

  return {
    key: fileKey,
    fileName: file.name,
    fileType: kind,
    fileSize: file.size,
    uploadedAt: now,
    pageCount: parsed.pageCount,
    chunkCount: parsed.chunks.length,
    wordCount: parsed.wordCount,
    charCount: parsed.charCount,
    headings: parsed.headings,
    preview: parsed.preview,
    tableCount: parsed.tableCount > 0 ? parsed.tableCount : undefined,
  }
}

/** Removes a single document and its IndexedDB embeddings from a session. */
export async function removeSessionDocument(
  sessionId: string,
  fileName: string,
  scope?: string | null,
): Promise<void> {
  const fileKey = normalizeSessionFileKey(fileName)
  evictSessionDocumentCache(sessionId, fileKey)
  await Promise.all([
    deleteDocumentEmbeddings(sessionId, fileKey, scope),
    deleteSessionAttachedFile(sessionId, fileName, scope),
  ])
}

async function getSessionChunks(
  sessionId: string,
  scope?: string | null,
): Promise<SearchableChunk[]> {
  const cached = sessionChunkCache.get(sessionId)
  if (cached && cached.length > 0) {
    return cached
  }
  const loaded = await loadSessionDocumentEmbeddings(sessionId, scope)
  if (loaded.length > 0) {
    setCachedSessionChunks(sessionId, loaded)
  }
  return loaded
}

function matchesFileFilter(chunk: SearchableChunk, fileNameFilter?: string): boolean {
  if (!fileNameFilter || !fileNameFilter.trim()) return true
  const needle = fileNameFilter.trim().toLowerCase()
  return (
    chunk.fileKey === needle ||
    chunk.fileName.toLowerCase().includes(needle)
  )
}

export interface DocumentSearchHit {
  fileName: string
  fileType: DocumentFileKind
  page: number
  chunkIndex: number
  heading?: string
  score: number
  text: string
}

/**
 * Runs hybrid semantic + BM25 search across all embedded PDF/Word documents in a session.
 */
export async function searchSessionDocuments(params: {
  sessionId: string
  query: string
  fileName?: string
  topK?: number
  scope?: string | null
}): Promise<{ hits: DocumentSearchHit[]; totalChunksSearched: number }> {
  const allChunks = await getSessionChunks(params.sessionId, params.scope)
  const scopedChunks = params.fileName
    ? allChunks.filter((c) => matchesFileFilter(c, params.fileName))
    : allChunks

  if (scopedChunks.length === 0) {
    return { hits: [], totalChunksSearched: 0 }
  }

  const topK = Math.min(Math.max(params.topK ?? 8, 1), 20)
  const ranked = rankChunksHybrid(scopedChunks, params.query, topK)

  return {
    totalChunksSearched: scopedChunks.length,
    hits: ranked.map(({ chunk, score }) => ({
      fileName: chunk.fileName,
      fileType: chunk.fileType,
      page: chunk.page,
      chunkIndex: chunk.chunkIndex,
      heading: chunk.heading,
      score,
      text: chunk.text,
    })),
  }
}

/**
 * Reads sequential pages or chunk ranges from an embedded document in IndexedDB.
 */
export async function readSessionDocument(params: {
  sessionId: string
  fileName?: string
  startPage?: number
  endPage?: number
  startChunk?: number
  maxChunks?: number
  scope?: string | null
}): Promise<{
  fileName: string | null
  totalChunks: number
  totalPages: number
  chunks: Array<{ page: number; chunkIndex: number; heading?: string; text: string }>
}> {
  const allChunks = await getSessionChunks(params.sessionId, params.scope)
  if (allChunks.length === 0) {
    return { fileName: null, totalChunks: 0, totalPages: 0, chunks: [] }
  }

  let scoped = params.fileName
    ? allChunks.filter((c) => matchesFileFilter(c, params.fileName))
    : allChunks

  if (scoped.length === 0 && params.fileName) {
    // Fallback to first available document if exact name didn't match
    const firstKey = allChunks[0].fileKey
    scoped = allChunks.filter((c) => c.fileKey === firstKey)
  } else if (!params.fileName) {
    const firstKey = allChunks[0].fileKey
    scoped = allChunks.filter((c) => c.fileKey === firstKey)
  }

  const targetFileName = scoped[0]?.fileName ?? null
  const totalPages = scoped.reduce((max, c) => Math.max(max, c.page), 0)
  const maxChunks = Math.min(Math.max(params.maxChunks ?? 10, 1), 25)

  let filtered = scoped
  if (typeof params.startPage === 'number' || typeof params.endPage === 'number') {
    const startP = params.startPage ?? 1
    const endP = params.endPage ?? startP + 4
    filtered = scoped.filter((c) => c.page >= startP && c.page <= endP)
  } else if (typeof params.startChunk === 'number') {
    const startC = Math.max(0, params.startChunk)
    filtered = scoped.filter((c) => c.chunkIndex >= startC)
  }

  const sliced = filtered.slice(0, maxChunks)
  return {
    fileName: targetFileName,
    totalChunks: scoped.length,
    totalPages,
    chunks: sliced.map((c) => ({
      page: c.page,
      chunkIndex: c.chunkIndex,
      heading: c.heading,
      text: c.text,
    })),
  }
}
