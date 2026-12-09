/**
 * 1-Click Business Playbooks.
 *
 * Pre-built executive workflows that let non-technical business owners drop a
 * spreadsheet and get an instant, structured audit in one click without writing
 * a single prompt.
 */

export interface BusinessPlaybook {
  id: string
  title: string
  subtitle: string
  icon: 'sales' | 'competitor' | 'cashflow' | 'ranking' | 'trends' | 'brief'
  buildPrompt: (context?: { fileName?: string; tableCount?: number }) => string
}

export const BUSINESS_PLAYBOOKS: BusinessPlaybook[] = [
  {
    id: 'sales-margin-audit',
    title: 'Sales & Margin Audit',
    subtitle: '80/20 revenue drivers, margin leaks & growth levers',
    icon: 'sales',
    buildPrompt: ({ tableCount = 1 } = {}) =>
      `Run a complete Sales & Margin Audit across ${tableCount > 1 ? 'all attached files' : 'this dataset'}: ` +
      `(1) Compute total revenue, cost/margin (where available), average order value, and 80/20 Pareto concentration; ` +
      `(2) Identify top-performing and underperforming categories, outlets, or periods in a clean Markdown table with immediate explanation; ` +
      `(3) Plot a clean comparison chart; and ` +
      `(4) Finish with 3–5 concrete, numbered revenue and margin growth actions backed by exact numbers.`,
  },
  {
    id: 'competitor-price-benchmark',
    title: 'Competitor Price Benchmark',
    subtitle: 'Compare your pricing against live market & rivals',
    icon: 'competitor',
    buildPrompt: () =>
      `Run a Competitor Price & Market Benchmark using this dataset: ` +
      `(1) Identify the core products/services, price range, currency, and likely country/region from my data; ` +
      `(2) Use live web search (mode: "trends" and/or "web") to pull current market trends and top competitor pricing in this category and region; ` +
      `(3) Present a side-by-side comparison table matching my items against competitors and explain the pricing gaps immediately after; ` +
      `(4) Recommend specific pricing, bundle, or positioning moves, and list all cited sources as bullet-pointed links.`,
  },
  {
    id: 'cashflow-expense-check',
    title: 'Cashflow & Expense Check',
    subtitle: 'Spot cost spikes, anomalies & savings opportunities',
    icon: 'cashflow',
    buildPrompt: ({ tableCount = 1 } = {}) =>
      `Run a Cashflow & Expense Health Check on ${tableCount > 1 ? 'all attached files' : 'this dataset'}: ` +
      `(1) Break down total inflows, outflows/expenses, and net balance by category and time period; ` +
      `(2) Flag unusual spikes, outliers, duplicate charges, or high-variance line items in a clean table with explanation; ` +
      `(3) Plot a clear trend or breakdown chart; and ` +
      `(4) Highlight the top immediate cost-saving and cashflow-smoothing actions.`,
  },
  {
    id: 'sku-winner-loser-ranking',
    title: 'SKU Winner / Loser Ranking',
    subtitle: 'Top 10 winners vs. bottom 10 laggards to scale or cut',
    icon: 'ranking',
    buildPrompt: ({ tableCount = 1 } = {}) =>
      `Run a SKU / Product Winner & Loser Ranking on ${tableCount > 1 ? 'all attached files' : 'this dataset'}: ` +
      `(1) Rank the Top 10 winners and Bottom 10 laggards by revenue, volume, or primary performance metric in clean Markdown tables; ` +
      `(2) Explain what separates the winners from the laggards (price tier, category, margin, or frequency); ` +
      `(3) Plot a crisp ranked horizontal bar chart of the Top 10; and ` +
      `(4) Give a concrete "Scale / Fix / Cut" action plan.`,
  },
  {
    id: 'market-trend-radar',
    title: 'Live Market & Trend Radar',
    subtitle: 'Spot rising demand, viral shifts & market tailwinds for your niche',
    icon: 'trends',
    buildPrompt: () =>
      `Run a Live Market & Trend Radar grounded in this dataset: ` +
      `(1) Summarize my top categories, products, and price points from the data; ` +
      `(2) Use live web search (mode: "trends" and "news") to identify the fastest-growing demand trends, buyer pain points, and seasonal shifts in this industry right now; ` +
      `(3) Map each external trend directly to my existing products/segments in a clean Opportunity Matrix table (Trend · Impact · My Current Exposure · Action); and ` +
      `(4) Recommend 3 high-ROI product, pricing, or campaign bets for the next 30 days with cited links.`,
  },
  {
    id: 'executive-board-brief',
    title: 'Executive Board Brief',
    subtitle: 'One-page CEO summary with KPIs, risks & 30-day priorities',
    icon: 'brief',
    buildPrompt: ({ tableCount = 1 } = {}) =>
      `Create a board-ready Executive Brief from ${tableCount > 1 ? 'all attached files' : 'this dataset'}: ` +
      `(1) Lead with a 4-KPI headline scorecard (exact totals, averages, period-over-period deltas where available); ` +
      `(2) Highlight the 3 biggest wins and 3 biggest operational or margin risks backed by exact numbers; ` +
      `(3) Plot one clean executive summary chart; and ` +
      `(4) Close with a prioritized 30-day action plan (Owner · Move · Expected Impact).`,
  },
]
