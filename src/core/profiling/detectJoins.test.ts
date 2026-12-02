import { describe, expect, it } from 'vitest'
import type { DatasetDigest } from '../types'
import { detectCrossTableJoins, formatDetectedJoinsForPrompt } from './detectJoins'

describe('detectCrossTableJoins', () => {
  it('detects exact-name SKU and semantic ID-alias joins across multiple files', () => {
    const digest: DatasetDigest = {
      tables: [
        {
          name: 'orders',
          rowCount: 120,
          columns: [
            { name: 'order_id', type: 'VARCHAR', distinctCount: 120, topValues: ['O-1', 'O-2'] },
            { name: 'sku', type: 'VARCHAR', distinctCount: 15, topValues: ['COF-01', 'COF-02', 'TEA-01'] },
            { name: 'customer_id', type: 'INTEGER', distinctCount: 40, topValues: ['101', '102'] },
            { name: 'revenue', type: 'DOUBLE', distinctCount: 80, topValues: ['45000', '32000'] },
          ],
        },
        {
          name: 'inventory',
          rowCount: 20,
          columns: [
            { name: 'sku', type: 'VARCHAR', distinctCount: 20, topValues: ['COF-01', 'COF-02', 'TEA-01'] },
            { name: 'stock_on_hand', type: 'INTEGER', distinctCount: 18, topValues: ['50', '12'] },
            { name: 'revenue', type: 'DOUBLE', distinctCount: 15, topValues: ['45000', '32000'] },
          ],
        },
        {
          name: 'customers',
          rowCount: 40,
          columns: [
            { name: 'id', type: 'INTEGER', distinctCount: 40, topValues: ['101', '102'] },
            { name: 'city', type: 'VARCHAR', distinctCount: 5, topValues: ['Jakarta', 'Bandung'] },
          ],
        },
      ],
    }

    const joins = detectCrossTableJoins(digest)
    expect(joins.some((j) => j.leftTable === 'orders' && j.rightTable === 'inventory' && j.leftColumn === 'sku')).toBe(
      true,
    )
    expect(
      joins.some(
        (j) =>
          j.leftTable === 'orders' &&
          j.rightTable === 'customers' &&
          j.leftColumn === 'customer_id' &&
          j.rightColumn === 'id',
      ),
    ).toBe(true)
    // Should never propose joining on numeric metric columns like `revenue`
    expect(joins.some((j) => j.leftColumn === 'revenue' || j.rightColumn === 'revenue')).toBe(false)

    const promptBlock = formatDetectedJoinsForPrompt(joins)
    expect(promptBlock).toContain('Detected Cross-Table Join Keys')
    expect(promptBlock).toContain('orders.sku')
  })

  it('returns empty array when fewer than 2 tables are present', () => {
    expect(detectCrossTableJoins({ tables: [] })).toEqual([])
    expect(
      detectCrossTableJoins({
        tables: [{ name: 'only_one', rowCount: 10, columns: [] }],
      }),
    ).toEqual([])
  })
})
