import { describe, expect, it, vi } from 'vitest'
import type { ChatMessage, Session } from '../types'
import {
  cleanReportTitle,
  sanitizePdfText,
  saveFullChatReportPdf,
} from './exportFormats'

const TINY_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII='

const SAMPLE_SESSION: Session = {
  id: 'sess-1',
  fileName: 'Q4_Financial_Review.pdf',
  fileType: 'pdf',
  fileSize: 2048,
  uploadedAt: Date.now(),
  schemaName: 's_1',
  tables: [],
  primaryTable: null,
  documents: [
    {
      key: 'q4_financial_review.pdf',
      fileName: 'Q4_Financial_Review.pdf',
      fileType: 'pdf',
      fileSize: 2048,
      uploadedAt: Date.now(),
      pageCount: 12,
      chunkCount: 24,
      wordCount: 3400,
      charCount: 19000,
      headings: ['Executive Summary'],
      preview: 'Revenue reached $14.2M.',
    },
  ],
}

describe('PDF export utilities and Save Report', () => {
  it('strips pdf/docx/doc extensions from report titles and sanitizes special unicode', () => {
    expect(cleanReportTitle('Q4_Financial_Review.pdf')).toBe('Q4 Financial Review')
    expect(cleanReportTitle('Board_Deck.docx')).toBe('Board Deck')
    expect(sanitizePdfText('Revenue → $14.2M (≥ 20% × growth) — “strong” 🚀')).toBe(
      'Revenue -> $14.2M (>= 20% x growth) - "strong" ',
    )
  })

  it('opens native file picker and writes a valid multi-message PDF with tables and images', async () => {
    let writtenBlob: Blob | null = null
    const mockClose = vi.fn().mockResolvedValue(undefined)
    const mockWrite = vi.fn().mockImplementation(async (blob: Blob) => {
      writtenBlob = blob
    })
    const mockPicker = vi.fn().mockResolvedValue({
      createWritable: async () => ({
        write: mockWrite,
        close: mockClose,
      }),
    })

    const g = globalThis as unknown as { showSaveFilePicker?: unknown }
    const prevPicker = g.showSaveFilePicker
    g.showSaveFilePicker = mockPicker

    try {
      const messages: ChatMessage[] = []
      for (let i = 0; i < 12; i++) {
        messages.push({
          id: `u-${i}`,
          role: 'user',
          content: `Question ${i + 1}: Analyze segment ${i + 1} performance.`,
          createdAt: Date.now() + i * 2,
        })
        messages.push({
          id: `a-${i}`,
          role: 'assistant',
          content: `## Segment ${i + 1} Summary\n\nGrowth reached **${(10 + i * 1.5).toFixed(1)}%** → outperforming plan.\n\n| Metric | Q3 | Q4 | Delta |\n| --- | --- | --- | --- |\n| Revenue | $1.2M | $1.5M | +25.0% |\n| Margin | 61.0% | 64.5% | +3.5% |`,
          createdAt: Date.now() + i * 2 + 1,
          ...(i === 0 ? { images: [TINY_PNG_DATA_URL] } : {}),
        })
      }

      const result = await saveFullChatReportPdf(SAMPLE_SESSION, messages)
      expect(result).toEqual({ saved: true, cancelled: false })
      expect(mockPicker).toHaveBeenCalledTimes(1)
      expect(mockWrite).toHaveBeenCalledTimes(1)
      expect(mockClose).toHaveBeenCalledTimes(1)
      expect(writtenBlob).toBeInstanceOf(Blob)
      expect((writtenBlob as unknown as Blob).size).toBeGreaterThan(1000)
      const header = await (writtenBlob as unknown as Blob).slice(0, 5).text()
      expect(header).toBe('%PDF-')
    } finally {
      g.showSaveFilePicker = prevPicker
    }
  })

  it('returns cancelled cleanly when the user dismisses the file picker', async () => {
    const abortErr = new DOMException('The user aborted a request.', 'AbortError')
    const mockPicker = vi.fn().mockRejectedValue(abortErr)

    const g = globalThis as unknown as { showSaveFilePicker?: unknown }
    const prevPicker = g.showSaveFilePicker
    g.showSaveFilePicker = mockPicker

    try {
      const result = await saveFullChatReportPdf(SAMPLE_SESSION, [
        { id: 'a-1', role: 'assistant', content: 'Hello report', createdAt: Date.now() },
      ])
      expect(result).toEqual({ saved: false, cancelled: true })
    } finally {
      g.showSaveFilePicker = prevPicker
    }
  })
})
