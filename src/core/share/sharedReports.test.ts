import { describe, expect, it } from 'vitest'
import {
  createShareableReport,
  decodeSharedReportPayload,
  deriveReportTitle,
  encodeSharedReportPayload,
  hashReportPasscode,
  type SharedReportPayload,
} from './sharedReports'

describe('sharedReports', () => {
  it('round-trips a shared report payload with optional passcode hash', async () => {
    const hash = await hashReportPasscode('secret-2026')
    const payload: SharedReportPayload = {
      id: 'abc12345',
      title: 'Q4 Coffee Margin Audit',
      datasetName: 'sales_q4.xlsx',
      content: '## Executive Summary\nRevenue grew **24.5%** across Jakarta outlets.',
      images: [],
      createdAt: 1733097600000,
      passwordHash: hash,
    }

    const encoded = encodeSharedReportPayload(payload)
    const decoded = decodeSharedReportPayload(encoded)
    expect(decoded).toEqual(payload)
    expect(await hashReportPasscode('secret-2026')).toBe(hash)
    expect(await hashReportPasscode('wrong-pass')).not.toBe(hash)
  })

  it('derives clean titles from markdown headings or dataset names', () => {
    expect(deriveReportTitle('## Indonesia Coffee Price Benchmark\nDetails...', 'sales.csv')).toBe(
      'Indonesia Coffee Price Benchmark',
    )
    expect(deriveReportTitle('Revenue was up 12%.', 'orders_2026.xlsx')).toBe(
      'orders_2026 — Analysis Report',
    )
  })

  it('produces a clean short /share/:id URL without hash payload bloat', async () => {
    const result = await createShareableReport({
      title: 'Q4 Margin Report',
      datasetName: 'sales.csv',
      content: '## Summary\n' + 'Revenue increased across all regions. '.repeat(40),
    })
    expect(result.url).toMatch(/\/share\/[a-z0-9]+$/i)
    expect(result.url).not.toContain('#r=')
    expect(result.url.length).toBeLessThan(65)
  })
})
