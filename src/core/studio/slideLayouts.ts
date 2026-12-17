import { stripInlineMarkdown } from '../parsing/inlineMarkdown'
import { parseMessageContent } from '../parsing/parseMessage'
import { stripPageCitationsForSlides, type SlideItem } from './studioUtils'

export type SlideLayoutType =
  | 'auto'
  | 'cover'
  | 'section-divider'
  | 'kpi-grid'
  | 'big-stat'
  | 'cards-grid'
  | 'timeline'
  | 'comparison'
  | 'quote'
  | 'split-visual'
  | 'split-visual-left'
  | 'table'
  | 'standard'

export type ResolvedLayoutKind = Exclude<SlideLayoutType, 'auto'>

export interface SlideKpiItem {
  value: string
  label: string
  detail: string
}

export interface SlideCardItem {
  number: string
  heading: string
  body: string
}

export interface SlideTimelineStep {
  step: string
  title: string
  detail: string
}

export interface SlideComparisonCol {
  heading: string
  items: string[]
}

export interface SlideQuoteData {
  quote: string
  attribution: string
}

export interface SlideBigStatData {
  value: string
  label: string
  bullets: string[]
}

export interface ResolvedSlideLayout {
  kind: ResolvedLayoutKind
  kpis: SlideKpiItem[]
  cards: SlideCardItem[]
  steps: SlideTimelineStep[]
  comparison: [SlideComparisonCol, SlideComparisonCol] | null
  quote: SlideQuoteData | null
  bigStat: SlideBigStatData | null
  introText: string
  hasTable: boolean
  hasDiagram: boolean
  hasImage: boolean
}

interface BulletEntry {
  heading: string
  body: string
  isNumbered: boolean
  raw: string
}

const KPI_VALUE_RE =
  /^([+-]?(?:[$€£¥]?\d[\d,.]*[KMBT]?%?|\d[\d,.]*\s*[x×]|\d[\d,.]*\s*[-–]\s*\d[\d,.]*%?))\s*(?:[:—–-]\s*|\s+)(.+)$/i

const TIMELINE_PREFIX_RE =
  /^(?:phase|stage|step|tier|week|month|quarter|q[1-4]|year|day|module)\s*\d*[:\s—–-]+(.+)$/i

function extractStructuredEntries(markdown: string): {
  intro: string[]
  entries: BulletEntry[]
  subGroups: Array<{ heading: string; items: string[] }>
} {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n')
  const intro: string[] = []
  const entries: BulletEntry[] = []
  const subGroups: Array<{ heading: string; items: string[] }> = []
  let activeGroup: { heading: string; items: string[] } | null = null

  for (const rawLine of lines) {
    const line = rawLine.trim()
    if (!line || /^[-*_]{3,}$/.test(line) || /^!\[[^\]]*\]\([^)]*\)$/.test(line)) continue

    const subHead = /^#{3,4}\s+(.+)$/.exec(line)
    if (subHead) {
      activeGroup = { heading: stripInlineMarkdown(subHead[1]).trim(), items: [] }
      subGroups.push(activeGroup)
      continue
    }

    const numMatch = /^(\d+)[.)]\s+(.+)$/.exec(line)
    const bulMatch = /^[-*•]\s+(.+)$/.exec(line)
    const itemContent = numMatch ? numMatch[2].trim() : bulMatch ? bulMatch[1].trim() : null

    if (itemContent) {
      if (activeGroup) {
        activeGroup.items.push(stripInlineMarkdown(itemContent).trim())
      }
      const boldLead = /^\*\*([^*]{2,72})\*\*\s*[:—–-]?\s*(.*)$/.exec(itemContent)
      if (boldLead) {
        entries.push({
          heading: stripInlineMarkdown(boldLead[1]).trim(),
          body: stripInlineMarkdown(boldLead[2]).trim(),
          isNumbered: Boolean(numMatch),
          raw: stripInlineMarkdown(itemContent).trim(),
        })
      } else {
        const colonSplit = /^([^:]{2,52}):\s+(.+)$/.exec(stripInlineMarkdown(itemContent))
        if (colonSplit) {
          entries.push({
            heading: colonSplit[1].trim(),
            body: colonSplit[2].trim(),
            isNumbered: Boolean(numMatch),
            raw: stripInlineMarkdown(itemContent).trim(),
          })
        } else {
          entries.push({
            heading: '',
            body: stripInlineMarkdown(itemContent).trim(),
            isNumbered: Boolean(numMatch),
            raw: stripInlineMarkdown(itemContent).trim(),
          })
        }
      }
      continue
    }

    // Plain bold-only subheading line like **Strengths** or **Before**
    const boldGroupOnly = /^\*\*([^*]{2,42})\*\*:?$/.exec(line)
    if (boldGroupOnly) {
      activeGroup = { heading: boldGroupOnly[1].trim(), items: [] }
      subGroups.push(activeGroup)
      continue
    }

    if (entries.length === 0 && subGroups.length === 0) {
      intro.push(stripInlineMarkdown(line).trim())
    }
  }

  return { intro, entries, subGroups }
}

