import { useEffect, useRef, useState } from 'react'
import { useRouter } from '../../core/router'
import { ROUTES, userPath } from '../../core/router/paths'
import { signOutAccount } from '../../core/supabase/signOut'
import { openPricingModal, useUsageStatus } from '../../core/supabase/usage'
import {
  ActivityIcon,
  ArrowRightIcon,
  MoonIcon,
  SettingsIcon,
  SparklesIcon,
  SunIcon,
  UserIcon,
} from '../common/Icons'
import { useTheme } from '../common/useTheme'
import { useAuthUser, useIsAdmin, useProfile, useUserSlug } from '../auth/useProfile'
import { UsageQuotaCard } from '../billing/UsageQuotaCard'

export interface SidebarFooterProps {
  compact?: boolean
  mode?: 'workspace' | 'dashboard'
  onOpenSettings?: () => void
}

/**
 * Shared Sidebar Footer (used in both Workspace and Dashboard).
 *
 * ChatGPT-style bottom-left account control: always shows the user's profile,
 * plan badge, usage quota, theme toggle, billing/upgrade, and role-gated Admin
 * tools (hidden from regular users so the workspace stays super clean).
 */
export function SidebarFooter({
  compact = false,
  mode = 'workspace',
  onOpenSettings,
}: SidebarFooterProps = {}) {
  const { navigate } = useRouter()
  const user = useAuthUser()
  const profile = useProfile()
  const isAdmin = useIsAdmin()
  const userSlug = useUserSlug()
  const { theme, toggleTheme } = useTheme()
  const { usage } = useUsageStatus()
  const [menuOpen, setMenuOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!menuOpen) return
    const handleClickOutside = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false)
      }
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false)
    }
    document.addEventListener('mousedown', handleClickOutside)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [menuOpen])

  const email = user?.email ?? profile?.email ?? ''
  const displayName = profile?.display_name || email.split('@')[0] || 'User'
  const initial = displayName.trim().charAt(0).toUpperCase() || 'U'
  const avatarUrl = profile?.avatar_url ?? null
  const tierResolved = Boolean(profile || usage)
  const isPaidTier = Boolean(
    usage?.isAdmin ||
      profile?.role === 'admin' ||
      usage?.tier === 'pro' ||
      usage?.tier === 'enterprise' ||
      profile?.tier === 'pro' ||
      profile?.tier === 'enterprise',
  )
  const tierText = isAdmin ? 'Admin' : isPaidTier ? 'Pro' : 'Free'
  const showInlineQuota =
    !compact &&
    Boolean(usage) &&
    !isPaidTier &&
    !isAdmin &&
    usage!.monthlyLimit !== null &&
    usage!.monthlyLimit > 0
  const quotaPct = showInlineQuota
    ? Math.min(100, Math.round((usage!.usedTokens / usage!.monthlyLimit!) * 100))
    : 0
  const quotaTone =
    usage?.trialExpired || quotaPct >= 95 ? 'is-danger' : quotaPct >= 80 ? 'is-warn' : ''

  return (
    <div className={`sidebar-footer ${compact ? 'is-compact-rail' : ''}`} ref={menuRef}>
      {menuOpen && user ? (
        <div className="sidebar-account-menu" role="menu">
          <div className="account-menu-header">
            <div className="account-menu-avatar">
              {avatarUrl ? (
                <img src={avatarUrl} alt={displayName} className="sidebar-account-avatar-img" />
              ) : (
                initial
              )}
            </div>
            <div className="account-menu-user-info">
              <span className="account-menu-name">{displayName}</span>
              <span className="account-menu-email">{email}</span>
            </div>
            {tierResolved ? (
              <span className={`account-menu-tier-pill ${isPaidTier ? 'is-pro' : 'is-free'}`}>
                {tierText}
              </span>
            ) : null}
          </div>

          <UsageQuotaCard />

          <div className="account-menu-divider" />

          <button
            type="button"
            className="account-menu-item"
            role="menuitem"
            onClick={() => {
              setMenuOpen(false)
              navigate(`${userPath('/app', userSlug)}?section=account`)
            }}
          >
            <UserIcon size={13} />
            <span>Profile &amp; Security</span>
          </button>

          {mode === 'dashboard' ? (
            <button
              type="button"
              className="account-menu-item"
              role="menuitem"
              onClick={() => {
                setMenuOpen(false)
                navigate(userPath('/workspace', userSlug))
              }}
            >
              <ArrowRightIcon size={13} />
              <span>Open Workspace</span>
            </button>
          ) : isAdmin ? (
            <>
              <button
                type="button"
                className="account-menu-item"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false)
                  navigate(userPath('/app', userSlug))
                }}
              >
                <ActivityIcon size={13} />
                <span>Admin Console</span>
              </button>

              {onOpenSettings ? (
                <button
                  type="button"
                  className="account-menu-item"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false)
                    onOpenSettings()
                  }}
                >
                  <SettingsIcon size={13} />
                  <span>Admin Settings</span>
                </button>
              ) : null}
            </>
          ) : null}

          <button
            type="button"
            className="account-menu-item"
            role="menuitem"
            onClick={(event) => {
              toggleTheme(event)
            }}
          >
            {theme === 'dark' ? <SunIcon size={13} /> : <MoonIcon size={13} />}
            <span>{theme === 'dark' ? 'Light mode' : 'Dark mode'}</span>
          </button>

          {!isAdmin ? (
            <button
              type="button"
              className={`account-menu-item ${isPaidTier ? '' : 'is-upgrade'}`}
              role="menuitem"
              onClick={() => {
                setMenuOpen(false)
                openPricingModal('upgrade')
              }}
            >
              <SparklesIcon size={13} />
              <span>{isPaidTier ? 'Manage billing' : 'Upgrade to Pro'}</span>
            </button>
          ) : null}

          <div className="account-menu-divider" />

          <button
            type="button"
            className="account-menu-item is-danger"
            role="menuitem"
            onClick={() => {
              setMenuOpen(false)
              void signOutAccount()
            }}
          >
            <span>Sign out</span>
          </button>
        </div>
      ) : null}

      <div className={`sidebar-footer-card ${showInlineQuota ? 'has-quota' : ''}`}>
        {showInlineQuota ? (
          <div
            className={`sidebar-usage-strip ${quotaTone}`}
            title={`${usage!.usedTokens.toLocaleString()} / ${usage!.monthlyLimit!.toLocaleString()} tokens used`}
          >
            <div className="sidebar-usage-strip-row">
              <span className="sidebar-usage-strip-label">
                {usage!.trialExpired
                  ? 'Free trial ended'
                  : `${Math.max(0, 100 - quotaPct)}% free quota left`}
              </span>
              <button
                type="button"
                className="sidebar-usage-strip-upgrade"
                onClick={() =>
                  openPricingModal(
                    usage!.isGuest
                      ? 'guest-limit'
                      : usage!.trialExpired
                        ? 'trial-expired'
                        : 'upgrade',
                  )
                }
              >
                {usage!.isGuest ? 'Sign up' : 'Upgrade'}
              </button>
            </div>
            <div className="sidebar-usage-strip-track" aria-hidden="true">
              <div
                className={`sidebar-usage-strip-fill ${quotaTone}`}
                style={{ width: `${quotaPct}%` }}
              />
            </div>
          </div>
        ) : null}

        {user ? (
          <div className={`sidebar-account-bar ${menuOpen ? 'is-active' : ''}`}>
            <button
              type="button"
              className="sidebar-account-trigger"
              onClick={() => setMenuOpen(!menuOpen)}
              title={`${displayName} (${user.email})`}
              aria-label={`Account menu for ${displayName}`}
              aria-expanded={menuOpen}
            >
              <span className="sidebar-account-avatar">
                {avatarUrl ? (
                  <img src={avatarUrl} alt={displayName} className="sidebar-account-avatar-img" />
                ) : (
                  initial
                )}
              </span>
              {!compact ? (
                <>
                  <span className="sidebar-account-name">{displayName}</span>
                  {tierResolved ? (
                    <span className={`account-menu-tier-pill ${isPaidTier ? 'is-pro' : 'is-free'}`}>
                      {tierText}
                    </span>
                  ) : null}
                </>
              ) : null}
            </button>

            {!compact && isAdmin && onOpenSettings ? (
              <button
                type="button"
                className="sidebar-settings-inline-btn"
                onClick={(e) => {
                  e.stopPropagation()
                  setMenuOpen(false)
                  onOpenSettings()
                }}
                title="Admin Settings"
                aria-label="Open admin settings"
              >
                <SettingsIcon size={14} />
              </button>
            ) : null}
          </div>
        ) : (
          <div className="sidebar-account-bar">
            <button
              type="button"
              className="sidebar-account-trigger"
              onClick={() => navigate(ROUTES.signIn)}
              title="Sign in or create a free account"
            >
              <span className="sidebar-account-avatar">
                <UserIcon size={12} />
              </span>
              {!compact ? (
                <>
                  <span className="sidebar-account-name">Sign in</span>
                  <span className="account-menu-tier-pill is-free">Free</span>
                </>
              ) : null}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
