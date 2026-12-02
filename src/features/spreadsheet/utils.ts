import * as XLSX from 'xlsx'
import type { ColumnProfileStats, SelectionRange, SelectionSummary, StaticSheetData } from './types'

/** Converts a 0-based column index to Excel-style column letters (0 -> A, 26 -> AA). */
export function toExcelColumnLetter(index: number): string {
  let n = index
  let result = ''
  while (n >= 0) {
    result = String.fromCharCode((n % 26) + 65) + result
    n = Math.floor(n / 26) - 1
  }
  return result
}

export function formatCellRef(rowIndex: number, colIndex: number): string {
  return `${toExcelColumnLetter(colIndex)}${rowIndex + 1}`
}

export function normalizeRange(range: SelectionRange) {
  return {
    minRow: Math.min(range.start.row, range.end.row),
    maxRow: Math.max(range.start.row, range.end.row),
    minCol: Math.min(range.start.col, range.end.col),
    maxCol: Math.max(range.start.col, range.end.col),
  }
}

export function formatRangeLabel(range: SelectionRange | null): string {
  if (!range) return 'A1'
  const { minRow, maxRow, minCol, maxCol } = normalizeRange(range)
  const startRef = formatCellRef(minRow, minCol)
  if (minRow === maxRow && minCol === maxCol) return startRef
  return `${startRef}:${formatCellRef(maxRow, maxCol)}`
}

/** Parses a CSV string cleanly using SheetJS so quoted commas/newlines stay intact. */
export function parseCsvToGrid(csv: string): { headers: string[]; rows: string[][] } {
  if (!csv || !csv.trim()) return { headers: [], rows: [] }
  const wb = XLSX.read(csv, { type: 'string', raw: true })
  const firstSheetName = wb.SheetNames[0]
  if (!firstSheetName) return { headers: [], rows: [] }
  const sheet = wb.Sheets[firstSheetName]
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' })
  if (matrix.length === 0) return { headers: [], rows: [] }

  const headers = matrix[0].map((cell, idx) => {
    const str = cell === null || cell === undefined ? '' : String(cell).trim()
    return str || `Column ${idx + 1}`
  })
  const rows = matrix.slice(1).map((row) =>
    headers.map((_h, colIdx) => {
      const val = row[colIdx]
      return val === null || val === undefined ? '' : String(val)
    }),
  )
  return { headers, rows }
}

function sanitizeSheetName(name: string, used: Set<string>): string {
  // Excel sheet names must be <= 31 chars and omit \ / ? * [ ] :
  const base = (name || 'Sheet1')
    .replace(/[\\/?*[\]:]/g, '_')
    .trim()
    .slice(0, 31) || 'Sheet'
  let candidate = base
  let counter = 2
  while (used.has(candidate.toLowerCase())) {
    const suffix = `_${counter}`
    candidate = `${base.slice(0, 31 - suffix.length)}${suffix}`
    counter += 1
  }
  used.add(candidate.toLowerCase())
  return candidate
}

const NON_SUMMABLE_HEADER_RE =
  /(?:^|[_\s-])(id|code|sku|zip|postal|phone|tel|year|month|day|week|quarter|rank|index|no|num|number|lat|lng|lon|longitude|latitude|pct|percent|rate|ratio)(?:$|[_\s-])/i

function escapeExcelSheetRef(sheetName: string): string {
  return `'${sheetName.replace(/'/g, "''")}'`
}

