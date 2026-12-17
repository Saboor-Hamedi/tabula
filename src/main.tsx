import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { installGlobalErrorHandlers } from './core/diagnostics'
import { reloadOnceForStaleChunk } from './core/utils/lazyWithRetry'
import './styles/theme.css'
import './styles/app.css'
import './tabula/css/tabula-workspace.css'
import './features/landing/styles/landing.css'
import './features/header/header.css'
import './features/posts/styles/posts.css'
import './features/shell/shell.css'
import './features/dashboard/dashboard.css'
import './features/billing/billing.css'
import App from './App.tsx'

installGlobalErrorHandlers()

// Auto-recover when Vite encounters a stale hashed chunk after a fresh deploy
window.addEventListener('vite:preloadError', (event) => {
  if (reloadOnceForStaleChunk()) {
    event.preventDefault()
  }
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
