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

    const items: Array<
      | { kind: 'prose'; key: string; text: string }
      | { kind: 'step'; key: string; step: ExecutedCodeStep }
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
                initialImages={item.step.images}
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