function tryBuildKpis(entries: BulletEntry[]): SlideKpiItem[] {
  if (entries.length < 2 || entries.length > 4) return []
  const items: SlideKpiItem[] = []
  for (const e of entries) {
    const candidate = e.heading || e.raw
    const m = KPI_VALUE_RE.exec(candidate)
    if (m) {
      items.push({
        value: m[1].trim(),
        label: m[2].trim().slice(0, 44),
        detail: e.body || '',
      })
      continue
    }
    // Also match when heading is a label and body starts with a metric value (e.g. **Margin:** +24% YoY — ...)
    const bodyMetric = /^([+-]?(?:[$€£¥]?\d[\d,.]*%?|\d+\s*[x×]))(?:\s*[—–-]\s*|\s+)(.*)$/i.exec(
      e.body,
    )
    if (e.heading && bodyMetric) {
      items.push({
        value: bodyMetric[1].trim(),
        label: e.heading.slice(0, 44),
        detail: bodyMetric[2].trim(),
      })
      continue
    }
    return []
  }
  return items
}

function tryBuildTimeline(entries: BulletEntry[], slideTitle: string): SlideTimelineStep[] {
  if (entries.length < 3 || entries.length > 5) return []
  const numbered = entries.every((e) => e.isNumbered)
  const timelineTitled = /\b(timeline|roadmap|process|workflow|stages?|phases?|steps?|journey|progression|evolution)\b/i.test(
    slideTitle,
  )
  const phasePrefixed = entries.filter((e) => TIMELINE_PREFIX_RE.test(e.heading || e.raw)).length >= 2

  if (!numbered && !timelineTitled && !phasePrefixed) return []

  return entries.map((e, idx) => ({
    step: String(idx + 1).padStart(2, '0'),
    title: e.heading || `Step ${idx + 1}`,
    detail: e.body || e.raw,
  }))
}

function tryBuildComparison(
  subGroups: Array<{ heading: string; items: string[] }>,
  entries: BulletEntry[],
  slideTitle: string,
): [SlideComparisonCol, SlideComparisonCol] | null {
  if (subGroups.length === 2 && subGroups[0].items.length > 0 && subGroups[1].items.length > 0) {
    return [
      { heading: subGroups[0].heading, items: subGroups[0].items.slice(0, 5) },
      { heading: subGroups[1].heading, items: subGroups[1].items.slice(0, 5) },
    ]
  }
  if (
    entries.length === 2 &&
    entries.every((e) => e.heading && e.body) &&
    /\b(vs\.?|versus|compare|comparison|pros|cons|before|after|trade-?off)\b/i.test(slideTitle)
  ) {
    return [
      { heading: entries[0].heading, items: [entries[0].body] },
      { heading: entries[1].heading, items: [entries[1].body] },
    ]
  }
  return null
}

function buildCards(entries: BulletEntry[]): SlideCardItem[] {
  return entries.slice(0, 4).map((e, idx) => ({
    number: String(idx + 1).padStart(2, '0'),
    heading: e.heading || `Point ${idx + 1}`,
    body: e.body || e.raw,
  }))
}

function tryBuildQuote(markdown: string, intro: string[], entries: BulletEntry[]): SlideQuoteData | null {
  const lines = markdown
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
  const quoteLines = lines.filter((l) => l.startsWith('>')).map((l) => stripInlineMarkdown(l.replace(/^>+\s*/, '')).trim())
  if (quoteLines.length > 0) {
    const nonQuote = lines.filter((l) => !l.startsWith('>')).map((l) => stripInlineMarkdown(l).replace(/^[—–-]\s*/, '').trim())
    return {
      quote: quoteLines.join(' ').replace(/^[“"]|[”"]$/g, '').trim(),
      attribution: nonQuote[0] || '',
    }
  }
  if (intro.length > 0 && entries.length === 0) {
    const joined = intro.join(' ').trim()
    const attrMatch = /^["“]?(.+?)["”]?\s*[—–-]{1,2}\s*([^—–-]{2,60})$/.exec(joined)
    if (attrMatch) {
      return { quote: attrMatch[1].trim(), attribution: attrMatch[2].trim() }
    }
    return { quote: joined.replace(/^[“"]|[”"]$/g, ''), attribution: '' }
  }
  return null
}

