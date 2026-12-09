import { createContext, useContext, useEffect, useState } from 'react'
import { useRouter } from '../../core/router'
import { ROUTES, userPath } from '../../core/router/paths'
import { signOutAccount } from '../../core/supabase/signOut'
import { openPricingModal, useUsageStatus } from '../../core/supabase/usage'
import { formatCount } from '../../core/utils/format'
import { useAuthUser, useIsAdmin, useProfile, useUserSlug } from '../auth/useProfile'
import { BackTop } from '../common/BackTop'
import { LockIcon, MoonIcon, SidebarIcon, SparklesIcon, SunIcon } from '../common/Icons'
import { IconButton } from '../common/IconButton'
import { useOnline } from '../common/useOnline'
import { useTheme } from '../common/useTheme'
import { Account } from './Account'
import { Brand } from './Brand'
import { ErrorBell } from './ErrorBell'
import { HeaderSearch } from './HeaderSearch'
import { Nav } from './Nav'

/**
 * The header.
 *
 * One header for the whole product: the workspace, the dashboard and the
 * published insights all share it, so navigation never depends on where the
 * visitor happens to be.
 *
 * Members only ever get the surfaces they are meant to use: Analyse and the
 * Workspace. Insights belongs to administrators, and the published sections
 * are public.
 */

/** When true, a persistent parent `<Header variant="page" />` is already mounted above `<Routes>`. */
export const PublicHeaderProvidedContext = createContext(false)

export interface HeaderProps {
  /**
   * `workspace`: slim chat bar controls only (no brand, no nav, no account dropdown).
   * `dashboard`: isolated dashboard header — app name only on left, account/theme on right.
   * `page`: unified public header shared across Landing, Insights, and Articles.
   */
  variant?: 'workspace' | 'page' | 'dashboard'
  sidebarOpen?: boolean
  onToggleSidebar?: () => void
  onSignIn?: () => void
  onSignUp?: () => void
  activeDatasetName?: string | null
  activeRowCount?: number
  onOpenCommandPalette?: () => void
}

export function Header({
  variant = 'page',
  sidebarOpen = true,
  onToggleSidebar,
  onSignIn,
  onSignUp,
  activeDatasetName = null,
  activeRowCount = 0,
  onOpenCommandPalette,
}: HeaderProps) {
  const parentPublicHeaderProvided = useContext(PublicHeaderProvidedContext)
  const { navigate } = useRouter()
  const user = useAuthUser()
  const profile = useProfile()
  const isAdmin = useIsAdmin()
  const userSlug = useUserSlug()
  const online = useOnline()
  const { theme, toggleTheme } = useTheme()
  const { usage } = useUsageStatus()

  const isWorkspace = variant === 'workspace'
  const isDashboard = variant === 'dashboard'
  const isPage = variant === 'page'

  const [scrolled, setScrolled] = useState(false)

  useEffect(() => {
    if (!isPage || parentPublicHeaderProvided) return
    const onScroll = () => setScrolled(window.scrollY > 12)
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [isPage, parentPublicHeaderProvided])

  if (isPage && parentPublicHeaderProvided) {
    return null
  }

  const isSignedIn = Boolean(user && !user.is_anonymous)
  const workspaceTarget = isSignedIn ? userPath('/workspace', userSlug) : ROUTES.workspace
  const showWorkspaceUpgrade =
    isWorkspace &&
    Boolean(usage) &&
    !usage?.isAdmin &&
    usage?.tier !== 'pro' &&
    usage?.tier !== 'enterprise'

  return (
    <>
    <header
      className={`app-header ${isWorkspace ? 'is-workspace' : isDashboard ? 'is-dashboard' : 'is-page'}${scrolled ? ' is-scrolled' : ''}`}
    >
      <div className="app-header-left">
        {!isWorkspace ? (
          <Brand
            compact
            to={isDashboard && isAdmin ? userPath('/app', userSlug) : ROUTES.landing}
          />
        ) : null}

        {isWorkspace ? (
          <div
            className="workspace-context-pill"
            title={
              activeDatasetName
                ? `${activeDatasetName} · Processed 100% locally in your browser`
                : 'Private in-browser analytics — raw rows never leave your device'
            }
          >
            <span className={`workspace-context-dot ${activeDatasetName ? 'is-active' : ''}`} aria-hidden />
            <span className="workspace-context-name">
              {activeDatasetName ?? 'Private Workspace'}
            </span>
            {activeDatasetName && activeRowCount > 0 ? (
              <span className="workspace-context-meta">
                {formatCount(activeRowCount)} rows
              </span>
            ) : (
              <span className="workspace-context-meta is-privacy">
                <LockIcon size={10} />
                Local
              </span>
            )}
          </div>
        ) : null}

        {isDashboard && onToggleSidebar ? (
          <span className="dashboard-header-toggle">
            <IconButton
              label={sidebarOpen ? 'Collapse sidebar' : 'Expand sidebar'}
              active={sidebarOpen}
              onClick={onToggleSidebar}
            >
              <SidebarIcon size={16} />
            </IconButton>
          </span>
        ) : null}

        {!online ? <span className="offline-pill">Offline</span> : null}
      </div>

      {!isWorkspace && !isDashboard ? (
        <div className="app-header-center">
          <Nav isAuthenticated={isSignedIn} />
        </div>
      ) : null}

      <div className="app-header-right">
        {showWorkspaceUpgrade ? (
          <button
            type="button"
            className="workspace-upgrade-btn"
            onClick={() => openPricingModal('upgrade')}
            title="Upgrade to Lumina Tabula Pro for 5M monthly tokens & priority analytics"
          >
            <SparklesIcon size={12} />
            <span>Upgrade Pro</span>
          </button>
        ) : null}
        {isWorkspace ? (
          <>
            {onOpenCommandPalette ? (
              <button
                type="button"
                className="workspace-cmdk-btn"
                onClick={onOpenCommandPalette}
                title="Open command palette (Ctrl+K / ⌘K)"
                aria-label="Open command palette"
              >
                <kbd>⌘K</kbd>
              </button>
            ) : null}
            <ErrorBell />
            <IconButton
              label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              size="sm"
              onClick={(event) => toggleTheme(event)}
            >
              {theme === 'dark' ? <SunIcon size={15} /> : <MoonIcon size={15} />}
            </IconButton>
          </>
        ) : (
          <>
            <HeaderSearch />
            <Account
              isAuthenticated={isSignedIn}
              isAdmin={isAdmin}
              email={user?.email ?? profile?.email ?? null}
              showWorkspaceLink={isPage}
              showDashboardLink={isAdmin && !isDashboard}
              onSignIn={onSignIn ?? (() => navigate(ROUTES.signIn))}
              onSignUp={onSignUp ?? (() => navigate(ROUTES.signUp))}
              onSignOut={() => void signOutAccount()}
              onOpenWorkspace={() => navigate(workspaceTarget)}
            />
          </>
        )}
      </div>
    </header>
    {isPage ? <BackTop /> : null}
    </>
  )
}
