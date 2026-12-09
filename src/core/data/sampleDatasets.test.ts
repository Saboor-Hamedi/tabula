import { describe, expect, it } from 'vitest'
import { BUSINESS_PLAYBOOKS } from '../agent/playbooks'
import { buildSampleDatasetFile, SAMPLE_DATASETS } from './sampleDatasets'

describe('sampleDatasets', () => {
  it('provides well-formed CSV sample datasets with consistent columns', () => {
    expect(SAMPLE_DATASETS.length).toBeGreaterThanOrEqual(3)
    for (const sample of SAMPLE_DATASETS) {
      const lines = sample.csv.trim().split('\n')
      expect(lines.length).toBeGreaterThan(10)
      const headerCount = lines[0].split(',').length
      expect(headerCount).toBeGreaterThanOrEqual(6)
      for (const row of lines.slice(1)) {
        expect(row.split(',').length).toBe(headerCount)
      }
    }
  })

  it('builds a valid File object for each sample dataset', async () => {
    for (const sample of SAMPLE_DATASETS) {
      const file = buildSampleDatasetFile(sample.id)
      expect(file.name).toBe(sample.fileName)
      expect(file.type).toContain('text/csv')
      const content = await file.text()
      expect(content.length).toBeGreaterThan(100)
    }
  })
})

describe('BUSINESS_PLAYBOOKS', () => {
  it('includes Market Trend Radar and Executive Board Brief with non-empty prompts', () => {
    const ids = BUSINESS_PLAYBOOKS.map((p) => p.id)
    expect(ids).toContain('market-trend-radar')
    expect(ids).toContain('executive-board-brief')
    for (const playbook of BUSINESS_PLAYBOOKS) {
      const prompt = playbook.buildPrompt({ fileName: 'sales.csv', tableCount: 2 })
      expect(prompt.trim().length).toBeGreaterThan(40)
    }
  })
})
