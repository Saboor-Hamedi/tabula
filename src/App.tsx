import { Suspense, useEffect } from 'react'
import { lazyWithRetry } from './core/utils/lazyWithRetry'
import { ErrorBoundary } from './features/common/ErrorBoundary'
import { GlobalTooltipHost } from './features/common/Tooltip'
import { Navigate, Route, RouterProvider, Routes, useRouter } from './core/router'
import { matchPath } from './core/router/match'
import { ROUTES, userPath } from './core/router/paths'
import { RequireAuth, RequireVerified } from './features/auth/auth'
import { AuthProvider } from './features/auth/AuthProvider'
import { useAuthUser, useProfile, useUserSlug } from './features/auth/useProfile'
import { Header, PublicHeaderProvidedContext } from './features/header/Header'
import { Landing } from './features/landing/pages/Landing'

// Route-level code splitting: heavy workspace, dashboard, admin, docs, and posts chunks
// are only fetched when the user navigates to those routes.
const AppShell = lazyWithRetry(() =>
  import('./features/AppShell').then((m) => ({ default: m.AppShell })),
)
const SessionProvider = lazyWithRetry(() =>
  import('./features/SessionProvider').then((m) => ({ default: m.SessionProvider })),
)
const Analyse = lazyWithRetry(() =>
  import('./features/dashboard').then((m) => ({ default: m.Analyse })),
)
const FeaturesPage = lazyWithRetry(() =>
  import('./features/landing/pages/FeaturesPage').then((m) => ({ default: m.FeaturesPage })),
)
const PricingPage = lazyWithRetry(() =>
  import('./features/landing/pages/PricingPage').then((m) => ({ default: m.PricingPage })),
)
const SourcesPage = lazyWithRetry(() =>
  import('./features/sources').then((m) => ({ default: m.SourcesPage })),
)
const Insights = lazyWithRetry(() =>
  import('./features/posts/pages/Index').then((m) => ({ default: m.Insights })),
)
const Article = lazyWithRetry(() =>
  import('./features/posts/pages/Article').then((m) => ({ default: m.Article })),
)
const LuminaDocPage = lazyWithRetry(() =>
  import('./features/lumina').then((m) => ({ default: m.LuminaDocPage })),
)
const LuminaPostsPage = lazyWithRetry(() =>
  import('./features/lumina').then((m) => ({ default: m.LuminaPostsPage })),
)
const LuminaArticlePage = lazyWithRetry(() =>
  import('./features/lumina').then((m) => ({ default: m.LuminaArticlePage })),
)
const SharedReportPage = lazyWithRetry(() =>
  import('./features/share/SharedReportPage').then((m) => ({ default: m.SharedReportPage })),
)
const AuthScreen = lazyWithRetry(() =>
  import('./features/auth/AuthScreen').then((m) => ({ default: m.AuthScreen })),
)
const VerifyEmailScreen = lazyWithRetry(() =>
  import('./features/auth/VerifyEmailScreen').then((m) => ({ default: m.VerifyEmailScreen })),
)
const SuspendedPage = lazyWithRetry(() =>
  import('./features/suspend').then((m) => ({ default: m.SuspendedPage })),
)
const PricingModal = lazyWithRetry(() =>
  import('./features/billing/PricingModal').then((m) => ({ default: m.PricingModal })),
)

/**
 * The route table.
 *
 * Clean pathname URLs:
 *   /                      the home page
 *   /features              capabilities, comparison & local-first privacy architecture
 *   /sources               business templates & external research sources
 *   /pricing               plans, quotas & FAQ
 *   /posts                 published insights index
 *   /posts/:slug           one published insight
 *   /:username/app         Analyse — the signed-in dashboard (also /app)
 *   /:username/workspace   the chat workspace (also /workspace)
 *   /login /signup /verify
 */

