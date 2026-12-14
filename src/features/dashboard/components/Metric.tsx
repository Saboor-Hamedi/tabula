import type { ReactNode } from 'react'

/**
 * One number with a label.
 *
 * The value uses tabular figures so a row of metrics lines up on the decimal
 * point, which is what makes a dashboard read as measured rather than
 * decorative.
 */

export interface MetricProps {
  label: string
  value: string | number
  hint?: string
  icon?: ReactNode
  onClick?: () => void
  tone?: 'tabula' | 'lumina'
}

export function Metric({ label, value, hint, icon, onClick, tone }: MetricProps) {
  const toneClass = tone ? ` is-${tone}` : ''
  if (onClick) {
    return (
      <button
        type="button"
        className={`dash-metric is-interactive${toneClass}`}
        onClick={onClick}
      >
        <div className="dash-metric-top">
          <span className="dash-metric-label">{label}</span>
          {icon ? <span className="dash-metric-icon">{icon}</span> : null}
        </div>
        <span className="dash-metric-value">{value}</span>
        {hint ? <span className="dash-metric-hint">{hint}</span> : null}
      </button>
    )
  }

  return (
    <div className={`dash-metric${toneClass}`}>
      <div className="dash-metric-top">
        <span className="dash-metric-label">{label}</span>
        {icon ? <span className="dash-metric-icon">{icon}</span> : null}
      </div>
      <span className="dash-metric-value">{value}</span>
      {hint ? <span className="dash-metric-hint">{hint}</span> : null}
    </div>
  )
}
