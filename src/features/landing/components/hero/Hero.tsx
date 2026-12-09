import { lazy, Suspense, type ReactNode } from 'react'
import {
  ArrowRightIcon,
  ChevronDownIcon,
} from '../../../common/Icons'
import { HeroWorkbenchPreview } from './HeroWorkbenchPreview'
import type { HeroSceneVariant } from './three/buildWorkstationScene'
import './hero.css'

const Hero3DCanvas = lazy(() => import('./Hero3DCanvas'))

/**
 * Single source of truth for the full-viewport, full-width unified Hero.
 *
 * Variants:
 * - `landing`: Front page — 3D user at computer analyzing data & scanning records
 * - `features`: Capabilities page — 3D user at dual-monitor workstation & live markets
 * - `sources`: Open Research Directory — 3D user at computer streaming from open repositories
 * - `posts`: Published Insights — 3D user at editorial workstation publishing data reports
 */
export type HeroVariant = HeroSceneVariant

export interface HeroProps {
  variant?: HeroVariant
  isAuthenticated?: boolean
  onNavigateToAuth?: (mode?: 'signin' | 'signup') => void
  onNavigateToApp?: () => void
  onTryDemo?: () => void
  scrollTo?: (id: string) => void
  /** Optional extra action slot (e.g. admin "Publish Post" button on `/posts`) */
  actionSlot?: ReactNode
}

