import { describe, expect, it } from 'vitest'
import {
  createShareableReport,
  decodeSharedReportPayload,
  deriveReportTitle,
  encodeSharedReportPayload,
  formatExecutiveBrief,
  getPublicShareUrl,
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

  it('formats a clean Slack/Email executive brief without raw code blocks or tables', () => {
    const brief = formatExecutiveBrief({
      title: 'Q1 Sales & Margin Audit',
      datasetName: 'sales_q1.xlsx',
      content: [
        '## Executive Summary',
        'Total revenue reached **$1.42M** (+18% QoQ) while gross margin held steady at 41.2%.',
        '```mermaid',
        'graph TD; A-->B;',
        '```',
        '| Region | Revenue |',
        '| --- | --- |',
        '| North | 500000 |',
        '- North region grew **26%** led by ergonomic desks.',
        '- Discounting on accessories compressed margin by 3.1 pts.',
      ].join('\n'),
      url: getPublicShareUrl('abc12345'),
    })

    expect(brief).toContain('Q1 Sales & Margin Audit')
    expect(brief).toContain('Source: sales_q1.xlsx')
    expect(brief).toContain('Key Takeaways:')
    expect(brief).toContain('• North region grew 26% led by ergonomic desks.')
    expect(brief).not.toContain('mermaid')
    expect(brief).not.toContain('| Region |')
    expect(brief).toContain('https://www.luminatabula.com/share/abc12345')
  })
})
