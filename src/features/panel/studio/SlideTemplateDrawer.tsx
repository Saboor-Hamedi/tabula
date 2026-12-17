import { memo } from 'react'
import type { PresentationTheme } from '../../../core/export/exportPptx'
import type { SlideLayoutType } from '../../../core/studio/slideLayouts'
import { CloseIcon } from '../../common/Icons'

export interface SlideTemplateCardDef {
  id: SlideLayoutType
  label: string
  hint: string
}

const SLIDE_TEMPLATES: readonly SlideTemplateCardDef[] = [
  { id: 'auto', label: 'Default', hint: 'Restore this slide’s default layout' },
  { id: 'cards-grid', label: 'Editorial Cards', hint: '2–4 structured cards' },
  { id: 'kpi-grid', label: 'KPI Metrics', hint: 'Key numbers row' },
  { id: 'big-stat', label: 'Hero Stat', hint: '1 big stat + points' },
  { id: 'timeline', label: 'Timeline', hint: 'Milestone steps' },
  { id: 'comparison', label: 'Comparison', hint: 'Two balanced panels' },
  { id: 'quote', label: 'Pull Quote', hint: 'Callout statement' },
  { id: 'section-divider', label: 'Section Break', hint: 'Chapter divider' },
  { id: 'split-visual', label: 'Visual Right', hint: 'Text + right visual' },
  { id: 'split-visual-left', label: 'Visual Left', hint: 'Left visual + text' },
  { id: 'standard', label: 'Editorial', hint: 'Clean narrative flow' },
]

const PRESENTATION_THEMES: ReadonlyArray<{
  id: PresentationTheme
  label: string
  bg: string
  surface: string
  accent: string
  ink: string
}> = [
  { id: 'studio', label: 'App', bg: 'var(--bg)', surface: 'var(--surface)', accent: 'var(--accent, #2563eb)', ink: 'var(--text)' },
  { id: 'paper', label: 'Paper', bg: '#ffffff', surface: '#f8fafc', accent: '#1d4ed8', ink: '#0f172a' },
  { id: 'warm', label: 'Warm', bg: '#faf7f2', surface: '#f3ede3', accent: '#9a3412', ink: '#1c1917' },
  { id: 'ink', label: 'Ink', bg: '#111318', surface: '#191d26', accent: '#60a5fa', ink: '#f4f4f6' },
]