function coerceExcelCell(value: string): { v: string | number | boolean; z?: string } {
  const trimmed = value.trim()
  if (!trimmed) return { v: '' }

  // Percentage strings like "24.5%"
  if (/^-?\d+(\.\d+)?%$/.test(trimmed)) {
    const pct = Number(trimmed.slice(0, -1))
    if (Number.isFinite(pct)) return { v: pct / 100, z: '0.0%' }
  }

  // Plain or comma-separated numbers like "1,250.50" or "-42"
  const plainNum = trimmed.replace(/,/g, '')
  if (/^-?\d+(\.\d+)?$/.test(plainNum)) {
    const num = Number(plainNum)
    if (Number.isFinite(num) && Math.abs(num) < 1e15) {
      const hasDecimals = plainNum.includes('.')
      return { v: num, z: hasDecimals ? '#,##0.00' : '#,##0' }
    }
  }

  // Currency-prefixed numbers like "$1,250.00" or "Rp 45,000"
  const currencyMatch = /^([$€£¥])\s*(-?\d[\d,]*(?:\.\d+)?)$/.exec(trimmed)
  if (currencyMatch) {
    const sym = currencyMatch[1]
    const num = Number(currencyMatch[2].replace(/,/g, ''))
    if (Number.isFinite(num) && Math.abs(num) < 1e15) {
      return { v: num, z: `${sym}#,##0.00` }
    }
  }

  return { v: value }
}

function detectSummableColumns(headers: string[], rows: string[][]): number[] {
  if (rows.length < 2) return []
  const sampleLimit = Math.min(rows.length, 300)
  const summable: number[] = []

  for (let cIdx = 0; cIdx < headers.length; cIdx++) {
    const header = headers[cIdx] ?? ''
    if (NON_SUMMABLE_HEADER_RE.test(header)) continue

    let nonEmpty = 0
    let numeric = 0
    for (let r = 0; r < sampleLimit; r++) {
      const raw = (rows[r]?.[cIdx] ?? '').trim()
      if (!raw || raw === '—' || raw.toLowerCase() === 'null') continue
      nonEmpty += 1
      const coerced = coerceExcelCell(raw)
      if (typeof coerced.v === 'number') numeric += 1
    }

    if (nonEmpty >= 2 && numeric / nonEmpty >= 0.75) {
      summable.push(cIdx)
    }
  }

  return summable
}

export interface ExportXlsxOptions {
  /** Include an auto-generated Executive Summary sheet with live cross-sheet formulas. Default: true. */
  includeSummary?: boolean
  /** Append live Total (=SUM) and Average (=AVERAGE) formula rows to each data sheet. Default: true. */
  includeFormulas?: boolean
}

/**
 * Builds a production-grade multi-sheet Excel workbook with live formulas
 * (`SUM`, `AVERAGE`, `MIN`, `MAX`, `COUNTA`), frozen header rows, auto-filters,
 * number formatting, and an auto-generated `Executive Summary` tab.
 */
