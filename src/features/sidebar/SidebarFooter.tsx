import { useEffect, useRef, useState } from 'react'
import { useRouter } from '../../core/router'
import { ROUTES, userPath } from '../../core/router/paths'
import { signOutAccount } from '../../core/supabase/signOut'
import { openPricingModal, useUsageStatus } from '../../core/supabase/usage'
import {
  ActivityIcon,
  SettingsIcon,
  SparklesIcon,
  UserIcon,
} from '../common/Icons'
import { useSessionActions } from '../SessionProvider'
import { useAuthUser, useProfile, useUserSlug } from '../auth/useProfile'
import { UsageQuotaCard } from '../billing/UsageQuotaCard'

/**
 * Sidebar footer.
 *
 * Unified account panel combining avatar, email, Premium/Free plan badge,
 * and the Settings button (for Premium/subscribed users) on one clean surface,
 * paired with a refined upward account dropdown.
 */
export function SidebarFooter() {
  const { openSettings } = useSessionActions()
  const { navigate } = useRouter()
  const user = useAuthUser()
  const profile = useProfile()
  const userSlug = useUserSlug()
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
  const tierText = isPaidTier ? 'Premium' : 'Free'

  return (
    <div className="sidebar-footer" ref={menuRef}>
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
              navigate(userPath('/app', userSlug))
            }}
          >
            <ActivityIcon size={13} />
            <span>Dashboard & Usage</span>
          </button>

          {isPaidTier ? (
            <button
              type="button"
              className="account-menu-item"
              role="menuitem"
              onClick={() => {
                setMenuOpen(false)
                openSettings()
              }}
            >
              <SettingsIcon size={13} />
              <span>Settings</span>
            </button>
          ) : (
            <button
              type="button"
              className="account-menu-item is-upgrade"
              role="menuitem"
              onClick={() => {
                setMenuOpen(false)
                openPricingModal('upgrade')
              }}
            >
              <SparklesIcon size={13} />
              <span>Upgrade to Premium</span>
            </button>
          )}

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
            <span className="sidebar-account-name">{email || displayName}</span>
            {tierResolved ? (
              <span className={`account-menu-tier-pill ${isPaidTier ? 'is-pro' : 'is-free'}`}>
                {tierText}
              </span>
            ) : null}
          </button>

          {isPaidTier ? (
            <button
              type="button"
              className="sidebar-settings-inline-btn"
              onClick={(e) => {
                e.stopPropagation()
                setMenuOpen(false)
                openSettings()
              }}
              title="Settings"
              aria-label="Open settings"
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
            <span className="sidebar-account-name">Guest</span>
            <span className="account-menu-tier-pill is-free">Free</span>
          </button>
        </div>
      )}
    </div>
  )
}
