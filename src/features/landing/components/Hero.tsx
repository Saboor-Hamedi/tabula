import { ArrowRightIcon, ChevronDownIcon } from '../../common/Icons'
import { HeroPixelField } from '../../common/HeroPixelField'
import { HeroSearch } from './HeroSearch'

/**
 * The hero.
 *
 * Full-width, full-viewport editorial centerpiece.
 * Architectural ledger lines, living light, expressive serif-sans contrast,
 * and zero visual clutter.
 */

export interface HeroProps {
  isAuthenticated: boolean
  onNavigateToAuth: (mode?: 'signin' | 'signup') => void
  onNavigateToApp: () => void
  onTryDemo?: () => void
  scrollTo?: (id: string) => void
}

export function Hero({
  isAuthenticated,
  onNavigateToAuth,
  onNavigateToApp,
  scrollTo,
}: HeroProps) {
  return (
    <section className="landing-hero">
      <div className="hero-ledger-grid" aria-hidden="true" />
      <HeroPixelField />
      <div className="landing-hero-aurora" aria-hidden="true">
        <span className="hero-orb hero-orb-1" />
        <span className="hero-orb hero-orb-2" />
      </div>

      <div className="landing-container landing-hero-inner">
        <HeroSearch />

        <h1 className="landing-hero-title hero-anim hero-anim-2">
          Know your data. Grow your{' '}
          <span className="landing-hero-serif">business.</span>
        </h1>

        <p className="landing-hero-subtitle hero-anim hero-anim-2">
          Analyze millions of spreadsheet rows, uncover winning products &amp; live market trends,
          and benchmark competitors from any website — turning raw data into growth moves right
          inside your browser.
        </p>

        <div className="landing-hero-cta-group hero-anim hero-anim-3">
          <button
            type="button"
            className="landing-cta-btn landing-cta-primary landing-cta-lg landing-cta-sheen"
            onClick={() => (isAuthenticated ? onNavigateToApp() : onNavigateToAuth('signup'))}
          >
            <span>{isAuthenticated ? 'Open Workspace' : 'Analyze Free Now'}</span>
            <ArrowRightIcon size={16} />
          </button>

          <button
            type="button"
            className="landing-hero-text-link"
            onClick={() => scrollTo?.('demo')}
          >
            <span>See how it works</span>
            <ChevronDownIcon size={15} />
          </button>
        </div>

        <p className="landing-hero-footnote hero-anim hero-anim-4">
          Free to start &nbsp;·&nbsp; Live market trends &amp; website scraping &nbsp;·&nbsp; 100% local in-browser privacy
        </p>
      </div>

      <button
        type="button"
        className="landing-hero-scroll"
        aria-label="Scroll to interactive showcase"
        onClick={() => scrollTo?.('demo')}
      >
        <ChevronDownIcon size={16} />
      </button>
    </section>
  )
}