/** Seamless React fallback matching index.html's workspace boot skeleton (zero blank screen while lazy chunks load). */
function WorkspaceBootFallback() {
  return (
    <div className="boot-sk-shell is-ws-sk" style={{ display: 'flex' }} aria-hidden="true">
      <aside className="boot-sk-sidebar">
        <div className="boot-sk-sidebar-top">
          <div className="boot-sk-bar" style={{ width: 28, height: 28 }} />
          <div className="boot-sk-bar is-strong boot-sk-rail-hide" style={{ flex: 1, height: 28 }} />
        </div>
        <div className="boot-sk-sidebar-body">
          <div className="boot-sk-bar is-strong boot-sk-rail-item" style={{ height: 32, width: '100%' }} />
          <div className="boot-sk-bar boot-sk-rail-item" style={{ height: 32, width: '94%', marginTop: 4 }} />
          <div className="boot-sk-bar boot-sk-rail-item" style={{ height: 32, width: '88%' }} />
        </div>
      </aside>
      <div className="boot-sk-col">
        <div className="boot-sk-header">
          <div className="boot-sk-header-left">
            <div className="boot-sk-circle" style={{ width: 26, height: 26 }} />
          </div>
          <div className="boot-sk-header-right">
            <div className="boot-sk-circle" style={{ width: 26, height: 26 }} />
            <div className="boot-sk-circle" style={{ width: 28, height: 28 }} />
          </div>
        </div>
        <div className="boot-sk-ws-body">
          <div className="boot-sk-ws-chat">
            <div className="boot-sk-bar is-strong" style={{ height: 28, width: 'min(360px, 82%)' }} />
            <div className="boot-sk-ws-composer">
              <div className="boot-sk-bar" style={{ height: 14, width: '54%' }} />
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div style={{ display: 'flex', gap: 8 }}>
                  <div className="boot-sk-bar" style={{ width: 26, height: 26, borderRadius: 999 }} />
                  <div className="boot-sk-bar" style={{ width: 74, height: 26, borderRadius: 999 }} />
                </div>
                <div className="boot-sk-circle" style={{ width: 30, height: 30 }} />
              </div>
            </div>
          </div>
          <aside className="boot-sk-ws-right">
            <div className="boot-sk-ws-right-rail-only">
              <div className="boot-sk-bar" style={{ width: 28, height: 28 }} />
              <div className="boot-sk-bar" style={{ width: 28, height: 28 }} />
              <div className="boot-sk-bar" style={{ width: 28, height: 28 }} />
            </div>
          </aside>
        </div>
        <div className="boot-sk-ws-bottom-tabs">
          <div className="boot-sk-bar" style={{ width: 72, height: 28, borderRadius: 999 }} />
          <div className="boot-sk-bar is-strong" style={{ width: 72, height: 28, borderRadius: 999 }} />
          <div className="boot-sk-bar" style={{ width: 72, height: 28, borderRadius: 999 }} />
        </div>
      </div>
    </div>
  )
}

function DashboardBootFallback() {
  return (
    <div className="boot-sk-shell is-dash-sk" style={{ display: 'flex' }} aria-hidden="true">
      <aside className="boot-sk-sidebar">
        <div className="boot-sk-sidebar-top">
          <div className="boot-sk-bar" style={{ width: 28, height: 28 }} />
          <div className="boot-sk-bar" style={{ width: 86, height: 14 }} />
        </div>
        <div className="boot-sk-sidebar-body">
          <div className="boot-sk-bar is-strong" style={{ height: 34, width: '100%' }} />
          <div className="boot-sk-bar" style={{ height: 34, width: '92%' }} />
          <div className="boot-sk-bar" style={{ height: 34, width: '86%' }} />
        </div>
      </aside>
      <div className="boot-sk-col">
        <div className="boot-sk-header">
          <div className="boot-sk-header-left">
            <div className="boot-sk-circle" style={{ width: 26, height: 26 }} />
          </div>
          <div className="boot-sk-header-right">
            <div className="boot-sk-circle" style={{ width: 26, height: 26 }} />
            <div className="boot-sk-circle" style={{ width: 28, height: 28 }} />
          </div>
        </div>
        <main className="boot-sk-dash-main">
          <div className="boot-sk-bar is-strong" style={{ height: 24, width: 'min(220px, 60%)' }} />
          <div className="boot-sk-dash-kpis">
            <div className="boot-sk-dash-card">
              <div className="boot-sk-bar" style={{ height: 11, width: '58%' }} />
              <div className="boot-sk-bar is-strong" style={{ height: 24, width: '46%' }} />
            </div>
            <div className="boot-sk-dash-card">
              <div className="boot-sk-bar" style={{ height: 11, width: '62%' }} />
              <div className="boot-sk-bar is-strong" style={{ height: 24, width: '52%' }} />
            </div>
            <div className="boot-sk-dash-card">
              <div className="boot-sk-bar" style={{ height: 11, width: '54%' }} />
              <div className="boot-sk-bar is-strong" style={{ height: 24, width: '44%' }} />
            </div>
            <div className="boot-sk-dash-card">
              <div className="boot-sk-bar" style={{ height: 11, width: '60%' }} />
              <div className="boot-sk-bar is-strong" style={{ height: 24, width: '48%' }} />
            </div>
          </div>
        </main>
      </div>
    </div>
  )
}