export function buildFormulaWorkbook(
  sheets: StaticSheetData[],
  options: ExportXlsxOptions = {},
): XLSX.WorkBook {
  const { includeSummary = true, includeFormulas = true } = options
  const wb = XLSX.utils.book_new()
  const usedNames = new Set<string>()
  if (includeSummary && sheets.some((s) => s.headers.length > 0)) {
    usedNames.add('executive summary')
  }

  const builtDataSheets: Array<{
    safeName: string
    ws: XLSX.WorkSheet
    rowCount: number
    colCount: number
    headers: string[]
    summableCols: number[]
  }> = []

  for (const sheetData of sheets) {
    const safeName = sanitizeSheetName(sheetData.name, usedNames)
    const headers = sheetData.headers
    const dataRowCount = sheetData.rows.length
    const summableCols = includeFormulas ? detectSummableColumns(headers, sheetData.rows) : []
    const summableSet = new Set(summableCols)

    const ws: XLSX.WorkSheet = {}
    const colCount = headers.length

    // Header row (row 0 -> Excel row 1)
    headers.forEach((h, cIdx) => {
      const ref = formatCellRef(0, cIdx)
      ws[ref] = { t: 's', v: h }
    })

    // Data rows (row 1..dataRowCount -> Excel rows 2..dataRowCount+1)
    for (let r = 0; r < dataRowCount; r++) {
      const row = sheetData.rows[r] ?? []
      for (let cIdx = 0; cIdx < colCount; cIdx++) {
        const coerced = coerceExcelCell(row[cIdx] ?? '')
        const ref = formatCellRef(r + 1, cIdx)
        if (typeof coerced.v === 'number') {
          ws[ref] = coerced.z ? { t: 'n', v: coerced.v, z: coerced.z } : { t: 'n', v: coerced.v }
        } else if (typeof coerced.v === 'boolean') {
          ws[ref] = { t: 'b', v: coerced.v }
        } else {
          ws[ref] = { t: 's', v: coerced.v }
        }
      }
    }

    let finalRowCount = dataRowCount + 1

    // Live Excel formula footer rows: Total (=SUM) and Average (=AVERAGE)
    if (includeFormulas && dataRowCount >= 2 && summableCols.length > 0 && colCount > 0) {
      const totalRowIdx = dataRowCount + 1 // 0-based
      const avgRowIdx = dataRowCount + 2
      const excelFirstDataRow = 2
      const excelLastDataRow = dataRowCount + 1

      // Place "Total" / "Average" labels in the first non-summable column (usually col 0)
      const labelCol = headers.findIndex((_h, idx) => !summableSet.has(idx))
      if (labelCol >= 0) {
        ws[formatCellRef(totalRowIdx, labelCol)] = { t: 's', v: 'Total' }
        ws[formatCellRef(avgRowIdx, labelCol)] = { t: 's', v: 'Average' }
      }

      for (const cIdx of summableCols) {
        const colLetter = toExcelColumnLetter(cIdx)
        const range = `${colLetter}${excelFirstDataRow}:${colLetter}${excelLastDataRow}`
        ws[formatCellRef(totalRowIdx, cIdx)] = {
          t: 'n',
          f: `SUM(${range})`,
          z: '#,##0.00',
        }
        ws[formatCellRef(avgRowIdx, cIdx)] = {
          t: 'n',
          f: `AVERAGE(${range})`,
          z: '#,##0.00',
        }
      }

      finalRowCount = dataRowCount + 3
    }

    if (colCount > 0) {
      const lastCol = toExcelColumnLetter(colCount - 1)
      ws['!ref'] = `A1:${lastCol}${Math.max(finalRowCount, 1)}`
      // AutoFilter covers only the raw data rows (excluding formula footer rows)
      ws['!autofilter'] = { ref: `A1:${lastCol}${Math.max(dataRowCount + 1, 1)}` }
      // Freeze the header row for Excel / LibreOffice / Google Sheets
      ;(ws as Record<string, unknown>)['!views'] = [{ state: 'frozen', ySplit: 1 }]
      // Auto-size columns cleanly (capped between 10 and 48 chars)
      ws['!cols'] = headers.map((header, cIdx) => {
        let maxLen = header.length
        const sampleLimit = Math.min(dataRowCount, 250)
        for (let r = 0; r < sampleLimit; r++) {
          const cellLen = (sheetData.rows[r]?.[cIdx] ?? '').length
          if (cellLen > maxLen) maxLen = cellLen
        }
        return { wch: Math.min(Math.max(maxLen + 3, 10), 48) }
      })
    }

    builtDataSheets.push({
      safeName,
      ws,
      rowCount: dataRowCount,
      colCount,
      headers,
      summableCols,
    })
  }

  // Build auto-generated Executive Summary tab with live cross-sheet Excel formulas
  if (includeSummary && builtDataSheets.some((s) => s.colCount > 0)) {
    const summaryHeaders = ['Sheet', 'Rows', 'Columns', 'Key Metric', 'Total', 'Average', 'Min', 'Max']
    const summaryWs: XLSX.WorkSheet = {}
    summaryHeaders.forEach((h, cIdx) => {
      summaryWs[formatCellRef(0, cIdx)] = { t: 's', v: h }
    })

    let summaryRowIdx = 1
    for (const ds of builtDataSheets) {
      const sheetRef = escapeExcelSheetRef(ds.safeName)
      const dataLastExcelRow = Math.max(ds.rowCount + 1, 2)
      const metricsToSummarize = ds.summableCols.length > 0 ? ds.summableCols.slice(0, 4) : [-1]

      for (const mColIdx of metricsToSummarize) {
        summaryWs[formatCellRef(summaryRowIdx, 0)] = { t: 's', v: ds.safeName }
        summaryWs[formatCellRef(summaryRowIdx, 1)] =
          ds.rowCount > 0
            ? { t: 'n', f: `COUNTA(${sheetRef}!A2:A${dataLastExcelRow})`, z: '#,##0' }
            : { t: 'n', v: 0, z: '#,##0' }
        summaryWs[formatCellRef(summaryRowIdx, 2)] = { t: 'n', v: ds.colCount, z: '#,##0' }

        if (mColIdx >= 0 && ds.rowCount > 0) {
          const colLetter = toExcelColumnLetter(mColIdx)
          const range = `${sheetRef}!${colLetter}2:${colLetter}${dataLastExcelRow}`
          summaryWs[formatCellRef(summaryRowIdx, 3)] = { t: 's', v: ds.headers[mColIdx] ?? colLetter }
          summaryWs[formatCellRef(summaryRowIdx, 4)] = { t: 'n', f: `SUM(${range})`, z: '#,##0.00' }
          summaryWs[formatCellRef(summaryRowIdx, 5)] = { t: 'n', f: `AVERAGE(${range})`, z: '#,##0.00' }
          summaryWs[formatCellRef(summaryRowIdx, 6)] = { t: 'n', f: `MIN(${range})`, z: '#,##0.00' }
          summaryWs[formatCellRef(summaryRowIdx, 7)] = { t: 'n', f: `MAX(${range})`, z: '#,##0.00' }
        } else {
          summaryWs[formatCellRef(summaryRowIdx, 3)] = { t: 's', v: '—' }
          summaryWs[formatCellRef(summaryRowIdx, 4)] = { t: 's', v: '—' }
          summaryWs[formatCellRef(summaryRowIdx, 5)] = { t: 's', v: '—' }
          summaryWs[formatCellRef(summaryRowIdx, 6)] = { t: 's', v: '—' }
          summaryWs[formatCellRef(summaryRowIdx, 7)] = { t: 's', v: '—' }
        }
        summaryRowIdx += 1
      }
    }

    summaryWs['!ref'] = `A1:H${summaryRowIdx}`
    ;(summaryWs as Record<string, unknown>)['!views'] = [{ state: 'frozen', ySplit: 1 }]
    summaryWs['!cols'] = [
      { wch: 24 },
      { wch: 12 },
      { wch: 11 },
      { wch: 22 },
      { wch: 16 },
      { wch: 16 },
      { wch: 14 },
      { wch: 14 },
    ]
    XLSX.utils.book_append_sheet(wb, summaryWs, 'Executive Summary')
  }

  for (const ds of builtDataSheets) {
    XLSX.utils.book_append_sheet(wb, ds.ws, ds.safeName)
  }

  return wb
}

