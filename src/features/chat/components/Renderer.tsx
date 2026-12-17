import { memo, useMemo } from 'react'
import type { FigureChanges } from '../../../core/parsing/editFigure'
import { parseMessageContent } from '../../../core/parsing/parseMessage'
import type { ExecutedCodeStep } from '../../../core/types'
import { CodeBlock } from '../../render/CodeBlock'
import { ContentBlocks } from '../../render/ContentBlocks'

/**
 * Renders one assistant message with Claude-Code style chronological
 * interleaving: each streamed paragraph stays in place while its executed
 * SQL/Python code wrapper, chart, or table renders directly underneath it.
 */

export interface MessageRendererProps {
  content: string
  /** While streaming, hold back chart rendering until fences close. */
  streaming?: boolean
  onEditFigure?: (figureIndex: number, changes: FigureChanges) => void
  images?: string[]
  codeSteps?: ExecutedCodeStep[]
  onOpenImage?: (index: number) => void
}

function snapOffsetToLineBoundary(text: string, rawOffset: number): number {
  const clamped = Math.max(0, Math.min(text.length, rawOffset))
  if (clamped === 0 || clamped === text.length) return clamped
  if (text[clamped - 1] === '\n' || text[clamped] === '\n') return clamped
  const nextNewline = text.indexOf('\n', clamped)
  return nextNewline >= 0 ? nextNewline + 1 : text.length
}

