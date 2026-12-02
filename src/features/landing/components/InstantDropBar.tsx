import { useRef, useState, type DragEvent } from 'react'
import { ACCEPTED_EXTENSIONS } from '../../../core/constants'
import {
  BUSINESS_SAMPLES,
  createSampleFile,
  setPendingUploadFiles,
  type BusinessSampleSpec,
} from '../../../core/utils/pendingFileHandoff'
import { ArrowRightIcon, UploadIcon } from '../../common/Icons'

export interface InstantDropBarProps {
  onOpenWorkspace: () => void
}

/**
 * Compact, zero-signup-wall CSV/Excel dropzone bar for fast time-to-first-insight on `/`.
 * Dropping or choosing a file (or clicking a realistic business sample) hands it straight
 * into `/workspace` for immediate local DuckDB-WASM analysis.
 */
export function InstantDropBar({ onOpenWorkspace }: InstantDropBarProps) {
  const inputRef = useRef<HTMLInputElement | null>(null)
  const [dragging, setDragging] = useState(false)

  const launchWithFiles = (files: File[]) => {
    if (files.length === 0) return
    setPendingUploadFiles(files)
    onOpenWorkspace()
  }

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    event.stopPropagation()
    setDragging(false)
    const dropped = Array.from(event.dataTransfer.files || [])
    launchWithFiles(dropped)
  }

  const handleSample = (sample: BusinessSampleSpec) => {
    launchWithFiles([createSampleFile(sample)])
  }

  return (
    <div
      className={`instant-drop-bar ${dragging ? 'is-dragging' : ''}`}
      onDragEnter={(e) => {
        e.preventDefault()
        e.stopPropagation()
        setDragging(true)
      }}
      onDragOver={(e) => {
        e.preventDefault()
        e.stopPropagation()
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'
        if (!dragging) setDragging(true)
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setDragging(false)
        }
      }}
      onDrop={handleDrop}
      data-reveal
    >
      <input
        ref={inputRef}
        type="file"
        multiple
        accept={ACCEPTED_EXTENSIONS.join(',')}
        className="instant-drop-input"
        aria-label="Upload CSV or Excel file to analyze immediately"
        onChange={(e) => {
          const picked = Array.from(e.target.files || [])
          e.target.value = ''
          launchWithFiles(picked)
        }}
      />

      <div className="instant-drop-main">
        <div className="instant-drop-icon" aria-hidden="true">
          <UploadIcon size={16} />
        </div>
        <div className="instant-drop-copy">
          <strong className="instant-drop-title">
            Drop a CSV or Excel workbook to analyze immediately
          </strong>
          <span className="instant-drop-sub">
            No signup wall · Raw files stay local in your browser
          </span>
        </div>
        <button
          type="button"
          className="instant-drop-pick-btn"
          onClick={() => inputRef.current?.click()}
        >
          <span>Choose File</span>
          <ArrowRightIcon size={13} />
        </button>
      </div>

      <div className="instant-drop-samples">
        <span className="instant-drop-samples-label">Or open a sample:</span>
        <div className="instant-drop-sample-list">
          {BUSINESS_SAMPLES.map((sample) => (
            <button
              key={sample.id}
              type="button"
              className="instant-drop-sample-btn"
              title={sample.summary}
              onClick={() => handleSample(sample)}
            >
              {sample.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
