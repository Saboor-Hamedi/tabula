import type { TableSummary } from '../../core/types'

export interface SessionFileGroup {
  key: string
  fileName: string
  tables: TableSummary[]
  sheetCount: number
  totalRows: number
}

/**
 * Groups raw DuckDB tables by their originating uploaded file (`sourceFile`).
 *
 * One multi-sheet Excel workbook (e.g. 25 sheets) becomes ONE clean file item
 * in the sidebar instead of 25 separate sub-file rows.
 */
export function groupTablesBySourceFile(
  tables: TableSummary[],
  fallbackFileName: string,
): SessionFileGroup[] {
  const userTables = (tables ?? []).filter((t) => !t.generated)
  const map = new Map<string, SessionFileGroup>()

  for (const table of userTables) {
    const fileName = (table.sourceFile || fallbackFileName || table.name).trim()
    const key = fileName.toLowerCase()
    const existing = map.get(key)
    if (existing) {
      existing.tables.push(table)
      existing.sheetCount += 1
      existing.totalRows += table.rowCount || 0
    } else {
      map.set(key, {
        key,
        fileName,
        tables: [table],
        sheetCount: 1,
        totalRows: table.rowCount || 0,
      })
    }
  }

  return Array.from(map.values())
}