function DashboardGuard() {
  const { navigate, query } = useRouter()
  const profile = useProfile()
  const userSlug = useUserSlug()
  const isSuspended = Boolean(profile?.is_suspended && profile.role !== 'admin')
  const requestedSection = query.get('section')
  const isNonAdminDashboardRedirect = Boolean(
    profile && profile.role !== 'admin' && requestedSection !== 'account',
  )

  useEffect(() => {
    if (isSuspended) {
      navigate(ROUTES.suspended, { replace: true })
      return
    }
    if (isNonAdminDashboardRedirect) {
      navigate(userSlug ? userPath('/workspace', userSlug) : ROUTES.workspace, { replace: true })
    }
  }, [isSuspended, isNonAdminDashboardRedirect, userSlug, navigate])

  if (isSuspended) {
    return <SuspendedPage reasonOverride={profile?.suspended_reason} />
  }
  if (isNonAdminDashboardRedirect) {
    return null
  }
  return <Analyse />
}

function Workspace() {
  const { navigate } = useRouter()
  const user = useAuthUser()
  const profile = useProfile()
  const isSuspended = Boolean(profile?.is_suspended && profile.role !== 'admin')

  useEffect(() => {
    if (isSuspended) {
      navigate(ROUTES.suspended, { replace: true })
    }
  }, [isSuspended, navigate])

  if (isSuspended) {
    return <SuspendedPage reasonOverride={profile?.suspended_reason} />
  }

  return (
    <SessionProvider key={user?.id ?? 'guest'}>
      <AppShell />
    </SessionProvider>
  )
}

function isPublicMarketingOrPostsRoute(path: string): boolean {
  return (
    path === '/' ||
    path === '/landing' ||
    path === ROUTES.features ||
    path === ROUTES.sources ||
    path.startsWith('/sources/') ||
    path === ROUTES.pricing ||
    path === ROUTES.posts ||
    path.startsWith('/posts/') ||
    path === ROUTES.insights ||
    path.startsWith('/insights/') ||
    path === ROUTES.lumina ||
    path.startsWith('/lumina/')
  )
}

/** Keeps the signed-in user's username slug reflected cleanly in `/<username>/app` and `/<username>/workspace`. */
function UserUrlSync() {
  const { path, query, navigate } = useRouter()
  const user = useAuthUser()
  const profile = useProfile()
  const userSlug = useUserSlug()

  useEffect(() => {
    if (!userSlug || user?.is_anonymous) return
    if (profile?.is_suspended && profile.role !== 'admin') return
    const search = query.toString()
    const suffix = search ? `?${search}` : ''

    const dashMatch = matchPath(ROUTES.userDashboard, path)
    if (path === ROUTES.dashboard || (dashMatch && dashMatch.username !== userSlug)) {
      navigate(`${userPath('/app', userSlug)}${suffix}`, { replace: true })
      return
    }

    const workMatch = matchPath(ROUTES.userWorkspace, path)
    if (path === ROUTES.workspace || (workMatch && workMatch.username !== userSlug)) {
      navigate(`${userPath('/workspace', userSlug)}${suffix}`, { replace: true })
    }
  }, [path, query, userSlug, user?.is_anonymous, navigate, profile?.is_suspended, profile?.role])

  return null
}

