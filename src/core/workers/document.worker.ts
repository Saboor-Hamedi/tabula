/**
 * Dedicated Web Worker for off-main-thread Word document parsing, semantic chunking,
 * and 384-dim semantic vector + BM25 embedding computation.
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

export type DocumentWorkerRequest =
  | {
      id: string
      action: 'process-pages'
      sessionId: string
      fileKey: string
      fileName: string
      kind: DocumentFileKind
      pages: ParsedPage[]
      tableCount: number
    }
  | {
      id: string
      action: 'parse-and-embed'
      sessionId: string
      fileKey: string
      fileName: string
      kind: 'docx' | 'doc'
      buffer: ArrayBuffer
    }

export interface DocumentWorkerSuccess {
  id: string
  ok: true
  parsed: Omit<ParsedDocument, 'chunks'>
  chunkCount: number
  records: PersistedDocChunkRecord[]
}

export interface DocumentWorkerError {
  id: string
  ok: false
  error: string
}

export type DocumentWorkerResponse = DocumentWorkerSuccess | DocumentWorkerError

function buildEmbeddedRecords(
  sessionId: string,
  fileKey: string,
  fileName: string,
  kind: DocumentFileKind,
  parsed: ParsedDocument,
): PersistedDocChunkRecord[] {
  const now = Date.now()
  const sessionFileKey = `${sessionId}::${fileKey}`
  return parsed.chunks.map((chunk) => {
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
}

self.onmessage = async (event: MessageEvent<DocumentWorkerRequest>) => {
  const req = event.data
  try {
    let parsed: ParsedDocument
    if (req.action === 'parse-and-embed') {
      const raw = await parseDocumentBufferPages(req.buffer, req.kind)
      parsed = buildParsedDocumentFromPages(req.fileName, req.kind, raw)
    } else {
      parsed = buildParsedDocumentFromPages(req.fileName, req.kind, {
        pages: req.pages,
        tableCount: req.tableCount,
      })
    }

    const records = buildEmbeddedRecords(
      req.sessionId,
      req.fileKey,
      req.fileName,
      req.kind,
      parsed,
    )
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
    const response: DocumentWorkerSuccess = {
      id: req.id,
      ok: true,
      parsed: meta,
      chunkCount: records.length,
      records,
    }
    self.postMessage(response)
  } catch (err) {
    const response: DocumentWorkerError = {
      id: req.id,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    }
    self.postMessage(response)
  }
}
