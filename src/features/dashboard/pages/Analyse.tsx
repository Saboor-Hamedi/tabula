import { useEffect, useMemo, useState } from 'react'
import { useQuery, useRouter } from '../../../core/router'
import { ROUTES, userPath } from '../../../core/router/paths'
import {
  loadPersistedWorkspace,
  saveActiveSessionId,
} from '../../../core/storage/persistence'
import { formatCount } from '../../../core/utils/format'
import { isSupabaseConfigured, supabase } from '../../../core/supabase/client'
import { deleteMyAccount, updateDisplayName } from '../../../core/supabase/deleteAccount'
import { openPricingModal, useUsageStatus } from '../../../core/supabase/usage'
import { useAuthUser, useIsAdmin, useProfile, useUserSlug } from '../../auth/useProfile'
import { useDisplayName } from '../../auth/display'
import { Header } from '../../header/Header'
import { SidebarFooter } from '../../sidebar/SidebarFooter'
import {
  ActivityIcon,
  AlertIcon,
  ArrowRightIcon,
  BarChartIcon,
  CheckIcon,
  CloseIcon,
  DatabaseIcon,
  FileIcon,
  GlobeIcon,
  LockIcon,
  MoonIcon,
  SearchIcon,
  SettingsIcon,
  SheetIcon,
  ShieldCheckIcon,
  SidebarIcon,
  SparklesIcon,
  SunIcon,
  TrashIcon,
  UserIcon,
  ZapIcon,
} from '../../common/Icons'
import { Insights } from '../components/Insights'
import { LuminaManager } from '../components/LuminaManager'
import { LuminaMembers } from '../components/LuminaMembers'
import { Members } from '../components/Members'
import { Metric } from '../components/Metric'
import { ResearchSources, type ReadyDatasetFile } from '../../sources'
import {
  listAdminAuditLogs,
  listDeletedAccounts,
  listEmailGrants,
  listLuminaUsers,
  listMembers,
  type AdminAuditLogEntry,
  type DeletedAccountEntry,
  type EmailGrantEntry,
  type LuminaUser,
  type Member,
} from '../api'

const EXIT_REASONS = [
  'Just testing',
  'Too expensive',
  'Missing a feature',
  'Found another tool',
  'Other',
] as const

/**
 * Analyse — Unified Sidebar Dashboard for Admins & Members.
 *
 * - Unified left sidebar on desktop + clean horizontal nav bar on phones/tablets
 * - Admins get dedicated Overview, Members, Published Stories, and Account & Security tabs
 * - Administrator accounts are strictly protected from self-deletion (both UI & DB)
 */

type DashSection =
  | 'overview'
  | 'sources'
  | 'members'
  | 'stories'
  | 'lumina-members'
  | 'lumina'
  | 'account'
type MemberFilter = 'all' | 'subscribers' | 'trialing' | 'suspended' | 'admins'
type LuminaFilter = 'all' | 'active' | 'pending' | 'revoked' | 'expired'

const VALID_SECTIONS: DashSection[] = [
  'overview',
  'sources',
  'members',
  'stories',
  'lumina-members',
  'lumina',
  'account',
]

const ADMIN_ONLY_SECTIONS: DashSection[] = ['members', 'stories', 'lumina-members', 'lumina']

interface LocalDatasetItem {
  id: string
  name: string
  rows: number
  questions: number
  updatedAt: number
}

interface WorkspaceStats {
  datasets: number
  questions: number
  rows: number
  items: LocalDatasetItem[]
}

function isMissingSchema(message: string): boolean {
  return /does not exist|schema cache|not found|PGRST/i.test(message)
}

