import { describe, expect, it } from 'vitest'
import {
  computeProportionalColWidths,
  fitImageBoxInInches,
  paginateProseLines,
  paginateTableRows,
  parseProseLines,
} from './exportPptx'

describe('exportPptx layout helpers', () => {
  it('computes proportional column widths that sum to totalWidth and favor wider text columns', () => {
    const headers = ['#', 'Metric', 'Detailed Business Impact & Notes']
    const rows = [
      ['1', 'Margin', 'Expanded 240 bps due to lower fulfillment costs and higher retention across Q4'],
      ['2', 'CAC', 'Reduced 18% after shifting paid acquisition toward organic referrals'],
    ]
    const widths = computeProportionalColWidths(headers, rows, 11.73)
    expect(widths.length).toBe(3)
    const sum = widths.reduce((a, b) => a + b, 0)
    expect(Math.abs(sum - 11.73)).toBeLessThan(0.02)
    // Wide narrative column must get significantly more width than '#'
    expect(widths[2]).toBeGreaterThan(widths[0] * 2)
  })

  it('paginates long tables into multiple slides without dropping any rows', () => {
    const headers = ['Region', 'Revenue', 'Growth', 'Notes']
    const rows = Array.from({ length: 24 }, (_, i) => [
      `Region ${i + 1}`,
      `$${(i + 1) * 120}k`,
      `+${i + 5}%`,
      'Consistent quarter-over-quarter expansion driven by enterprise accounts',
    ])
    const colW = computeProportionalColWidths(headers, rows, 11.73)
    const pages = paginateTableRows(headers, rows, colW, 10.5, 4.75)

    expect(pages.length).toBeGreaterThan(1)
    const totalRows = pages.reduce((acc, p) => acc + p.length, 0)
    expect(totalRows).toBe(24)
  })

  it('paginates long bullet lists into multiple slides so text never overflows', () => {
    const md = Array.from(
      { length: 22 },
      (_, i) =>
        `- **Point ${i + 1}:** Detailed strategic takeaway explaining the measurable impact on conversion, retention, and long-term operational efficiency across key segments.`,
    ).join('\n')
    const lines = parseProseLines(md)
    const pages = paginateProseLines(lines, 11.73, 14, 4.75)

    expect(pages.length).toBeGreaterThan(1)
    const totalLines = pages.reduce((acc, p) => acc + p.length, 0)
    expect(totalLines).toBe(22)
  })

  it('preserves exact aspect ratio for tall vertical flowcharts inside wide PowerPoint boxes', () => {
    const fitted = fitImageBoxInInches(300, 600, 1.1, 1.66, 11.13, 4.9)
    expect(fitted.h).toBeCloseTo(4.9, 2)
    expect(fitted.w).toBeCloseTo(2.45, 2)
    // Centered horizontally inside [1.1, 12.23]
    expect(fitted.x).toBeGreaterThan(5.0)
  })
})
