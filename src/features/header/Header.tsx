import { createContext, useContext, useEffect, useState } from 'react'
import { Link, useRouter } from '../../core/router'
import { ROUTES, userPath } from '../../core/router/paths'
import { signOutAccount } from '../../core/supabase/signOut'
import logoUrl from '../../assets/logo.png'
import { useAuthUser, useProfile, useUserSlug } from '../auth/useProfile'
import { BackTop } from '../common/BackTop'
import { SidebarIcon, SparklesIcon, TableIcon } from '../common/Icons'
import { IconButton } from '../common/IconButton'
import { useOnline } from '../common/useOnline'
import { SessionStateContext } from '../session/sessionContext'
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
}

export function Header({
  variant = 'page',
  sidebarOpen = true,
  onToggleSidebar,
  onSignIn,
  onSignUp,
}: HeaderProps) {
  const parentPublicHeaderProvided = useContext(PublicHeaderProvidedContext)
  const sessionState = useContext(SessionStateContext)
  const { navigate } = useRouter()
  const user = useAuthUser()
  const profile = useProfile()
  const userSlug = useUserSlug()
  const online = useOnline()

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

  return (
    <>
    <header
      className={`app-header ${isWorkspace ? 'is-workspace' : isDashboard ? 'is-dashboard' : 'is-page'}${scrolled ? ' is-scrolled' : ''}`}
    >
      <div className="app-header-left">
        {isWorkspace ? (
          <>
            <Link
              to={ROUTES.landing}
              className="workspace-header-logo-link"
              aria-label="Lumina Tabula"
              title="Lumina Tabula"
            >
              <img src={logoUrl} alt="Lumina Tabula" className="workspace-header-logo" />
            </Link>
            <div
              className="workspace-mobile-title"
              title={sessionState?.activeSession?.fileName ?? 'Lumina Tabula'}
            >
              {(sessionState?.activeSession?.tables ?? []).some((t) => !t.generated) ? (
                <TableIcon size={13} className="workspace-mobile-title-icon" />
              ) : (
                <SparklesIcon size={13} className="workspace-mobile-title-icon" />
              )}
              <span className="workspace-mobile-title-text">
                {sessionState?.activeSession?.fileName ?? 'Lumina Tabula'}
              </span>
            </div>
          </>
        ) : (
          <Brand compact to={isDashboard ? userPath('/app', userSlug) : ROUTES.landing} />
        )}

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

        {!isWorkspace && !online ? <span className="offline-pill">Offline</span> : null}
      </div>

      {!isWorkspace && !isDashboard ? (
        <div className="app-header-center">
          <Nav isAuthenticated={isSignedIn} />
        </div>
      ) : null}

      <div className="app-header-right">
        {isWorkspace ? <ErrorBell /> : null}
        {!isWorkspace ? <HeaderSearch /> : null}

        {!isWorkspace ? (
          <Account
            isAuthenticated={isSignedIn}
            email={user?.email ?? profile?.email ?? null}
            showWorkspaceLink={!isDashboard}
            onSignIn={onSignIn ?? (() => navigate(ROUTES.signIn))}
            onSignUp={onSignUp ?? (() => navigate(ROUTES.signUp))}
            onSignOut={() => void signOutAccount()}
            onOpenWorkspace={() => navigate(workspaceTarget)}
          />
        ) : null}
      </div>
    </header>
    {isPage ? <BackTop /> : null}
    </>
  )
}