function readInitialTheme(): 'light' | 'dark' {
  if (typeof document === 'undefined') return 'light'
  const attr = document.documentElement.getAttribute('data-theme')
  if (attr === 'dark' || attr === 'light') return attr
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

export function Analyse() {
  const { navigate } = useRouter()
  const user = useAuthUser()
  const profile = useProfile()
  const isAdmin = useIsAdmin()
  const userSlug = useUserSlug()
  const displayName = useDisplayName()
  const query = useQuery()
  const urlSection = query.get('section') as DashSection | null

  const [section, setSection] = useState<DashSection>(() => {
    if (urlSection && VALID_SECTIONS.includes(urlSection)) {
      return urlSection
    }
    return 'overview'
  })

  useEffect(() => {
    if (urlSection && VALID_SECTIONS.includes(urlSection)) {
      setSection(urlSection)
    }
  }, [urlSection])
  const [memberFilter, setMemberFilter] = useState<MemberFilter>('all')
  const [luminaFilter, setLuminaFilter] = useState<LuminaFilter>('all')
  const [stats, setStats] = useState<WorkspaceStats | null>(null)
  const { usage } = useUsageStatus()
  const [members, setMembers] = useState<Member[]>([])
  const [luminaUsers, setLuminaUsers] = useState<LuminaUser[]>([])
  const [deletedAccounts, setDeletedAccounts] = useState<DeletedAccountEntry[]>([])
  const [emailGrants, setEmailGrants] = useState<EmailGrantEntry[]>([])
  const [auditLogs, setAuditLogs] = useState<AdminAuditLogEntry[]>([])
  const [membersLoading, setMembersLoading] = useState(false)
  const [adminError, setAdminError] = useState<string | null>(null)
  const [luminaError, setLuminaError] = useState<string | null>(null)
  const [schemaMissing, setSchemaMissing] = useState(false)

  // Interactive inputs
  const [datasetQuery, setDatasetQuery] = useState('')
  const [nameInput, setNameInput] = useState(displayName)
  const [nameSaving, setNameSaving] = useState(false)
  const [nameSaved, setNameSaved] = useState(false)
  const [nameError, setNameError] = useState<string | null>(null)
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [passwordSaving, setPasswordSaving] = useState(false)
  const [passwordSaved, setPasswordSaved] = useState(false)
  const [passwordError, setPasswordError] = useState<string | null>(null)
  const [theme, setTheme] = useState<'light' | 'dark'>(readInitialTheme)
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true
    try {
      const saved = localStorage.getItem('tabula:dash-sidebar')
      if (window.innerWidth <= 786) {
        return saved === 'open'
      }
      return saved !== 'closed'
    } catch {
      return typeof window !== 'undefined' ? window.innerWidth > 786 : true
    }
  })

  useEffect(() => {
    if (typeof window === 'undefined') return
    const mq = window.matchMedia('(max-width: 786px)')
    const handleMedia = (e: MediaQueryListEvent) => {
      if (e.matches) {
        setSidebarOpen(false)
      }
    }
    if (mq.addEventListener) {
      mq.addEventListener('change', handleMedia)
      return () => mq.removeEventListener('change', handleMedia)
    }
  }, [])

  const handleToggleSidebar = () => {
    setSidebarOpen((prev) => {
      const next = !prev
      try {
        localStorage.setItem('tabula:dash-sidebar', next ? 'open' : 'closed')
      } catch {}
      return next
    })
  }

  const handleSelectSection = (next: DashSection) => {
    if (!isAdmin && ADMIN_ONLY_SECTIONS.includes(next)) {
      setSection('overview')
      return
    }
    setSection(next)
    if (typeof window !== 'undefined' && window.innerWidth <= 786) {
      setSidebarOpen(false)
    }
  }

  // Non-admin self-service account deletion state (with optional feedback)
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false)
  const [deleteReason, setDeleteReason] = useState<string>('')
  const [deleteNote, setDeleteNote] = useState<string>('')
  const [deletingAccount, setDeletingAccount] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)

  useEffect(() => {
    setNameInput(displayName)
  }, [displayName])

  // Ensure non-admins cannot land on admin-only tabs
  useEffect(() => {
    if (!isAdmin && ADMIN_ONLY_SECTIONS.includes(section)) {
      setSection('overview')
    }
  }, [isAdmin, section])

  useEffect(() => {
    let active = true

    const loadStats = async () => {
      try {
        const workspace = await loadPersistedWorkspace(user?.id ?? null)
        if (!active) return
        const items: LocalDatasetItem[] = workspace.sessions
          .map((record) => {
            const table = record.session?.tables?.[0]
            return {
              id: record.session.id,
              name: record.session.fileName || table?.name || 'Untitled workbook',
              rows: table?.rowCount ?? 0,
              questions: record.messages?.length ?? 0,
              updatedAt: record.session.uploadedAt ?? 0,
            }
          })
          .sort((a, b) => b.updatedAt - a.updatedAt)

        setStats({
          datasets: items.length,
          questions: items.reduce((sum, item) => sum + item.questions, 0),
          rows: items.reduce((sum, item) => sum + item.rows, 0),
          items,
        })
      } catch {
        if (active) setStats({ datasets: 0, questions: 0, rows: 0, items: [] })
      }
    }

    void loadStats()
    return () => {
      active = false
    }
  }, [user?.id])

  const refreshAdminData = async (showSpinner = false) => {
    if (!isAdmin) return
    if (showSpinner) setMembersLoading(true)
    try {
      const [rows, luminaRows, deletions, grants, logs] = await Promise.all([
        listMembers(),
        listLuminaUsers().catch((err) => {
          setLuminaError(
            err instanceof Error ? err.message : 'Lumina user directory could not be loaded.',
          )
          return [] as LuminaUser[]
        }),
        listDeletedAccounts(),
        listEmailGrants(),
        listAdminAuditLogs(),
      ])
      setMembers(rows)
      setLuminaUsers(luminaRows)
      setDeletedAccounts(deletions)
      setEmailGrants(grants)
      setAuditLogs(logs)
      setAdminError(null)
      if (luminaRows.length > 0) setLuminaError(null)
      setSchemaMissing(false)
    } catch (loadError) {
      const message =
        loadError instanceof Error ? loadError.message : 'The member list could not be loaded.'
      setAdminError(message)
      setSchemaMissing(isMissingSchema(message))
    } finally {
      if (showSpinner) setMembersLoading(false)
    }
  }

  useEffect(() => {
    if (!isAdmin) return
    void refreshAdminData(true)
  }, [isAdmin])

  const overview = useMemo(() => {
    if (!isAdmin) return { users: 0, admins: 0, subscribers: 0, trialing: 0, suspended: 0 }
    const subscribers = members.filter(
      (m) =>
        !m.is_suspended &&
        m.subscription_status === 'active' &&
        (m.tier === 'pro' || m.tier === 'enterprise'),
    ).length
    const trialing = members.filter(
      (m) => !m.is_suspended && m.subscription_status === 'trialing',
    ).length
    const suspended = members.filter((m) => m.is_suspended).length
    const admins = members.filter((m) => m.role === 'admin').length
    return { users: members.length, admins, subscribers, trialing, suspended }
  }, [members, isAdmin])

  const filteredDatasets = useMemo(() => {
    const list = stats?.items ?? []
    const term = datasetQuery.trim().toLowerCase()
    if (!term) return list
    return list.filter((item) => item.name.toLowerCase().includes(term))
  }, [stats?.items, datasetQuery])

  const luminaOverview = useMemo(() => {
    if (!isAdmin) return { total: 0, active: 0, pending: 0, revoked: 0, expired: 0 }
    const now = Date.now()
    let active = 0
    let pending = 0
    let revoked = 0
    let expired = 0
    for (const u of luminaUsers) {
      const periodMs = u.current_period_end ? Date.parse(u.current_period_end) : NaN
      const isExpired = !Number.isNaN(periodMs) && periodMs <= now
      if (u.status === 'active' && !isExpired && (u.tier === 'pro' || u.tier === 'enterprise')) {
        active += 1
      } else if (u.status === 'active' && isExpired) {
        expired += 1
      } else if (u.status === 'pending') {
        pending += 1
      } else if (u.status === 'revoked' || u.status === 'canceled') {
        revoked += 1
      }
    }
    return { total: luminaUsers.length, active, pending, revoked, expired }
  }, [luminaUsers, isAdmin])

  const filteredLuminaUsers = useMemo(() => {
    const now = Date.now()
    if (luminaFilter === 'active') {
      return luminaUsers.filter((u) => {
        const periodMs = u.current_period_end ? Date.parse(u.current_period_end) : NaN
        const isExpired = !Number.isNaN(periodMs) && periodMs <= now
        return u.status === 'active' && !isExpired && (u.tier === 'pro' || u.tier === 'enterprise')
      })
    }
    if (luminaFilter === 'pending') {
      return luminaUsers.filter((u) => u.status === 'pending')
    }
    if (luminaFilter === 'revoked') {
      return luminaUsers.filter((u) => u.status === 'revoked' || u.status === 'canceled')
    }
    if (luminaFilter === 'expired') {
      return luminaUsers.filter((u) => {
        const periodMs = u.current_period_end ? Date.parse(u.current_period_end) : NaN
        return u.status === 'active' && !Number.isNaN(periodMs) && periodMs <= now
      })
    }
    return luminaUsers
  }, [luminaUsers, luminaFilter])

  const filteredMembers = useMemo(() => {
    if (memberFilter === 'subscribers') {
      return members.filter(
        (m) =>
          !m.is_suspended &&
          m.subscription_status === 'active' &&
          (m.tier === 'pro' || m.tier === 'enterprise'),
      )
    }
    if (memberFilter === 'trialing') {
      return members.filter((m) => !m.is_suspended && m.subscription_status === 'trialing')
    }
    if (memberFilter === 'suspended') {
      return members.filter((m) => m.is_suspended)
    }
    if (memberFilter === 'admins') {
      return members.filter((m) => m.role === 'admin')
    }
    return members
  }, [members, memberFilter])

  const quotaExhausted = Boolean(
    usage &&
      !usage.isAdmin &&
      usage.monthlyLimit !== null &&
      usage.remainingTokens !== null &&
      usage.remainingTokens <= 0,
  )

  const usagePct = useMemo(() => {
    if (!usage || usage.monthlyLimit === null || usage.monthlyLimit <= 0) return 0
    return Math.min(100, Math.round((usage.usedTokens / usage.monthlyLimit) * 100))
  }, [usage])

  const applyTheme = (next: 'light' | 'dark') => {
    setTheme(next)
    document.documentElement.setAttribute('data-theme', next)
    try {
      localStorage.setItem('tabula-theme', next)
    } catch {
      // ignore storage failures
    }
  }

  const handleOpenDataset = async (sessionId?: string) => {
    if (sessionId) {
      try {
        await saveActiveSessionId(sessionId, user?.id ?? null)
      } catch {
        // ignore persistence error
      }
    }
    navigate(userPath('/workspace', userSlug))
  }

  const handleLoadSampleDataset = async (file: ReadyDatasetFile) => {
    try {
      sessionStorage.setItem('tabula:pending-sample', `${file.fileUrl}::${file.fileName}`)
      navigate(userPath('/workspace', userSlug))
    } catch {
      window.open(file.fileUrl, '_blank')
    }
  }

  const handleSaveName = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!user?.id) return
    setNameSaving(true)
    setNameError(null)
    setNameSaved(false)
    try {
      const updated = await updateDisplayName(user.id, nameInput)
      setNameInput(updated)
      setNameSaved(true)
      window.setTimeout(() => setNameSaved(false), 2600)
    } catch (err) {
      setNameError(err instanceof Error ? err.message : 'Could not save display name.')
    } finally {
      setNameSaving(false)
    }
  }

  const handleChangePassword = async (event: React.FormEvent) => {
    event.preventDefault()
    setPasswordError(null)
    setPasswordSaved(false)
    if (!supabase) {
      setPasswordError('Authentication service is not configured.')
      return
    }
    if (newPassword.length < 8) {
      setPasswordError('Password must be at least 8 characters.')
      return
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('Passwords do not match.')
      return
    }
    setPasswordSaving(true)
    try {
      const { error } = await supabase.auth.updateUser({ password: newPassword })
      if (error) {
        setPasswordError(error.message)
      } else {
        setNewPassword('')
        setConfirmPassword('')
        setPasswordSaved(true)
        setTimeout(() => setPasswordSaved(false), 3000)
      }
    } catch (err) {
      setPasswordError(err instanceof Error ? err.message : 'Could not update password.')
    } finally {
      setPasswordSaving(false)
    }
  }

  const handleDeleteAccount = async () => {
    if (isAdmin) {
      setDeleteError('Administrator accounts cannot be self-deleted.')
      return
    }
    setDeletingAccount(true)
    setDeleteError(null)
    try {
      await deleteMyAccount({
        reason: deleteReason || null,
        note: deleteNote || null,
      })
      navigate(ROUTES.landing, { replace: true })
    } catch (err) {
      setDeleteError(
        err instanceof Error
          ? err.message
          : 'Could not delete account. Make sure delete_my_account() is added in Supabase.',
      )
      setDeletingAccount(false)
    }
  }

  const email = user?.email ?? profile?.email ?? null
  const avatarUrl = profile?.avatar_url ?? user?.user_metadata?.avatar_url ?? null
  const initial = displayName.trim().length > 0 ? displayName.trim().slice(0, 1).toUpperCase() : '?'

  const isPaidAccount = Boolean(
    isAdmin ||
      usage?.isAdmin ||
      usage?.tier === 'pro' ||
      usage?.tier === 'enterprise' ||
      profile?.tier === 'pro' ||
      profile?.tier === 'enterprise',
  )

  const planLabel = usage?.trialExpired
    ? 'Trial Ended'
    : quotaExhausted
      ? 'Limit Reached'
      : !isPaidAccount && usage?.status === 'trialing' && usage?.tier === 'free'
        ? `Free Trial · ${usage.trialDaysRemaining ?? 0}d left`
        : isPaidAccount
          ? 'PREMIUM'
          : 'FREE'

  const activeSection: DashSection = !isAdmin ? 'account' : section

  const tabulaNavItems: { id: DashSection; label: string; icon: React.ReactNode; badge?: number }[] =
    [
      {
        id: 'members',
        label: 'Members',
        icon: <UserIcon size={14} />,
        badge: overview.users,
      },
      { id: 'sources', label: 'Research Sources', icon: <DatabaseIcon size={14} /> },
      { id: 'stories', label: 'Published', icon: <FileIcon size={14} /> },
    ]

  const luminaNavItems: { id: DashSection; label: string; icon: React.ReactNode; badge?: number }[] =
    [
      {
        id: 'lumina-members',
        label: 'Users',
        icon: <UserIcon size={14} />,
        badge: luminaOverview.total,
      },
      {
        id: 'lumina',
        label: 'Content',
        icon: <SparklesIcon size={14} />,
      },
    ]

  const renderNavButton = (item: {
    id: DashSection
    label: string
    icon: React.ReactNode
    badge?: number
  }) => (
    <button
      key={item.id}
      type="button"
      className={`dash-nav-item ${activeSection === item.id ? 'is-active' : ''}`}
      onClick={() => handleSelectSection(item.id)}
      title={item.label}
    >
      <span className="dash-nav-icon">{item.icon}</span>
      {sidebarOpen ? <span className="dash-nav-label">{item.label}</span> : null}
      {sidebarOpen && typeof item.badge === 'number' && item.badge > 0 ? (
        <span className="dash-nav-badge">{formatCount(item.badge)}</span>
      ) : null}
    </button>
  )

  return (
    <div className="shell-frame">
      <div className={`dash-shell ${sidebarOpen ? 'is-sidebar-open' : 'is-sidebar-collapsed'}`}>
        {/* Backdrop overlay on tablet/mobile <= 786px */}
        {sidebarOpen ? (
          <div
            className="dash-sidebar-backdrop"
            onClick={handleToggleSidebar}
            aria-hidden="true"
          />
        ) : null}

        {/* Full-Height Dashboard Sidebar (Unified with Workspace Sidebar & Footer) */}
        <aside
          className={`dash-sidebar ${!sidebarOpen ? 'is-collapsed-rail' : ''}`}
          aria-label="Dashboard navigation"
        >
          <div className="dash-sidebar-top">
            {sidebarOpen ? (
              <span className="dash-sidebar-brand-label">
                {isAdmin ? 'Admin Console' : 'Lumina Tabula'}
              </span>
            ) : null}
            <button
              type="button"
              className="sidebar-inline-toggle-btn"
              onClick={handleToggleSidebar}
              title={sidebarOpen ? 'Collapse sidebar' : 'Expand sidebar'}
              aria-label={sidebarOpen ? 'Collapse sidebar' : 'Expand sidebar'}
            >
              <SidebarIcon size={16} />
            </button>
          </div>

          <nav className="dash-sidebar-nav">
            {isAdmin ? (
              <>
                {renderNavButton({
                  id: 'overview',
                  label: 'Overview',
                  icon: <ActivityIcon size={14} />,
                })}

                {sidebarOpen ? (
                  <div className="dash-nav-group-label is-tabula">Lumina Tabula</div>
                ) : (
                  <div className="dash-nav-divider" />
                )}
                {tabulaNavItems.map(renderNavButton)}

                {sidebarOpen ? (
                  <div className="dash-nav-group-label is-lumina">Lumina</div>
                ) : (
                  <div className="dash-nav-divider" />
                )}
                {luminaNavItems.map(renderNavButton)}

                <div className="dash-nav-divider" />
              </>
            ) : null}

            {renderNavButton({
              id: 'account',
              label: 'Profile & Security',
              icon: <SettingsIcon size={14} />,
            })}

            {!isAdmin ? (
              <button
                type="button"
                className="dash-nav-item"
                onClick={() => openPricingModal('upgrade')}
                title="Billing & Plan"
              >
                <span className="dash-nav-icon">
                  <SparklesIcon size={14} />
                </span>
                {sidebarOpen ? <span className="dash-nav-label">Billing &amp; Plan</span> : null}
              </button>
            ) : null}

            <div className="dash-nav-divider" />

            <button
              type="button"
              className="dash-nav-item"
              onClick={() => {
                if (typeof window !== 'undefined' && window.innerWidth <= 786) {
                  setSidebarOpen(false)
                }
                void handleOpenDataset()
              }}
              title="Back to Workspace"
            >
              <span className="dash-nav-icon">
                <ArrowRightIcon size={14} />
              </span>
              {sidebarOpen ? <span className="dash-nav-label">Back to Workspace</span> : null}
            </button>

            <button
              type="button"
              className="dash-nav-item"
              onClick={() => {
                if (typeof window !== 'undefined' && window.innerWidth <= 786) {
                  setSidebarOpen(false)
                }
                navigate(ROUTES.landing)
              }}
              title="Home"
            >
              <span className="dash-nav-icon">
                <GlobeIcon size={14} />
              </span>
              {sidebarOpen ? <span className="dash-nav-label">Home</span> : null}
            </button>
          </nav>

          <SidebarFooter compact={!sidebarOpen} mode="dashboard" />
        </aside>

        {/* Parallel Right Column: Header + Main Content */}
        <div className="dash-workspace-column">
          <Header
            variant="dashboard"
            sidebarOpen={sidebarOpen}
            onToggleSidebar={handleToggleSidebar}
          />

          {/* Main Content Canvas */}
          <main className="dash-main">
          {/* Top Command Header */}
          <header className="dash-hero-bar">
            <div className="dash-hero-copy">
              <div className="dash-hero-eyebrow-row">
                <span className="dash-eyebrow">
                  {activeSection === 'overview' && 'Dashboard'}
                  {activeSection === 'sources' && 'Lumina Tabula · Open Research'}
                  {activeSection === 'members' && 'Lumina Tabula · Directory'}
                  {activeSection === 'stories' && 'Lumina Tabula · Editorial'}
                  {activeSection === 'lumina-members' && 'Lumina · Directory'}
                  {activeSection === 'lumina' && 'Lumina · Content & Releases'}
                  {activeSection === 'account' && 'Account & Security'}
                </span>
                {!isAdmin ? (
                  <span className="dash-status-pill">{planLabel}</span>
                ) : null}
              </div>
              <h1 className="dash-title">
                {activeSection === 'overview' &&
                  (user ? `Welcome back, ${displayName.split(' ')[0]}` : 'Your Workspace')}
                {activeSection === 'sources' && 'Research Sources & Open Data'}
                {activeSection === 'members' && 'Lumina Tabula Members'}
                {activeSection === 'stories' && 'Published Stories'}
                {activeSection === 'lumina-members' && 'Lumina Users & Subscriptions'}
                {activeSection === 'lumina' && 'Lumina Posts & Documentation'}
                {activeSection === 'account' && 'Profile, Preferences & Security'}
              </h1>
              <p className="dash-subtitle">
                {activeSection === 'overview' &&
                  (isAdmin
                    ? 'Monitor Lumina Tabula and Lumina Desktop users, active plans, and your local spreadsheets in one place.'
                    : 'Pick up where you left off and manage your workspace.')}
                {activeSection === 'sources' &&
                  'Discover free open scientific repositories like Kaggle and Hugging Face, or analyze benchmark workbooks directly in Tabula.'}
                {activeSection === 'members' &&
                  'Manage Lumina Tabula web accounts, subscriptions, trials, and token quotas independently from Lumina Desktop.'}
                {activeSection === 'stories' &&
                  'Review, edit, or unpublish stories shared from your workspace.'}
                {activeSection === 'lumina-members' &&
                  'Manage Lumina Desktop users, Polar.sh Pro subscriptions, device records, and token quotas.'}
                {activeSection === 'lumina' &&
                  'Create, update, publish, and manage Lumina release updates, guides, and documentation pages.'}
                {activeSection === 'account' &&
                  'Manage your profile details, theme, and account security.'}
              </p>
            </div>

            <div className="dash-hero-actions">
              {!isAdmin &&
              usage &&
              (usage.tier === 'free' || usage.trialExpired || quotaExhausted) ? (
                <button
                  type="button"
                  className="dash-btn dash-btn-secondary"
                  onClick={() =>
                    openPricingModal(
                      usage.trialExpired
                        ? 'trial-expired'
                        : quotaExhausted
                          ? 'quota-exceeded'
                          : 'upgrade',
                    )
                  }
                >
                  <ZapIcon size={13} />
                  <span>
                    {usage.trialExpired || quotaExhausted ? 'Upgrade Now' : 'Upgrade to Pro'}
                  </span>
                </button>
              ) : null}

              <button
                type="button"
                className="dash-btn dash-btn-primary"
                onClick={() => void handleOpenDataset()}
              >
                <span>Open Workspace</span>
                <ArrowRightIcon size={13} />
              </button>
            </div>
          </header>

          {!isSupabaseConfigured ? (
            <div className="dash-notice">
              <LockIcon size={14} />
              <span>
                No project is configured, so accounts and publishing are unavailable. The workspace
                still runs entirely on this device.
              </span>
            </div>
          ) : null}

          {!isAdmin && usage && (usage.trialExpired || quotaExhausted) ? (
            <div className="dash-banner-alert">
              <div className="dash-banner-alert-copy">
                <AlertIcon size={16} />
                <span>
                  {usage.trialExpired
                    ? 'Your 7-day free trial has ended. Upgrade to continue analyzing spreadsheets.'
                    : `You have used all ${formatCount(usage.monthlyLimit ?? 250000)} trial tokens. Upgrade to Pro to continue.`}
                </span>
              </div>
              <button
                type="button"
                className="dash-btn dash-btn-primary dash-btn-sm"
                onClick={() =>
                  openPricingModal(usage.trialExpired ? 'trial-expired' : 'quota-exceeded')
                }
              >
                Upgrade to Pro
              </button>
            </div>
          ) : null}

          {/* Dynamic Content Pane with Smooth View Transition */}
          <div key={activeSection} className="dash-section-pane">
            {/* SECTION: OVERVIEW */}
            {activeSection === 'overview' && (
            <>
              <section className="dash-metrics-strip" aria-label="Overview metrics">
                {isAdmin ? (
                  <>
                    <Metric
                      label="Lumina Tabula"
                      value={formatCount(overview.users)}
                      hint={`${formatCount(overview.subscribers)} paid · ${formatCount(overview.trialing)} trial`}
                      icon={<DatabaseIcon size={13} />}
                      tone="tabula"
                      onClick={() => handleSelectSection('members')}
                    />
                    <Metric
                      label="Lumina Users"
                      value={formatCount(luminaOverview.total)}
                      hint={`${formatCount(luminaOverview.active)} active Pro · ${formatCount(luminaOverview.pending)} pending`}
                      icon={<SparklesIcon size={13} />}
                      tone="lumina"
                      onClick={() => handleSelectSection('lumina-members')}
                    />
                    <Metric
                      label="Your Datasets"
                      value={formatCount(stats?.datasets ?? 0)}
                      hint={`${formatCount(stats?.rows ?? 0)} rows locally`}
                      icon={<SheetIcon size={13} />}
                      onClick={() => void handleOpenDataset()}
                    />
                    <Metric
                      label="Questions Asked"
                      value={formatCount(stats?.questions ?? 0)}
                      hint="Saved on this device"
                      icon={<ZapIcon size={13} />}
                      onClick={() => void handleOpenDataset()}
                    />
                  </>
                ) : (
                  <>
                    <Metric
                      label="Datasets"
                      value={formatCount(stats?.datasets ?? 0)}
                      hint={`${formatCount(stats?.rows ?? 0)} total rows`}
                      icon={<SheetIcon size={13} />}
                    />
                    <Metric
                      label="Questions Asked"
                      value={formatCount(stats?.questions ?? 0)}
                      hint="Saved on this device"
                      icon={<ZapIcon size={13} />}
                    />
                    <Metric
                      label="Usage"
                      value={
                        usage?.monthlyLimit !== null
                          ? `${usagePct}%`
                          : formatCount(usage?.usedTokens ?? 0)
                      }
                      hint={
                        usage?.monthlyLimit !== null
                          ? `${formatCount(usage?.remainingTokens ?? 0)} remaining`
                          : 'Unlimited monthly quota'
                      }
                      icon={<BarChartIcon size={13} />}
                    />
                    <Metric
                      label="Current Plan"
                      value={
                        usage?.trialExpired
                          ? 'Ended'
                          : !isPaidAccount && usage?.status === 'trialing' && usage?.tier === 'free'
                            ? `${usage.trialDaysRemaining ?? 0}d left`
                            : isPaidAccount
                              ? 'Premium'
                              : 'Free'
                      }
                      hint="100% private on-device"
                      icon={<GlobeIcon size={13} />}
                    />
                  </>
                )}
              </section>

              {isAdmin ? (
                <section className="dash-product-overview-grid" aria-label="Product breakdown">
                  <div className="dash-card dash-product-card is-tabula">
                    <div className="dash-product-card-head">
                      <div className="dash-product-card-title-wrap">
                        <span className="dash-product-dot is-tabula" aria-hidden="true" />
                        <div>
                          <h2 className="dash-card-title">Lumina Tabula</h2>
                          <p className="dash-card-desc">Web analytics workspace &amp; accounts</p>
                        </div>
                      </div>
                      <button
                        type="button"
                        className="dash-btn dash-btn-ghost dash-btn-sm"
                        onClick={() => handleSelectSection('members')}
                      >
                        <span>Members</span>
                        <ArrowRightIcon size={12} />
                      </button>
                    </div>
                    <div className="dash-product-kpis">
                      <div className="dash-product-kpi">
                        <span className="dash-product-kpi-label">Total</span>
                        <strong className="dash-product-kpi-val">{formatCount(overview.users)}</strong>
                      </div>
                      <div className="dash-product-kpi">
                        <span className="dash-product-kpi-label">Paid</span>
                        <strong className="dash-product-kpi-val is-good">
                          {formatCount(overview.subscribers)}
                        </strong>
                      </div>
                      <div className="dash-product-kpi">
                        <span className="dash-product-kpi-label">Trial</span>
                        <strong className="dash-product-kpi-val">{formatCount(overview.trialing)}</strong>
                      </div>
                      <div className="dash-product-kpi">
                        <span className="dash-product-kpi-label">Suspended</span>
                        <strong className="dash-product-kpi-val">
                          {formatCount(overview.suspended)}
                        </strong>
                      </div>
                    </div>
                  </div>

                  <div className="dash-card dash-product-card is-lumina">
                    <div className="dash-product-card-head">
                      <div className="dash-product-card-title-wrap">
                        <span className="dash-product-dot is-lumina" aria-hidden="true" />
                        <div>
                          <h2 className="dash-card-title">Lumina</h2>
                          <p className="dash-card-desc">Desktop devices &amp; Polar.sh subscriptions</p>
                        </div>
                      </div>
                      <button
                        type="button"
                        className="dash-btn dash-btn-ghost dash-btn-sm"
                        onClick={() => handleSelectSection('lumina-members')}
                      >
                        <span>Users</span>
                        <ArrowRightIcon size={12} />
                      </button>
                    </div>
                    <div className="dash-product-kpis">
                      <div className="dash-product-kpi">
                        <span className="dash-product-kpi-label">Total</span>
                        <strong className="dash-product-kpi-val">
                          {formatCount(luminaOverview.total)}
                        </strong>
                      </div>
                      <div className="dash-product-kpi">
                        <span className="dash-product-kpi-label">Active Pro</span>
                        <strong className="dash-product-kpi-val is-good">
                          {formatCount(luminaOverview.active)}
                        </strong>
                      </div>
                      <div className="dash-product-kpi">
                        <span className="dash-product-kpi-label">Pending</span>
                        <strong className="dash-product-kpi-val">
                          {formatCount(luminaOverview.pending)}
                        </strong>
                      </div>
                      <div className="dash-product-kpi">
                        <span className="dash-product-kpi-label">Revoked</span>
                        <strong className="dash-product-kpi-val">
                          {formatCount(luminaOverview.revoked + luminaOverview.expired)}
                        </strong>
                      </div>
                    </div>
                  </div>
                </section>
              ) : null}

              <div className="dash-studio-grid">
                <section className="dash-card dash-datasets-card">
                  <div className="dash-card-head">
                    <div>
                      <h2 className="dash-card-title">Your Datasets</h2>
                      <p className="dash-card-desc">
                        Spreadsheets stored privately in this browser — never uploaded to any server.
                      </p>
                    </div>
                    <span className="dash-count-pill">{stats?.datasets ?? 0}</span>
                  </div>

                  {(stats?.items.length ?? 0) > 0 ? (
                    <div className="dash-input-search-wrap">
                      <SearchIcon size={14} />
                      <input
                        type="text"
                        className="dash-input dash-input-search"
                        value={datasetQuery}
                        onChange={(e) => setDatasetQuery(e.target.value)}
                        placeholder="Filter your spreadsheets…"
                        aria-label="Filter your spreadsheets"
                      />
                      {datasetQuery ? (
                        <button
                          type="button"
                          className="dash-input-clear"
                          onClick={() => setDatasetQuery('')}
                          aria-label="Clear filter"
                        >
                          <CloseIcon size={13} />
                        </button>
                      ) : null}
                    </div>
                  ) : null}

                  {filteredDatasets.length > 0 ? (
                    <ul className="dash-dataset-list">
                      {filteredDatasets.map((item) => (
                        <li key={item.id} className="dash-dataset-row">
                          <div className="dash-dataset-icon">
                            <SheetIcon size={14} />
                          </div>
                          <div className="dash-dataset-info">
                            <span className="dash-dataset-name">{item.name}</span>
                            <span className="dash-dataset-meta">
                              {formatCount(item.rows)} rows · {formatCount(item.questions)} messages
                            </span>
                          </div>
                          <button
                            type="button"
                            className="dash-btn dash-btn-ghost dash-btn-sm"
                            onClick={() => void handleOpenDataset(item.id)}
                          >
                            <span>Open</span>
                            <ArrowRightIcon size={12} />
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : (stats?.items.length ?? 0) > 0 ? (
                    <div className="dash-empty-box">
                      <p>No spreadsheets match “{datasetQuery}”.</p>
                      <button
                        type="button"
                        className="dash-btn dash-btn-ghost dash-btn-sm"
                        onClick={() => setDatasetQuery('')}
                      >
                        Clear filter
                      </button>
                    </div>
                  ) : (
                    <div className="dash-empty-box">
                      <div className="dash-empty-icon">
                        <SheetIcon size={18} />
                      </div>
                      <h3>No spreadsheets loaded yet</h3>
                      <p>Drop an Excel or CSV file into the workspace to start asking questions.</p>
                      <button
                        type="button"
                        className="dash-btn dash-btn-primary dash-btn-sm"
                        onClick={() => void handleOpenDataset()}
                      >
                        <span>Open Workspace</span>
                        <ArrowRightIcon size={12} />
                      </button>
                    </div>
                  )}
                </section>

                <div className="dash-side-stack">
                  {/* Quick Shortcuts */}
                  <section className="dash-card">
                    <div className="dash-card-head">
                      <div>
                        <h2 className="dash-card-title">Quick Actions</h2>
                        <p className="dash-card-desc">Direct shortcuts to your work.</p>
                      </div>
                    </div>
                    <div className="dash-actions-stack">
                      <button
                        type="button"
                        className="dash-action-btn"
                        onClick={() => void handleOpenDataset()}
                      >
                        <div className="dash-action-icon">
                          <ZapIcon size={13} />
                        </div>
                        <div className="dash-action-body">
                          <span className="dash-action-title">Launch Workspace</span>
                          <span className="dash-action-text">Query your data privately</span>
                        </div>
                        <ArrowRightIcon size={13} />
                      </button>

                      <button
                        type="button"
                        className="dash-action-btn"
                        onClick={() => setSection('account')}
                      >
                        <div className="dash-action-icon">
                          <SettingsIcon size={13} />
                        </div>
                        <div className="dash-action-body">
                          <span className="dash-action-title">Account &amp; Security</span>
                          <span className="dash-action-text">Manage profile &amp; preferences</span>
                        </div>
                        <ArrowRightIcon size={13} />
                      </button>

                      <button
                        type="button"
                        className="dash-action-btn"
                        onClick={() => navigate(ROUTES.landing)}
                      >
                        <div className="dash-action-icon">
                          <GlobeIcon size={13} />
                        </div>
                        <div className="dash-action-body">
                          <span className="dash-action-title">Public Website</span>
                          <span className="dash-action-text">Explore features and stories</span>
                        </div>
                        <ArrowRightIcon size={13} />
                      </button>
                    </div>
                  </section>

                  {/* Privacy & Storage Guarantee */}
                  <section className="dash-card">
                    <div className="dash-card-head">
                      <div>
                        <h2 className="dash-card-title">Private Storage</h2>
                        <p className="dash-card-desc">Zero cloud retention guarantee.</p>
                      </div>
                    </div>
                    <ul className="dash-security-list" style={{ margin: 0, padding: 0, borderTop: 'none' }}>
                      <li>
                        <CheckIcon size={12} /> Stored 100% locally on your computer
                      </li>
                      <li>
                        <CheckIcon size={12} /> No spreadsheet data is uploaded to servers
                      </li>
                      <li>
                        <CheckIcon size={12} /> Queries executed safely in local sandbox
                      </li>
                    </ul>
                  </section>
                </div>
              </div>
            </>
          )}

          {/* SECTION: SOURCES */}
          {activeSection === 'sources' && (
            <ResearchSources onLoadDatasetFile={handleLoadSampleDataset} />
          )}

          {/* SECTION: TABULA MEMBERS (ADMIN ONLY) */}
          {activeSection === 'members' && isAdmin && (
            <div className="dash-admin-stack">
              <section className="dash-panel">
                <header className="dash-panel-head">
                  <div className="dash-panel-titles">
                    <h2 className="dash-section-title">Member Directory</h2>
                    <span className="dash-panel-note">
                      Lumina Tabula accounts, trials, and subscriptions.
                    </span>
                  </div>

                  <div className="dash-filter-pills" role="tablist" aria-label="Filter Tabula members">
                    {(
                      [
                        ['all', `All (${overview.users})`],
                        ['subscribers', `Paid (${overview.subscribers})`],
                        ['trialing', `Trial (${overview.trialing})`],
                        ['suspended', `Suspended (${overview.suspended})`],
                        ['admins', `Admins (${overview.admins})`],
                      ] as const
                    ).map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        role="tab"
                        aria-selected={memberFilter === key}
                        className={`dash-filter-pill ${memberFilter === key ? 'is-active' : ''}`}
                        onClick={() => setMemberFilter(key)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </header>

                {adminError ? (
                  <p className="publish-error" style={{ padding: '12px 18px' }}>
                    {adminError}
                    {schemaMissing
                      ? ' Apply features/migration/admin.sql (or tabula.sql) to your project to enable it.'
                      : ''}
                  </p>
                ) : null}

                <Members
                  members={filteredMembers}
                  emailGrants={emailGrants}
                  loading={membersLoading}
                  onRefresh={() => refreshAdminData(false)}
                />
              </section>

              {/* Secondary Admin Logs — Compact 2-Column Grid */}
              <div className="dash-admin-secondary-grid">
              {/* Admin Security Audit Log */}
              <section className="dash-panel">
                <header className="dash-panel-head">
                  <div className="dash-panel-titles">
                    <h2 className="dash-section-title">Security &amp; Plan Audit Log</h2>
                    <span className="dash-panel-note">
                      Immutable record of manual Pro grants, token overrides, suspensions, and deletions.
                    </span>
                  </div>
                  <span className="dash-count-pill">{auditLogs.length}</span>
                </header>

                {auditLogs.length === 0 ? (
                  <div className="dash-table-empty">No admin actions recorded yet.</div>
                ) : (
                  <ul className="dash-deletions-list">
                    {auditLogs.slice(0, 20).map((log) => (
                      <li key={log.id} className="dash-deletion-row">
                        <div className="dash-deletion-top">
                          <div className="dash-deletion-user">
                            <strong>{log.action.replace(/_/g, ' ')}</strong>
                            <span>
                              {log.target_email || log.target_user_id || 'Unknown target'} · by{' '}
                              {log.admin_email || 'admin'}
                            </span>
                          </div>
                          <div className="dash-deletion-meta">
                            {log.details?.tier ? (
                              <span className={`dash-plan is-${String(log.details.tier)}`}>
                                {String(log.details.tier)}
                              </span>
                            ) : null}
                            <span className="dash-deletion-date">
                              {new Date(log.created_at).toLocaleString(undefined, {
                                month: 'short',
                                day: 'numeric',
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </span>
                          </div>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              {/* Deleted Accounts & Optional Exit Feedback */}
              <section className="dash-panel">
                <header className="dash-panel-head">
                  <div className="dash-panel-titles">
                    <h2 className="dash-section-title">Deleted Accounts &amp; Feedback</h2>
                    <span className="dash-panel-note">
                      Users who deleted their account and any optional feedback they left.
                    </span>
                  </div>
                  <span className="dash-count-pill">{deletedAccounts.length}</span>
                </header>

                {deletedAccounts.length === 0 ? (
                  <div className="dash-table-empty">No deleted accounts recorded yet.</div>
                ) : (
                  <ul className="dash-deletions-list">
                    {deletedAccounts.map((entry) => (
                      <li key={entry.id} className="dash-deletion-row">
                        <div className="dash-deletion-top">
                          <div className="dash-deletion-user">
                            <strong>{entry.display_name || entry.email || 'Former user'}</strong>
                            {entry.email ? <span>{entry.email}</span> : null}
                          </div>
                          <div className="dash-deletion-meta">
                            {entry.reason ? (
                              <span className="dash-deletion-reason">{entry.reason}</span>
                            ) : null}
                            <span className="dash-deletion-date">
                              {new Date(entry.deleted_at).toLocaleDateString(undefined, {
                                month: 'short',
                                day: 'numeric',
                                year: 'numeric',
                              })}
                            </span>
                          </div>
                        </div>
                        {entry.note ? <p className="dash-deletion-note">“{entry.note}”</p> : null}
                      </li>
                    ))}
                  </ul>
                )}
              </section>
              </div>
            </div>
          )}

          {/* SECTION: LUMINA USERS (ADMIN ONLY) */}
          {activeSection === 'lumina-members' && isAdmin && (
            <div className="dash-admin-stack">
              <section className="dash-panel">
                <header className="dash-panel-head">
                  <div className="dash-panel-titles">
                    <h2 className="dash-section-title">Lumina Users</h2>
                    <span className="dash-panel-note">
                      Desktop devices &amp; Polar.sh Pro subscriptions.
                    </span>
                  </div>

                  <div className="dash-filter-pills" role="tablist" aria-label="Filter Lumina users">
                    {(
                      [
                        ['all', `All (${luminaOverview.total})`],
                        ['active', `Active Pro (${luminaOverview.active})`],
                        ['pending', `Pending (${luminaOverview.pending})`],
                        ['revoked', `Revoked (${luminaOverview.revoked})`],
                        ['expired', `Expired (${luminaOverview.expired})`],
                      ] as const
                    ).map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        role="tab"
                        aria-selected={luminaFilter === key}
                        className={`dash-filter-pill ${luminaFilter === key ? 'is-active' : ''}`}
                        onClick={() => setLuminaFilter(key)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </header>

                {luminaError ? (
                  <p className="publish-error" style={{ padding: '12px 18px' }}>
                    {luminaError}
                  </p>
                ) : null}

                <LuminaMembers
                  users={filteredLuminaUsers}
                  extraSuggestions={members
                    .filter((m) => Boolean(m.email))
                    .map((m) => ({ email: m.email ?? '', label: m.display_name }))}
                  loading={membersLoading}
                  onRefresh={() => refreshAdminData(false)}
                />
              </section>
            </div>
          )}

          {/* SECTION: PUBLISHED STORIES (ADMIN ONLY) */}
          {activeSection === 'stories' && isAdmin && <Insights />}

          {/* SECTION: LUMINA SUB-PROJECT (ADMIN ONLY) */}
          {activeSection === 'lumina' && isAdmin && <LuminaManager />}

          {/* SECTION: ACCOUNT & SECURITY */}
          {activeSection === 'account' && (
            <div className="dash-account-grid">
              <section className="dash-card">
                <div className="dash-profile-header">
                  {avatarUrl ? (
                    <img className="dash-avatar-lg" src={avatarUrl} alt="" />
                  ) : (
                    <span className="dash-avatar-lg is-fallback" aria-hidden="true">
                      {initial}
                    </span>
                  )}
                  <div className="dash-profile-meta">
                    <h2 className="dash-card-title">{displayName}</h2>
                    {email ? <p className="dash-profile-email">{email}</p> : null}
                  </div>
                </div>

                <form className="dash-form" onSubmit={(e) => void handleSaveName(e)}>
                  <label className="dash-field">
                    <span className="dash-label">Display Name</span>
                    <div className="dash-input-row">
                      <input
                        type="text"
                        className="dash-input"
                        value={nameInput}
                        onChange={(e) => setNameInput(e.target.value)}
                        placeholder="Your name"
                        maxLength={80}
                        disabled={!isSupabaseConfigured || nameSaving}
                      />
                      <button
                        type="submit"
                        className="dash-btn dash-btn-primary dash-btn-input"
                        disabled={
                          !isSupabaseConfigured ||
                          nameSaving ||
                          nameInput.trim().length === 0 ||
                          nameInput.trim() === displayName.trim()
                        }
                      >
                        {nameSaving ? 'Saving…' : nameSaved ? 'Saved' : 'Save'}
                      </button>
                    </div>
                  </label>

                  {nameSaved ? (
                    <p className="dash-field-feedback is-success">
                      <CheckIcon size={13} /> Display name updated.
                    </p>
                  ) : null}
                  {nameError ? <p className="dash-field-feedback is-error">{nameError}</p> : null}
                </form>

                <div className="dash-divider" />

                <form className="dash-form" onSubmit={(e) => void handleChangePassword(e)}>
                  <label className="dash-field">
                    <span className="dash-label">Change Password</span>
                    <input
                      type="password"
                      className="dash-input"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="New password (min. 8 characters)"
                      autoComplete="new-password"
                      disabled={!isSupabaseConfigured || passwordSaving}
                    />
                  </label>
                  <div className="dash-input-row" style={{ marginTop: 8 }}>
                    <input
                      type="password"
                      className="dash-input"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Confirm new password"
                      autoComplete="new-password"
                      disabled={!isSupabaseConfigured || passwordSaving}
                    />
                    <button
                      type="submit"
                      className="dash-btn dash-btn-primary dash-btn-input"
                      disabled={
                        !isSupabaseConfigured ||
                        passwordSaving ||
                        newPassword.length < 8 ||
                        confirmPassword.length === 0
                      }
                    >
                      {passwordSaving ? 'Updating…' : passwordSaved ? 'Updated' : 'Update'}
                    </button>
                  </div>
                  {passwordSaved ? (
                    <p className="dash-field-feedback is-success">
                      <CheckIcon size={13} /> Password updated successfully.
                    </p>
                  ) : null}
                  {passwordError ? (
                    <p className="dash-field-feedback is-error">{passwordError}</p>
                  ) : null}
                </form>

                <div className="dash-divider" />

                <div className="dash-pref-row">
                  <div>
                    <span className="dash-label">Appearance</span>
                    <p className="dash-pref-hint">Choose your preferred workspace theme.</p>
                  </div>
                  <div className="dash-segmented" role="group" aria-label="Theme preference">
                    <button
                      type="button"
                      className={`dash-seg-btn ${theme === 'light' ? 'is-active' : ''}`}
                      onClick={() => applyTheme('light')}
                    >
                      <SunIcon size={13} />
                      <span>Light</span>
                    </button>
                    <button
                      type="button"
                      className={`dash-seg-btn ${theme === 'dark' ? 'is-active' : ''}`}
                      onClick={() => applyTheme('dark')}
                    >
                      <MoonIcon size={13} />
                      <span>Dark</span>
                    </button>
                  </div>
                </div>

                {!isAdmin && usage && usage.monthlyLimit !== null ? (
                  <>
                    <div className="dash-divider" />
                    <div className="dash-quota-block">
                      <div className="dash-quota-top">
                        <span className="dash-label">Plan Usage</span>
                        <span className="dash-quota-nums">
                          {formatCount(usage.usedTokens)} / {formatCount(usage.monthlyLimit)}
                        </span>
                      </div>
                      <div className="dash-quota-track">
                        <div
                          className={`dash-quota-fill ${usagePct >= 90 ? 'is-danger' : ''}`}
                          style={{ width: `${usagePct}%` }}
                        />
                      </div>
                    </div>
                  </>
                ) : null}
              </section>

              {/* Security & Deletion Card */}
              <div className="dash-side-stack">
                {isAdmin ? (
                  <section className="dash-card dash-security-card">
                    <div className="dash-security-badge">
                      <ShieldCheckIcon size={15} />
                      <span>Administrator Protection Active</span>
                    </div>
                    <h2 className="dash-card-title">Protected Admin Account</h2>
                    <p className="dash-card-desc">
                      For security, administrator accounts cannot be self-deleted or self-demoted
                      from the dashboard. Role changes and account removal are enforced strictly at
                      the database level in Supabase.
                    </p>
                    <ul className="dash-security-list">
                      <li>
                        <CheckIcon size={13} /> Self-deletion blocked in UI &amp; database
                      </li>
                      <li>
                        <CheckIcon size={13} /> Self-demotion blocked by database trigger
                      </li>
                      <li>
                        <CheckIcon size={13} /> Sensitive profile columns locked from tampering
                      </li>
                    </ul>
                  </section>
                ) : user && isSupabaseConfigured ? (
                  <section className="dash-card dash-danger-card">
                    <div className="dash-danger-head">
                      <h2 className="dash-card-title dash-danger-title">Delete Account</h2>
                      <p className="dash-card-desc">
                        Permanently remove your account, profile, and local data. This cannot be
                        undone.
                      </p>
                    </div>

                    {!confirmDeleteOpen ? (
                      <button
                        type="button"
                        className="dash-btn dash-btn-danger-outline"
                        onClick={() => {
                          setDeleteError(null)
                          setConfirmDeleteOpen(true)
                        }}
                      >
                        <TrashIcon size={14} />
                        <span>Delete my account</span>
                      </button>
                    ) : (
                      <div
                        className="dash-confirm-box"
                        role="alertdialog"
                        aria-label="Confirm account deletion"
                      >
                        <p className="dash-confirm-text">
                          <ShieldCheckIcon size={14} />
                          <span>
                            Confirm permanent deletion of <strong>{email ?? displayName}</strong>?
                          </span>
                        </p>

                        <div className="dash-exit-feedback">
                          <span className="dash-exit-label">
                            Quick feedback? <em>(optional)</em>
                          </span>
                          <div className="dash-exit-chips">
                            {EXIT_REASONS.map((reason) => (
                              <button
                                key={reason}
                                type="button"
                                className={`dash-exit-chip ${deleteReason === reason ? 'is-active' : ''}`}
                                onClick={() =>
                                  setDeleteReason((prev) => (prev === reason ? '' : reason))
                                }
                              >
                                {reason}
                              </button>
                            ))}
                          </div>
                          <input
                            type="text"
                            className="dash-input dash-exit-input"
                            value={deleteNote}
                            onChange={(e) => setDeleteNote(e.target.value)}
                            placeholder="Anything we could improve? (optional)"
                            maxLength={500}
                            disabled={deletingAccount}
                          />
                        </div>

                        {deleteError ? (
                          <p className="dash-field-feedback is-error">{deleteError}</p>
                        ) : null}
                        <div className="dash-confirm-actions">
                          <button
                            type="button"
                            className="dash-btn dash-btn-danger"
                            disabled={deletingAccount}
                            onClick={() => void handleDeleteAccount()}
                          >
                            <TrashIcon size={14} />
                            <span>{deletingAccount ? 'Deleting…' : 'Confirm & Delete'}</span>
                          </button>
                          <button
                            type="button"
                            className="dash-btn dash-btn-ghost"
                            disabled={deletingAccount}
                            onClick={() => {
                              setConfirmDeleteOpen(false)
                              setDeleteError(null)
                            }}
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    )}
                  </section>
                ) : null}
              </div>
            </div>
          )}
          </div>
        </main>
        </div>
      </div>
    </div>
  )
}
