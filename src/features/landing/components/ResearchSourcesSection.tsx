import { Link, useRouter } from '../../../core/router'
import { ROUTES } from '../../../core/router/paths'
import {
  BUSINESS_SAMPLES,
  createSampleFile,
  setPendingUploadFiles,
} from '../../../core/utils/pendingFileHandoff'
import { ArrowRightIcon, ExternalIcon, TableIcon } from '../../common/Icons'
import { RESEARCH_REPOSITORIES } from '../../sources/sourcesData'

const REPO_USE_CASES: Record<string, string> = {
  kaggle: 'Best for: Customer churn, retail demand, and pricing benchmarks',
  huggingface: 'Best for: AI evaluation telemetry, NLP & product review datasets',
  'google-dataset-search': 'Best for: Cross-industry market studies and government releases',
  'our-world-in-data': 'Best for: Macro indicators, energy, and demographic trends',
}

export function ResearchSourcesSection() {
  const { navigate } = useRouter()
  const featuredRepos = RESEARCH_REPOSITORIES.slice(0, 4)

  const handleOpenTemplate = (index: number) => {
    const sample = BUSINESS_SAMPLES[index]
    if (!sample) return
    setPendingUploadFiles([createSampleFile(sample)])
    navigate(ROUTES.workspace)
  }

  return (
    <section id="sources" className="landing-section lp-sources-section">
      <div className="landing-container">
        <div className="landing-masthead" data-reveal>
          <div className="landing-masthead-left">
            <span className="landing-kicker">02 — Templates &amp; External Benchmarks</span>
            <h2 className="landing-section-title">
              Start with templates, pair with{' '}
              <span className="landing-serif-italic">public benchmarks.</span>
            </h2>
          </div>
          <p className="landing-masthead-desc">
            Open an instant business workbook in one click to test Lumina Tabula, or pair your own
            spreadsheets with external macro, industry, and demographic datasets.
          </p>
        </div>

        {/* 1. Lead with Instant Business & Market Benchmark Templates */}
        <div className="lp-templates-grid" data-reveal>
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
                onClick={() => handleOpenTemplate(idx)}
              >
                <TableIcon size={13} />
                <span>Open in Workspace</span>
                <ArrowRightIcon size={12} />
              </button>
            </article>
          ))}
        </div>

        {/* 2. External Benchmark & Public Research Catalogs */}
        <div className="lp-external-head" data-reveal>
          <div>
            <h3 className="lp-external-title">External Benchmark &amp; Public Research Sources</h3>
            <p className="lp-external-sub">
              Download public CSV/Parquet files from trusted catalogs and join them against your
              internal spreadsheets.
            </p>
          </div>
          <Link to={ROUTES.sources} className="landing-masthead-link">
            <span>Browse all sources</span>
            <ArrowRightIcon size={14} />
          </Link>
        </div>

        <div className="lp-sources-grid">
          {featuredRepos.map((repo, idx) => (
            <article key={repo.id} className="lp-source-card" data-reveal>
              <div>
                <div className="lp-source-top-meta">
                  <span className="lp-source-num">0{idx + 1}</span>
                  <span className="lp-source-count">{repo.datasetCount}</span>
                </div>
                <h3 className="lp-source-name">{repo.name}</h3>
                <span className="lp-source-cat">{repo.categoryLabel}</span>
                <p className="lp-source-desc">
                  {REPO_USE_CASES[repo.id] ?? repo.description}
                </p>
              </div>

              <div className="lp-source-foot">
                <div className="lp-source-formats">
                  {repo.formats.slice(0, 3).map((fmt) => (
                    <span key={fmt} className="lp-source-fmt">
                      {fmt}
                    </span>
                  ))}
                </div>
                <a
                  href={repo.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="lp-source-link"
                >
                  <span>Browse Catalog</span>
                  <ExternalIcon size={12} />
                </a>
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  )
}
