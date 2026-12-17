import { Component, type ErrorInfo, type ReactNode } from 'react'
import { reportDiagnostic } from '../../core/diagnostics'

interface ErrorBoundaryProps {
  children: ReactNode
  /** Kept for compatibility with inline panel boundaries. */
  inline?: boolean
  /** Human-friendly area name logged to the header error dropdown. */
  panelName?: string
  /** Optional key (e.g. current route pathname) that automatically resets error state when changed. */
  resetKey?: string
}

interface ErrorBoundaryState {
  hasError: boolean
  retryCount: number
}

const MAX_AUTO_RETRIES = 2
const RETRY_WINDOW_MS = 3000

/**
 * Silent, non-blocking error boundary.
 *
 * Logs every render failure strictly to the header ErrorBell dropdown
 * (`reportDiagnostic`) and NEVER renders a blocking "ran into an issue"
 * overlay that hides the screen. Attempts a clean automatic recovery on
 * transient errors and stays visually silent if a sub-tree cannot recover.
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, retryCount: 0 }
  private lastErrorAt = 0
  private retryTimer: number | null = null

  static getDerivedStateFromError(): Partial<ErrorBoundaryState> {
    return { hasError: true }
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps): void {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.clearRetryTimer()
      this.setState({ hasError: false, retryCount: 0 })
    }
  }

  componentWillUnmount(): void {
    this.clearRetryTimer()
  }

  private clearRetryTimer(): void {
    if (this.retryTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.retryTimer)
      this.retryTimer = null
    }
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    reportDiagnostic(error, 'boundary', {
      panelName: this.props.panelName ?? 'Workspace',
      componentStack: info.componentStack ?? '',
    })

    const now = Date.now()
    const withinWindow = now - this.lastErrorAt < RETRY_WINDOW_MS
    const nextRetryCount = withinWindow ? this.state.retryCount + 1 : 1
    this.lastErrorAt = now

    if (nextRetryCount <= MAX_AUTO_RETRIES && typeof window !== 'undefined') {
      this.clearRetryTimer()
      this.retryTimer = window.setTimeout(() => {
        this.retryTimer = null
        this.setState({ hasError: false, retryCount: nextRetryCount })
      }, 60)
    }
  }

  render() {
    if (!this.state.hasError) return this.props.children
    return null
  }
}
