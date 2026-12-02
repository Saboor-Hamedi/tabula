import { Component, type ErrorInfo, type ReactNode } from 'react'
import { reportDiagnostic } from '../../core/diagnostics'
import { RefreshIcon } from './Icons'

interface ErrorBoundaryProps {
  children: ReactNode
  /** When true, renders a compact, non-blocking recovery banner inside the failed panel only. */
  inline?: boolean
  /** Human-friendly area name shown in the header error dropdown and recovery banner. */
  panelName?: string
  /** Optional key (e.g. current route pathname) that automatically resets error state when changed. */
  resetKey?: string
}

interface ErrorBoundaryState {
  error: Error | null
}

/**
 * Isolated error boundary.
 *
 * Silently logs every render failure to the workspace header error dropdown
 * and keeps the rest of the application interactive instead of covering the
 * whole screen.
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error }
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps): void {
    if (this.state.error && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ error: null })
    }
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    reportDiagnostic(error, 'boundary', {
      panelName: this.props.panelName ?? 'Workspace',
      componentStack: info.componentStack ?? '',
    })
  }

  private handleReset = () => {
    this.setState({ error: null })
  }

  render() {
    if (!this.state.error) return this.props.children

    const label = this.props.panelName ?? 'This section'

    return (
      <div
        className={this.props.inline ? 'inline-error-fallback' : 'inline-error-fallback is-root'}
        role="status"
      >
        <p className="inline-error-text">{label} ran into an issue. Everything else still works.</p>
        <button type="button" className="inline-error-retry-btn" onClick={this.handleReset}>
          <RefreshIcon size={12} />
          <span>Retry</span>
        </button>
      </div>
    )
  }
}