function splitIntoHeadingSections(text: string): string[] {
  const lines = text.split('\n')
  const sections: string[] = []
  let current: string[] = []
  let inFence = false

  for (const line of lines) {
    if (/^\s*```/.test(line)) inFence = !inFence
    const isSubHeading = !inFence && /^#{2,3}\s+\S/.test(line)
    if (isSubHeading && current.join('\n').trim().length > 0) {
      sections.push(current.join('\n').trim())
      current = [line]
    } else {
      current.push(line)
    }
  }
  const tail = current.join('\n').trim()
  if (tail.length > 0) sections.push(tail)
  return sections
}

export const Renderer = memo(function Renderer({
  content,
  streaming = false,
  onEditFigure,
  images,
  codeSteps,
  onOpenImage,
}: MessageRendererProps) {
  const safeSteps = Array.isArray(codeSteps) ? codeSteps : []
  const hasAnchoredSteps =
    safeSteps.length > 0 && safeSteps.some((s) => typeof s.anchorOffset === 'number')

  const fullBlocks = useMemo(() => parseMessageContent(content), [content])

  const timeline = useMemo(() => {
    if (!hasAnchoredSteps) return null

    const proseHasInlineTables = fullBlocks.some((b) => b.type === 'table')
    const orderedSteps = safeSteps
      .map((step, idx) => ({
        step,
        idx,
        offset: typeof step.anchorOffset === 'number' ? step.anchorOffset : 0,
      }))
      .sort((a, b) => a.offset - b.offset || a.idx - b.idx)

    // When all tool steps executed silently at offset 0 (before `# Title`),
    // avoid stacking all figures at the very top above the report text.
    // Instead, weave those figures cleanly across the report's sections.
    const allStepsAtStart = orderedSteps.every((entry) => entry.offset === 0)
    const startImages = allStepsAtStart
      ? orderedSteps.flatMap((entry) =>
          Array.isArray(entry.step.images) ? entry.step.images : [],
        )
      : []

    if (allStepsAtStart && startImages.length > 0 && content.trim().length > 0) {
      const sections = splitIntoHeadingSections(content)
      if (sections.length >= 2) {
        const items: Array<
          | { kind: 'prose'; key: string; text: string }
          | { kind: 'figure'; key: string; src: string; imgIdx: number }
          | { kind: 'step'; key: string; step: ExecutedCodeStep; hideImages?: boolean }
        > = []

        // Distribute figures evenly across sections (starting after section 1 so `# Title` leads cleanly)
        const figureAfterSection = new Map<number, Array<{ src: string; imgIdx: number }>>()
        const firstSlot = sections.length > 2 ? 1 : 0
        const span = Math.max(1, sections.length - firstSlot)
        startImages.forEach((src, imgIdx) => {
          const targetIdx = Math.min(
            sections.length - 1,
            firstSlot + Math.floor(((imgIdx + 0.5) * span) / startImages.length),
          )
          const list = figureAfterSection.get(targetIdx) ?? []
          list.push({ src, imgIdx })
          figureAfterSection.set(targetIdx, list)
        })

        sections.forEach((secText, secIdx) => {
          items.push({ kind: 'prose', key: `sec-${secIdx}`, text: secText })
          const figs = figureAfterSection.get(secIdx)
          if (figs) {
            for (const fig of figs) {
              items.push({
                kind: 'figure',
                key: `interleaved-fig-${fig.imgIdx}`,
                src: fig.src,
                imgIdx: fig.imgIdx,
              })
            }
          }
        })

        // Keep collapsed calculation steps quietly at the end with images already interleaved above
        for (const entry of orderedSteps) {
          items.push({
            kind: 'step',
            key: `step-${entry.idx}-${entry.step.id}-${entry.step.language}`,
            step: entry.step,
            hideImages: true,
          })
        }

        return { items, proseHasInlineTables }
      }
    }

    const items: Array<
      | { kind: 'prose'; key: string; text: string }
      | { kind: 'figure'; key: string; src: string; imgIdx: number }
      | { kind: 'step'; key: string; step: ExecutedCodeStep; hideImages?: boolean }
    > = []

    let cursor = 0
    for (const entry of orderedSteps) {
      const splitAt = Math.max(cursor, snapOffsetToLineBoundary(content, entry.offset))
      const chunk = content.slice(cursor, splitAt).trim()
      if (chunk.length > 0) {
        items.push({ kind: 'prose', key: `prose-${cursor}-${splitAt}`, text: chunk })
      }
      items.push({
        kind: 'step',
        key: `step-${entry.idx}-${entry.step.id}-${entry.step.language}`,
        step: entry.step,
      })
      cursor = splitAt
    }

    const tail = content.slice(cursor).trim()
    if (tail.length > 0) {
      items.push({ kind: 'prose', key: `prose-tail-${cursor}`, text: tail })
    }

    return { items, proseHasInlineTables }
  }, [content, fullBlocks, hasAnchoredSteps, safeSteps])

  if (timeline) {
    return (
      <div className="message-content">
        {timeline.items.map((item) => {
          if (item.kind === 'figure') {
            return (
              <div key={item.key} className="python-plots-list" style={{ margin: '12px 0' }}>
                <div className="code-figure-card">
                  <button
                    type="button"
                    className="code-figure-img-btn"
                    onClick={() => onOpenImage?.(item.imgIdx)}
                    title="Click to inspect full size"
                  >
                    <img
                      src={item.src}
                      alt={`Visual figure ${item.imgIdx + 1}`}
                      className="code-figure-img"
                      loading="lazy"
                    />
                  </button>
                </div>
              </div>
            )
          }
          if (item.kind === 'step') {
            return (
              <CodeBlock
                key={item.key}
                code={item.step.code}
                className={`language-${item.step.language}`}
                purpose={item.step.purpose}
                status={item.step.status}
                initialElapsedMs={item.step.elapsedMs}
                initialTable={timeline.proseHasInlineTables ? undefined : item.step.table}
                initialImages={item.hideImages ? undefined : item.step.images}
                initialStdout={timeline.proseHasInlineTables ? undefined : item.step.stdout}
                defaultCollapsed={true}
              />
            )
          }
          const segmentBlocks = parseMessageContent(item.text)
          return (
            <ContentBlocks
              key={item.key}
              blocks={segmentBlocks}
              streaming={streaming}
              onEditFigure={onEditFigure}
              onOpenImage={onOpenImage}
            />
          )
        })}
      </div>
    )
  }

  return (
    <div className="message-content">
      <ContentBlocks
        blocks={fullBlocks}
        streaming={streaming}
        onEditFigure={onEditFigure}
        images={images}
        codeSteps={codeSteps}
        onOpenImage={onOpenImage}
      />
    </div>
  )
})
