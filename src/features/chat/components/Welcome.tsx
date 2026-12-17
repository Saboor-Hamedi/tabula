import { memo, useMemo } from 'react'
import { BUSINESS_PLAYBOOKS, type BusinessPlaybook } from '../../../core/agent/playbooks'
import {
  buildLocalSuggestions,
  findDimensions,
  findEntityColumn,
  findMeasures,
  humanizeColumn,
} from '../../../core/agent/suggestions'
import { formatCount } from '../../../core/utils/format'
import {
  ActivityIcon,
  ArrowUpIcon,
  BarChartIcon,
  FileIcon,
  GlobeIcon,
  SearchIcon,
  TableIcon,
  ZapIcon,
} from '../../common/Icons'
import { MarkdownText } from '../../render/MarkdownText'
import { useSessionActions, useSessionState } from '../../SessionProvider'

interface StarterItem {
  icon: typeof ActivityIcon
  title: string
  desc: string
  prompt: string
}

const STARTER_ICONS = [ActivityIcon, TableIcon, SearchIcon, FileIcon]

export const Welcome = memo(function Welcome() {
  const { activeSession, digest, isStreaming } = useSessionState()
  const { sendMessage } = useSessionActions()

  const summary = useMemo(() => {
    if (!activeSession) return null

    const docs = activeSession.documents ?? []
    const userTables = (activeSession.tables ?? []).filter((t) => !t.generated)
    if (userTables.length === 0 && docs.length > 0) {
      const totalPages = docs.reduce((sum, d) => sum + (d.pageCount || 0), 0)
      const totalWords = docs.reduce((sum, d) => sum + (d.wordCount || 0), 0)
      const totalChunks = docs.reduce((sum, d) => sum + (d.chunkCount || 0), 0)
      const docNames = docs.map((d) => `**${d.fileName}**`).join(', ')
      const paragraph = `Embedded ${docNames} locally in IndexedDB (**${formatCount(totalPages)}** page${totalPages === 1 ? '' : 's'}, **${formatCount(totalWords)}** words across **${formatCount(totalChunks)}** searchable chunks). Ask any question and get page-cited answers.`
      const starters: StarterItem[] = [
        {
          icon: FileIcon,
          title: 'Executive Summary',
          desc: 'Summarize the key findings, structure, and conclusions with page citations',
          prompt: `Read and summarize ${docs.length === 1 ? `"${docs[0].fileName}"` : 'the attached documents'} thoroughly with an executive summary, key takeaways, and page citations.`,
        },
        {
          icon: TableIcon,
          title: 'Extract Tables & Numbers',
          desc: 'Pull every key metric, date, and structured table into clean Markdown tables',
          prompt: 'Extract all key numbers, metrics, dates, and structured tables from the attached document(s) into clean comparison tables with page citations.',
        },
        {
          icon: SearchIcon,
          title: 'Risks, Gaps & Action Items',
          desc: 'Identify obligations, risks, anomalies, and recommended next steps',
          prompt: 'Identify the main risks, obligations, gaps, and actionable recommendations mentioned in the attached document(s), citing exact page numbers.',
        },
        {
          icon: ActivityIcon,
          title: 'Detailed Section Breakdown',
          desc: 'Walk through every major heading and section in detail',
          prompt: 'Give a structured section-by-section breakdown of the attached document(s), highlighting the most important points in each section with page numbers.',
        },
      ]
      return { paragraph, starters }
    }

    const totalRows = activeSession.tables?.reduce((sum, t) => sum + (t.rowCount || 0), 0) ?? 0
    const primaryTable = activeSession.primaryTable || activeSession.tables?.[0]?.name || 'dataset'
    const digestTable = digest?.tables?.find((t) => t.name === primaryTable) || digest?.tables?.[0]
    const columns = digestTable?.columns ?? []
    const realColumns = columns.filter((c) => !/^column_\d+$/i.test(c.name.trim()))
    const displayColumns = realColumns.length > 0 ? realColumns : columns

    const measures = findMeasures(displayColumns)
    const dimensions = findDimensions(displayColumns, totalRows)
    const entityCol = findEntityColumn(displayColumns, totalRows)
    const colsWithBlanks = displayColumns.filter(
      (c) => typeof c.nullPct === 'number' && c.nullPct >= 1,
    )

    const measureNames = measures.slice(0, 3).map((c) => `**${humanizeColumn(c.name)}**`)
    const dimNames = dimensions.slice(0, 3).map((c) => `**${humanizeColumn(c.name)}**`)

    let paragraph = `Loaded **${formatCount(totalRows)}** rows across **${displayColumns.length || activeSession.tables?.[0]?.columnCount || 0}** columns.`

    if (measureNames.length > 0 && dimNames.length > 0) {
      paragraph += ` Key metrics include ${measureNames.join(', ')}, grouped by ${dimNames.join(', ')}.`
    } else if (measureNames.length > 0) {
      paragraph += ` Key numeric metrics include ${measureNames.join(', ')}.`
    } else if (dimNames.length > 0) {
      paragraph += ` Key dimensions include ${dimNames.join(', ')}.`
    }

    if (colsWithBlanks.length > 0) {
      paragraph += ` Note: **${colsWithBlanks.length}** column${colsWithBlanks.length === 1 ? '' : 's'} contain missing values.`
    }

    // Build data-driven suggestions strictly from the active session's schema
    const localPrompts = buildLocalSuggestions(activeSession, digest)

    const m1 = measures[0] ? humanizeColumn(measures[0].name) : null
    const m2 = measures[1] ? humanizeColumn(measures[1].name) : null
    const d1 = dimensions[0] ? humanizeColumn(dimensions[0].name) : null
    const ent = entityCol ? humanizeColumn(entityCol.name) : null

    const starters: StarterItem[] = localPrompts.slice(0, 4).map((prompt, idx) => {
      const Icon = STARTER_ICONS[idx % STARTER_ICONS.length]
      let title = 'Data Insight'
      if (/top \d+|rank/i.test(prompt)) {
        title = ent && m1 ? `Top ${ent} by ${m1}` : m1 ? `Top Rankings by ${m1}` : 'Top Performers'
      } else if (/share of|across each/i.test(prompt)) {
        title = d1 && m1 ? `${m1} by ${d1}` : 'Category Breakdown'
      } else if (/trended over|changed over/i.test(prompt)) {
        title = m1 ? `${m1} Trend` : 'Time Trend'
      } else if (/compare.*and/i.test(prompt) && m1 && m2) {
        title = `${m1} vs. ${m2}`
      } else if (/distribution|outlier/i.test(prompt)) {
        title = m1 ? `${m1} Distribution` : 'Distribution & Outliers'
      } else if (/missing values/i.test(prompt)) {
        title = 'Missing Values Check'
      }

      return {
        icon: Icon,
        title,
        desc: prompt,
        prompt,
      }
    })

    return {
      paragraph,
      starters,
    }
  }, [activeSession, digest])

  if (!activeSession || !summary) {
    const generalStarters: StarterItem[] = [
      {
        icon: ActivityIcon,
        title: 'How Lumina Tabula Works',
        desc: 'How does in-browser spreadsheet analysis and charting work?',
        prompt: 'Explain how Lumina Tabula works, what files I can analyze, and what charts or summaries I can generate.',
      },
      {
        icon: TableIcon,
        title: 'What Can I Ask My Data?',
        desc: 'See example questions for sales, finance, and research files',
        prompt: 'What are the best questions and analyses I can run once I upload a CSV or Excel spreadsheet?',
      },
      {
        icon: SearchIcon,
        title: '100% Local & Private',
        desc: 'Learn how your spreadsheets stay on your device',
        prompt: 'How does Lumina Tabula keep my spreadsheets private on my device while answering questions?',
      },
      {
        icon: FileIcon,
        title: 'Multi-File & Exports',
        desc: 'Combine multiple workbooks and export PDF, Word, or Excel',
        prompt: 'How can I compare multiple CSV or Excel files together and export reports to PDF, Word, or Excel?',
      },
    ]

    return (
      <article className="message message-assistant message-welcome-plain">
        <div className="markdown">
          <p>
            Welcome to <strong>Lumina Tabula</strong>. You can chat right now to explore how the workspace works, or drop any <strong>CSV</strong>, <strong>Excel (.xlsx)</strong>, <strong>PDF</strong>, or <strong>Word (.docx/.doc)</strong> file into the left <strong>Sources</strong> panel (or anywhere on this chat) to analyze your data and documents in plain English.
          </p>
        </div>

        <div className="welcome-suggestions-grid">
          {generalStarters.map((starter) => {
            const Icon = starter.icon
            return (
              <button
                key={starter.prompt}
                type="button"
                className="welcome-suggestion-card"
                disabled={isStreaming}
                onClick={() => void sendMessage(starter.prompt)}
                title={starter.prompt}
              >
                <div className="welcome-suggestion-icon">
                  <Icon size={15} />
                </div>
                <div className="welcome-suggestion-body">
                  <span className="welcome-suggestion-title">{starter.title}</span>
                  <span className="welcome-suggestion-desc">{starter.desc}</span>
                </div>
                <div className="welcome-suggestion-arrow">
                  <ArrowUpIcon size={13} />
                </div>
              </button>
            )
          })}
        </div>
      </article>
    )
  }

  const { paragraph, starters } = summary
  const userTableCount = (activeSession?.tables ?? []).filter((t) => !t.generated).length
  const getPlaybookIcon = (icon: BusinessPlaybook['icon']) => {
    if (icon === 'sales') return BarChartIcon
    if (icon === 'competitor') return GlobeIcon
    if (icon === 'cashflow') return ActivityIcon
    if (icon === 'trends') return SearchIcon
    if (icon === 'brief') return FileIcon
    return ZapIcon
  }

  return (
    <article className="message message-assistant message-welcome-plain">
      <MarkdownText content={paragraph} />

      <div className="welcome-playbooks-section">
        <div className="welcome-playbooks-label">1-Click Business Playbooks</div>
        <div className="welcome-suggestions-grid">
          {BUSINESS_PLAYBOOKS.map((playbook) => {
            const Icon = getPlaybookIcon(playbook.icon)
            return (
              <button
                key={playbook.id}
                type="button"
                className="welcome-suggestion-card is-playbook"
                disabled={isStreaming}
                onClick={() =>
                  void sendMessage(
                    playbook.buildPrompt({
                      fileName: activeSession?.fileName,
                      tableCount: userTableCount,
                    }),
                  )
                }
                title={playbook.subtitle}
              >
                <div className="welcome-suggestion-icon">
                  <Icon size={15} />
                </div>
                <div className="welcome-suggestion-body">
                  <span className="welcome-suggestion-title">{playbook.title}</span>
                  <span className="welcome-suggestion-desc">{playbook.subtitle}</span>
                </div>
                <div className="welcome-suggestion-arrow">
                  <ArrowUpIcon size={13} />
                </div>
              </button>
            )
          })}
        </div>
      </div>

      <div className="welcome-suggestions-grid">
        {starters.map((starter) => {
          const Icon = starter.icon
          return (
            <button
              key={starter.prompt}
              type="button"
              className="welcome-suggestion-card"
              disabled={isStreaming}
              onClick={() => void sendMessage(starter.prompt)}
              title={starter.prompt}
            >
              <div className="welcome-suggestion-icon">
                <Icon size={15} />
              </div>
              <div className="welcome-suggestion-body">
                <span className="welcome-suggestion-title">{starter.title}</span>
                <span className="welcome-suggestion-desc">{starter.desc}</span>
              </div>
              <div className="welcome-suggestion-arrow">
                <ArrowUpIcon size={13} />
              </div>
            </button>
          )
        })}
      </div>
    </article>
  )
})
