import type { ReactNode } from 'react'

export interface EmptyPlaceholderProps {
  icon?: ReactNode
  title: string
  description?: string
  action?: ReactNode
}

/**
 * Unified, centered empty-state placeholder shared across both the Left Sidebar
 * and Right Inspector panels so every empty state has identical alignment,
 * spacing, and visual weight.
 */
export function EmptyPlaceholder({
  icon,
  title,
  description,
  action,
}: EmptyPlaceholderProps) {
  return (
    <div className="empty-placeholder" role="status">
      {icon ? (
        <div className="empty-placeholder-icon" aria-hidden="true">
          {icon}
        </div>
      ) : null}
      <p className="empty-placeholder-title">{title}</p>
      {description ? <p className="empty-placeholder-desc">{description}</p> : null}
      {action ? <div className="empty-placeholder-action">{action}</div> : null}
    </div>
  )
}
