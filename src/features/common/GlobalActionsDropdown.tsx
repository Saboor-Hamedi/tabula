import { useContext, useState } from 'react'
import {
  exportAnalysisAsDoc,
  exportAnalysisAsPdf,
  exportAnalysisAsText,
} from '../../core/export/exportFormats'
import type { ChatMessage, ExecutedCodeTable, Session } from '../../core/types'
import {
  CheckIcon,
  CopyIcon,
  DownloadIcon,
  EllipsisIcon,
  FileIcon,
  PencilIcon,
  PlayIcon,
  RefreshIcon,
  SendIcon,
} from './Icons'
import { DropdownMenu, type DropdownMenuItem } from './DropdownMenu'
import { SessionActionsContext, SessionStateContext } from '../session/sessionContext'

export interface GlobalActionsDropdownProps {
  /** Context where this global dropdown is mounted: on a code wrapper or at the bottom of a response. */
  variant: 'code' | 'response'
  /** Target assistant message (used when exporting from a response bubble). */
  message?: ChatMessage
  /** Dataset name fallback for exports. */
  datasetName?: string | null
  /** Callback to copy rich answer text (response variant). */
  onCopyResponse?: () => void | Promise<void>
  /** Callback to save response to notes (response variant). */
  onSaveToNotes?: () => void
  /** Code string & callbacks (code wrapper variant). */
  code?: string
  languageLabel?: string
  isExecutable?: boolean
  isEditing?: boolean
  isModified?: boolean
  isLiveRunning?: boolean
  isAskingAgent?: boolean
  disableRun?: boolean
  table?: ExecutedCodeTable
  images?: string[]
  stdout?: string
  onToggleAskAgent?: () => void
  onToggleEditCode?: () => void
  onResetCode?: () => void
  onRunCode?: () => void
  className?: string
}

/**
 * Global unified dropdown used on every CodeWrapper and at the bottom of every response.
 * Centralizes all code controls, copy/note actions, and PDF / DOCS (.docx) / TXT exports
 * inside one stable dropdown menu so no inline badges or buttons clutter or shake the UI.
 */
