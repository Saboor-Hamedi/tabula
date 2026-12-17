import { memo, type ReactNode } from 'react'
import {
  serializeBigStatToMarkdown,
  serializeCardsToMarkdown,
  serializeComparisonToMarkdown,
  serializeKpisToMarkdown,
  serializeQuoteToMarkdown,
  serializeTimelineToMarkdown,
  type ResolvedSlideLayout,
} from '../../../core/studio/slideLayouts'
import { isSafeSlideImageSrc } from '../../../core/studio/slideSecurity'
import type { ContentBlock } from '../../../core/types'
import { ContentBlocks } from '../../render/ContentBlocks'

export interface SlideLayoutCanvasProps {
  layout: ResolvedSlideLayout
  blocks: ContentBlock[]
  imageSrc?: string
  title: string
  editMode?: boolean
  onChangeMarkdown?: (nextMarkdown: string) => void
  onZoomImage?: (src: string) => void
  onReplaceImage?: () => void
  onRemoveImage?: () => void
  onOpenSource?: () => void
}

/**
 * Seamless pure-CSS auto-growing in-place text editor (grid mirror technique).
 * Immune to CSS `transform: scale(...)` measurement bugs, never collapses or clips,
 * and inherits the exact typography of the slide slot it replaces.
 */
function InlineText({
  value,
  onChange,
  className,
  placeholder,
  multiline = true,
  ariaLabel,
}: {
  value: string
  onChange: (next: string) => void
  className: string
  placeholder?: string
  multiline?: boolean
  ariaLabel?: string
}) {
  const handleFormatKeyDown = (e: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
      const el = e.currentTarget
      const start = el.selectionStart ?? 0
      const end = el.selectionEnd ?? 0
      if (end > start) {
        e.preventDefault()
        const selected = value.slice(start, end)
        const isWrapped = selected.startsWith('**') && selected.endsWith('**') && selected.length > 4
        const replacement = isWrapped ? selected.slice(2, -2) : `**${selected}**`
        onChange(value.slice(0, start) + replacement + value.slice(end))
      }
    }
  }

  if (!multiline) {
    return (
      <input
        type="text"
        className={`slide-inline-edit is-singleline ${className}`}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={handleFormatKeyDown}
        placeholder={placeholder}
        aria-label={ariaLabel}
      />
    )
  }

  return (
    <div
      className={`slide-autogrow ${className}`}
      data-replicated-value={`${value || placeholder || ' '}\n`}
    >
      <textarea
        rows={1}
        className="slide-inline-edit is-multiline"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={handleFormatKeyDown}
        placeholder={placeholder}
        aria-label={ariaLabel}
      />
    </div>
  )
}

function parseEditableLines(markdown: string): Array<{ prefix: string; text: string }> {
  const rawLines = (markdown || '').replace(/\r\n/g, '\n').split('\n')
  const out: Array<{ prefix: string; text: string }> = []
  for (const raw of rawLines) {
    const trimmed = raw.trim()
    if (!trimmed) continue
    const bul = /^([-*•]|\d+[.)])\s+(.*)$/.exec(trimmed)
    if (bul) {
      out.push({ prefix: bul[1], text: bul[2] })
    } else {
      out.push({ prefix: '', text: trimmed })
    }
  }
  return out
}

function serializeEditableLines(items: Array<{ prefix: string; text: string }>): string {
  return items
    .map((item) => (item.prefix ? `${item.prefix} ${item.text}` : item.text))
    .join('\n')
}

/**
 * Renders a 1280×720 presentation slide body using the resolved editorial
 * layout archetype. Every template dynamically adapts to preserve diagrams,
 * charts, and uploaded images — never hiding or deleting user visuals.
 */