function tryBuildBigStat(entries: BulletEntry[], intro: string[]): SlideBigStatData | null {
  const firstCandidate = entries[0]?.heading || entries[0]?.raw || intro[0] || ''
  const m = KPI_VALUE_RE.exec(firstCandidate)
  if (m) {
    const bullets = entries.slice(1, 5).map((e) => (e.heading && e.body ? `${e.heading}: ${e.body}` : e.raw))
    if (entries[0]?.body) {
      bullets.unshift(entries[0].body)
    }
    return {
      value: m[1].trim(),
      label: m[2].trim().slice(0, 60),
      bullets: bullets.slice(0, 4),
    }
  }
  if (entries[0]?.heading && entries[0]?.body) {
    const bm = /^([+-]?(?:[$€£¥]?\d[\d,.]*[KMBT]?%?|\d[\d,.]*\s*[x×]))(?:\s*[—–-]\s*|\s+)(.*)$/i.exec(
      entries[0].body,
    )
    if (bm) {
      const bullets = entries.slice(1, 5).map((e) => (e.heading && e.body ? `${e.heading}: ${e.body}` : e.raw))
      if (bm[2].trim()) bullets.unshift(bm[2].trim())
      return {
        value: bm[1].trim(),
        label: entries[0].heading.slice(0, 60),
        bullets: bullets.slice(0, 4),
      }
    }
  }
  return null
}

/* ── WYSIWYG Serializers (keep in-place visual edits 100% synced with Markdown & PPTX) ── */

export function serializeKpisToMarkdown(kpis: SlideKpiItem[], introText?: string): string {
  const lines: string[] = []
  if (introText?.trim()) lines.push(introText.trim(), '')
  for (const k of kpis) {
    const val = k.value.trim() || '0'
    const lbl = k.label.trim() || 'Metric'
    const det = k.detail.trim()
    lines.push(det ? `- **${val} ${lbl}** — ${det}` : `- **${val} ${lbl}**`)
  }
  return lines.join('\n')
}

export function serializeCardsToMarkdown(cards: SlideCardItem[], introText?: string): string {
  const lines: string[] = []
  if (introText?.trim()) lines.push(introText.trim(), '')
  for (const c of cards) {
    const h = c.heading.trim() || 'Key Point'
    const b = c.body.trim()
    lines.push(b ? `- **${h}**: ${b}` : `- **${h}**`)
  }
  return lines.join('\n')
}

export function serializeTimelineToMarkdown(steps: SlideTimelineStep[], introText?: string): string {
  const lines: string[] = []
  if (introText?.trim()) lines.push(introText.trim(), '')
  steps.forEach((s, i) => {
    const t = s.title.trim() || `Step ${i + 1}`
    const d = s.detail.trim()
    lines.push(d ? `${i + 1}. **${t}** — ${d}` : `${i + 1}. **${t}**`)
  })
  return lines.join('\n')
}

export function serializeComparisonToMarkdown(
  cols: [SlideComparisonCol, SlideComparisonCol],
  introText?: string,
): string {
  const lines: string[] = []
  if (introText?.trim()) lines.push(introText.trim(), '')
  cols.forEach((col, idx) => {
    if (idx > 0) lines.push('')
    lines.push(`### ${col.heading.trim() || `Option ${idx + 1}`}`)
    for (const item of col.items) {
      if (item.trim()) lines.push(`- ${item.trim()}`)
    }
  })
  return lines.join('\n')
}

export function serializeQuoteToMarkdown(data: SlideQuoteData): string {
  const q = data.quote.trim()
  const attr = data.attribution.trim()
  const lines = [`> ${q || 'Key insight or memorable quote goes here.'}`]
  if (attr) lines.push('', `— ${attr}`)
  return lines.join('\n')
}

export function serializeBigStatToMarkdown(data: SlideBigStatData): string {
  const lines = [`- **${data.value.trim() || '100%'} ${data.label.trim() || 'Key Metric'}**`]
  for (const b of data.bullets) {
    if (b.trim()) lines.push(`- ${b.trim()}`)
  }
  return lines.join('\n')
}

