import { describe, expect, it } from 'vitest'
import {
  analyzeSlideLayout,
  serializeBigStatToMarkdown,
  serializeCardsToMarkdown,
  serializeQuoteToMarkdown,
} from './slideLayouts'
import type { SlideItem } from './studioUtils'

function makeSlide(title: string, bodyMarkdown: string, extra?: Partial<SlideItem>): SlideItem {
  return { index: 0, title, bodyMarkdown, speakerNotes: '', ...extra }
}

describe('analyzeSlideLayout', () => {
  it('detects KPI metric grid from numeric bold-lead bullets', () => {
    const slide = makeSlide(
      'Q4 Financial Highlights',
      [
        '- **$4.2M Revenue:** Up 28% year-over-year from enterprise expansion',
        '- **+18% Retention:** Net dollar retention hit a record high',
        '- **2.4x Pipeline:** Qualified inbound demand doubled in Q4',
      ].join('\n'),
    )
    const layout = analyzeSlideLayout(slide, 1, 6)
    expect(layout.kind).toBe('kpi-grid')
    expect(layout.kpis.length).toBe(3)
    expect(layout.kpis[0].value).toBe('$4.2M')
  })

  it('detects horizontal timeline from numbered steps', () => {
    const slide = makeSlide(
      'Implementation Roadmap',
      [
        '1. **Audit:** Baseline existing metrics and bottlenecks',
        '2. **Build:** Roll out core automation workflows',
        '3. **Scale:** Expand across regional teams',
      ].join('\n'),
    )
    const layout = analyzeSlideLayout(slide, 2, 6)
    expect(layout.kind).toBe('timeline')
    expect(layout.steps.length).toBe(3)
    expect(layout.steps[0].step).toBe('01')
  })

  it('detects 2-column comparison from paired subheadings', () => {
    const slide = makeSlide(
      'Strategy Trade-offs',
      [
        '### Option A: Self-Hosted',
        '- Full data sovereignty',
        '- Higher setup effort',
        '### Option B: Managed Cloud',
        '- Instant deployment',
        '- Lower ops overhead',
      ].join('\n'),
    )
    const layout = analyzeSlideLayout(slide, 3, 6)
    expect(layout.kind).toBe('comparison')
    expect(layout.comparison?.[0].heading).toContain('Option A')
    expect(layout.comparison?.[1].heading).toContain('Option B')
  })

  it('detects cards-grid for 3 bold-lead points and varies when previous slide was cards-grid', () => {
    const slide = makeSlide(
      'Core Pillars',
      [
        '- **Focus:** Eliminate passive rereading',
        '- **Retrieval:** Practice active recall daily',
        '- **Spacing:** Review concepts across intervals',
      ].join('\n'),
    )
    expect(analyzeSlideLayout(slide, 1, 6, null).kind).toBe('cards-grid')
    expect(analyzeSlideLayout(slide, 2, 6, 'cards-grid').kind).toBe('standard')
  })

  it('detects pull quote layout and round-trips WYSIWYG serializers', () => {
    const quoteMd = serializeQuoteToMarkdown({
      quote: 'Clarity is the ultimate form of leverage.',
      attribution: 'Editorial Principle',
    })
    const qLayout = analyzeSlideLayout(makeSlide('Key Takeaway', quoteMd), 2, 6)
    expect(qLayout.kind).toBe('quote')
    expect(qLayout.quote?.quote).toContain('Clarity')
    expect(qLayout.quote?.attribution).toBe('Editorial Principle')

    const statMd = serializeBigStatToMarkdown({
      value: '84%',
      label: 'Faster Synthesis',
      bullets: ['Automated table extraction', 'Zero manual formatting'],
    })
    const sLayout = analyzeSlideLayout(makeSlide('Impact', statMd, { layout: 'big-stat' }), 3, 6)
    expect(sLayout.kind).toBe('big-stat')
    expect(sLayout.bigStat?.value).toBe('84%')
    expect(sLayout.bigStat?.bullets.length).toBe(2)

    const cardsMd = serializeCardsToMarkdown([
      { number: '01', heading: 'Design', body: 'Cohesive palettes' },
      { number: '02', heading: 'Speed', body: 'Instant in-place edits' },
    ])
    const cLayout = analyzeSlideLayout(makeSlide('Highlights', cardsMd), 1, 6)
    expect(cLayout.kind).toBe('cards-grid')
    expect(cLayout.cards.length).toBe(2)
  })

  it('transforms table slide rows into real template slots with zero placeholder text', () => {
    const tableSlide = makeSlide(
      'Regional Revenue',
      [
        '| Region | Q3 | Q4 |',
        '| --- | --- | --- |',
        '| North America | $2.1M | $2.8M |',
        '| Europe | $1.4M | $1.9M |',
        '| APAC | $0.9M | $1.3M |',
      ].join('\n'),
      { layout: 'timeline' },
    )
    const layout = analyzeSlideLayout(tableSlide, 2, 5)
    expect(layout.kind).toBe('timeline')
    expect(layout.steps.length).toBe(3)
    expect(layout.steps[0].title).toBe('North America')
    expect(layout.steps[0].detail).toContain('$2.1M')
    expect(layout.steps[0].detail).not.toContain('Define scope')
  })
})