function TemplateWireframe({ kind }: { kind: SlideLayoutType }) {
  switch (kind) {
    case 'cards-grid':
      return (
        <svg viewBox="0 0 64 36" className="studio-tpl-svg" aria-hidden="true">
          <rect x="4" y="4" width="24" height="3" rx="1" fill="currentColor" opacity="0.55" />
          <rect x="4" y="11" width="17" height="20" rx="2.5" fill="currentColor" opacity="0.16" />
          <rect x="23.5" y="11" width="17" height="20" rx="2.5" fill="currentColor" opacity="0.16" />
          <rect x="43" y="11" width="17" height="20" rx="2.5" fill="currentColor" opacity="0.16" />
        </svg>
      )
    case 'kpi-grid':
      return (
        <svg viewBox="0 0 64 36" className="studio-tpl-svg" aria-hidden="true">
          <rect x="4" y="10" width="17" height="20" rx="2.5" fill="currentColor" opacity="0.14" />
          <rect x="4" y="10" width="17" height="2.5" rx="1" fill="var(--accent, currentColor)" />
          <rect x="23.5" y="10" width="17" height="20" rx="2.5" fill="currentColor" opacity="0.14" />
          <rect x="23.5" y="10" width="17" height="2.5" rx="1" fill="var(--accent, currentColor)" />
          <rect x="43" y="10" width="17" height="20" rx="2.5" fill="currentColor" opacity="0.14" />
          <rect x="43" y="10" width="17" height="2.5" rx="1" fill="var(--accent, currentColor)" />
        </svg>
      )
    case 'big-stat':
      return (
        <svg viewBox="0 0 64 36" className="studio-tpl-svg" aria-hidden="true">
          <rect x="4" y="7" width="23" height="22" rx="3" fill="var(--accent, currentColor)" opacity="0.22" />
          <rect x="32" y="10" width="26" height="3" rx="1.2" fill="currentColor" opacity="0.5" />
          <rect x="32" y="16.5" width="22" height="3" rx="1.2" fill="currentColor" opacity="0.35" />
          <rect x="32" y="23" width="24" height="3" rx="1.2" fill="currentColor" opacity="0.35" />
        </svg>
      )
    case 'timeline':
      return (
        <svg viewBox="0 0 64 36" className="studio-tpl-svg" aria-hidden="true">
          <line x1="12" y1="13" x2="52" y2="13" stroke="currentColor" strokeWidth="1.5" opacity="0.35" />
          <circle cx="12" cy="13" r="3.5" fill="var(--accent, currentColor)" />
          <circle cx="32" cy="13" r="3.5" fill="var(--accent, currentColor)" />
          <circle cx="52" cy="13" r="3.5" fill="var(--accent, currentColor)" />
          <rect x="5" y="20" width="14" height="10" rx="2" fill="currentColor" opacity="0.16" />
          <rect x="25" y="20" width="14" height="10" rx="2" fill="currentColor" opacity="0.16" />
          <rect x="45" y="20" width="14" height="10" rx="2" fill="currentColor" opacity="0.16" />
        </svg>
      )
    case 'comparison':
      return (
        <svg viewBox="0 0 64 36" className="studio-tpl-svg" aria-hidden="true">
          <rect x="4" y="7" width="26" height="23" rx="2.5" fill="currentColor" opacity="0.15" />
          <rect x="4" y="7" width="26" height="2.5" rx="1" fill="var(--accent, currentColor)" />
          <rect x="34" y="7" width="26" height="23" rx="2.5" fill="currentColor" opacity="0.1" />
          <rect x="34" y="7" width="26" height="2.5" rx="1" fill="currentColor" opacity="0.45" />
        </svg>
      )
    case 'quote':
      return (
        <svg viewBox="0 0 64 36" className="studio-tpl-svg" aria-hidden="true">
          <rect x="9" y="8" width="46" height="20" rx="3" fill="currentColor" opacity="0.12" />
          <rect x="9" y="8" width="2.5" height="20" rx="1" fill="var(--accent, currentColor)" />
          <rect x="16" y="13" width="32" height="3" rx="1.2" fill="currentColor" opacity="0.55" />
          <rect x="16" y="19" width="24" height="2.5" rx="1.2" fill="currentColor" opacity="0.35" />
        </svg>
      )
    case 'section-divider':
      return (
        <svg viewBox="0 0 64 36" className="studio-tpl-svg" aria-hidden="true">
          <rect x="2" y="2" width="60" height="32" rx="3" fill="var(--accent, currentColor)" opacity="0.14" />
          <rect x="10" y="13" width="34" height="4.5" rx="1.5" fill="currentColor" opacity="0.7" />
          <rect x="10" y="21" width="22" height="2.5" rx="1" fill="currentColor" opacity="0.35" />
        </svg>
      )
    case 'split-visual':
      return (
        <svg viewBox="0 0 64 36" className="studio-tpl-svg" aria-hidden="true">
          <rect x="4" y="9" width="22" height="3" rx="1.2" fill="currentColor" opacity="0.5" />
          <rect x="4" y="15.5" width="20" height="2.5" rx="1" fill="currentColor" opacity="0.3" />
          <rect x="4" y="21" width="18" height="2.5" rx="1" fill="currentColor" opacity="0.3" />
          <rect x="31" y="7" width="29" height="22" rx="2.5" fill="var(--accent, currentColor)" opacity="0.2" />
        </svg>
      )
    case 'split-visual-left':
      return (
        <svg viewBox="0 0 64 36" className="studio-tpl-svg" aria-hidden="true">
          <rect x="4" y="7" width="29" height="22" rx="2.5" fill="var(--accent, currentColor)" opacity="0.2" />
          <rect x="38" y="9" width="22" height="3" rx="1.2" fill="currentColor" opacity="0.5" />
          <rect x="38" y="15.5" width="20" height="2.5" rx="1" fill="currentColor" opacity="0.3" />
          <rect x="38" y="21" width="18" height="2.5" rx="1" fill="currentColor" opacity="0.3" />
        </svg>
      )
    case 'standard':
      return (
        <svg viewBox="0 0 64 36" className="studio-tpl-svg" aria-hidden="true">
          <rect x="4" y="6" width="28" height="3.5" rx="1.2" fill="currentColor" opacity="0.6" />
          <rect x="4" y="14" width="52" height="2.5" rx="1" fill="currentColor" opacity="0.32" />
          <rect x="4" y="20" width="46" height="2.5" rx="1" fill="currentColor" opacity="0.32" />
          <rect x="4" y="26" width="38" height="2.5" rx="1" fill="currentColor" opacity="0.32" />
        </svg>
      )
    default:
      return (
        <svg viewBox="0 0 64 36" className="studio-tpl-svg" aria-hidden="true">
          <rect x="4" y="6" width="24" height="3.5" rx="1.2" fill="var(--accent, currentColor)" opacity="0.7" />
          <rect x="4" y="13" width="26" height="17" rx="2.5" fill="currentColor" opacity="0.16" />
          <rect x="34" y="13" width="26" height="7.5" rx="2" fill="currentColor" opacity="0.16" />
          <rect x="34" y="22.5" width="26" height="7.5" rx="2" fill="currentColor" opacity="0.16" />
        </svg>
      )
  }
}

export type TemplateApplyScope = 'all' | 'single'

