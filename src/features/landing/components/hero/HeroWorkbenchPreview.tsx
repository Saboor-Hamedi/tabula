import { useRef, useState, type DragEvent } from 'react'
import logoUrl from '../../../../assets/logo.png'
import { ACCEPTED_EXTENSIONS } from '../../../../core/constants'
import { type SampleDatasetDef } from '../../../../core/data/sampleDatasets'
import { useRouter } from '../../../../core/router'
import { userPath } from '../../../../core/router/paths'
import { setPendingUploadFiles } from '../../../../core/utils/pendingFileHandoff'
import { useUserSlug } from '../../../auth/useProfile'
import {
  ActivityIcon,
  ArrowRightIcon,
  BarChartIcon,
  GlobeIcon,
  LockIcon,
  UploadIcon,
} from '../../../common/Icons'

interface ScenarioKpi {
  label: string
  value: string
  delta: string
  tone?: 'up' | 'down' | 'neutral'
}

interface BarPoint {
  label: string
  value: number
  pct: number
  highlight?: boolean
  warn?: boolean
}

interface TrendRow {
  segment: string
  yours: string
  market: string
  momentum: string
}

interface WorkbenchScenario {
  id: 'margin' | 'churn' | 'trends'
  tab: string
  sampleId: SampleDatasetDef['id']
  fileName: string
  rowLabel: string
  prompt: string
  kpis: ScenarioKpi[]
  chartTitle: string
  bars?: BarPoint[]
  linePoints?: { label: string; value: number }[]
  trendRows?: TrendRow[]
  takeaway: string
}

const SCENARIOS: WorkbenchScenario[] = [
  {
    id: 'margin',
    tab: 'Margin Leaks',
    sampleId: 'ecommerce-revenue',
    fileName: 'ecommerce_sales_margin_2026.csv',
    rowLabel: '24 SKUs · Local',
    prompt: 'Find where gross margin is leaking and rank our top SKUs.',
    kpis: [
      { label: 'Gross Revenue', value: '$1.42M', delta: '+18.4%', tone: 'up' },
      { label: 'Top SKU Margin', value: '65.4%', delta: 'AeroPods Pro', tone: 'up' },
      { label: 'Return Leak', value: '14.2%', delta: 'Smart Lamp', tone: 'down' },
    ],
    chartTitle: 'Gross Margin % by Product Line',
    bars: [
      { label: 'AeroPods Pro', value: 65.4, pct: 94, highlight: true },
      { label: 'Pulse Band X', value: 64.5, pct: 92, highlight: true },
      { label: 'Travel Hub', value: 62.7, pct: 88 },
      { label: 'MagCharge', value: 57.8, pct: 80 },
      { label: 'Smart Lamp', value: 21.0, pct: 32, warn: true },
    ],
    takeaway:
      'Cutting or repricing Smart Lamp Mini (21% margin, 14.2% returns) recovers ~$38k/quarter.',
  },
  {
    id: 'churn',
    tab: 'SaaS Churn',
    sampleId: 'saas-mrr-churn',
    fileName: 'saas_mrr_churn_2026.csv',
    rowLabel: '18 cohorts · Local',
    prompt: 'Break down Net MRR momentum and flag high-churn channels.',
    kpis: [
      { label: 'Net MRR (Jun)', value: '$151.0k', delta: '+64% H1', tone: 'up' },
      { label: 'Pro Churn', value: '1.5%', delta: '-0.6 pts', tone: 'up' },
      { label: 'Paid Ads Churn', value: '7.1%', delta: 'CAC $365', tone: 'down' },
    ],
    chartTitle: 'Monthly Net MRR Trajectory (Jan – Jun)',
    linePoints: [
      { label: 'Jan', value: 92 },
      { label: 'Feb', value: 101 },
      { label: 'Mar', value: 112 },
      { label: 'Apr', value: 123 },
      { label: 'May', value: 137 },
      { label: 'Jun', value: 151 },
    ],
    takeaway:
      'Product-led Pro & Partner Enterprise drive 84% of net growth; pause Paid Ads on Starter.',
  },
  {
    id: 'trends',
    tab: 'Live Trends',
    sampleId: 'retail-store-pnl',
    fileName: 'retail_store_pnl_2026.csv',
    rowLabel: 'Live Web + Local',
    prompt: 'Benchmark our pricing and spot rising category demand.',
    kpis: [
      { label: 'Market Demand', value: '+42%', delta: 'YoY Search', tone: 'up' },
      { label: 'Price Headroom', value: '+$14', delta: 'vs. Rivals', tone: 'up' },
      { label: 'Store Anomaly', value: '-12.5%', delta: 'Westside Mar', tone: 'down' },
    ],
    chartTitle: 'Internal Pricing vs. Live Market Benchmark',
    trendRows: [
      { segment: 'Airport Kiosk', yours: '28.0% op. margin', market: '19.4% avg', momentum: '+44% lead' },
      { segment: 'Downtown Flagship', yours: '21.0% op. margin', market: '17.2% avg', momentum: '+22% lead' },
      { segment: 'Westside Mall', yours: '5.4% op. margin', market: '14.8% avg', momentum: 'Audit spend' },
    ],
    takeaway:
      'Westside Mall had a $19.6k marketing spike in March; shifting budget to Airport doubles ROI.',
  },
]

