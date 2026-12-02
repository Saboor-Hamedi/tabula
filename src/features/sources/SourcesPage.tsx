import { useRouter } from '../../core/router'
import { ROUTES, userPath } from '../../core/router/paths'
import {
  BUSINESS_SAMPLES,
  createSampleFile,
  setPendingUploadFiles,
} from '../../core/utils/pendingFileHandoff'
import { useAuthUser, useUserSlug } from '../auth/useProfile'
import { ArrowRightIcon, TableIcon } from '../common/Icons'
import { Header } from '../header/Header'
import { Footer } from '../landing/components/Footer'
import { Hero } from '../landing/components/hero'
import { ResearchSources } from './ResearchSources'
import type { ReadyDatasetFile } from './types'

/**
 * Public `/sources` routed page.
 *
 * Leads with instant business & market benchmark templates, followed by
 * external open-data hubs (Kaggle, Hugging Face, World Bank, Our World in Data,
 * Zenodo, Data.gov) that users can pair with their own spreadsheets.
 */
export function SourcesPage() {
  const { navigate } = useRouter()
  const user = useAuthUser()
  const userSlug = useUserSlug()
  const isSignedIn = Boolean(user && !user.is_anonymous)

  const navigateToWorkspace = () => {
    navigate(isSignedIn ? userPath('/workspace', userSlug) : ROUTES.workspace)
  }

  const scrollTo = (id: string) => {
    const element = document.getElementById(id)
    element?.scrollIntoView({ behavior: 'smooth' })
  }

  const handleOpenBusinessTemplate = (idx: number) => {
    const sample = BUSINESS_SAMPLES[idx]
    if (!sample) return
    setPendingUploadFiles([createSampleFile(sample)])
    navigateToWorkspace()
  }

  const handleLoadDatasetFile = (file: ReadyDatasetFile) => {
    try {
      sessionStorage.setItem('tabula:pending-sample', `${file.fileUrl}::${file.fileName}`)
      navigateToWorkspace()
    } catch {
      window.open(file.fileUrl, '_blank')
    }
  }

  return (
    <div className="sources-page-shell">
      <Header variant="page" />

      <Hero
        variant="sources"
        isAuthenticated={isSignedIn}
        onNavigateToApp={navigateToWorkspace}
        scrollTo={scrollTo}
      />

      <main id="sources-directory" className="sources-page-main">
        {/* 01 — Instant Business & Market Benchmark Templates */}
        <section className="sources-templates-band">
          <div className="sources-templates-head">
            <span className="landing-kicker">01 — Instant Business Templates</span>
            <h2 className="sources-templates-title">
              Open a realistic business workbook in one click
            </h2>
            <p className="sources-templates-sub">
              Test Lumina Tabula immediately or use these structured CSVs as benchmarks alongside
              your own spreadsheets.
            </p>
          </div>
          <div className="lp-templates-grid">
            {BUSINESS_SAMPLES.map((sample, idx) => (
              <article key={sample.id} className="lp-template-card">
                <div className="lp-template-top">
                  <span className="lp-template-badge">Template · CSV</span>
                  <span className="lp-template-file">{sample.fileName}</span>
                </div>
                <h3 className="lp-template-title">{sample.label}</h3>
                <p className="lp-template-desc">{sample.summary}</p>
                <button
                  type="button"
                  className="lp-template-action"
                  onClick={() => handleOpenBusinessTemplate(idx)}
                >
                  <TableIcon size={13} />
                  <span>Open in Workspace</span>
                  <ArrowRightIcon size={12} />
                </button>
              </article>
            ))}
          </div>
        </section>

        {/* 02 — External Benchmark & Public Research Sources */}
        <div className="sources-external-band-head">
          <span className="landing-kicker">02 — External Benchmark &amp; Public Research Sources</span>
          <h2 className="sources-templates-title">
            Pair your spreadsheets with public macro &amp; industry catalogs
          </h2>
        </div>

        <ResearchSources hideHeroCard onLoadDatasetFile={handleLoadDatasetFile} />
      </main>

      <Footer />
    </div>
  )
}
