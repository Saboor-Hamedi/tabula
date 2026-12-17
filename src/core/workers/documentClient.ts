/**
 * Promise RPC client for `document.worker.ts` with transparent main-thread
 * fallback for test/SSR environments where Web Workers are unavailable.
 */

import { embedText } from '../documents/embedder'
import {
  buildParsedDocumentFromPages,
  parseDocumentBufferPages,
  type ParsedDocument,
  type ParsedPage,
} from '../documents/parseDocument'
import type { PersistedDocChunkRecord } from '../storage/persistence'
import type { DocumentFileKind } from '../types'
import type {
  DocumentWorkerRequest,
  DocumentWorkerResponse,
  DocumentWorkerSuccess,
} from './document.worker'

let workerInstance: Worker | null = null
let requestSeq = 0
const pending = new Map<
  string,
  {
    resolve: (res: DocumentWorkerSuccess) => void
    reject: (err: Error) => void
  }
>()

function getDocumentWorker(): Worker | null {
  if (typeof Worker === 'undefined') return null
  if (workerInstance) return workerInstance
  try {
    const worker = new Worker(new URL('./document.worker.ts', import.meta.url), {
      type: 'module',
    })
    worker.onmessage = (event: MessageEvent<DocumentWorkerResponse>) => {
      const msg = event.data
      const entry = pending.get(msg.id)
      if (!entry) return
      pending.delete(msg.id)
      if (msg.ok) {
        entry.resolve(msg)
      } else {
        entry.reject(new Error(msg.error || 'Document processing failed.'))
      }
    }
    worker.onerror = (event) => {
      const err = new Error(event.message || 'Document worker encountered an error.')
      for (const entry of pending.values()) {
        entry.reject(err)
      }
      pending.clear()
      workerInstance = null
    }
    workerInstance = worker
    return worker
  } catch {
    return null
  }
}

function runOnMainThread(
  sessionId: string,
  fileKey: string,
  fileName: string,
  kind: DocumentFileKind,
  parsed: ParsedDocument,
): DocumentWorkerSuccess {
  const now = Date.now()
  const sessionFileKey = `${sessionId}::${fileKey}`
  const records: PersistedDocChunkRecord[] = parsed.chunks.map((chunk) => {
    const embedded = embedText(chunk.text, chunk.heading)
    return {
      id: `${sessionFileKey}::${chunk.chunkIndex}`,
      sessionId,
      sessionFileKey,
      fileKey,
      fileName,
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
  })
  const meta: Omit<ParsedDocument, 'chunks'> = {
    fileName: parsed.fileName,
    fileType: parsed.fileType,
    pageCount: parsed.pageCount,
    wordCount: parsed.wordCount,
    charCount: parsed.charCount,
    tableCount: parsed.tableCount,
    headings: parsed.headings,
    keyTerms: parsed.keyTerms,
    preview: parsed.preview,
  }
  return {
    id: 'main',
    ok: true,
    parsed: meta,
    chunkCount: records.length,
    records,
  }
}

export async function processPagesInWorker(params: {
  sessionId: string
  fileKey: string
  fileName: string
  kind: DocumentFileKind
  pages: ParsedPage[]
  tableCount: number
}): Promise<DocumentWorkerSuccess> {
  const worker = getDocumentWorker()
  if (!worker) {
    const parsed = buildParsedDocumentFromPages(params.fileName, params.kind, {
      pages: params.pages,
      tableCount: params.tableCount,
    })
    return runOnMainThread(
      params.sessionId,
      params.fileKey,
      params.fileName,
      params.kind,
      parsed,
    )
  }

  const id = `doc-${++requestSeq}`
  const req: DocumentWorkerRequest = {
    id,
    action: 'process-pages',
    ...params,
  }
  return new Promise<DocumentWorkerSuccess>((resolve, reject) => {
    pending.set(id, { resolve, reject })
    worker.postMessage(req)
  })
}

export async function parseAndEmbedWordInWorker(params: {
  sessionId: string
  fileKey: string
  fileName: string
  kind: 'docx' | 'doc'
  buffer: ArrayBuffer
}): Promise<DocumentWorkerSuccess> {
  const worker = getDocumentWorker()
  if (!worker) {
    const raw = await parseDocumentBufferPages(params.buffer, params.kind)
    const parsed = buildParsedDocumentFromPages(params.fileName, params.kind, raw)
    return runOnMainThread(
      params.sessionId,
      params.fileKey,
      params.fileName,
      params.kind,
      parsed,
    )
  }

  const id = `doc-${++requestSeq}`
  const req: DocumentWorkerRequest = {
    id,
    action: 'parse-and-embed',
    ...params,
  }
  return new Promise<DocumentWorkerSuccess>((resolve, reject) => {
    pending.set(id, { resolve, reject })
    worker.postMessage(req, [params.buffer])
  })
}
