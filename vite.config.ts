import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'
import { handleApiRequest } from './server/proxy.mjs'

const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' blob: https://cdn.jsdelivr.net",
  "style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net https://fonts.googleapis.com",
  "img-src 'self' https: data: blob:",
  "font-src 'self' data: blob: https://fonts.gstatic.com https://fonts.googleapis.com https://cdn.jsdelivr.net",
  "connect-src 'self' https://*.supabase.co wss://*.supabase.co https://api.github.com https://img.shields.io https://cdn.jsdelivr.net https://pypi.org https://files.pythonhosted.org https://api.stripe.com https://fonts.googleapis.com https://fonts.gstatic.com https://api.dictionaryapi.dev https://api.mymemory.translated.net blob: data:",
  "worker-src 'self' blob: https://cdn.jsdelivr.net",
  "child-src 'self' blob:",
  "frame-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self' https://checkout.stripe.com",
].join('; ')

/** Production-only security headers without breaking Vite's dev websocket. */
function productionCsp(): Plugin {
  return {
    name: 'tabula-production-csp',
    apply: 'build',
    transformIndexHtml(html) {
      return html.replace(
        '</head>',
        `    <meta http-equiv="Content-Security-Policy" content="${CSP}" />\n  </head>`,
      )
    },
  }
}

/** Handles `/api/*` directly inside Vite dev so managed AI works without a second terminal. */
function managedAiDevProxy(): Plugin {
  return {
    name: 'tabula-managed-ai-proxy',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        if (handleApiRequest(request, response)) return
        next()
      })
    },
  }
}

export default defineConfig({
  plugins: [react(), productionCsp(), managedAiDevProxy()],
  build: {
    modulePreload: {
      // Prevent eager <link rel="modulepreload"> on `/` for heavy workspace/analysis chunks
      resolveDependencies: (_filename, deps, { hostType }) => {
        if (hostType === 'html') {
          return deps.filter(
            (dep) =>
              !/duckdb|python|d3-|rough|mermaid|html2canvas|jspdf|docx|xlsx|pdfjs|jszip|tesseract|AppShell|Analyse|Hero3DCanvas|elk|cytoscape|katex/i.test(
                dep,
              ),
          )
        }
        return deps
      },
    },
  },
})
