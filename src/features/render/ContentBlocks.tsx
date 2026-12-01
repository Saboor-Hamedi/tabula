import { memo } from 'react'
import type { FigureChanges } from '../../core/parsing/editFigure'
import type { ContentBlock, ExecutedCodeStep } from '../../core/types'
import { ChartBlock } from './ChartBlock'
import { CodeBlock } from './CodeBlock'
import { DataTable } from './DataTable'
import { MarkdownText } from './MarkdownText'
import { MermaidBlock } from '../mermaid/MermaidBlock'

/**
 * Renders a list of parsed content blocks along with executed SQL/Python code
 * wrappers and their associated figures and tables.
 *
 * When executed tool steps (`codeSteps`) exist, each code wrapper is rendered
 * with its figures and tables directly underneath it, while the prose summary
 * is rendered cleanly outside the code wrapper.
 */

export interface ContentBlocksProps {
  blocks: ContentBlock[]
  /** While streaming, hold back chart rendering until fences close. */
  streaming?: boolean
  /** Supplied by the workspace so a figure can be edited in place. */
  onEditFigure?: (figureIndex: number, changes: FigureChanges) => void
  /** Optional Python-generated plot images to attach to code wrappers or interleave. */
  images?: string[]
  /** Executed SQL and Python tool steps from this turn. */
  codeSteps?: ExecutedCodeStep[]
  onOpenImage?: (index: number) => void
}

/**
 * Removes redundant or unclosed ```python / ```sql / ``` code fences from prose
 * when we already have the authoritative executed `codeSteps` from the tool runner,
 * preventing any malformed fence from swallowing the summary text into a code wrapper.
 */
function stripRedundantCodeFencesFromProse(markdown: string): string {
  return markdown
    .replace(/```(?:python|py|sql|duckdb|summary|text|markdown)?\b[\s\S]*?(?:```|$)/gi, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function renderInlinePlot(
  src: string,
  imgIdx: number,
  onOpenImage?: (index: number) => void,
) {
  return (
    <div key={`py-plot-${imgIdx}`} className="python-plots-list" style={{ margin: '10px 0' }}>
      <div className="code-figure-card">
        <button
          type="button"
          className="code-figure-img-btn"
          onClick={() => onOpenImage?.(imgIdx)}
          title="Click to inspect full size"
        >
          <img
            src={src}
            alt={`Generated chart ${imgIdx + 1}`}
            className="code-figure-img"
            loading="lazy"
          />
        </button>
      </div>
    </div>
  )
}

export const ContentBlocks = memo(function ContentBlocks({
  blocks,
  streaming = false,
  onEditFigure,
  images,
  codeSteps,
  onOpenImage,
}: ContentBlocksProps) {
  const safeSteps: ExecutedCodeStep[] = Array.isArray(codeSteps)
    ? codeSteps.map((s) => ({ ...s }))
    : []
  const safeImages = !streaming && Array.isArray(images) ? images : []

  const usedImageUrls = new Set<string>()
  for (const step of safeSteps) {
    if (Array.isArray(step.images)) {
      for (const img of step.images) usedImageUrls.add(img)
    }
  }

  // If the assistant wrote inline markdown tables inside its narrative prose
  // (e.g. Table 1 -> explanation -> Table 2 -> explanation, like ChatGPT),
  // keep those inline tables in their exact narrative position and suppress
  // the raw auto-table under the code wrapper so tables are never bunched at the top or duplicated.
  const proseHasInlineTables = blocks.some((block) => block.type === 'table')

  let figureIndex = 0
  const renderedNodes: React.ReactNode[] = []

  // 1. Render executed SQL & Python code wrappers (collapsed dropdown by default).
  //    When prose already has inline narrative tables, hide the raw table under the code wrapper
  //    so each table appears right where the assistant explains it in the response flow.
  if (safeSteps.length > 0) {
    safeSteps.forEach((step, sIdx) => {
      renderedNodes.push(
        <CodeBlock
          key={`step-${sIdx}-${step.language}`}
          code={step.code}
          className={`language-${step.language}`}
          purpose={step.purpose}
          status={step.status}
          initialElapsedMs={step.elapsedMs}
          initialTable={proseHasInlineTables ? undefined : step.table}
          initialImages={step.images}
          initialStdout={proseHasInlineTables ? undefined : step.stdout}
          defaultCollapsed={true}
        />,
      )
    })
  }

  // 2. Render the narrative prose, inline tables, and charts in their exact conversational sequence.
  blocks.forEach((block, index) => {

    const currentFigure =
      block.type === 'mermaid' || block.type === 'chart' ? figureIndex++ : null

    if (block.type === 'mermaid') {
      renderedNodes.push(
        <MermaidBlock
          key={`mermaid-${index}`}
          code={block.code}
          streaming={streaming}
          onEdit={
            onEditFigure && currentFigure !== null
              ? (changes) => onEditFigure(currentFigure, changes)
              : undefined
          }
        />,
      )
      return
    }

    if (block.type === 'chart') {
      renderedNodes.push(
        <ChartBlock
          key={`chart-${index}`}
          chart={block.chart}
          onEdit={
            onEditFigure && currentFigure !== null
              ? (changes) => onEditFigure(currentFigure, changes)
              : undefined
          }
        />,
      )
      return
    }

    if (block.type === 'table') {
      renderedNodes.push(
        <DataTable
          key={`table-${index}`}
          headers={block.headers}
          rows={block.rows}
          alignments={block.alignments}
        />,
      )
      return
    }

    const cleanProse =
      safeSteps.length > 0
        ? stripRedundantCodeFencesFromProse(block.content)
        : block.content
    if (cleanProse.length > 0) {
      renderedNodes.push(<MarkdownText key={`markdown-${index}`} content={cleanProse} />)
    }
  })

  // Fallback for legacy persisted messages that had images without codeSteps
  const remainingImages = safeImages.filter((img) => !usedImageUrls.has(img))
  const hasInlineCharts = blocks.some((b) => b.type === 'mermaid' || b.type === 'chart')
  if (remainingImages.length > 0 && !hasInlineCharts) {
    remainingImages.forEach((src, offset) => {
      renderedNodes.push(renderInlinePlot(src, offset, onOpenImage))
    })
  }

  return <>{renderedNodes}</>
})