function extractTableEntries(blocks: ReturnType<typeof parseMessageContent>): BulletEntry[] {
  const tableBlock = blocks.find((b) => b.type === 'table')
  if (!tableBlock || tableBlock.type !== 'table') return []
  const headers = tableBlock.headers.map((h) => stripInlineMarkdown(h).trim())
  const out: BulletEntry[] = []
  for (const row of tableBlock.rows.slice(0, 6)) {
    const cells = row.map((c) => stripInlineMarkdown(c ?? '').trim())
    const heading = cells[0] || ''
    const restParts = cells
      .slice(1)
      .map((val, idx) => {
        if (!val) return ''
        const h = headers[idx + 1]
        return h ? `${h}: ${val}` : val
      })
      .filter(Boolean)
    const body = restParts.join(' · ')
    if (heading || body) {
      out.push({
        heading,
        body,
        isNumbered: false,
        raw: heading && body ? `${heading}: ${body}` : heading || body,
      })
    }
  }
  return out
}

function extractParagraphEntries(intro: string[]): BulletEntry[] {
  const joined = intro.join(' ').trim()
  if (!joined) return []
  const sentences = joined
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 4)
  if (sentences.length === 0) return []
  return sentences.slice(0, 5).map((s) => {
    const colon = /^([^:]{3,48}):\s+(.+)$/.exec(s)
    if (colon) {
      return { heading: colon[1].trim(), body: colon[2].trim(), isNumbered: false, raw: s }
    }
    const words = s.split(/\s+/)
    const lead = words.slice(0, Math.min(4, words.length)).join(' ').replace(/[,;:.!?]+$/, '')
    return { heading: lead, body: s, isNumbered: false, raw: s }
  })
}

function extractFirstNumber(text: string): { value: string; rest: string } | null {
  const m = /([+-]?(?:[$€£¥]?\d[\d,.]*[KMBT]?%?|\d[\d,.]*\s*[x×]))/i.exec(text)
  if (!m) return null
  const rest = text.replace(m[0], '').replace(/^[\s:—–-]+|[\s:—–-]+$/g, '').trim()
  return { value: m[1].trim(), rest }
}

/**
 * Analyzes a slide's content and returns the smartest editorial layout archetype
 * plus structured slot data (KPIs, cards, timeline steps, comparison columns,
 * pull quotes, big stats) used identically by both the 1280×720 web canvas
 * and native PowerPoint export.
 *
 * When a user previews/applies a template manually, slot data is ALWAYS derived
 * strictly from the current slide's real content (bullets, table rows, or prose)
 * — never fabricated placeholder text.
 */