/** Builds and downloads a real multi-sheet Excel (.xlsx) file with live formulas & Executive Summary. */
export function exportSheetsToXlsx(
  fileName: string,
  sheets: StaticSheetData[],
  options?: ExportXlsxOptions,
): void {
  const wb = buildFormulaWorkbook(sheets, options)
  const outName = fileName.toLowerCase().endsWith('.xlsx') ? fileName : `${fileName}.xlsx`
  XLSX.writeFile(wb, outName)
}

function parseSortableNumber(raw: string): number | null {
  const cleaned = raw.trim().replace(/^[$€£₨¥]/, '').replace(/,/g, '').replace(/%$/, '')
  if (!cleaned || !/^-?\d+(\.\d+)?([eE][+-]?\d+)?$/.test(cleaned)) return null
  const num = Number(cleaned)
  return Number.isFinite(num) ? num : null
}

/** Smart Excel comparator: empty cells always sink last; numeric & date values sort naturally. */
export function compareCells(aRaw: string, bRaw: string, direction: 'asc' | 'desc'): number {
  const a = (aRaw ?? '').trim()
  const b = (bRaw ?? '').trim()
  const aEmpty = a === '' || a === '—' || a.toLowerCase() === 'null'
  const bEmpty = b === '' || b === '—' || b.toLowerCase() === 'null'

  if (aEmpty && bEmpty) return 0
  if (aEmpty) return 1
  if (bEmpty) return -1

  const aNum = parseSortableNumber(a)
  const bNum = parseSortableNumber(b)
  let cmp = 0
  if (aNum !== null && bNum !== null) {
    cmp = aNum - bNum
  } else {
    cmp = a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
  }
  return direction === 'asc' ? cmp : -cmp
}

