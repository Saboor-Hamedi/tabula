import { describe, expect, it } from 'vitest'
import {
  cosineSimilarity,
  EMBEDDING_DIM,
  embedText,
  rankChunksHybrid,
  type SearchableChunk,
} from './embedder'
import { processPagesInWorker } from '../workers/documentClient'
import {
  chunkParsedPages,
  extractDocxXmlToPages,
  extractTopKeyTerms,
  formatDetectedPdfTables,
  healPdfHyphenation,
  joinPdfLineRuns,
  stripRepeatingPageChrome,
} from './parseDocument'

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

  it('heals kerning splits, preserves wide PDF table columns, strips repeating chrome, and heals hyphenation', () => {
    // Kerning split ("Re" + "venue") vs wide column gap ("Revenue" | "$14.2M")
    const joined = joinPdfLineRuns([
      { x: 50, width: 12, fontSize: 10, str: 'Re' },
      { x: 62.4, width: 28, fontSize: 10, str: 'venue' },
      { x: 180, width: 35, fontSize: 10, str: '$14.2M' },
      { x: 260, width: 30, fontSize: 10, str: '+24.5%' },
    ])
    expect(joined.text).toBe('Revenue | $14.2M | +24.5%')

    const tableRes = formatDetectedPdfTables([
      'Metric | Q4 | Growth',
      'Revenue | $14.2M | +24.5%',
      'Margin | 68.4% | +7.2%',
    ])
    expect(tableRes.tableCount).toBe(1)
    expect(tableRes.text).toContain('| Metric | Q4 | Growth |')
    expect(tableRes.text).toContain('| --- | --- | --- |')

    expect(healPdfHyphenation('Cloud margins are improv-\ning rapidly.')).toBe(
      'Cloud margins are improving rapidly.',
    )

    const stripped = stripRepeatingPageChrome([
      { page: 1, lines: ['CONFIDENTIAL BOARD DECK', 'First page body', 'Page 1 of 3'], headings: [] },
      { page: 2, lines: ['CONFIDENTIAL BOARD DECK', 'Second page body', 'Page 2 of 3'], headings: [] },
      { page: 3, lines: ['CONFIDENTIAL BOARD DECK', 'Third page body', 'Page 3 of 3'], headings: [] },
    ])
    expect(stripped[0].lines).toEqual(['First page body'])
    expect(stripped[2].lines).toEqual(['Third page body'])

    const terms = extractTopKeyTerms('EBITDA grew with EBITDA margin expansion and enterprise renewals and enterprise churn reduction.')
    expect(terms).toContain('ebitda')
    expect(terms).toContain('enterprise')
  })

  it('matches conceptual synonyms with 384-dim semantic expansion and processes pages via worker client', async () => {
    expect(EMBEDDING_DIM).toBe(384)
    const passage = embedText('Improving subscriber retention and lowering cancellation rates across cohorts.')
    const synonymQuery = embedText('How do we reduce customer attrition?')
    const unrelated = embedText('Office parking badge schedule and cafeteria menu.')

    expect(cosineSimilarity(passage.vector, synonymQuery.vector)).toBeGreaterThan(
      cosineSimilarity(passage.vector, unrelated.vector) + 0.12,
    )

    const workerRes = await processPagesInWorker({
      sessionId: 's-worker',
      fileKey: 'book.pdf',
      fileName: 'book.pdf',
      kind: 'pdf',
      pages: [
        { page: 1, text: '## Active Recall\n\nTesting yourself strengthens long-term memory retention.', headings: ['Active Recall'] },
      ],
      tableCount: 0,
    })
    expect(workerRes.ok).toBe(true)
    expect(workerRes.records).toHaveLength(1)
    expect(workerRes.records[0].vector).toHaveLength(384)
  })
})