export function Hero({
  variant = 'landing',
  isAuthenticated = false,
  onNavigateToAuth,
  onNavigateToApp,
  scrollTo,
  actionSlot,
}: HeroProps) {
  const handlePrimaryAction = () => {
    if (isAuthenticated) {
      onNavigateToApp?.()
    } else if (onNavigateToAuth) {
      onNavigateToAuth('signup')
    } else {
      onNavigateToApp?.()
    }
  }

  const scrollTarget =
    variant === 'landing'
      ? 'demo'
      : variant === 'features'
        ? 'features'
        : variant === 'sources'
          ? 'sources-directory'
          : 'posts-feed'

  return (
    <section className={`unified-hero unified-hero--${variant}`}>
      <div className="hero-ledger-grid" aria-hidden="true" />

      <div className="unified-hero-container">
        <div className="unified-hero-copy">
          {variant === 'landing' ? (
            <>
              <span className="unified-hero-kicker hero-anim hero-anim-1">
                In-Browser Analytical Workspace
              </span>

              <h1 className="unified-hero-title hero-anim hero-anim-2">
                Know your data. Grow your{' '}
                <span className="unified-hero-serif">business.</span>
              </h1>

              <p className="unified-hero-subtitle hero-anim hero-anim-2">
                Analyze millions of spreadsheet rows, uncover winning products &amp; live market
                trends, and benchmark competitors from any website — turning raw data into growth
                moves right inside your browser.
              </p>

              <div className="unified-hero-cta-group hero-anim hero-anim-3">
                <button
                  type="button"
                  className="landing-cta-btn landing-cta-primary landing-cta-lg landing-cta-sheen"
                  onClick={handlePrimaryAction}
                >
                  <span>{isAuthenticated ? 'Open Workspace' : 'Analyze Free Now'}</span>
                  <ArrowRightIcon size={16} />
                </button>

                {scrollTo ? (
                  <button
                    type="button"
                    className="unified-hero-text-link"
                    onClick={() => scrollTo('demo')}
                  >
                    <span>See how it works</span>
                    <ChevronDownIcon size={15} />
                  </button>
                ) : null}
              </div>

              <p className="unified-hero-footnote hero-anim hero-anim-4">
                Free to start &nbsp;·&nbsp; Live market trends &amp; website scraping &nbsp;·&nbsp;
                Local-first privacy
              </p>
            </>
          ) : null}

          {variant === 'features' ? (
            <>
              <span className="unified-hero-kicker hero-anim hero-anim-1">
                Capabilities &amp; Market Intelligence
              </span>

              <h1 className="unified-hero-title hero-anim hero-anim-2">
                Built for serious{' '}
                <span className="unified-hero-serif">spreadsheet work.</span>
              </h1>

              <p className="unified-hero-subtitle hero-anim hero-anim-2">
                An in-browser DuckDB analytical engine paired with live market benchmarking —
                compare pricing, scrape competitor signals, and run real SQL while keeping raw
                spreadsheets on your device.
              </p>

              <div className="unified-hero-cta-group hero-anim hero-anim-3">
                <button
                  type="button"
                  className="landing-cta-btn landing-cta-primary landing-cta-lg landing-cta-sheen"
                  onClick={handlePrimaryAction}
                >
                  <span>{isAuthenticated ? 'Open Workspace' : 'Analyze Free Now'}</span>
                  <ArrowRightIcon size={16} />
                </button>

                {scrollTo ? (
                  <button
                    type="button"
                    className="unified-hero-text-link"
                    onClick={() => scrollTo('features')}
                  >
                    <span>Explore capabilities</span>
                    <ChevronDownIcon size={15} />
                  </button>
                ) : null}
              </div>

              <p className="unified-hero-footnote hero-anim hero-anim-4">
                DuckDB-WASM Engine &nbsp;·&nbsp; Raw Files Stay Local &nbsp;·&nbsp; Live Market
                Benchmarks
              </p>
            </>
          ) : null}

          {variant === 'sources' ? (
            <>
              <span className="unified-hero-kicker hero-anim hero-anim-1">
                Open Research Directory
              </span>

              <h1 className="unified-hero-title hero-anim hero-anim-2">
                Verified datasets,{' '}
                <span className="unified-hero-serif">ready to query.</span>
              </h1>

              <p className="unified-hero-subtitle hero-anim hero-anim-2">
                Browse curated open-data hubs like Kaggle, Hugging Face, World Bank, and Our World
                in Data — inspect schemas in real time and mount CSV workbooks straight into Tabula.
              </p>

              <div className="unified-hero-cta-group hero-anim hero-anim-3">
                {onNavigateToApp ? (
                  <button
                    type="button"
                    className="landing-cta-btn landing-cta-primary landing-cta-lg landing-cta-sheen"
                    onClick={onNavigateToApp}
                  >
                    <span>Open Workspace</span>
                    <ArrowRightIcon size={16} />
                  </button>
                ) : null}

                {scrollTo ? (
                  <button
                    type="button"
                    className="unified-hero-text-link"
                    onClick={() => scrollTo('sources-directory')}
                  >
                    <span>Browse all repositories</span>
                    <ChevronDownIcon size={15} />
                  </button>
                ) : null}
              </div>

              <p className="unified-hero-footnote hero-anim hero-anim-4">
                Instant Business Templates &nbsp;·&nbsp; External Research Catalogs &nbsp;·&nbsp;
                Local-First Processing
              </p>
            </>
          ) : null}

          {variant === 'posts' ? (
            <>
              <span className="unified-hero-kicker hero-anim hero-anim-1">
                Published Posts
              </span>

              <h1 className="unified-hero-title hero-anim hero-anim-2">
                Data stories &amp;{' '}
                <span className="unified-hero-serif">research reports.</span>
              </h1>

              <p className="unified-hero-subtitle hero-anim hero-anim-2">
                Published analyses from the Lumina Tabula workspace — every SQL table, chart, and
                diagram preserved exactly as it was produced.
              </p>

              <div className="unified-hero-cta-group hero-anim hero-anim-3">
                {actionSlot}
                {scrollTo ? (
                  <button
                    type="button"
                    className="unified-hero-text-link"
                    onClick={() => scrollTo('posts-feed')}
                  >
                    <span>Browse published stories</span>
                    <ChevronDownIcon size={15} />
                  </button>
                ) : null}
              </div>

              <p className="unified-hero-footnote hero-anim hero-anim-4">
                Live Interactive Charts &nbsp;·&nbsp; Reproducible SQL &nbsp;·&nbsp; Verified
                Reports
              </p>
            </>
          ) : null}
        </div>

        <div className="unified-hero-visual hero-anim hero-anim-2">
          {variant === 'landing' ? (
            <HeroWorkbenchPreview
              onLaunchWorkspace={() => (onNavigateToApp ? onNavigateToApp() : handlePrimaryAction())}
            />
          ) : (
            <Suspense fallback={<div className="hero-3d-skeleton" aria-hidden="true" />}>
              <Hero3DCanvas variant={variant} />
            </Suspense>
          )}
        </div>
      </div>

      {scrollTo ? (
        <button
          type="button"
          className="unified-hero-scroll"
          aria-label="Scroll to next section"
          onClick={() => scrollTo(scrollTarget)}
        >
          <ChevronDownIcon size={16} />
        </button>
      ) : null}
    </section>
  )
}