/** Computes Excel-style bottom-bar selection math over a rectangular range of cells. */
export function computeSelectionSummary(
  rows: string[][],
  range: SelectionRange | null,
): SelectionSummary {
  if (!range || rows.length === 0) {
    return { cellCount: 0, numericCount: 0, sum: 0, avg: 0, min: 0, max: 0 }
  }
  const { minRow, maxRow, minCol, maxCol } = normalizeRange(range)
  let cellCount = 0
  let numericCount = 0
  let sum = 0
  let min = Infinity
  let max = -Infinity

  for (let r = minRow; r <= maxRow && r < rows.length; r++) {
    const row = rows[r]
    if (!row) continue
    for (let c = minCol; c <= maxCol; c++) {
      const val = (row[c] ?? '').trim()
      if (!val || val === '—') continue
      cellCount += 1
      const num = parseSortableNumber(val)
      if (num !== null) {
        numericCount += 1
        sum += num
        if (num < min) min = num
        if (num > max) max = num
      }
    }
  }

  return {
    cellCount,
    numericCount,
    sum,
    avg: numericCount > 0 ? sum / numericCount : 0,
    min: numericCount > 0 ? min : 0,
    max: numericCount > 0 ? max : 0,
  }
}

/** Profiles a column for the Excel Column Statistics sidebar. */
export function profileColumnValues(
  columnName: string,
  rows: string[][],
  colIndex: number,
): ColumnProfileStats {
  let nonNullCount = 0
  let nullCount = 0
  let numericCount = 0
  let sum = 0
  let minNum = Infinity
  let maxNum = -Infinity
  let minStr: string | null = null
  let maxStr: string | null = null
  const freq = new Map<string, number>()

  for (const row of rows) {
    const raw = (row[colIndex] ?? '').trim()
    if (!raw || raw === '—' || raw.toLowerCase() === 'null') {
      nullCount += 1
      continue
    }
    nonNullCount += 1
    freq.set(raw, (freq.get(raw) ?? 0) + 1)

    const num = parseSortableNumber(raw)
    if (num !== null) {
      numericCount += 1
      sum += num
      if (num < minNum) minNum = num
      if (num > maxNum) maxNum = num
    }
    if (minStr === null || raw.localeCompare(minStr) < 0) minStr = raw
    if (maxStr === null || raw.localeCompare(maxStr) > 0) maxStr = raw
  }

  const isMostlyNumeric = nonNullCount > 0 && numericCount / nonNullCount >= 0.7
  const topValues = Array.from(freq.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([value, count]) => ({ value, count }))

  return {
    columnName,
    totalCount: rows.length,
    nonNullCount,
    nullCount,
    distinctCount: freq.size,
    numericCount,
    min: isMostlyNumeric && numericCount > 0 ? String(minNum) : minStr,
    max: isMostlyNumeric && numericCount > 0 ? String(maxNum) : maxStr,
    mean: isMostlyNumeric && numericCount > 0 ? sum / numericCount : null,
    topValues,
  }
}
