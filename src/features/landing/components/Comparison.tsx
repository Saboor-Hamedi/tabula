import { CheckIcon } from '../../common/Icons'

/**
 * Side-by-side comparison ledger.
 */

const COMPARISON_ROWS = [
  {
    feature: 'Raw File Storage',
    tabula: 'Stays local in your browser (DuckDB-WASM)',
    cloud: 'Full workbooks uploaded to vendor servers',
  },
  {
    feature: 'Speed',
    tabula: 'Instant SQL queries in under a second',
    cloud: 'Slow uploads & server queues',
  },
  {
    feature: 'AI & Market Data',
    tabula: 'Only prompt + compact schema/aggregates sent',
    cloud: 'Entire raw dataset stored & indexed in cloud',
  },
  {
    feature: 'Setup & Time to Insight',
    tabula: 'Drop a file & query in seconds — no signup wall',
    cloud: 'Account provisioning, ETL pipelines & seats',
  },
  {
    feature: 'Transparency',
    tabula: 'Clear, verifiable SQL & calculation steps',
    cloud: 'Opaque black-box results',
  },
  {
    feature: 'Learning Curve',
    tabula: 'Ask in plain English or inspect SQL',
    cloud: 'Complex formulas & training',
  },
]

export function Comparison() {
  return (
    <section id="comparison" className="landing-section landing-comparison-section">
      <div className="landing-container">
        <div className="landing-masthead" data-reveal>
          <div className="landing-masthead-left">
            <span className="landing-kicker">02 — Side by Side</span>
            <h2 className="landing-section-title">
              Why teams switch from <span className="landing-serif-italic">cloud tools.</span>
            </h2>
          </div>
          <p className="landing-masthead-desc">
            A direct look at how local-first browser analysis compares with traditional cloud
            spreadsheet software.
          </p>
        </div>

        <div className="swiss-table-wrap" data-reveal>
          <table className="swiss-comparison-table">
            <thead>
              <tr>
                <th>Dimension</th>
                <th className="is-tabula">Lumina Tabula</th>
                <th>Standard Cloud Tools</th>
              </tr>
            </thead>
            <tbody>
              {COMPARISON_ROWS.map((row) => (
                <tr key={row.feature}>
                  <td className="swiss-col-dim">{row.feature}</td>
                  <td className="is-tabula">
                    <span className="swiss-positive">
                      <CheckIcon size={14} />
                      <span>{row.tabula}</span>
                    </span>
                  </td>
                  <td className="swiss-col-cloud">{row.cloud}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  )
}
