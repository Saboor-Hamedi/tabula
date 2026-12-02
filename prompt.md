Implement the following improvements across the Lumina Tabula web app.

### Hard Constraints (Do Not Violate)
1. **Do NOT touch, remove, or modify the 3D models or `Hero3DCanvas`.** Keep `Hero3DCanvas` and its animations/variants completely intact.
2. **Remove ALL "offline" claims everywhere in the app.** Lumina Tabula is **local-first, NOT offline** (raw spreadsheet storage and DuckDB-WASM computation run locally in the browser, while AI analysis, live market trends, and account sync require an internet connection). Search the entire codebase for `"offline"` (including the Side-by-Side comparison table `"Works offline anywhere"`, the FAQ subtitle `"working offline"`, FAQ answers, docs, and metadata) and replace or remove every instance so we accurately communicate **local-first** instead of offline.

---

### 1. Bundle & Performance Optimization (Split the ~1.29 MB Main Bundle)
- Audit the entry bundle and Vite/Rolldown build output: right now the landing page (`/`) ships a ~1.29 MB main JS chunk containing the workspace, dashboard, docs editor, and admin panels (`Member Directory`, `Security & Plan Audit Log`, `Deleted Accounts`), and `index.html` eagerly modulepreloads `initDuckDB`, `closeDuckDB`, `python`, `d3-*`, and `rough.esm` on initial landing load.
- Use `React.lazy` + `Suspense` route-level code splitting so `/workspace`, `/app` (dashboard), admin views, `/lumina`, `/posts`, and heavy analysis modules (DuckDB-WASM, Pyodide/Python, Mermaid, D3, Rough.js, html2canvas) are only fetched when the user navigates to those routes or triggers those features.
- Ensure `<head>` on `/` does not eagerly preload DuckDB, Python, or workspace-only chunks.
- Leave `Hero3DCanvas` untouched and lazy-loaded.

### 2. Faster Time-to-First-Insight on `/` (Without Touching the 3D Hero Visual)
- Keep the existing `unified-hero` layout and `Hero3DCanvas` intact, and add a compact, high-clarity **instant CSV/Excel dropzone bar** (supporting drag-and-drop, file picker, and 2–3 one-click realistic business sample files like Sales & Margins or E-Commerce SKUs) directly inside the hero copy column or immediately at the top of the Interactive Showcase (`#demo`).
- Dropping or selecting a file should hand it straight into `/workspace` with zero signup wall so guests see real analysis on their own data in seconds.

### 3. Accurate Local-First Privacy Messaging & Landing Page Trust
- Replace vague "100% local / never uploaded" absolutes that conflict with AI chat and live market benchmarking with a clear, credible **Local-First Architecture** explanation:
  - **Stays in your browser:** Raw CSV/Excel files, local storage, and DuckDB-WASM SQL computation never leave your device.
  - **Sent only when you ask:** When you run an AI query or live market/competitor benchmark, only your prompt and compact schema/aggregated results are sent to generate insights.
- In the Side-by-Side Comparison table, replace the `"Offline Use"` row with a real differentiator (e.g., **"Setup & Time to Insight"** or **"Local-First Architecture"**).
- Add a concise **Local-First Privacy** strip and a **compact Pricing summary** (Free Guest, 7-Day Trial, Premium with link to full pricing/FAQ) on the home page (`/`) before the final CTA band so first-time visitors don't have to hunt through nav links to understand privacy and pricing.

### 4. Improve the Open Data / Sources Section (`#sources` and `/sources`)
- Rework the copy, hierarchy, and visual framing of the Sources section so it aligns tightly with Lumina Tabula's core audience (people bringing their own business data to analyze) rather than feeling like an unrelated academic directory:
  - Lead with **instant business & market benchmark templates** users can open in one click to test Lumina Tabula or compare against their own files.
  - Position external catalogs (Kaggle, Hugging Face, World Bank, Our World in Data) clearly as **External Benchmark & Public Research Sources** you can pair with your own spreadsheets (e.g., macro indicators, industry benchmarks, demographic trends).
  - Add clearer dataset metadata on each card (best use case, typical file formats like CSV/Excel/Parquet, and a crisp primary action).
- Audit all section kickers (`01 —`, `02 —`, `03 —`, etc.) across `/` and subpages to ensure sequential numbering with zero duplicates.

### Verification
- Run a global search to confirm zero misleading `"offline"` claims remain in UI copy or metadata.
- Verify `Hero3DCanvas` renders identically with zero regressions.
- Check the production build output (`dist/assets`) to confirm the main landing chunk is dramatically smaller and workspace/admin/DuckDB/Python chunks are properly split and deferred.
