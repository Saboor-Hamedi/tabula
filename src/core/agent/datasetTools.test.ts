import { describe, expect, it, vi } from 'vitest'
import { buildCapabilitiesPrompt, LUMINA_CAPABILITIES } from './capabilities'
import {
  runSaveDatasetTool,
  sanitizeDatasetFileName,
  serializeRowsToCsv,
} from './datasetTools'

describe('datasetTools', () => {
  it('sanitizes dataset titles into clean CSV filenames', () => {
    expect(sanitizeDatasetFileName('FamilyMart Indonesia: Coffee Menu!')).toBe(
      'FamilyMart_Indonesia_Coffee_Menu.csv',
    )
    expect(sanitizeDatasetFileName('competitor_prices.xlsx')).toBe('competitor_prices.csv')
  })

  it('serializes object and array rows into RFC-4180 CSV', () => {
    const csv = serializeRowsToCsv(
      ['Product', 'Price_IDR', 'Notes'],
      [
        { Product: 'Kopi Susu Keluarga', Price_IDR: 18000, Notes: 'Best seller, "iced"' },
        ['Chronicle Latte', 24000, 'Single origin'],
      ],
    )
    expect(csv).toBe(
      'Product,Price_IDR,Notes\nKopi Susu Keluarga,18000,"Best seller, ""iced"""\nChronicle Latte,24000,Single origin',
    )
  })

  it('invokes onSaveDataset and returns qualified DuckDB table info', async () => {
    const onSaveDataset = vi.fn(async (req) => ({
      sessionId: 'sess_new',
      fileName: req.fileName,
      schemaName: 's_sess_new',
      tableName: 'familymart_menu',
      rowCount: req.rowCount,
      columnCount: req.columns.length,
    }))

    const res = await runSaveDatasetTool(
      {
        title: 'FamilyMart Menu',
        columns: ['Drink', 'Price'],
        rows: [
          ['Kopi Susu', 18000],
          ['Americano', 15000],
        ],
      },
      onSaveDataset,
    )

    expect(onSaveDataset).toHaveBeenCalledOnce()
    expect(res.saved).toBe(true)
    expect(res.fileName).toBe('FamilyMart_Menu.csv')
    expect(res.qualifiedName).toBe('"s_sess_new"."familymart_menu"')
  })
})

describe('capabilities registry', () => {
  it('includes all core Lumina Tabula workspace capabilities', () => {
    const prompt = buildCapabilitiesPrompt()
    expect(LUMINA_CAPABILITIES.length).toBeGreaterThanOrEqual(7)
    expect(prompt).toContain('DuckDB-WASM')
    expect(prompt).toContain('Pyodide')
    expect(prompt).toContain('search_web')
    expect(prompt).toContain('scrape_website')
    expect(prompt).toContain('save_dataset')
    expect(prompt).toContain('Open Excel')
  })
})
