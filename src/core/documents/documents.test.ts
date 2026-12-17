import { describe, expect, it } from 'vitest'
import {
  cosineSimilarity,
  EMBEDDING_DIM,
  embedText,
  rankChunksHybrid,
  type SearchableChunk,
} from './embedder'
import { chunkParsedPages, extractDocxXmlToPages } from './parseDocument'

describe('document embedder and hybrid search', () => {
  it('produces L2-normalized 256-dim dense vectors and BM25 term frequencies', () => {
    const emb = embedText('Quarterly revenue grew 24.5% to $14.2M in Q4 2026.', 'Executive Summary')
    expect(emb.vector).toHaveLength(EMBEDDING_DIM)
    const norm = Math.sqrt(emb.vector.reduce((sum, v) => sum + v * v, 0))
    expect(norm).toBeGreaterThan(0.99)
    expect(norm).toBeLessThan(1.01)
    expect(emb.termFreqs.revenue).toBeGreaterThan(0)
    expect(emb.tokenCount).toBeGreaterThan(3)
  })

  it('ranks semantically and lexically relevant passages above unrelated ones', () => {
    const rawPassages = [
      {
        page: 1,
        heading: 'Introduction',
        text: 'This handbook covers company onboarding, office hours, and badge access policies for new hires.',
      },
      {
        page: 4,
        heading: 'Termination and Notice Period',
        text: 'Either party may terminate this Master Services Agreement with 60 days written notice. Early termination fees equal 15% of remaining contract value.',
      },
      {
        page: 7,
        heading: 'Financial Summary',
        text: 'Gross margin improved from 61.2% to 68.4% driven by cloud infrastructure optimization and annual enterprise renewals.',
      },
    ]

    const chunks: SearchableChunk[] = rawPassages.map((p, idx) => {
      const emb = embedText(p.text, p.heading)
      return {
        id: `s1::contract.pdf::${idx}`,
        sessionId: 's1',
        fileKey: 'contract.pdf',
        fileName: 'contract.pdf',
        fileType: 'pdf',
        chunkIndex: idx,
        page: p.page,
        heading: p.heading,
        text: p.text,
        charCount: p.text.length,
        wordCount: p.text.split(/\s+/).length,
        vector: emb.vector,
        termFreqs: emb.termFreqs,
        tokenCount: emb.tokenCount,
      }
    })

    const contractHits = rankChunksHybrid(chunks, 'what is the termination notice period and fee?', 3)
    expect(contractHits[0].chunk.page).toBe(4)
    expect(contractHits[0].score).toBeGreaterThan(contractHits[1].score)

    const marginHits = rankChunksHybrid(chunks, 'gross margin improvement cloud', 3)
    expect(marginHits[0].chunk.page).toBe(7)
    expect(cosineSimilarity(chunks[2].vector, embedText('gross margin cloud').vector)).toBeGreaterThan(0.1)
  })
})

describe('DOCX OOXML extraction and semantic chunking', () => {
  it('extracts headings and paragraphs from word/document.xml', () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:body>
          <w:p>
            <w:pPr><w:pStyle w:val="Heading1"/></w:pPr>
            <w:r><w:t>Annual Growth Plan</w:t></w:r>
          </w:p>
          <w:p>
            <w:r><w:t>Target expansion across Southeast Asia with 35% YoY ARR growth.</w:t></w:r>
          </w:p>
        </w:body>
      </w:document>`

    const parsed = extractDocxXmlToPages(xml)
    expect(parsed.pages).toHaveLength(1)
    expect(parsed.pages[0].headings).toContain('Annual Growth Plan')
    expect(parsed.pages[0].text).toContain('35% YoY ARR growth')

    const chunks = chunkParsedPages(parsed.pages)
    expect(chunks.length).toBeGreaterThanOrEqual(1)
    expect(chunks[0].page).toBe(1)
    expect(chunks[0].heading).toBe('Annual Growth Plan')
  })
})