export const SlideLayoutCanvas = memo(function SlideLayoutCanvas({
  layout,
  blocks,
  imageSrc,
  title,
  editMode = false,
  onChangeMarkdown,
  onZoomImage,
  onReplaceImage,
  onRemoveImage,
  onOpenSource,
}: SlideLayoutCanvasProps) {
  const safeImageSrc = isSafeSlideImageSrc(imageSrc) ? imageSrc : undefined
  const diagramBlocks = blocks.filter((b) => b.type === 'mermaid' || b.type === 'chart')
  const tableBlocks = blocks.filter((b) => b.type === 'table')
  const hasVisual = diagramBlocks.length > 0 || Boolean(safeImageSrc)

  const diagramRaw = diagramBlocks
    .map((b) =>
      b.type === 'mermaid'
        ? `\`\`\`mermaid\n${b.code}\n\`\`\``
        : `\`\`\`chart\n${JSON.stringify(b.chart, null, 2)}\n\`\`\``,
    )
    .join('\n\n')

  // Preserve any embedded diagram/chart blocks whenever editing structured prose in place
  const commitProsePreservingVisuals = (nextProse: string) => {
    const combined = [nextProse.trim(), diagramRaw].filter(Boolean).join('\n\n')
    onChangeMarkdown?.(combined)
  }

  const visualPanel = hasVisual ? (
    <div
      className={`studio-presenter-slide-media ${
        diagramBlocks.length > 0 ? 'is-frameless' : 'is-photo-frame'
      }`}
    >
      {diagramBlocks.length > 0 ? (
        <div className="slide-editable-visual-wrap is-centered">
          <ContentBlocks blocks={diagramBlocks} streaming={false} />
          {editMode && onOpenSource ? (
            <button
              type="button"
              className="slide-visual-edit-overlay-btn"
              onClick={onOpenSource}
            >
              Edit diagram
            </button>
          ) : null}
        </div>
      ) : safeImageSrc ? (
        <div className="slide-editable-visual-wrap is-centered">
          <button
            type="button"
            className="studio-presenter-slide-img-btn"
            onClick={() => onZoomImage?.(safeImageSrc)}
            title="Click to zoom image"
          >
            <img src={safeImageSrc} alt={title} className="studio-presenter-slide-img" />
          </button>
          {editMode ? (
            <div className="slide-visual-edit-bar">
              {onReplaceImage ? (
                <button
                  type="button"
                  className="slide-visual-edit-overlay-btn"
                  onClick={onReplaceImage}
                >
                  Replace
                </button>
              ) : null}
              {onRemoveImage ? (
                <button
                  type="button"
                  className="slide-visual-edit-overlay-btn is-danger"
                  onClick={onRemoveImage}
                >
                  Remove
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  ) : null

  const wrapWithVisual = (content: ReactNode, mode: 'side' | 'stack' = 'side') => {
    if (!visualPanel) return content
    return (
      <div className={`slide-dynamic-visual-layout ${mode === 'stack' ? 'is-stack' : 'is-side'}`}>
        <div className="slide-dynamic-primary">{content}</div>
        <div className="slide-dynamic-media">{visualPanel}</div>
      </div>
    )
  }

  // 1. KPI Metric Cards Grid
  if (layout.kind === 'kpi-grid' && layout.kpis.length >= 1) {
    const updateKpi = (idx: number, patch: Partial<(typeof layout.kpis)[number]>) => {
      const next = layout.kpis.map((k, i) => (i === idx ? { ...k, ...patch } : k))
      commitProsePreservingVisuals(serializeKpisToMarkdown(next, layout.introText))
    }
    const updateIntro = (nextIntro: string) => {
      commitProsePreservingVisuals(serializeKpisToMarkdown(layout.kpis, nextIntro))
    }
    const addKpi = () => {
      if (layout.kpis.length >= 4) return
      const next = [...layout.kpis, { value: '00%', label: 'New Metric', detail: 'Add context.' }]
      commitProsePreservingVisuals(serializeKpisToMarkdown(next, layout.introText))
    }
    const removeKpi = (idx: number) => {
      if (layout.kpis.length <= 2) return
      const next = layout.kpis.filter((_, i) => i !== idx)
      commitProsePreservingVisuals(serializeKpisToMarkdown(next, layout.introText))
    }

    const kpiCols = hasVisual ? (layout.kpis.length >= 4 ? 2 : 1) : layout.kpis.length
    const kpiChars = layout.kpis.reduce((sum, k) => sum + k.label.length + k.detail.length, 0)
    const isKpiDense = kpiChars > 260 || layout.kpis.some((k) => k.detail.length > 110)

    return wrapWithVisual(
      <div className={`slide-layout-wrap ${hasVisual ? 'is-compact' : ''} ${isKpiDense ? 'is-dense' : ''}`}>
        {editMode ? (
          <InlineText
            value={layout.introText}
            onChange={updateIntro}
            className="slide-layout-intro"
            placeholder="Optional subtitle or summary line…"
            multiline={false}
            ariaLabel="Slide subtitle"
          />
        ) : layout.introText ? (
          <p className="slide-layout-intro">{layout.introText}</p>
        ) : null}

        <div
          className={`slide-kpi-grid ${hasVisual ? 'is-compact' : ''}`}
          style={{ gridTemplateColumns: `repeat(${kpiCols}, minmax(0, 1fr))` }}
        >
          {layout.kpis.map((kpi, idx) => (
            <div key={idx} className={`slide-kpi-card ${idx === 0 ? 'is-featured' : ''}`}>
              <div className="slide-kpi-card-top">
                <span className="slide-kpi-idx">{String(idx + 1).padStart(2, '0')}</span>
                {editMode && layout.kpis.length > 2 ? (
                  <button
                    type="button"
                    className="slide-slot-remove"
                    onClick={() => removeKpi(idx)}
                    title="Remove metric"
                    aria-label="Remove metric"
                  >
                    ×
                  </button>
                ) : null}
              </div>
              {editMode ? (
                <>
                  <InlineText
                    value={kpi.value}
                    onChange={(v) => updateKpi(idx, { value: v })}
                    className="slide-kpi-value"
                    placeholder="94%"
                    multiline={false}
                    ariaLabel={`Metric ${idx + 1} value`}
                  />
                  <InlineText
                    value={kpi.label}
                    onChange={(v) => updateKpi(idx, { label: v })}
                    className="slide-kpi-label"
                    placeholder="Metric label"
                    multiline={false}
                    ariaLabel={`Metric ${idx + 1} label`}
                  />
                  <div className="slide-kpi-divider" aria-hidden="true" />
                  <InlineText
                    value={kpi.detail}
                    onChange={(v) => updateKpi(idx, { detail: v })}
                    className="slide-kpi-detail"
                    placeholder="Supporting context…"
                    ariaLabel={`Metric ${idx + 1} detail`}
                  />
                </>
              ) : (
                <>
                  <div className="slide-kpi-value">{kpi.value}</div>
                  <div className="slide-kpi-label">{kpi.label}</div>
                  {kpi.detail ? (
                    <>
                      <div className="slide-kpi-divider" aria-hidden="true" />
                      <p className="slide-kpi-detail">{kpi.detail}</p>
                    </>
                  ) : null}
                </>
              )}
            </div>
          ))}
        </div>

        {editMode && layout.kpis.length < 4 ? (
          <button type="button" className="slide-slot-add" onClick={addKpi}>
            + Add metric card
          </button>
        ) : null}
      </div>,
      'side',
    )
  }

  // 2. Hero Big Stat + Numbered Editorial Takeaways
  if (layout.kind === 'big-stat' && layout.bigStat) {
    const stat = layout.bigStat
    const updateStat = (patch: Partial<typeof stat>) => {
      commitProsePreservingVisuals(serializeBigStatToMarkdown({ ...stat, ...patch }))
    }
    const updateBullet = (idx: number, val: string) => {
      const next = stat.bullets.map((b, i) => (i === idx ? val : b))
      updateStat({ bullets: next })
    }
    const addBullet = () => {
      if (stat.bullets.length >= 5) return
      updateStat({ bullets: [...stat.bullets, 'Add supporting insight'] })
    }
    const removeBullet = (idx: number) => {
      if (stat.bullets.length <= 1) return
      updateStat({ bullets: stat.bullets.filter((_, i) => i !== idx) })
    }

    return wrapWithVisual(
      <div className="slide-layout-wrap">
        <div className={`slide-bigstat-grid ${hasVisual ? 'is-stacked' : ''}`}>
          <div className="slide-bigstat-hero">
            <div className="slide-bigstat-eyebrow">KEY FIGURE</div>
            {editMode ? (
              <>
                <InlineText
                  value={stat.value}
                  onChange={(v) => updateStat({ value: v })}
                  className="slide-bigstat-value"
                  placeholder="94%"
                  multiline={false}
                  ariaLabel="Hero metric value"
                />
                <InlineText
                  value={stat.label}
                  onChange={(v) => updateStat({ label: v })}
                  className="slide-bigstat-label"
                  placeholder="Headline metric label"
                  ariaLabel="Hero metric label"
                />
              </>
            ) : (
              <>
                <div className="slide-bigstat-value">{stat.value}</div>
                <div className="slide-bigstat-label">{stat.label}</div>
              </>
            )}
          </div>

          <div className="slide-bigstat-body">
            <ul className="slide-bigstat-list">
              {stat.bullets.map((pt, idx) => (
                <li key={idx} className="slide-bigstat-item">
                  <span className="slide-bigstat-num" aria-hidden="true">
                    {String(idx + 1).padStart(2, '0')}
                  </span>
                  {editMode ? (
                    <div className="slide-inline-bullet-row">
                      <InlineText
                        value={pt}
                        onChange={(v) => updateBullet(idx, v)}
                        className="slide-bigstat-item-text"
                        placeholder="Supporting takeaway…"
                        ariaLabel={`Takeaway ${idx + 1}`}
                      />
                      {stat.bullets.length > 1 ? (
                        <button
                          type="button"
                          className="slide-slot-remove"
                          onClick={() => removeBullet(idx)}
                          title="Remove point"
                          aria-label="Remove point"
                        >
                          ×
                        </button>
                      ) : null}
                    </div>
                  ) : (
                    <span className="slide-bigstat-item-text">{pt}</span>
                  )}
                </li>
              ))}
            </ul>
            {editMode && stat.bullets.length < 5 ? (
              <button type="button" className="slide-slot-add" onClick={addBullet}>
                + Add point
              </button>
            ) : null}
          </div>
        </div>
      </div>,
      'side',
    )
  }

  // 3. Horizontal Milestone Timeline
  if (layout.kind === 'timeline' && layout.steps.length >= 2) {
    const updateStep = (idx: number, patch: Partial<(typeof layout.steps)[number]>) => {
      const next = layout.steps.map((s, i) => (i === idx ? { ...s, ...patch } : s))
      commitProsePreservingVisuals(serializeTimelineToMarkdown(next, layout.introText))
    }
    const addStep = () => {
      if (layout.steps.length >= 5) return
      const next = [
        ...layout.steps,
        {
          step: String(layout.steps.length + 1).padStart(2, '0'),
          title: `Stage ${layout.steps.length + 1}`,
          detail: 'Describe this milestone.',
        },
      ]
      commitProsePreservingVisuals(serializeTimelineToMarkdown(next, layout.introText))
    }
    const removeStep = (idx: number) => {
      if (layout.steps.length <= 2) return
      const next = layout.steps.filter((_, i) => i !== idx)
      commitProsePreservingVisuals(serializeTimelineToMarkdown(next, layout.introText))
    }

    const stepChars = layout.steps.reduce((sum, s) => sum + s.title.length + s.detail.length, 0)
    const isTimelineDense = stepChars > 280 || layout.steps.length >= 5

    return wrapWithVisual(
      <div className={`slide-layout-wrap ${hasVisual ? 'is-compact' : ''} ${isTimelineDense ? 'is-dense' : ''}`}>
        {editMode ? (
          <InlineText
            value={layout.introText}
            onChange={(v) =>
              commitProsePreservingVisuals(serializeTimelineToMarkdown(layout.steps, v))
            }
            className="slide-layout-intro"
            placeholder="Optional roadmap overview…"
            multiline={false}
            ariaLabel="Timeline subtitle"
          />
        ) : layout.introText ? (
          <p className="slide-layout-intro">{layout.introText}</p>
        ) : null}

        <div className={`slide-timeline ${hasVisual ? 'is-vertical' : ''}`}>
          <div className="slide-timeline-track" aria-hidden="true" />
          <div
            className="slide-timeline-grid"
            style={
              hasVisual
                ? undefined
                : { gridTemplateColumns: `repeat(${layout.steps.length}, minmax(0, 1fr))` }
            }
          >
            {layout.steps.map((st, idx) => (
              <div key={idx} className="slide-timeline-item">
                <div className="slide-timeline-node">{st.step}</div>
                <div className="slide-timeline-card">
                  {editMode && layout.steps.length > 2 ? (
                    <button
                      type="button"
                      className="slide-slot-remove is-corner"
                      onClick={() => removeStep(idx)}
                      title="Remove stage"
                      aria-label="Remove stage"
                    >
                      ×
                    </button>
                  ) : null}
                  {editMode ? (
                    <>
                      <InlineText
                        value={st.title}
                        onChange={(v) => updateStep(idx, { title: v })}
                        className="slide-timeline-title"
                        placeholder="Stage title"
                        multiline={false}
                        ariaLabel={`Stage ${idx + 1} title`}
                      />
                      <InlineText
                        value={st.detail}
                        onChange={(v) => updateStep(idx, { detail: v })}
                        className="slide-timeline-detail"
                        placeholder="Stage details…"
                        ariaLabel={`Stage ${idx + 1} detail`}
                      />
                    </>
                  ) : (
                    <>
                      <h3 className="slide-timeline-title">{st.title}</h3>
                      <p className="slide-timeline-detail">{st.detail}</p>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>

        {editMode && layout.steps.length < 5 ? (
          <button type="button" className="slide-slot-add" onClick={addStep}>
            + Add stage
          </button>
        ) : null}
      </div>,
      'side',
    )
  }

  // 4. Side-by-Side Comparison Panels
  if (layout.kind === 'comparison' && layout.comparison) {
    const [leftCol, rightCol] = layout.comparison
    const cols: [typeof leftCol, typeof rightCol] = [leftCol, rightCol]

    const updateColHeading = (cIdx: 0 | 1, heading: string) => {
      const next: [typeof leftCol, typeof rightCol] = [
        cIdx === 0 ? { ...leftCol, heading } : leftCol,
        cIdx === 1 ? { ...rightCol, heading } : rightCol,
      ]
      commitProsePreservingVisuals(serializeComparisonToMarkdown(next, layout.introText))
    }
    const updateColItem = (cIdx: 0 | 1, iIdx: number, val: string) => {
      const target = cols[cIdx]
      const items = target.items.map((it, i) => (i === iIdx ? val : it))
      const next: [typeof leftCol, typeof rightCol] = [
        cIdx === 0 ? { ...leftCol, items } : leftCol,
        cIdx === 1 ? { ...rightCol, items } : rightCol,
      ]
      commitProsePreservingVisuals(serializeComparisonToMarkdown(next, layout.introText))
    }
    const addColItem = (cIdx: 0 | 1) => {
      const target = cols[cIdx]
      if (target.items.length >= 5) return
      const items = [...target.items, 'New comparison point']
      const next: [typeof leftCol, typeof rightCol] = [
        cIdx === 0 ? { ...leftCol, items } : leftCol,
        cIdx === 1 ? { ...rightCol, items } : rightCol,
      ]
      commitProsePreservingVisuals(serializeComparisonToMarkdown(next, layout.introText))
    }
    const removeColItem = (cIdx: 0 | 1, iIdx: number) => {
      const target = cols[cIdx]
      if (target.items.length <= 1) return
      const items = target.items.filter((_, i) => i !== iIdx)
      const next: [typeof leftCol, typeof rightCol] = [
        cIdx === 0 ? { ...leftCol, items } : leftCol,
        cIdx === 1 ? { ...rightCol, items } : rightCol,
      ]
      commitProsePreservingVisuals(serializeComparisonToMarkdown(next, layout.introText))
    }

    const compareChars =
      leftCol.items.join(' ').length + rightCol.items.join(' ').length
    const isCompareDense =
      compareChars > 360 || leftCol.items.length >= 5 || rightCol.items.length >= 5

    return wrapWithVisual(
      <div className={`slide-layout-wrap ${isCompareDense ? 'is-dense' : ''}`}>
        {editMode ? (
          <InlineText
            value={layout.introText}
            onChange={(v) =>
              commitProsePreservingVisuals(serializeComparisonToMarkdown(cols, v))
            }
            className="slide-layout-intro"
            placeholder="Optional comparison context…"
            multiline={false}
            ariaLabel="Comparison subtitle"
          />
        ) : layout.introText ? (
          <p className="slide-layout-intro">{layout.introText}</p>
        ) : null}

        <div className={`slide-compare-grid ${hasVisual ? 'is-stacked' : ''}`}>
          {cols.map((col, idx) => {
            const cIdx = idx as 0 | 1
            return (
              <div key={cIdx} className={`slide-compare-panel ${cIdx === 1 ? 'is-secondary' : ''}`}>
                <div className="slide-compare-head">
                  <span className="slide-compare-index">{cIdx === 0 ? '01' : '02'}</span>
                  {editMode ? (
                    <InlineText
                      value={col.heading}
                      onChange={(v) => updateColHeading(cIdx, v)}
                      className="slide-compare-title"
                      placeholder="Column heading"
                      multiline={false}
                      ariaLabel={`Column ${cIdx + 1} heading`}
                    />
                  ) : (
                    <h3 className="slide-compare-title">{col.heading}</h3>
                  )}
                </div>
                <ul className="slide-compare-list">
                  {col.items.map((item, iIdx) => (
                    <li key={iIdx}>
                      {editMode ? (
                        <div className="slide-inline-bullet-row">
                          <InlineText
                            value={item}
                            onChange={(v) => updateColItem(cIdx, iIdx, v)}
                            className="slide-compare-item-text"
                            placeholder="Point…"
                            ariaLabel={`Column ${cIdx + 1} item ${iIdx + 1}`}
                          />
                          {col.items.length > 1 ? (
                            <button
                              type="button"
                              className="slide-slot-remove"
                              onClick={() => removeColItem(cIdx, iIdx)}
                              title="Remove point"
                              aria-label="Remove point"
                            >
                              ×
                            </button>
                          ) : null}
                        </div>
                      ) : (
                        item
                      )}
                    </li>
                  ))}
                </ul>
                {editMode && col.items.length < 5 ? (
                  <button type="button" className="slide-slot-add" onClick={() => addColItem(cIdx)}>
                    + Add point
                  </button>
                ) : null}
              </div>
            )
          })}
        </div>
      </div>,
      'side',
    )
  }

  // 5. Editorial Pull Quote / Callout Statement (density-adaptive so bottom lines NEVER clip)
  if (layout.kind === 'quote' && layout.quote) {
    const q = layout.quote
    const qLen = q.quote.length
    const quoteSizeClass =
      qLen > 240 || (hasVisual && qLen > 140)
        ? 'is-long'
        : qLen > 130 || (hasVisual && qLen > 90)
          ? 'is-medium'
          : ''

    return wrapWithVisual(
      <div className="slide-layout-wrap is-quote">
        <div className={`slide-quote-card ${quoteSizeClass}`}>
          <div className="slide-quote-mark" aria-hidden="true">
            “
          </div>
          {editMode ? (
            <>
              <InlineText
                value={q.quote}
                onChange={(v) =>
                  commitProsePreservingVisuals(serializeQuoteToMarkdown({ ...q, quote: v }))
                }
                className="slide-quote-text"
                placeholder="Write a memorable takeaway or quote…"
                ariaLabel="Quote text"
              />
              <div className="slide-quote-attr-row">
                <span className="slide-quote-dash" aria-hidden="true" />
                <InlineText
                  value={q.attribution}
                  onChange={(v) =>
                    commitProsePreservingVisuals(serializeQuoteToMarkdown({ ...q, attribution: v }))
                  }
                  className="slide-quote-attr"
                  placeholder="Attribution or source (optional)"
                  multiline={false}
                  ariaLabel="Quote attribution"
                />
              </div>
            </>
          ) : (
            <>
              <blockquote className="slide-quote-text">{q.quote}</blockquote>
              {q.attribution ? (
                <div className="slide-quote-attr-row">
                  <span className="slide-quote-dash" aria-hidden="true" />
                  <cite className="slide-quote-attr">{q.attribution}</cite>
                </div>
              ) : null}
            </>
          )}
        </div>
      </div>,
      'side',
    )
  }

  // 6. Section / Chapter Divider
  if (layout.kind === 'section-divider') {
    const cleanSubtitle = blocks
      .filter((b) => b.type === 'markdown')
      .map((b) => b.content)
      .join('\n')
      .replace(/^[-*•>\s]+/gm, '')
      .trim()
    return wrapWithVisual(
      <div className="slide-section-divider-body">
        {editMode ? (
          <InlineText
            value={cleanSubtitle}
            onChange={(v) => commitProsePreservingVisuals(v)}
            className="slide-section-subtitle"
            placeholder="Add a brief section summary or subtitle…"
            ariaLabel="Section subtitle"
          />
        ) : cleanSubtitle ? (
          <p className="slide-section-subtitle">{cleanSubtitle}</p>
        ) : null}
      </div>,
      'side',
    )
  }

  // 7. Structured Editorial Cards Grid (1–4 cards)
  if (layout.kind === 'cards-grid' && layout.cards.length >= 1) {
    const cols = hasVisual
      ? layout.cards.length >= 4
        ? 2
        : 1
      : layout.cards.length === 1
        ? 1
        : layout.cards.length === 3
          ? 3
          : 2
    const updateCard = (idx: number, patch: Partial<(typeof layout.cards)[number]>) => {
      const next = layout.cards.map((c, i) => (i === idx ? { ...c, ...patch } : c))
      commitProsePreservingVisuals(serializeCardsToMarkdown(next, layout.introText))
    }
    const addCard = () => {
      if (layout.cards.length >= 4) return
      const next = [
        ...layout.cards,
        {
          number: String(layout.cards.length + 1).padStart(2, '0'),
          heading: 'New Point',
          body: 'Add concise explanation.',
        },
      ]
      commitProsePreservingVisuals(serializeCardsToMarkdown(next, layout.introText))
    }
    const removeCard = (idx: number) => {
      if (layout.cards.length <= 2) return
      const next = layout.cards.filter((_, i) => i !== idx)
      commitProsePreservingVisuals(serializeCardsToMarkdown(next, layout.introText))
    }

    const cardsChars = layout.cards.reduce((sum, c) => sum + c.heading.length + c.body.length, 0)
    const isCardsDense = cardsChars > 300 || layout.cards.some((c) => c.body.length > 135)

    return wrapWithVisual(
      <div className={`slide-layout-wrap ${hasVisual ? 'is-compact' : ''} ${isCardsDense ? 'is-dense' : ''}`}>
        {editMode ? (
          <InlineText
            value={layout.introText}
            onChange={(v) =>
              commitProsePreservingVisuals(serializeCardsToMarkdown(layout.cards, v))
            }
            className="slide-layout-intro"
            placeholder="Optional lead-in line…"
            multiline={false}
            ariaLabel="Slide subtitle"
          />
        ) : layout.introText ? (
          <p className="slide-layout-intro">{layout.introText}</p>
        ) : null}

        <div
          className={`slide-cards-grid ${layout.cards.length === 4 ? 'is-2x2' : ''} ${hasVisual ? 'is-compact' : ''}`}
          style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
        >
          {layout.cards.map((card, idx) => (
            <div key={idx} className="slide-editorial-card">
              <div className="slide-editorial-card-top">
                <span className="slide-editorial-card-num">{card.number}</span>
                <span className="slide-editorial-card-rule" aria-hidden="true" />
                {editMode && layout.cards.length > 2 ? (
                  <button
                    type="button"
                    className="slide-slot-remove"
                    onClick={() => removeCard(idx)}
                    title="Remove card"
                    aria-label="Remove card"
                  >
                    ×
                  </button>
                ) : null}
              </div>
              {editMode ? (
                <>
                  <InlineText
                    value={card.heading}
                    onChange={(v) => updateCard(idx, { heading: v })}
                    className="slide-editorial-card-title"
                    placeholder="Card title"
                    multiline={false}
                    ariaLabel={`Card ${idx + 1} title`}
                  />
                  <InlineText
                    value={card.body}
                    onChange={(v) => updateCard(idx, { body: v })}
                    className="slide-editorial-card-body"
                    placeholder="Card description…"
                    ariaLabel={`Card ${idx + 1} body`}
                  />
                </>
              ) : (
                <>
                  <h3 className="slide-editorial-card-title">{card.heading}</h3>
                  {card.body ? <p className="slide-editorial-card-body">{card.body}</p> : null}
                </>
              )}
            </div>
          ))}
        </div>

        {editMode && layout.cards.length < 4 ? (
          <button type="button" className="slide-slot-add" onClick={addCard}>
            + Add card
          </button>
        ) : null}
      </div>,
      'side',
    )
  }

  // 8. Split Visual (Prose + Diagram, Image, or Table — Right or Left)
  if (layout.kind === 'split-visual' || layout.kind === 'split-visual-left') {
    const useTableAsVisual = !hasVisual && tableBlocks.length > 0
    const proseBlocks = blocks.filter(
      (b) => b.type !== 'mermaid' && b.type !== 'chart' && (!useTableAsVisual || b.type !== 'table'),
    )
    const proseRaw = proseBlocks
      .filter((b) => b.type === 'markdown')
      .map((b) => b.content)
      .join('\n')
    const hasLeft = proseBlocks.length > 0 || (editMode && !useTableAsVisual)
    const hasRight = hasVisual || useTableAsVisual
    const isVisualLeft = layout.kind === 'split-visual-left'

    const editableLines = parseEditableLines(proseRaw)
    const commitSplitLines = (nextLines: Array<{ prefix: string; text: string }>) => {
      commitProsePreservingVisuals(serializeEditableLines(nextLines))
    }

    const proseNode = hasLeft ? (
      <div className="studio-presenter-slide-content">
        {editMode && !proseBlocks.some((b) => b.type === 'table') ? (
          <div className="slide-inline-prose-list">
            {(editableLines.length > 0 ? editableLines : [{ prefix: '-', text: '' }]).map(
              (line, idx) => (
                <div
                  key={idx}
                  className={`slide-inline-prose-row ${line.prefix ? 'is-bullet' : ''}`}
                >
                  {line.prefix ? <span className="slide-inline-dot" aria-hidden="true" /> : null}
                  <InlineText
                    value={line.text}
                    onChange={(v) => {
                      const base =
                        editableLines.length > 0 ? editableLines : [{ prefix: '-', text: '' }]
                      const next = base.map((l, i) => (i === idx ? { ...l, text: v } : l))
                      commitSplitLines(next)
                    }}
                    className="slide-inline-prose-input"
                    placeholder="Write point…"
                    ariaLabel={`Slide point ${idx + 1}`}
                  />
                  {editableLines.length > 1 ? (
                    <button
                      type="button"
                      className="slide-slot-remove"
                      onClick={() => commitSplitLines(editableLines.filter((_, i) => i !== idx))}
                      title="Remove point"
                      aria-label="Remove point"
                    >
                      ×
                    </button>
                  ) : null}
                </div>
              ),
            )}
            <button
              type="button"
              className="slide-slot-add"
              onClick={() => commitSplitLines([...editableLines, { prefix: '-', text: '' }])}
            >
              + Add point
            </button>
          </div>
        ) : (
          <ContentBlocks blocks={proseBlocks} streaming={false} />
        )}
      </div>
    ) : null

    const mediaNode = useTableAsVisual ? (
      <div className="studio-presenter-slide-media is-frameless">
        <div className="slide-embedded-table-zone">
          <ContentBlocks blocks={tableBlocks} streaming={false} />
          {editMode && onOpenSource ? (
            <button
              type="button"
              className="slide-visual-edit-overlay-btn"
              onClick={onOpenSource}
            >
              Edit table
            </button>
          ) : null}
        </div>
      </div>
    ) : (
      visualPanel
    )

    return (
      <div
        className={`studio-presenter-slide-body ${hasLeft && hasRight ? 'is-two-col' : ''} ${isVisualLeft ? 'is-visual-left' : ''}`}
      >
        {isVisualLeft ? (
          <>
            {mediaNode}
            {proseNode}
          </>
        ) : (
          <>
            {proseNode}
            {mediaNode}
          </>
        )}
      </div>
    )
  }

  // 9. Table / Cover / Standard editorial flow (always preserves any visual!)
  const proseOnlyBlocks = blocks.filter((b) => b.type !== 'mermaid' && b.type !== 'chart')
  const proseOnlyRaw = proseOnlyBlocks
    .filter((b) => b.type === 'markdown')
    .map((b) => b.content)
    .join('\n')

  if (editMode && !layout.hasTable) {
    const editableLines = parseEditableLines(proseOnlyRaw)
    const isCover = layout.kind === 'cover'
    return wrapWithVisual(
      <div className="studio-presenter-slide-body">
        <div className="studio-presenter-slide-content slide-inline-prose-list">
          {(editableLines.length > 0
            ? editableLines
            : [{ prefix: isCover ? '' : '-', text: '' }]
          ).map((line, idx) => (
            <div
              key={idx}
              className={`slide-inline-prose-row ${line.prefix && !isCover ? 'is-bullet' : ''}`}
            >
              {line.prefix && !isCover ? (
                <span className="slide-inline-dot" aria-hidden="true" />
              ) : null}
              <InlineText
                value={line.text}
                onChange={(v) => {
                  const base =
                    editableLines.length > 0
                      ? editableLines
                      : [{ prefix: isCover ? '' : '-', text: '' }]
                  const next = base.map((l, i) => (i === idx ? { ...l, text: v } : l))
                  commitProsePreservingVisuals(serializeEditableLines(next))
                }}
                className="slide-inline-prose-input"
                placeholder={isCover ? 'Add subtitle or presentation overview…' : 'Write point…'}
                ariaLabel={`Slide line ${idx + 1}`}
              />
              {editableLines.length > 1 ? (
                <button
                  type="button"
                  className="slide-slot-remove"
                  onClick={() =>
                    commitProsePreservingVisuals(
                      serializeEditableLines(editableLines.filter((_, i) => i !== idx)),
                    )
                  }
                  title="Remove line"
                  aria-label="Remove line"
                >
                  ×
                </button>
              ) : null}
            </div>
          ))}
          {!isCover ? (
            <button
              type="button"
              className="slide-slot-add"
              onClick={() =>
                commitProsePreservingVisuals(
                  serializeEditableLines([...editableLines, { prefix: '-', text: '' }]),
                )
              }
            >
              + Add point
            </button>
          ) : null}
        </div>
      </div>,
      'side',
    )
  }

  return wrapWithVisual(
    <div className="studio-presenter-slide-body is-stacked">
      <div className="studio-presenter-slide-content slide-stacked-blocks">
        <ContentBlocks blocks={proseOnlyBlocks} streaming={false} />
        {editMode && layout.hasTable && onOpenSource ? (
          <button
            type="button"
            className="slide-visual-edit-overlay-btn"
            onClick={onOpenSource}
          >
            Edit table
          </button>
        ) : null}
      </div>
    </div>,
    'side',
  )
})
