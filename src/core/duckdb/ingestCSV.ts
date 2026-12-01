import type { DuckDBHandle } from './initDuckDB'
import type { IngestResult, TableSummary } from '../types'
import { CSV_READ_OPTIONS } from '../constants'
import { getTableSummary } from './listTables'
import {
  buildSchemaName,
  normalizeIdentifier,
  qualifiedName,
  quoteIdent,
  quoteString,
  stripFileName,
  uniqueIdentifier,
} from './sql'

export interface IngestCSVInput {
  handle: DuckDBHandle
  file: File
  sessionId: string
  /** Explicit schema for restored/replaced sessions. */
  schemaName?: string
  /** Existing table names in the target schema so newly attached files never overwrite them. */
  existingTableNames?: string[]
}

export async function ingestCSV({
  handle,
  file,
  sessionId,
  schemaName: requestedSchema,
  existingTableNames,
}: IngestCSVInput): Promise<IngestResult> {
  const schemaName = requestedSchema ?? buildSchemaName(sessionId)
  const registeredPath = `upload_${sessionId}_${Date.now()}.csv`
  const bytes = new Uint8Array(await file.arrayBuffer())

  await handle.db.registerFileBuffer(registeredPath, bytes)
  await handle.connection.query(`CREATE SCHEMA IF NOT EXISTS ${quoteIdent(schemaName)}`)

  const usedNames = new Set((existingTableNames ?? []).map((n) => n.toLowerCase()))
  const baseName = normalizeIdentifier(stripFileName(file.name), 'data')
  const tableName = usedNames.size > 0 ? uniqueIdentifier(baseName, usedNames) : baseName
  const target = qualifiedName(schemaName, tableName)

  await handle.connection.query(
    `CREATE OR REPLACE TABLE ${target} AS
     SELECT * FROM read_csv_auto(${quoteString(registeredPath)}, ${CSV_READ_OPTIONS})`,
  )

  const summary: TableSummary = await getTableSummary(handle.connection, schemaName, tableName)

  return {
    tables: [summary],
    primaryTable: tableName,
  }
}
