import { jsonSchema, tool, type ToolSet } from 'ai'
import type {
  InspectSchemaArgs,
  RunPythonArgs,
  RunSqlArgs,
  SaveDatasetArgs,
  ScrapeWebsiteArgs,
  SearchWebArgs,
} from '../types'
import { executeTool, type ToolContext } from './executeTool'

const inspectSchemaInput = jsonSchema<InspectSchemaArgs>({
  type: 'object',
  properties: {
    table: {
      type: 'string',
      description:
        'Optional table name, "schema.table", or uploaded file name to profile. Omit to inspect the active session tables.',
    },
  },
  additionalProperties: false,
})

const runSqlInput = jsonSchema<RunSqlArgs>({
  type: 'object',
  properties: {
    sql: {
      type: 'string',
      description:
        'A single read-only DuckDB SQL statement. Use exact column names returned by inspect_schema.',
    },
    purpose: {
      type: 'string',
      description:
        'A short description of what this query is intended to learn, e.g. "monthly revenue trend".',
    },
  },
  required: ['sql'],
  additionalProperties: false,
})

const runPythonInput = jsonSchema<RunPythonArgs>({
  type: 'object',
  properties: {
    code: {
      type: 'string',
      description:
        'Python code to execute (using pandas as pd, numpy as np, matplotlib.pyplot as plt). The selected table is loaded in `df`. Never import duckdb or sqlite3.',
    },
    table: {
      type: 'string',
      description:
        'Optional table name, "schema.table", or file name to load into `df`. Defaults to the primary table.',
    },
    tables: {
      type: 'array',
      items: { type: 'string' },
      description:
        'Optional list of table names, "schema.table", or file names to load into `dfs` dict (keyed by each entry) for cross-file Python comparison.',
    },
    purpose: {
      type: 'string',
      description:
        'A short description of what this Python calculation or plot is for.',
    },
  },
  required: ['code'],
  additionalProperties: false,
})

const searchWebInput = jsonSchema<SearchWebArgs>({
  type: 'object',
  properties: {
    query: {
      type: 'string',
      description:
        'Search query for live market trends, competitors, product pricing, benchmarks, or industry news (e.g. "trending coffee brands Indonesia 2026 FamilyMart Kopi Kenangan pricing").',
    },
    mode: {
      type: 'string',
      enum: ['web', 'trends', 'news', 'videos'],
      description:
        'Use "videos" when searching for YouTube or TikTok videos; use "trends" or "news" for latest market trends and regional news; use "web" for general competitor/product/pricing lookup.',
    },
    region: {
      type: 'string',
      description:
        'Optional country or region code/name to localize results (e.g. "Indonesia", "ID", "US", "SG", "MY", "UK").',
    },
    limit: {
      type: 'number',
      description: 'Maximum number of results to return (2 to 12, default 8).',
    },
    purpose: {
      type: 'string',
      description:
        'Short human-readable label for the UI thinking status (e.g. "Researching Indonesia coffee trends").',
    },
  },
  required: ['query'],
  additionalProperties: false,
})

const scrapeWebsiteInput = jsonSchema<ScrapeWebsiteArgs>({
  type: 'object',
  properties: {
    url: {
      type: 'string',
      description:
        'Public http:// or https:// URL of a website, product page, menu, pricing page, article, or CSV/JSON feed to scrape.',
    },
    focus: {
      type: 'string',
      description:
        'Optional description of what data you are looking for on this page (e.g. "coffee menu prices and bestsellers").',
    },
    purpose: {
      type: 'string',
      description:
        'Short human-readable label for the UI thinking status (e.g. "Scraping competitor pricing page").',
    },
  },
  required: ['url'],
  additionalProperties: false,
})

const saveDatasetInput = jsonSchema<SaveDatasetArgs>({
  type: 'object',
  properties: {
    title: {
      type: 'string',
      description:
        'Clean human-readable name for the dataset/spreadsheet (e.g. "FamilyMart Indonesia Coffee Menu").',
    },
    columns: {
      type: 'array',
      items: { type: 'string' },
      description: 'Ordered list of clean column names (e.g. ["Product", "Category", "Price_IDR", "Size"]).',
    },
    rows: {
      type: 'array',
      items: {
        anyOf: [
          { type: 'array', items: {} },
          { type: 'object', additionalProperties: true },
        ],
      },
      description:
        'Array of cleaned data rows (each row is either an array aligned to `columns` or an object keyed by column name).',
    },
    sourceUrl: {
      type: 'string',
      description: 'Optional source website URL this dataset was scraped or derived from.',
    },
    purpose: {
      type: 'string',
      description:
        'Short human-readable label for the UI thinking status (e.g. "Saving cleaned dataset to Excel").',
    },
  },
  required: ['title', 'columns', 'rows'],
  additionalProperties: false,
})

export function createAgentTools(context: ToolContext): ToolSet {
  const tools: ToolSet = {
    run_python: tool({
      description:
        'Execute Python data science code (pandas, numpy, scipy, matplotlib, sklearn) in the browser. When a dataset is loaded, it is pre-loaded as DataFrame `df` (and all uploaded files in `dfs`). Also works standalone without an uploaded file to clean scraped web text, compute metrics, and render full-width charts.',
      inputSchema: runPythonInput,
      execute: async (args) => executeTool('run_python', args, context),
    }),
    search_web: tool({
      description:
        'Search the live web, regional news/trends, or YouTube & TikTok videos (mode: "videos"). When citing YouTube or TikTok videos in your response, always include each direct watch URL as a Markdown link `[Video Title](https://...)` so the UI renders a rich thumbnail video card automatically.',
      inputSchema: searchWebInput,
      execute: async (args) => executeTool('search_web', args, context),
    }),
    scrape_website: tool({
      description:
        'Scrape a public website URL (competitor site, menu, pricing table, product catalog, news article, or public CSV/JSON) and extract clean text, HTML tables, JSON-LD product/price data, and links for benchmarking against the user dataset.',
      inputSchema: scrapeWebsiteInput,
      execute: async (args) => executeTool('scrape_website', args, context),
    }),
    save_dataset: tool({
      description:
        'Save a cleaned, scraped, or generated structured table directly into the Workspace Sources sidebar & DuckDB so the user can open it in the Excel spreadsheet viewer (**Open Excel**), download it as CSV/XLSX, or join it with their uploaded files.',
      inputSchema: saveDatasetInput,
      execute: async (args) => executeTool('save_dataset', args, context),
    }),
  }

  if (context.handle && context.hasData !== false) {
    tools.inspect_schema = tool({
      description:
        'Inspect DuckDB table schemas (column types, null counts, distinct counts, min/max, samples). Only call when the Column Digest lacks needed details (e.g. null counts, min/max, or unlisted tables). Omit "table" to inspect largest tables.',
      inputSchema: inspectSchemaInput,
      execute: async (args) => executeTool('inspect_schema', args, context),
    })
    tools.run_sql = tool({
      description:
        'Execute one read-only DuckDB SQL query against the current session. Returns columns, rows (capped), the true row count, and timings. Use this for exploration and for the final analysis. Never guess column names.',
      inputSchema: runSqlInput,
      execute: async (args) => executeTool('run_sql', args, context),
    })
  }

  return tools
}