export function GlobalActionsDropdown({
  variant,
  message,
  datasetName = null,
  onCopyResponse,
  onSaveToNotes,
  code = '',
  isExecutable = false,
  isEditing = false,
  isModified = false,
  isLiveRunning = false,
  isAskingAgent = false,
  disableRun = false,
  table,
  images,
  stdout,
  onToggleAskAgent,
  onToggleEditCode,
  onResetCode,
  onRunCode,
  className = '',
}: GlobalActionsDropdownProps) {
  const sessionState = useContext(SessionStateContext)
  const sessionActions = useContext(SessionActionsContext)
  const [copied, setCopied] = useState(false)
  const [savedNote, setSavedNote] = useState(false)
  const [exportingFormat, setExportingFormat] = useState<'pdf' | 'docx' | 'txt' | null>(null)

  const resolveExportPayload = (): { session: Session; exportMessages: ChatMessage[] } => {
    const session: Session = sessionState?.activeSession ?? {
      id: 'export',
      fileName: datasetName || 'Executive_Report.xlsx',
      fileType: 'xlsx',
      fileSize: 0,
      uploadedAt: Date.now(),
      schemaName: 'main',
      tables: [],
      primaryTable: null,
    }

    if (message) {
      return { session, exportMessages: [message] }
    }

    // Build a synthetic export message when triggered directly from a CodeWrapper
    const parts: string[] = []
    if (table && table.headers.length > 0 && table.rows.length > 0) {
      const esc = (v: string) => String(v ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ').trim() || '—'
      const headerLine = `| ${table.headers.map(esc).join(' | ')} |`
      const sepLine = `| ${table.headers.map(() => '---').join(' | ')} |`
      const bodyLines = table.rows
        .slice(0, 100)
        .map((r) => `| ${table.headers.map((_, i) => esc(r[i] ?? '')).join(' | ')} |`)
        .join('\n')
      parts.push(`${headerLine}\n${sepLine}\n${bodyLines}`)
    }
    if (stdout?.trim()) {
      parts.push(stdout.trim())
    }
    if (parts.length === 0 && code.trim()) {
      parts.push(code.trim())
    }

    const syntheticMessage: ChatMessage = {
      id: `code-export-${Date.now()}`,
      role: 'assistant',
      content: parts.join('\n\n'),
      createdAt: Date.now(),
      ...(Array.isArray(images) && images.length > 0 ? { images } : {}),
    }

    const activeMessages = sessionState?.messages?.filter((m) => m.role === 'assistant') ?? []
    return {
      session,
      exportMessages:
        parts.length > 0 || (images && images.length > 0)
          ? [syntheticMessage]
          : activeMessages.length > 0
            ? activeMessages
            : [syntheticMessage],
    }
  }

  const handleCopy = async () => {
    try {
      if (variant === 'response' && onCopyResponse) {
        await onCopyResponse()
      } else {
        await navigator.clipboard.writeText(code)
      }
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1500)
    } catch {
      setCopied(false)
    }
  }

  const handleSaveNotes = () => {
    if (onSaveToNotes) {
      onSaveToNotes()
    } else if (sessionActions) {
      const noteText = stdout?.trim() || code.trim()
      if (noteText) sessionActions.saveToNotes(noteText)
    }
    setSavedNote(true)
    window.setTimeout(() => setSavedNote(false), 1800)
  }

  const handleExportPdf = async () => {
    if (exportingFormat) return
    setExportingFormat('pdf')
    try {
      const { session, exportMessages } = resolveExportPayload()
      await exportAnalysisAsPdf(session, exportMessages)
    } catch (err) {
      console.warn('PDF export failed:', err)
    } finally {
      setExportingFormat(null)
    }
  }

  const handleExportDocx = async () => {
    if (exportingFormat) return
    setExportingFormat('docx')
    try {
      const { session, exportMessages } = resolveExportPayload()
      await exportAnalysisAsDoc(session, exportMessages)
    } catch (err) {
      console.warn('Word export failed:', err)
    } finally {
      setExportingFormat(null)
    }
  }

  const handleExportTxt = () => {
    if (exportingFormat) return
    setExportingFormat('txt')
    try {
      const { session, exportMessages } = resolveExportPayload()
      exportAnalysisAsText(session, exportMessages)
    } catch (err) {
      console.warn('TXT export failed:', err)
    } finally {
      setExportingFormat(null)
    }
  }

  const items: DropdownMenuItem[] = []

  if (variant === 'code') {
    if (sessionActions && isExecutable && onToggleAskAgent) {
      items.push({
        key: 'ask',
        label: isAskingAgent ? 'Cancel ask' : 'Ask to edit',
        icon: <SendIcon size={12} />,
        onSelect: onToggleAskAgent,
        hint: 'Ask agent to edit or fix this code',
      })
    }
    if (isExecutable && onToggleEditCode) {
      items.push({
        key: 'edit',
        label: isEditing ? 'Done editing' : 'Edit code',
        icon: isEditing ? <CheckIcon size={12} /> : <PencilIcon size={12} />,
        onSelect: onToggleEditCode,
      })
    }
    if (isModified && onResetCode) {
      items.push({
        key: 'reset',
        label: 'Reset to original',
        icon: <RefreshIcon size={12} />,
        onSelect: onResetCode,
      })
    }
    if (sessionActions && isExecutable && onRunCode) {
      items.push({
        key: 'run',
        label: isLiveRunning ? 'Running…' : 'Run code',
        icon: <PlayIcon size={12} />,
        onSelect: onRunCode,
        disabled: disableRun || isLiveRunning,
      })
    }
    items.push({
      key: 'copy',
      label: copied ? 'Copied' : 'Copy code',
      icon: copied ? <CheckIcon size={12} /> : <CopyIcon size={12} />,
      onSelect: () => void handleCopy(),
    })
  } else {
    items.push(
      {
        key: 'copy',
        label: copied ? 'Copied' : 'Copy text',
        icon: copied ? <CheckIcon size={12} /> : <CopyIcon size={12} />,
        onSelect: () => void handleCopy(),
      },
      {
        key: 'note',
        label: savedNote ? 'Saved to Notes' : 'Save to Notes',
        icon: savedNote ? <CheckIcon size={12} /> : <FileIcon size={12} />,
        onSelect: handleSaveNotes,
      },
    )
  }

  if (variant === 'response') {
    items.push(
      {
        key: 'pdf',
        label: exportingFormat === 'pdf' ? 'Exporting PDF…' : 'Export as PDF',
        icon: <DownloadIcon size={13} />,
        onSelect: () => void handleExportPdf(),
        disabled: exportingFormat !== null,
        hint: 'Download formatted PDF document',
        dividerBefore: true,
      },
      {
        key: 'docx',
        label: exportingFormat === 'docx' ? 'Exporting Docs…' : 'Export as Docs',
        icon: <DownloadIcon size={13} />,
        onSelect: () => void handleExportDocx(),
        disabled: exportingFormat !== null,
        hint: 'Download Word (.docx) document',
      },
      {
        key: 'txt',
        label: exportingFormat === 'txt' ? 'Exporting TXT…' : 'Export as TXT',
        icon: <DownloadIcon size={13} />,
        onSelect: handleExportTxt,
        disabled: exportingFormat !== null,
        hint: 'Download plain text (.txt)',
      },
    )
  }

  return (
    <DropdownMenu
      className={className || (variant === 'code' ? 'code-actions-dropdown' : 'message-tools-dropdown')}
      items={items}
      trigger={({ open, toggle }) => (
        <button
          type="button"
          className={
            variant === 'code'
              ? `code-ellipsis-btn ${open ? 'is-open' : ''}`
              : 'tool-btn message-more-btn'
          }
          onClick={toggle}
          aria-label={variant === 'code' ? 'Code & export actions' : 'Response & export actions'}
          aria-expanded={open}
          title="Actions & Export (PDF, DOCS, TXT)"
        >
          <EllipsisIcon size={variant === 'code' ? 14 : 13} />
        </button>
      )}
    />
  )
}