export function analyzeSlideLayout(
  slide: SlideItem,
  slideIndex: number,
  totalSlides: number,
  prevLayout?: ResolvedLayoutKind | null,
): ResolvedSlideLayout {
  const cleanBody = stripPageCitationsForSlides(slide.bodyMarkdown || '')
  const blocks = parseMessageContent(cleanBody)
  const hasTable = blocks.some((b) => b.type === 'table')
  const hasDiagram = blocks.some((b) => b.type === 'mermaid' || b.type === 'chart')
  const hasImage = Boolean(slide.imageSrc)

  const proseMd = blocks
    .filter((b) => b.type === 'markdown')
    .map((b) => b.content)
    .join('\n\n')
  const { intro, entries, subGroups } = extractStructuredEntries(proseMd)
  const introText = intro.join(' ').trim()

  const kpis = tryBuildKpis(entries)
  const steps = tryBuildTimeline(entries, slide.title)
  const comparison = tryBuildComparison(subGroups, entries, slide.title)
  const cards = buildCards(entries)
  const quote = tryBuildQuote(proseMd, intro, entries)
  const bigStat = tryBuildBigStat(entries, intro)

  const forced = slide.layout && slide.layout !== 'auto' ? slide.layout : null
  if (forced) {
    // Derive real items strictly from THIS slide: bullets -> table rows -> paragraphs
    const tableEntries = extractTableEntries(blocks)
    const realEntries =
      entries.length > 0
        ? entries
        : tableEntries.length > 0
          ? tableEntries
          : extractParagraphEntries(intro)

    const forcedSteps: SlideTimelineStep[] =
      steps.length > 0
        ? steps
        : realEntries.slice(0, 5).map((e, i) => ({
            step: String(i + 1).padStart(2, '0'),
            title: e.heading || `Step ${i + 1}`,
            detail: e.body || e.raw,
          }))

    const half = Math.ceil(realEntries.length / 2)
    const forcedComparison: [SlideComparisonCol, SlideComparisonCol] | null =
      comparison ??
      (realEntries.length >= 2
        ? [
            {
              heading: realEntries[0].heading || slide.title || 'Group A',
              items: realEntries
                .slice(0, half)
                .map((e) => (e.heading && e.body ? `${e.heading}: ${e.body}` : e.raw)),
            },
            {
              heading: realEntries[half]?.heading || 'Additional Points',
              items: realEntries
                .slice(half)
                .map((e) => (e.heading && e.body ? `${e.heading}: ${e.body}` : e.raw)),
            },
          ]
        : null)

    const forcedKpis: SlideKpiItem[] =
      kpis.length > 0
        ? kpis
        : realEntries.slice(0, 4).map((e, i) => {
            const num = extractFirstNumber(e.raw)
            return {
              value: num ? num.value : String(i + 1).padStart(2, '0'),
              label: e.heading || num?.rest.slice(0, 42) || slide.title.slice(0, 36),
              detail: e.body || (e.heading ? '' : e.raw),
            }
          })

    const forcedCards: SlideCardItem[] =
      cards.length >= 2
        ? cards
        : realEntries.slice(0, 4).map((e, idx) => ({
            number: String(idx + 1).padStart(2, '0'),
            heading: e.heading || slide.title || `Point ${idx + 1}`,
            body: e.body || e.raw,
          }))

    const forcedQuote: SlideQuoteData | null =
      quote ??
      (realEntries.length > 0 || introText
        ? {
            quote: introText || realEntries.map((e) => e.raw).join(' '),
            attribution: slide.title || '',
          }
        : null)

    const firstNum = realEntries.length > 0 ? extractFirstNumber(realEntries[0].raw) : null
    const forcedBigStat: SlideBigStatData | null =
      bigStat ??
      (realEntries.length > 0
        ? {
            value: firstNum ? firstNum.value : String(realEntries.length),
            label: realEntries[0].heading || slide.title || 'Key Points',
            bullets: realEntries
              .slice(0, 4)
              .map((e) => (e.heading && e.body ? `${e.heading}: ${e.body}` : e.raw)),
          }
        : null)

    return {
      kind: forced,
      kpis: forcedKpis,
      cards: forcedCards,
      steps: forcedSteps,
      comparison: forcedComparison,
      quote: forcedQuote,
      bigStat: forcedBigStat,
      introText,
      hasTable,
      hasDiagram,
      hasImage,
    }
  }

  const base = {
    kpis,
    cards,
    steps,
    comparison,
    quote,
    bigStat,
    introText,
    hasTable,
    hasDiagram,
    hasImage,
  }

  // 1. Cover slide
  if (
    slideIndex === 0 &&
    totalSlides > 1 &&
    !hasTable &&
    !hasDiagram &&
    !hasImage &&
    cleanBody.length < 340
  ) {
    return { kind: 'cover', ...base }
  }

  // 2. Visual / Diagram / Image split (alternate right/left subtly if consecutive)
  if (hasDiagram || hasImage) {
    return { kind: prevLayout === 'split-visual' ? 'split-visual-left' : 'split-visual', ...base }
  }

  // 3. Table slide
  if (hasTable) {
    return { kind: 'table', ...base }
  }

  // 4. Explicit Markdown blockquote slide
  if (/^\s*>/m.test(proseMd) && quote && entries.length === 0) {
    return { kind: 'quote', ...base }
  }

  // 5. KPI Metric Grid
  if (kpis.length >= 2) {
    return { kind: 'kpi-grid', ...base }
  }

  // 6. Horizontal Timeline
  if (steps.length >= 3) {
    return { kind: 'timeline', ...base }
  }

  // 7. Side-by-Side Comparison
  if (comparison) {
    return { kind: 'comparison', ...base }
  }

  // 8. Structured Cards Grid (2–4 bold-lead points; vary with 'standard' if previous slide was already cards-grid)
  const allHaveHeadings = entries.length >= 2 && entries.length <= 4 && entries.every((e) => Boolean(e.heading))
  if (allHaveHeadings && prevLayout !== 'cards-grid') {
    return { kind: 'cards-grid', ...base }
  }

  return { kind: 'standard', ...base }
}