export interface HeroWorkbenchPreviewProps {
  onLaunchWorkspace: () => void
}

export function HeroWorkbenchPreview({ onLaunchWorkspace }: HeroWorkbenchPreviewProps) {
  const { navigate } = useRouter()
  const userSlug = useUserSlug()
  const [activeId, setActiveId] = useState<WorkbenchScenario['id']>('margin')
  const [dragging, setDragging] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const scenario = SCENARIOS.find((item) => item.id === activeId) ?? SCENARIOS[0]

  const launchWithFiles = (files: File[]) => {
    if (files.length === 0) return
    setPendingUploadFiles(files)
    onLaunchWorkspace()
  }

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    event.stopPropagation()
    setDragging(false)
    const files = Array.from(event.dataTransfer.files || [])
    launchWithFiles(files)
  }

  const handleOpenScenario = () => {
    const base = userPath('/workspace', userSlug)
    navigate(
      `${base}?sample=${encodeURIComponent(scenario.sampleId)}&prompt=${encodeURIComponent(scenario.prompt)}`,
    )
  }

  return (
    <div
      className={`hero-wb-card ${dragging ? 'is-dragging' : ''}`}
      onDragEnter={(e) => {
        e.preventDefault()
        setDragging(true)
      }}
      onDragOver={(e) => {
        e.preventDefault()
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'
        if (!dragging) setDragging(true)
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setDragging(false)
        }
      }}
      onDrop={handleDrop}
    >
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept={ACCEPTED_EXTENSIONS.join(',')}
        className="visually-hidden"
        aria-label="Drop or pick a CSV or Excel file"
        onChange={(e) => {
          const picked = Array.from(e.target.files || [])
          e.target.value = ''
          launchWithFiles(picked)
        }}
      />

      {dragging ? (
        <div className="hero-wb-drop-overlay" role="status" aria-live="polite">
          <UploadIcon size={22} />
          <strong>Drop your CSV or Excel file</strong>
          <span>Opens directly in your private browser workspace</span>
        </div>
      ) : null}

      {/* Miniature Workspace Top Bar */}
      <div className="hero-wb-topbar">
        <div className="hero-wb-file-pill">
          <span className="hero-wb-dot" aria-hidden="true" />
          <span className="hero-wb-file-name">{scenario.fileName}</span>
          <span className="hero-wb-file-meta">
            <LockIcon size={10} />
            {scenario.rowLabel}
          </span>
        </div>

        <div className="hero-wb-tabs" role="tablist" aria-label="Interactive preview scenarios">
          {SCENARIOS.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={item.id === activeId}
              className={`hero-wb-tab ${item.id === activeId ? 'is-active' : ''}`}
              onClick={() => setActiveId(item.id)}
            >
              {item.id === 'margin' && <BarChartIcon size={11} />}
              {item.id === 'churn' && <ActivityIcon size={11} />}
              {item.id === 'trends' && <GlobeIcon size={11} />}
              <span>{item.tab}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Prompt Bubble */}
      <div className="hero-wb-body" key={scenario.id}>
        <div className="hero-wb-prompt-row">
          <img src={logoUrl} alt="" className="hero-wb-logo" aria-hidden="true" />
          <span className="hero-wb-prompt-text">{scenario.prompt}</span>
        </div>

        {/* KPI Row */}
        <div className="hero-wb-kpis">
          {scenario.kpis.map((kpi) => (
            <div key={kpi.label} className="hero-wb-kpi">
              <span className="hero-wb-kpi-label">{kpi.label}</span>
              <strong className="hero-wb-kpi-value">{kpi.value}</strong>
              <span className={`hero-wb-kpi-delta is-${kpi.tone ?? 'neutral'}`}>
                {kpi.delta}
              </span>
            </div>
          ))}
        </div>

        {/* Visual Area: Bar Chart, Line Curve, or Benchmark Table */}
        <div className="hero-wb-visual-panel">
          <div className="hero-wb-visual-head">
            <span>{scenario.chartTitle}</span>
            <span className="hero-wb-engine-tag">DuckDB · Local</span>
          </div>

          {scenario.bars ? (
            <div className="hero-wb-bars">
              {scenario.bars.map((bar) => (
                <div key={bar.label} className="hero-wb-bar-row">
                  <span className="hero-wb-bar-label">{bar.label}</span>
                  <div className="hero-wb-bar-track">
                    <div
                      className={`hero-wb-bar-fill ${
                        bar.warn ? 'is-warn' : bar.highlight ? 'is-accent' : ''
                      }`}
                      style={{ width: `${bar.pct}%` }}
                    />
                  </div>
                  <span className={`hero-wb-bar-val ${bar.warn ? 'is-warn' : ''}`}>
                    {bar.value.toFixed(1)}%
                  </span>
                </div>
              ))}
            </div>
          ) : null}

          {scenario.linePoints ? (
            <div className="hero-wb-line-wrap">
              <svg
                viewBox="0 0 360 116"
                className="hero-wb-svg"
                role="img"
                aria-label="Monthly Net MRR growth curve from $92k to $151k"
              >
                <defs>
                  <linearGradient id="heroWbArea" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.24" />
                    <stop offset="100%" stopColor="var(--accent)" stopOpacity="0.01" />
                  </linearGradient>
                </defs>
                <line x1="16" y1="22" x2="344" y2="22" stroke="var(--border)" strokeDasharray="3 3" />
                <line x1="16" y1="56" x2="344" y2="56" stroke="var(--border)" strokeDasharray="3 3" />
                <line x1="16" y1="90" x2="344" y2="90" stroke="var(--border)" />
                <path
                  d="M 24 84 L 88 73 L 152 60 L 216 46 L 280 30 L 336 16 L 336 90 L 24 90 Z"
                  fill="url(#heroWbArea)"
                />
                <path
                  d="M 24 84 L 88 73 L 152 60 L 216 46 L 280 30 L 336 16"
                  fill="none"
                  stroke="var(--accent)"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                {[
                  { x: 24, y: 84, label: 'Jan' },
                  { x: 88, y: 73, label: 'Feb' },
                  { x: 152, y: 60, label: 'Mar' },
                  { x: 216, y: 46, label: 'Apr' },
                  { x: 280, y: 30, label: 'May' },
                  { x: 336, y: 16, label: 'Jun' },
                ].map((pt) => (
                  <g key={pt.label}>
                    <circle cx={pt.x} cy={pt.y} r="3.5" fill="var(--surface)" stroke="var(--accent)" strokeWidth="2" />
                    <text x={pt.x} y="106" textAnchor="middle" className="hero-wb-axis-label">
                      {pt.label}
                    </text>
                  </g>
                ))}
              </svg>
            </div>
          ) : null}

          {scenario.trendRows ? (
            <div className="hero-wb-table-wrap">
              <table className="hero-wb-table">
                <thead>
                  <tr>
                    <th>Location</th>
                    <th>Your Data</th>
                    <th>Benchmark</th>
                    <th>Signal</th>
                  </tr>
                </thead>
                <tbody>
                  {scenario.trendRows.map((row) => (
                    <tr key={row.segment}>
                      <td>{row.segment}</td>
                      <td>{row.yours}</td>
                      <td>{row.market}</td>
                      <td className={row.momentum.startsWith('+') ? 'is-up' : 'is-down'}>
                        {row.momentum}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </div>

        {/* Takeaway Callout */}
        <p className="hero-wb-takeaway">{scenario.takeaway}</p>
      </div>

      {/* Footer Actions */}
      <div className="hero-wb-foot">
        <button
          type="button"
          className="hero-wb-drop-btn"
          onClick={() => fileInputRef.current?.click()}
        >
          <UploadIcon size={12} />
          <span>Drop or pick your CSV / Excel</span>
        </button>

        <button type="button" className="hero-wb-open-btn" onClick={handleOpenScenario}>
          <span>Analyze this sample</span>
          <ArrowRightIcon size={12} />
        </button>
      </div>
    </div>
  )
}