export function AppRoutes() {
  const { path } = useRouter()
  const isPublicPage = isPublicMarketingOrPostsRoute(path)

  const dashboardElement = (
    <RequireAuth>
      <RequireVerified>
        <Suspense fallback={<DashboardBootFallback />}>
          <DashboardGuard />
        </Suspense>
      </RequireVerified>
    </RequireAuth>
  )

  const workspaceElement = (
    <Suspense fallback={<WorkspaceBootFallback />}>
      <Workspace />
    </Suspense>
  )

  const isLuminaRoute = path === ROUTES.lumina || path.startsWith('/lumina/')
  const routeStageKey = isLuminaRoute ? 'lumina-docs' : isPublicPage ? path : 'app-shell'

  return (
    <>
      <UserUrlSync />
      {isPublicPage ? <Header variant="page" /> : null}
      <PublicHeaderProvidedContext.Provider value={isPublicPage}>
        <ErrorBoundary resetKey={isLuminaRoute ? 'lumina' : path} panelName="Page content">
          <div key={routeStageKey} className={isPublicPage ? 'public-route-stage' : undefined}>
            <Suspense fallback={null}>
              <Routes>
                <Route path={ROUTES.home} element={<Landing />} />
                <Route path="/landing" element={<Navigate to={ROUTES.home} />} />
                <Route path={ROUTES.features} element={<FeaturesPage />} />
                <Route path={ROUTES.sources} element={<SourcesPage />} />
                <Route path={ROUTES.pricing} element={<PricingPage />} />
                <Route path={ROUTES.dashboard} element={dashboardElement} />
                <Route path={ROUTES.userDashboard} element={dashboardElement} />
                <Route path={ROUTES.workspace} element={workspaceElement} />
                <Route path={ROUTES.userWorkspace} element={workspaceElement} />
                <Route path={ROUTES.posts} element={<Insights />} />
                <Route path={ROUTES.post} element={<Article />} />
                <Route path={ROUTES.insights} element={<Insights />} />
                <Route path={ROUTES.insight} element={<Article />} />
                <Route path={ROUTES.lumina} element={<LuminaDocPage />} />
                <Route path={ROUTES.luminaPosts} element={<LuminaPostsPage />} />
                <Route path={ROUTES.luminaPostNew} element={<LuminaPostsPage openCreateInitially />} />
                <Route path={ROUTES.luminaPost} element={<LuminaArticlePage />} />
                <Route path={ROUTES.luminaDocsWildcard} element={<LuminaDocPage />} />
                <Route path={ROUTES.share} element={<SharedReportPage />} />
                <Route path={ROUTES.signIn} element={<AuthScreen initialMode="signin" />} />
                <Route path={ROUTES.signUp} element={<AuthScreen initialMode="signup" />} />
                <Route path={ROUTES.verify} element={<VerifyEmailScreen />} />
                <Route path={ROUTES.suspended} element={<SuspendedPage />} />
                <Route path={ROUTES.notFound} element={<Navigate to={ROUTES.home} />} />
              </Routes>
            </Suspense>
          </div>
        </ErrorBoundary>
      </PublicHeaderProvidedContext.Provider>
    </>
  )
}

/**
 * The application root.
 *
 * The router owns the location, the error boundary owns the failures, and the
 * auth gates own the session.
 */
export function AppRoot() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <RouterProvider>
          <AppRoutes />
          <GlobalTooltipHost />
          <Suspense fallback={null}>
            <PricingModal />
          </Suspense>
        </RouterProvider>
      </AuthProvider>
    </ErrorBoundary>
  )
}

export default function App() {
  return <AppRoot />
}
