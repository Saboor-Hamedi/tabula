import type { CellValue, ToolResultPayload } from '../types'

/**
 * Structured dataset creation & Excel/CSV workspace ingestion helpers.
 *
 * Allows the agent to save cleaned scraped web tables, market benchmarks, or
 * generated datasets directly into the user's Workspace Sources & DuckDB so
 * they can be opened in Excel, queried with SQL/Python, and exported.
 */

const MAX_SAVE_ROWS = 5000
const MAX_SAVE_COLS = 50

export interface SaveDatasetRequest {
  title: string
  fileName: string
  csvContent: string
  columns: string[]
  rowCount: number
  sourceUrl?: string
}

export interface SaveDatasetReceipt {
  sessionId: string
  fileName: string
  schemaName: string
  tableName: string
  rowCount: number
  columnCount: number
}

export function sanitizeDatasetFileName(title: string): string {
  const cleaned = String(title ?? '')
    .trim()
    .replace(/\.(csv|xlsx|xls)$/i, '')
    .replace(/[^a-zA-Z0-9\s_-]+/g, '')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 64)

  const base = cleaned || `dataset_${Date.now()}`
  return `${base}.csv`
}

function escapeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return ''
  const str = String(value)
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`
  }
  return str
}

export function serializeRowsToCsv(
  columns: string[],
  rows: Array<Record<string, CellValue> | CellValue[]>,
): string {
  const headerLine = columns.map(escapeCsvCell).join(',')
  const dataLines = rows.map((row) => {
    if (Array.isArray(row)) {
      return columns.map((_, idx) => escapeCsvCell(row[idx] ?? '')).join(',')
    }
    return columns.map((col) => escapeCsvCell(row[col] ?? '')).join(',')
  })
  return [headerLine, ...dataLines].join('\n')
}

function normalizeCellValue(value: unknown): CellValue {
  if (value === null || value === undefined) return null
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return value
  }
  return String(value)
}

export async function runSaveDatasetTool(
  args: Record<string, unknown>,
  onSaveDataset?: (request: SaveDatasetRequest) => Promise<SaveDatasetReceipt>,
): Promise<ToolResultPayload> {
  if (!onSaveDataset) {
    return {
      error: 'Workspace dataset saving is not available in this context.',
    }
  }

  const title = typeof args.title === 'string' ? args.title.trim() : ''
  if (!title) {
    return { error: 'The "title" argument is required (e.g. "FamilyMart Coffee Menu").' }
  }

  const rawColumns = Array.isArray(args.columns) ? args.columns : []
  const columns = rawColumns
    .map((c) => String(c ?? '').trim())
    .filter((c) => c.length > 0)
    .slice(0, MAX_SAVE_COLS)

  if (columns.length === 0) {
    return { error: 'At least one column name is required in "columns".' }
  }

  const rawRows = Array.isArray(args.rows) ? args.rows.slice(0, MAX_SAVE_ROWS) : []
  if (rawRows.length === 0) {
    return { error: 'At least one data row is required in "rows".' }
  }

  const normalizedRows: Array<Record<string, CellValue> | CellValue[]> = rawRows.map((row) => {
    if (Array.isArray(row)) {
      return columns.map((_, idx) => normalizeCellValue(row[idx]))
    }
    if (row && typeof row === 'object') {
      const rec = row as Record<string, unknown>
      const out: Record<string, CellValue> = {}
      for (const col of columns) {
        out[col] = normalizeCellValue(rec[col])
      }
      return out
    }
    return columns.map(() => null)
  })

  const fileName = sanitizeDatasetFileName(title)
  const csvContent = serializeRowsToCsv(columns, normalizedRows)
  const sourceUrl = typeof args.sourceUrl === 'string' && args.sourceUrl.trim() ? args.sourceUrl.trim() : undefined

  const receipt = await onSaveDataset({
    title,
    fileName,
    csvContent,
    columns,
    rowCount: normalizedRows.length,
    sourceUrl,
  })

  return {
    saved: true,
    fileName: receipt.fileName,
    schemaName: receipt.schemaName,
    tableName: receipt.tableName,
    qualifiedName: `"${receipt.schemaName}"."${receipt.tableName}"`,
    rowCount: receipt.rowCount,
    columnCount: receipt.columnCount,
    note: `Saved "${receipt.fileName}" to Workspace Sources. The user can click it to Open Excel or download as CSV/XLSX, and you can immediately query it via SQL ("${receipt.schemaName}"."${receipt.tableName}") or Python.`,
  }
}
