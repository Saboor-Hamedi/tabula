import { Link } from '../../../core/router'
import { ROUTES } from '../../../core/router/paths'
import { ArrowRightIcon, CheckIcon, LockIcon, ShieldCheckIcon } from '../../common/Icons'

export interface LandingTrustStripProps {
  isAuthenticated: boolean
  onNavigateToWorkspace: () => void
  onNavigateToSignUp: () => void
}

/**
 * Concise Local-First Privacy + Compact Pricing Summary for the home page (`/`).
 * Gives first-time visitors clear data boundaries and plan pricing without hunting through nav links.
 */
export function LandingTrustStrip({
  isAuthenticated,
  onNavigateToWorkspace,
  onNavigateToSignUp,
}: LandingTrustStripProps) {
  return (
    <>
      {/* 03 — Local-First Privacy */}
      <section id="local-first" className="landing-section landing-trust-section">
        <div className="landing-container">
          <div className="landing-masthead" data-reveal>
            <div className="landing-masthead-left">
              <span className="landing-kicker">03 — Local-First Privacy</span>
              <h2 className="landing-section-title">
                Clear boundaries for <span className="landing-serif-italic">your data.</span>
              </h2>
            </div>
            <p className="landing-masthead-desc">
              Lumina Tabula is local-first: heavy computation stays in your browser while AI and
              live market lookups receive only the minimum context you ask for.
            </p>
          </div>

          <div className="trust-boundary-grid" data-reveal>
            <div className="trust-boundary-card is-local">
              <div className="trust-boundary-head">
                <LockIcon size={15} />
                <span>Stays in your browser</span>
              </div>
              <h3>Raw CSV &amp; Excel files never leave your device</h3>
              <p>
                Uploaded spreadsheets, local session storage, and DuckDB-WASM SQL execution run
                directly inside your browser tab — zero raw file uploads to external servers.
              </p>
            </div>

            <div className="trust-boundary-card">
              <div className="trust-boundary-head">
                <ShieldCheckIcon size={15} />
                <span>Sent only when you ask</span>
              </div>
              <h3>Prompt + compact schema &amp; aggregated results</h3>
              <p>
                When you run an AI query or live market/competitor benchmark, only your question and
                compact column metadata or aggregated query outputs are transmitted to generate
                insights.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* 04 — Compact Pricing Summary */}
      <section id="plans-summary" className="landing-section landing-compact-pricing-section">
        <div className="landing-container">
          <div className="landing-masthead" data-reveal>
            <div className="landing-masthead-left">
              <span className="landing-kicker">04 — Simple Pricing</span>
              <h2 className="landing-section-title">
                Start free. <span className="landing-serif-italic">Upgrade when ready.</span>
              </h2>
            </div>
            <p className="landing-masthead-desc">
              Try Lumina Tabula immediately as a guest, unlock everything for 7 days with no credit
              card, or upgrade for full team scale.{' '}
              <Link to={ROUTES.pricing} className="trust-inline-link">
                Full pricing &amp; FAQ →
              </Link>
            </p>
          </div>

          <div className="compact-pricing-grid" data-reveal>
            <div className="compact-plan-card">
              <div className="compact-plan-top">
                <span className="compact-plan-name">Free Guest</span>
                <strong className="compact-plan-price">$0</strong>
              </div>
              <p className="compact-plan-desc">
                Drop a file and analyze immediately — no account or signup required.
              </p>
              <ul className="compact-plan-list">
                <li>
                  <CheckIcon size={13} />
                  <span>Local DuckDB-WASM SQL &amp; charts</span>
                </li>
                <li>
                  <CheckIcon size={13} />
                  <span>Instant CSV &amp; Excel analysis</span>
                </li>
              </ul>
              <button
                type="button"
                className="compact-plan-btn"
                onClick={onNavigateToWorkspace}
              >
                <span>Open Workspace</span>
                <ArrowRightIcon size={13} />
              </button>
            </div>

            <div className="compact-plan-card is-featured">
              <div className="compact-plan-top">
                <span className="compact-plan-name">7-Day Free Trial</span>
                <strong className="compact-plan-price">$0 · 7 days</strong>
              </div>
              <p className="compact-plan-desc">
                Full AI analyst, live market benchmarks, and exports with no card required.
              </p>
              <ul className="compact-plan-list">
                <li>
                  <CheckIcon size={13} />
                  <span>Multi-file joins &amp; AI insights</span>
                </li>
                <li>
                  <CheckIcon size={13} />
                  <span>Formula-ready Excel &amp; PDF exports</span>
                </li>
              </ul>
              <button
                type="button"
                className="compact-plan-btn is-primary"
                onClick={isAuthenticated ? onNavigateToWorkspace : onNavigateToSignUp}
              >
                <span>{isAuthenticated ? 'Open Workspace' : 'Start 7-Day Trial'}</span>
                <ArrowRightIcon size={13} />
              </button>
            </div>

            <div className="compact-plan-card">
              <div className="compact-plan-top">
                <span className="compact-plan-name">Premium</span>
                <strong className="compact-plan-price">Full Access</strong>
              </div>
              <p className="compact-plan-desc">
                Higher AI &amp; market research quotas, saved workspaces, and priority exports.
              </p>
              <ul className="compact-plan-list">
                <li>
                  <CheckIcon size={13} />
                  <span>Extended AI &amp; live web benchmarks</span>
                </li>
                <li>
                  <CheckIcon size={13} />
                  <span>Publish &amp; share executive reports</span>
                </li>
              </ul>
              <Link to={ROUTES.pricing} className="compact-plan-btn">
                <span>Compare Plans</span>
                <ArrowRightIcon size={13} />
              </Link>
            </div>
          </div>
        </div>
      </section>
    </>
  )
}