export interface SlideTemplateDrawerProps {
  activeLayout: SlideLayoutType
  activeTheme: PresentationTheme
  templateScope: TemplateApplyScope
  hasImage: boolean
  editMode: boolean
  sourceEditMode: boolean
  autoPolishing?: boolean
  onChangeScope: (scope: TemplateApplyScope) => void
  onSelectLayout: (layout: SlideLayoutType) => void
  onSelectTheme: (theme: PresentationTheme) => void
  onAttachImage: () => void
  onRemoveImage: () => void
  onToggleSourceEdit: () => void
  onAutoPolishDeck: () => void
  onClose: () => void
}

/**
 * Right-side Templates & Design panel.
 * First card ("Default") always restores the clean default layout without
 * altering any slide text, notes, or image data. Supports applying a template
 * to All Slides (default) or This Slide only.
 */
export const SlideTemplateDrawer = memo(function SlideTemplateDrawer({
  activeLayout,
  activeTheme,
  templateScope,
  hasImage,
  editMode,
  sourceEditMode,
  autoPolishing = false,
  onChangeScope,
  onSelectLayout,
  onSelectTheme,
  onAttachImage,
  onRemoveImage,
  onToggleSourceEdit,
  onAutoPolishDeck,
  onClose,
}: SlideTemplateDrawerProps) {
  return (
    <aside className="studio-presenter-design-drawer" aria-label="Slide templates and design">
      <div className="studio-design-head">
        <div className="studio-design-head-left">
          <span className="studio-design-title">Templates & Design</span>
        </div>
        <div className="studio-design-head-right">
          <button
            type="button"
            className="studio-design-close-btn"
            onClick={onClose}
            aria-label="Close templates panel"
          >
            <CloseIcon size={13} />
          </button>
        </div>
      </div>

      <div className="studio-design-scroll">
        <section className="studio-design-section">
          <div className="studio-design-label-row">
            <span className="studio-design-label">Slide Templates</span>
            <div className="studio-design-scope" role="group" aria-label="Template scope">
              <button
                type="button"
                className={`studio-design-scope-btn ${templateScope === 'all' ? 'is-active' : ''}`}
                onClick={() => onChangeScope('all')}
              >
                All Slides
              </button>
              <button
                type="button"
                className={`studio-design-scope-btn ${templateScope === 'single' ? 'is-active' : ''}`}
                onClick={() => onChangeScope('single')}
              >
                This Slide
              </button>
            </div>
          </div>
          <div className="studio-tpl-grid">
            {SLIDE_TEMPLATES.map((tpl) => {
              const isActive = activeLayout === tpl.id
              return (
                <button
                  key={tpl.id}
                  type="button"
                  className={`studio-tpl-card ${isActive ? 'is-active' : ''}`}
                  onClick={() => onSelectLayout(tpl.id)}
                  title={tpl.hint}
                >
                  <span className={`studio-tpl-preview is-theme-${activeTheme}`}>
                    <TemplateWireframe kind={tpl.id} />
                  </span>
                  <span className="studio-tpl-name">{tpl.label}</span>
                </button>
              )
            })}
          </div>
        </section>

        <section className="studio-design-section">
          <span className="studio-design-label">Color Theme</span>
          <div className="studio-theme-swatch-grid">
            {PRESENTATION_THEMES.map((t) => {
              const isActive = activeTheme === t.id
              return (
                <button
                  key={t.id}
                  type="button"
                  className={`studio-theme-swatch ${isActive ? 'is-active' : ''}`}
                  onClick={() => onSelectTheme(t.id)}
                >
                  <span
                    className="studio-theme-preview"
                    style={{ background: t.bg, borderColor: t.surface }}
                  >
                    <span className="studio-theme-bar" style={{ background: t.accent }} />
                    <span className="studio-theme-dot" style={{ background: t.ink }} />
                  </span>
                  <span className="studio-theme-name">{t.label}</span>
                </button>
              )
            })}
          </div>
        </section>

        <section className="studio-design-section">
          <span className="studio-design-label">Slide Media & Actions</span>
          <div className="studio-design-actions">
            <button
              type="button"
              className="studio-design-action-btn is-accent"
              disabled={autoPolishing}
              onClick={onAutoPolishDeck}
              title="Tighten copy, fix overflow, and balance templates across all slides"
            >
              {autoPolishing ? 'Polishing Deck…' : 'Auto-Polish Entire Deck'}
            </button>
            <button
              type="button"
              className="studio-design-action-btn"
              onClick={onAttachImage}
            >
              {hasImage ? 'Replace Slide Image' : '+ Add Slide Image'}
            </button>
            {hasImage ? (
              <button
                type="button"
                className="studio-design-action-btn is-danger"
                onClick={onRemoveImage}
              >
                Remove Slide Image
              </button>
            ) : null}
            {editMode ? (
              <button
                type="button"
                className={`studio-design-action-btn ${sourceEditMode ? 'is-active' : ''}`}
                onClick={onToggleSourceEdit}
              >
                {sourceEditMode ? 'Switch to Visual Edit' : 'Edit Raw Source'}
              </button>
            ) : null}
          </div>
        </section>
      </div>
    </aside>
  )
})
