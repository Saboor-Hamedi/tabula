import { LockIcon } from '../../common/Icons'

/**
 * The privacy architecture.
 *
 * Editorial split: a monumental zero-upload statement on the left paired with
 * a crisp ruled comparison ledger on the right.
 */

const GUARANTEES = [
  {
    num: '01',
    title: 'Raw files stay in your browser',
    desc: 'CSV and Excel workbooks, local storage, and DuckDB-WASM SQL computation run directly on your device — raw spreadsheets are never uploaded.',
  },
  {
    num: '02',
    title: 'Sent only when you ask',
    desc: 'When you run an AI query or live market/competitor benchmark, only your prompt and compact schema or aggregated results are sent to generate insights.',
  },
  {
    num: '03',
    title: 'Zero raw spreadsheet retention',
    desc: 'We never archive copies of your raw business files or train models on them. Close your tab and local browser memory clears.',
  },
  {
    num: '04',
    title: 'Built for sensitive teams',
    desc: 'Clear data boundaries make finance, ops, HR, and commercial analysis straightforward to review with your security team.',
  },
]

export function Privacy() {
  return (
    <section id="privacy" className="landing-section landing-privacy-section">
      <div className="landing-container">
        <div className="privacy-editorial-split">
          {/* Left: Monumental Statement */}
          <div className="privacy-statement" data-reveal>
            <span className="landing-kicker">03 — Local-First Architecture</span>
            <h2 className="privacy-big-title">
              Raw files stay local.
              <span className="landing-serif-italic"> Always.</span>
            </h2>
            <p className="privacy-lead">
              Standard cloud tools upload your entire workbook to someone else’s server. Lumina
              Tabula is local-first: DuckDB-WASM crunches your spreadsheets on your device, and
              only compact prompts or aggregated summaries leave the browser when you ask for AI or
              live market insights.
            </p>

            <div className="privacy-flow-strip" aria-label="Local-first data boundary">
              <span className="privacy-flow-node">Raw File</span>
              <span className="privacy-flow-line" aria-hidden="true" />
              <span className="privacy-flow-node is-accent">Browser DuckDB</span>
              <span className="privacy-flow-seal">
                <LockIcon size={12} /> Local-First
              </span>
            </div>
          </div>

          {/* Right: Hairline Architectural Ledger */}
          <div className="privacy-ledger" data-reveal data-delay="2">
            {GUARANTEES.map((item) => (
              <div key={item.num} className="privacy-ledger-row">
                <span className="privacy-ledger-num">{item.num}</span>
                <div className="privacy-ledger-copy">
                  <h3>{item.title}</h3>
                  <p>{item.desc}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  )
}
