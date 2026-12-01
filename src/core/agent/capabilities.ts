/**
 * Single source of truth for Lumina Tabula's workspace capabilities.
 *
 * Injected into the agent system prompt (both with and without uploaded files)
 * so the assistant always knows every feature Lumina Tabula actually supports
 * without drift or duplication.
 */

export interface CapabilityItem {
  name: string
  detail: string
}

export const LUMINA_CAPABILITIES: readonly CapabilityItem[] = [
  {
    name: 'Local DuckDB-WASM SQL & Multi-File Joins',
    detail:
      'Query uploaded CSV/XLSX spreadsheets locally in-browser (up to millions of rows), run CTEs, window functions, rankings, and join or union multiple uploaded files.',
  },
  {
    name: 'In-Browser Python (Pyodide)',
    detail:
      'Run pandas, numpy, scipy, matplotlib, and scikit-learn both on uploaded datasets (`df` / `dfs`) and standalone (e.g. cleaning scraped text, modeling, statistics, and full-width charts).',
  },
  {
    name: 'Live Web Search & Regional Market Trends (`search_web`)',
    detail:
      'Search the live web and regional news/trends (e.g. Indonesia, US, Singapore, Malaysia, Global) for competitors, viral products, pricing benchmarks, and market growth opportunities.',
  },
  {
    name: 'Website Scraping & Extraction (`scrape_website`)',
    detail:
      'Scrape any public website URL (menus, pricing pages, product catalogs, HTML tables, JSON-LD metadata, articles, or CSV/JSON feeds) and extract clean text, prices, and structured tables.',
  },
  {
    name: 'Save Cleaned or Scraped Data to Workspace & Excel (`save_dataset`)',
    detail:
      'Convert scraped web data, cleaned tables, or generated benchmarks into a real workspace Source file (backed by DuckDB) that appears in the left Sources sidebar, opens in the interactive Excel editor (**Open Excel**), persists across refreshes, and exports to `.xlsx`/`.csv`.',
  },
  {
    name: 'Interactive Charts, Diagrams & Reports',
    detail:
      'Generate full-width Python matplotlib charts, Mermaid diagrams, and publication-ready multi-section reports with interleaved Markdown tables and explanations.',
  },
  {
    name: 'Studio Panel & 1-Click Exports',
    detail:
      'Right-hand Studio panel offers **Data** (schema, samples & **Open Excel**), **Notes** (sticky notes), **Results** (Python outputs & figures), and **Activity** (execution trace). Responses export cleanly to **PDF**, **Word (.docx)**, and **TXT** from the response menu.',
  },
  {
    name: 'Privacy-First Local Architecture',
    detail:
      'Uploaded CSV/XLSX files stay 100% local in the browser (DuckDB-WASM + Pyodide) across Free Guest, 7-Day Free Trial, and Pro plans. Only explicit web search/scrape calls fetch public URLs through the server.',
  },
]

export function buildCapabilitiesPrompt(): string {
  const bullets = LUMINA_CAPABILITIES.map((item) => `- **${item.name}**: ${item.detail}`).join('\n')
  return `## What Lumina Tabula Can Do (Always Know Your Full Capabilities)\n${bullets}`
}
