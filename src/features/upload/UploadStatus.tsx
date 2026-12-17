import { useEffect, useMemo, useState } from 'react'
import type { UploadQueueItem, UploadState } from '../../core/types'
import { AlertIcon, CloseIcon } from '../common/Icons'

const AUTO_DISMISS_MS = 5000

interface ErrorEntry {
  fileName: string | null
  message: string
}

function isUnsupportedError(message: string): boolean {
  return /unsupported file type/i.test(message)
}

/**
 * Collapses one or many upload errors into a single concise sidebar/upload alert
 * so dropping multiple unsupported files never spams stacked red cards.
 */
function summarizeUploadErrors(errors: ErrorEntry[]): { title: string; detail: string } {
  const unsupported = errors.filter((e) => isUnsupportedError(e.message))
  const uniqueNames = Array.from(
    new Set(
      errors
        .map((e) => e.fileName?.trim())
        .filter((name): name is string => Boolean(name)),
    ),
  )

  if (unsupported.length === errors.length) {
    if (uniqueNames.length <= 1) {
      const name = uniqueNames[0]
      return {
        title: 'Unsupported file',
        detail: name
          ? `"${name}" is not supported. Use CSV, Excel (.xlsx), PDF, or Word (.docx, .doc).`
          : 'This file format is not supported. Use CSV, Excel (.xlsx), PDF, or Word (.docx, .doc).',
      }
    }
    const preview = uniqueNames.slice(0, 2).join(', ')
    const extra = uniqueNames.length > 2 ? ` (+${uniqueNames.length - 2} more)` : ''
    return {
      title: `${uniqueNames.length} unsupported files skipped`,
      detail: `${preview}${extra}. Supported: CSV, Excel, PDF, and Word.`,
    }
  }

  if (errors.length === 1) {
    return {
      title: errors[0].fileName || 'Upload failed',
      detail: errors[0].message,
    }
  }

  const first = errors[0]
  return {
    title: `${errors.length} files could not be uploaded`,
    detail: `${first.fileName ? `${first.fileName}: ` : ''}${first.message}`,
  }
}

export function UploadStatus({
  state,
  queue,
  showBusy = false,
  onDismiss,
}: {
  state: UploadState
  queue?: UploadQueueItem[]
  showBusy?: boolean
  onDismiss?: () => void
}) {
  const [locallyDismissedKey, setLocallyDismissedKey] = useState<string | null>(null)

  const errorEntries = useMemo<ErrorEntry[]>(() => {
    if (queue && queue.length > 0) {
      return queue
        .filter((item) => item.phase === 'error')
        .map((item) => ({ fileName: item.fileName, message: item.message }))
    }
    if (state.phase === 'error') {
      return [{ fileName: state.fileName, message: state.message }]
    }
    return []
  }, [queue, state.fileName, state.message, state.phase])

  const busyItems = useMemo(() => {
    if (!showBusy) return []
    if (queue && queue.length > 0) {
      return queue.filter((item) => item.phase !== 'done' && item.phase !== 'error')
    }
    if (state.phase === 'reading' || state.phase === 'ingesting') {
      return [{ id: 'single-busy', fileName: state.fileName, message: state.message }]
    }
    return []
  }, [queue, showBusy, state.fileName, state.message, state.phase])

  const errorKey = useMemo(
    () => errorEntries.map((e) => `${e.fileName ?? ''}:${e.message}`).join('|'),
    [errorEntries],
  )

  useEffect(() => {
    if (!errorKey) return
    const timer = window.setTimeout(() => {
      if (onDismiss) {
        onDismiss()
      } else {
        setLocallyDismissedKey(errorKey)
      }
    }, AUTO_DISMISS_MS)
    return () => window.clearTimeout(timer)
  }, [errorKey, onDismiss])

  const showError = errorEntries.length > 0 && locallyDismissedKey !== errorKey
  if (!showError && busyItems.length === 0) {
    return null
  }

  const errorSummary = showError ? summarizeUploadErrors(errorEntries) : null

  const handleClose = () => {
    setLocallyDismissedKey(errorKey)
    onDismiss?.()
  }

  return (
    <div className="upload-status-list">
      {errorSummary ? (
        <div className="upload-status is-error" role="alert">
          <AlertIcon size={15} />
          <div>
            <strong>{errorSummary.title}</strong>
            <span>{errorSummary.detail}</span>
          </div>
          <button
            type="button"
            className="upload-status-close"
            onClick={handleClose}
            aria-label="Dismiss upload notice"
            title="Dismiss"
          >
            <CloseIcon size={13} />
          </button>
        </div>
      ) : null}

      {busyItems.map((item) => (
        <div key={item.id} className="upload-status is-busy" role="status">
          <span className="spinner" aria-hidden />
          <div>
            <strong>{item.fileName || item.message}</strong>
            {item.fileName ? <span>{item.message}</span> : null}
          </div>
        </div>
      ))}
    </div>
  )
}
