import { describe, expect, it } from 'vitest'
import { groupTablesBySourceFile } from './sessionFileGroups'

describe('groupTablesBySourceFile', () => {
  it('collapses 25 Excel sheets from one workbook into a single file group', () => {
    const sheets = Array.from({ length: 25 }, (_, i) => ({
      name: `Sheet_${i + 1}`,
      rowCount: 10,
      columnCount: 5,
      sourceFile: 'Grade 3B Native Report -.xlsx',
    }))

    const groups = groupTablesBySourceFile(sheets, 'Grade 3B Native Report -.xlsx')
    expect(groups).toHaveLength(1)
    expect(groups[0].fileName).toBe('Grade 3B Native Report -.xlsx')
    expect(groups[0].sheetCount).toBe(25)
    expect(groups[0].totalRows).toBe(250)
  })

  it('keeps distinct uploaded files separate and ignores generated tables', () => {
    const groups = groupTablesBySourceFile(
      [
        { name: 'sheet_1', rowCount: 40, columnCount: 4, sourceFile: 'report_a.xlsx' },
        { name: 'sheet_2', rowCount: 60, columnCount: 4, sourceFile: 'report_a.xlsx' },
        { name: 'sales', rowCount: 120, columnCount: 6, sourceFile: 'sales.csv' },
        { name: 'summary', rowCount: 5, columnCount: 2, sourceFile: 'summary.csv', generated: true },
      ],
      'report_a.xlsx',
    )

    expect(groups).toHaveLength(2)
    expect(groups[0].fileName).toBe('report_a.xlsx')
    expect(groups[0].sheetCount).toBe(2)
    expect(groups[1].fileName).toBe('sales.csv')
    expect(groups[1].sheetCount).toBe(1)
  })
})
