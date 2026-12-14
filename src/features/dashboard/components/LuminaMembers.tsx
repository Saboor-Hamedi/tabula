import { type FormEvent, useDeferredValue, useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { formatCount } from '../../../core/utils/format'
import {
  AlertIcon,
  CheckIcon,
  CloseIcon,
  LockIcon,
  SearchIcon,
  SettingsIcon,
  TrashIcon,
  ZapIcon,
} from '../../common/Icons'
import { Pagination } from '../../common/Pagination'
import { useIsAdmin } from '../../auth/useProfile'
import {
  manageLuminaDevice,
  type LuminaDeviceAdminAction,
  type LuminaUser,
} from '../api'
import { DashEmailCombobox, DashSelect } from './DashSelect'

export interface LuminaMembersProps {
  users: LuminaUser[]
  /** Optional extra email suggestions (e.g. Tabula member emails) for the Grant Pro combobox */
  extraSuggestions?: { email: string; label?: string | null }[]
  loading?: boolean
  onRefresh?: () => Promise<void> | void
}

function formatDate(value: string | null): string {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  })
}

function relativeTime(value: string | null): string {
  if (!value) return 'never'
  const time = new Date(value).getTime()
  if (Number.isNaN(time)) return 'never'
  const diff = Date.now() - time
  const minute = 60_000
  const hour = 60 * minute
  const day = 24 * hour
  if (diff < minute) return 'just now'
  if (diff < hour) return `${Math.floor(diff / minute)}m ago`
  if (diff < day) return `${Math.floor(diff / hour)}h ago`
  if (diff < 30 * day) return `${Math.floor(diff / day)}d ago`
  return formatDate(value)
}

function daysRemainingLabel(endIso: string | null): { text: string; expired: boolean } | null {
  if (!endIso) return null
  const ms = Date.parse(endIso) - Date.now()
  if (Number.isNaN(ms)) return null
  if (ms <= 0) return { text: 'Expired', expired: true }
  const days = Math.ceil(ms / 86_400_000)
  return { text: `${days}d left`, expired: false }
}

const PLAN_LABEL: Record<string, string> = {
  free: 'Free',
  pro: 'Pro',
  enterprise: 'Enterprise',
}

const STATUS_LABEL: Record<string, string> = {
  active: 'Active',
  trialing: 'Trialing',
  pending: 'Pending',
  past_due: 'Past due',
  canceled: 'Canceled',
  revoked: 'Revoked',
  unpaid: 'Unpaid',
  expired: 'Expired',
}

const PLAN_TIER_OPTIONS = [
  { value: 'pro' as const, label: 'Lumina Pro (5M tokens)' },
  { value: 'enterprise' as const, label: 'Lumina Enterprise (25M tokens)' },
]

const DURATION_OPTIONS = [
  { days: 30, label: '1 Month (30 days)' },
  { days: 7, label: '7 Days' },
  { days: 60, label: '2 Months (60 days)' },
  { days: 90, label: '3 Months (90 days)' },
  { days: 180, label: '6 Months (180 days)' },
  { days: 365, label: '1 Year (365 days)' },
] as const

const TOKEN_PRESETS = [
  { label: '0', value: 0 },
  { label: '20K (Free)', value: 20_000 },
  { label: '1M', value: 1_000_000 },
  { label: '5M (Pro)', value: 5_000_000 },
  { label: '25M (Enterprise)', value: 25_000_000 },
] as const

export function LuminaMembers({
  users,
  extraSuggestions = [],
  loading = false,
  onRefresh,
}: LuminaMembersProps) {
  const isAdmin = useIsAdmin()
  const [query, setQuery] = useState('')
  const deferredQuery = useDeferredValue(query)
  const [sortBy, setSortBy] = useState<'name' | 'plan' | 'tokens' | 'period' | 'seen'>('seen')
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(10)

  const toggleSort = (col: 'name' | 'plan' | 'tokens' | 'period' | 'seen') => {
    if (sortBy === col) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'))
    } else {
      setSortBy(col)
      setSortDir(col === 'name' ? 'asc' : 'desc')
    }
  }

  // Grant Lumina Pro by Email form state (collapsed by default to keep table clean)
  const [grantOpen, setGrantOpen] = useState(false)
  const [grantEmail, setGrantEmail] = useState('')
  const [grantTier, setGrantTier] = useState<'pro' | 'enterprise'>('pro')
  const [grantDays, setGrantDays] = useState<number>(30)
  const [grantTokens, setGrantTokens] = useState<number>(5_000_000)
  const [grantNote, setGrantNote] = useState('')
  const [grantSubmitting, setGrantSubmitting] = useState(false)
  const [grantFeedback, setGrantFeedback] = useState<{
    type: 'success' | 'error'
    text: string
  } | null>(null)

  // Row quick actions state
  const [busyUserId, setBusyUserId] = useState<string | null>(null)
  const [actionBanner, setActionBanner] = useState<{
    type: 'success' | 'error'
    text: string
  } | null>(null)

  // Manage Lumina User Modal state
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null)
  const selectedUser = useMemo(
    () => users.find((u) => u.id === selectedUserId) ?? null,
    [users, selectedUserId],
  )
  const [customTokensInput, setCustomTokensInput] = useState<string>('5000000')
  const [customDaysInput, setCustomDaysInput] = useState<number>(30)
  const [reasonInput, setReasonInput] = useState<string>('')
  const [confirmRemoveDevice, setConfirmRemoveDevice] = useState(false)
  const [modalBusy, setModalBusy] = useState(false)
  const [modalFeedback, setModalFeedback] = useState<{
    type: 'success' | 'error'
    text: string
  } | null>(null)

  useEffect(() => {
    if (selectedUser) {
      setCustomTokensInput(String(selectedUser.tokens_remaining ?? 5_000_000))
      setReasonInput('')
      setConfirmRemoveDevice(false)
      setModalFeedback(null)
    }
  }, [selectedUser])

  useEffect(() => {
    if (!selectedUser) return
    const prevBodyOverflow = document.body.style.overflow
    const prevHtmlOverflow = document.documentElement.style.overflow
    document.body.style.overflow = 'hidden'
    document.documentElement.style.overflow = 'hidden'

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !modalBusy) {
        if (document.querySelector('.dash-select-menu')) return
        event.preventDefault()
        event.stopPropagation()
        setSelectedUserId(null)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      document.body.style.overflow = prevBodyOverflow
      document.documentElement.style.overflow = prevHtmlOverflow
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [selectedUser, modalBusy])

  const emailSuggestions = useMemo(() => {
    const byEmail = new Map<string, { email: string; label?: string | null; product?: 'lumina' | 'tabula' | 'both' }>()
    for (const u of users) {
      if (u.email) {
        byEmail.set(u.email.toLowerCase(), {
          email: u.email,
          label: u.display_name,
          product: u.has_tabula ? 'both' : 'lumina',
        })
      }
    }
    for (const s of extraSuggestions) {
      const clean = s.email.trim().toLowerCase()
      if (clean && !byEmail.has(clean)) {
        byEmail.set(clean, {
          email: clean,
          label: s.label,
          product: 'tabula',
        })
      }
    }
    return Array.from(byEmail.values())
  }, [users, extraSuggestions])

  const filtered = useMemo(() => {
    const term = deferredQuery.trim().toLowerCase()
    const list = !term
      ? users
      : users.filter((u) =>
          [u.email, u.display_name, u.tier, u.status, u.device_id, ...u.device_ids]
            .filter(Boolean)
            .some((field) => String(field).toLowerCase().includes(term)),
        )

    const dir = sortDir === 'asc' ? 1 : -1
    const tierRank: Record<string, number> = { free: 0, pro: 1, enterprise: 2 }

    return [...list].sort((a, b) => {
      if (sortBy === 'name') {
        const an = (a.display_name || a.email || a.device_id).toLowerCase()
        const bn = (b.display_name || b.email || b.device_id).toLowerCase()
        return an.localeCompare(bn) * dir
      }
      if (sortBy === 'plan') {
        const ar = tierRank[a.tier] ?? 0
        const br = tierRank[b.tier] ?? 0
        return (ar - br) * dir
      }
      if (sortBy === 'tokens') {
        return (a.tokens_remaining - b.tokens_remaining) * dir
      }
      if (sortBy === 'period') {
        const ap = a.current_period_end ? Date.parse(a.current_period_end) : 0
        const bp = b.current_period_end ? Date.parse(b.current_period_end) : 0
        return (ap - bp) * dir
      }
      const as = a.last_seen_at ? Date.parse(a.last_seen_at) : a.created_at ? Date.parse(a.created_at) : 0
      const bs = b.last_seen_at ? Date.parse(b.last_seen_at) : b.created_at ? Date.parse(b.created_at) : 0
      return (as - bs) * dir
    })
  }, [users, deferredQuery, sortBy, sortDir])

  useEffect(() => {
    setPage(1)
  }, [deferredQuery, pageSize])

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize))
  const safePage = Math.min(page, totalPages)
  const pagedUsers = useMemo(() => {
    const start = (safePage - 1) * pageSize
    return filtered.slice(start, start + pageSize)
  }, [filtered, safePage, pageSize])

  if (!isAdmin) return null

  const handleTierChange = (nextTier: 'pro' | 'enterprise') => {
    setGrantTier(nextTier)
    setGrantTokens(nextTier === 'enterprise' ? 25_000_000 : 5_000_000)
  }

  const handleGrantByEmail = async (event: FormEvent) => {
    event.preventDefault()
    const clean = grantEmail.trim().toLowerCase()
    if (!clean) return
    setGrantSubmitting(true)
    setGrantFeedback(null)

    try {
      await manageLuminaDevice({
        email: clean,
        action: 'promote_pro',
        tier: grantTier,
        days: grantDays,
        tokens: grantTokens,
        reason: grantNote.trim() || 'Manual Lumina Desktop Pro grant',
      })
      setGrantFeedback({
        type: 'success',
        text: `Activated Lumina ${grantTier.toUpperCase()} for ${clean} (${grantDays} days · ${formatCount(grantTokens)} tokens).`,
      })
      setGrantEmail('')
      setGrantNote('')
      await onRefresh?.()
    } catch (err) {
      setGrantFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Could not activate Lumina Pro.',
      })
    } finally {
      setGrantSubmitting(false)
    }
  }

  const handleQuickMakePro = async (user: LuminaUser) => {
    setBusyUserId(user.id)
    setActionBanner(null)
    try {
      await manageLuminaDevice({
        email: user.email,
        deviceId: user.device_id,
        action: 'promote_pro',
        tier: 'pro',
        days: 30,
        tokens: 5_000_000,
      })
      setActionBanner({
        type: 'success',
        text: `Activated Lumina Pro for ${user.display_name || user.email || user.device_id} (30 days · 5,000,000 tokens).`,
      })
      await onRefresh?.()
    } catch (err) {
      setActionBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Could not activate Lumina Pro.',
      })
    } finally {
      setBusyUserId(null)
    }
  }

  const handleQuickRevoke = async (user: LuminaUser) => {
    setBusyUserId(user.id)
    setActionBanner(null)
    try {
      await manageLuminaDevice({
        email: user.email,
        deviceId: user.device_id,
        action: 'revoke_lumina',
        reason: 'Revoked by administrator',
      })
      setActionBanner({
        type: 'success',
        text: `Revoked Lumina Pro access (Polar + Supabase) for ${user.display_name || user.email || user.device_id}.`,
      })
      await onRefresh?.()
    } catch (err) {
      setActionBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Could not revoke Lumina access.',
      })
    } finally {
      setBusyUserId(null)
    }
  }

  const handleModalAction = async (
    action: LuminaDeviceAdminAction,
    options?: {
      tier?: 'free' | 'pro' | 'enterprise'
      days?: number
      tokens?: number
      reason?: string
      successMessage?: string
      closeAfter?: boolean
    },
  ) => {
    if (!selectedUser) return
    setModalBusy(true)
    setModalFeedback(null)
    try {
      await manageLuminaDevice({
        email: selectedUser.email,
        deviceId: selectedUser.device_id,
        action,
        tier: options?.tier ?? (action === 'grant_enterprise_month' ? 'enterprise' : 'pro'),
        days: options?.days ?? customDaysInput,
        tokens: options?.tokens,
        reason: options?.reason,
      })
      await onRefresh?.()
      if (options?.closeAfter) {
        setSelectedUserId(null)
        setActionBanner({
          type: 'success',
          text: options.successMessage ?? 'Lumina user updated.',
        })
      } else {
        setModalFeedback({
          type: 'success',
          text: options?.successMessage ?? 'Lumina changes saved immediately.',
        })
      }
    } catch (err) {
      setModalFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Could not update Lumina user.',
      })
    } finally {
      setModalBusy(false)
    }
  }

  return (
    <div className="dash-members-section">
      {/* 1. Compact Toolbar with Search + Collapsible Grant Pro Trigger */}
      <div className="dash-table-tools">
        <div className="dash-table-search">
          <SearchIcon size={13} />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search Lumina users by email, device, or plan…"
            aria-label="Filter Lumina users"
          />
        </div>
        <div className="dash-table-filters">
          <span className="dash-table-count">
            {formatCount(filtered.length)} of {formatCount(users.length)}
          </span>
          <button
            type="button"
            className={`dash-btn dash-btn-sm ${grantOpen ? 'dash-btn-secondary' : 'dash-btn-primary'}`}
            onClick={() => setGrantOpen((prev) => !prev)}
          >
            {grantOpen ? <CloseIcon size={12} /> : <ZapIcon size={12} />}
            <span>{grantOpen ? 'Close' : 'Grant Pro'}</span>
          </button>
        </div>
      </div>

      {/* Collapsible Grant Lumina Pro Drawer */}
      {grantOpen ? (
        <div className="dash-grant-bar">
          <form className="dash-grant-form" onSubmit={(e) => void handleGrantByEmail(e)}>
            <div className="dash-grant-grid">
              <div className="dash-grant-field is-email">
                <span className="dash-grant-label">User Email</span>
                <DashEmailCombobox
                  value={grantEmail}
                  onChange={setGrantEmail}
                  suggestions={emailSuggestions}
                  placeholder="user@company.com"
                  required
                  disabled={grantSubmitting}
                  ariaLabel="Lumina user email"
                />
              </div>

              <div className="dash-grant-field">
                <span className="dash-grant-label">Plan Tier</span>
                <DashSelect
                  value={grantTier}
                  options={PLAN_TIER_OPTIONS}
                  onChange={(val) => handleTierChange(val)}
                  disabled={grantSubmitting}
                  ariaLabel="Lumina plan tier"
                />
              </div>

              <div className="dash-grant-field">
                <span className="dash-grant-label">Duration</span>
                <DashSelect
                  value={grantDays}
                  options={DURATION_OPTIONS.map((opt) => ({
                    value: opt.days,
                    label: opt.label,
                  }))}
                  onChange={(val) => setGrantDays(val)}
                  disabled={grantSubmitting}
                  ariaLabel="Lumina duration"
                />
              </div>

              <label className="dash-grant-field">
                <span className="dash-grant-label">Tokens</span>
                <input
                  type="number"
                  min={0}
                  max={100000000}
                  step={50000}
                  className="dash-input"
                  value={grantTokens}
                  onChange={(e) => setGrantTokens(Math.max(0, Number(e.target.value) || 0))}
                  disabled={grantSubmitting}
                />
              </label>

              <label className="dash-grant-field is-note">
                <span className="dash-grant-label">Note</span>
                <input
                  type="text"
                  className="dash-input"
                  placeholder="Optional note…"
                  maxLength={140}
                  value={grantNote}
                  onChange={(e) => setGrantNote(e.target.value)}
                  disabled={grantSubmitting}
                />
              </label>

              <div className="dash-grant-submit">
                <button
                  type="submit"
                  className="dash-btn dash-btn-primary"
                  disabled={grantSubmitting || grantEmail.trim().length === 0}
                >
                  <ZapIcon size={13} />
                  <span>{grantSubmitting ? 'Activating…' : `Grant ${grantDays}d Pro`}</span>
                </button>
              </div>
            </div>

            {grantFeedback ? (
              <p
                className={`dash-field-feedback ${
                  grantFeedback.type === 'success' ? 'is-success' : 'is-error'
                }`}
              >
                {grantFeedback.type === 'success' ? (
                  <CheckIcon size={13} />
                ) : (
                  <AlertIcon size={13} />
                )}
                <span>{grantFeedback.text}</span>
              </p>
            ) : null}
          </form>
        </div>
      ) : null}

      {actionBanner ? (
        <div
          className={`dash-inline-alert ${
            actionBanner.type === 'success' ? 'is-success' : 'is-error'
          }`}
        >
          <span>{actionBanner.text}</span>
          <button
            type="button"
            className="dash-inline-alert-close"
            onClick={() => setActionBanner(null)}
            aria-label="Dismiss message"
          >
            <CloseIcon size={13} />
          </button>
        </div>
      ) : null}

      <div className="dash-table-wrap">
        <table className="dash-table is-fixed">
          <colgroup>
            <col style={{ width: '32%' }} />
            <col style={{ width: '16%' }} />
            <col style={{ width: '12%' }} />
            <col style={{ width: '16%' }} />
            <col style={{ width: '10%' }} />
            <col style={{ width: '14%' }} />
          </colgroup>
          <thead>
            <tr>
              <th scope="col">
                <button
                  type="button"
                  className={`dash-sort-btn${sortBy === 'name' ? ' is-active' : ''}`}
                  onClick={() => toggleSort('name')}
                >
                  <span>User</span>
                  <span className="dash-sort-arrow" aria-hidden="true">
                    {sortBy === 'name' ? (sortDir === 'asc' ? '↑' : '↓') : '↕'}
                  </span>
                </button>
              </th>
              <th scope="col">
                <button
                  type="button"
                  className={`dash-sort-btn${sortBy === 'plan' ? ' is-active' : ''}`}
                  onClick={() => toggleSort('plan')}
                >
                  <span>Plan</span>
                  <span className="dash-sort-arrow" aria-hidden="true">
                    {sortBy === 'plan' ? (sortDir === 'asc' ? '↑' : '↓') : '↕'}
                  </span>
                </button>
              </th>
              <th scope="col">
                <button
                  type="button"
                  className={`dash-sort-btn${sortBy === 'tokens' ? ' is-active' : ''}`}
                  onClick={() => toggleSort('tokens')}
                >
                  <span>Tokens</span>
                  <span className="dash-sort-arrow" aria-hidden="true">
                    {sortBy === 'tokens' ? (sortDir === 'asc' ? '↑' : '↓') : '↕'}
                  </span>
                </button>
              </th>
              <th scope="col">
                <button
                  type="button"
                  className={`dash-sort-btn${sortBy === 'period' ? ' is-active' : ''}`}
                  onClick={() => toggleSort('period')}
                >
                  <span>Period</span>
                  <span className="dash-sort-arrow" aria-hidden="true">
                    {sortBy === 'period' ? (sortDir === 'asc' ? '↑' : '↓') : '↕'}
                  </span>
                </button>
              </th>
              <th scope="col">
                <button
                  type="button"
                  className={`dash-sort-btn${sortBy === 'seen' ? ' is-active' : ''}`}
                  onClick={() => toggleSort('seen')}
                >
                  <span>Last Seen</span>
                  <span className="dash-sort-arrow" aria-hidden="true">
                    {sortBy === 'seen' ? (sortDir === 'asc' ? '↑' : '↓') : '↕'}
                  </span>
                </button>
              </th>
              <th scope="col" style={{ textAlign: 'right' }}>
                Actions
              </th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={6} className="dash-table-empty-cell">
                  Loading Lumina users…
                </td>
              </tr>
            ) : pagedUsers.length === 0 ? (
              <tr>
                <td colSpan={6} className="dash-table-empty-cell">
                  {query.trim()
                    ? `No Lumina users match “${query.trim()}”.`
                    : 'No Lumina users in this view.'}
                </td>
              </tr>
            ) : (
              pagedUsers.map((user) => {
                const plan = PLAN_LABEL[user.tier] ?? user.tier ?? 'Free'
                const win = daysRemainingLabel(user.current_period_end)
                const effectiveStatusKey =
                  user.status === 'active' && win?.expired ? 'expired' : user.status
                const statusLabel =
                  STATUS_LABEL[effectiveStatusKey] ?? user.status ?? null
                const isProActive =
                  user.status === 'active' &&
                  (user.tier === 'pro' || user.tier === 'enterprise') &&
                  !win?.expired

                return (
                  <tr key={user.id}>
                    <td className="dash-cell-member">
                      {user.avatar_url ? (
                        <img className="dash-cell-avatar" src={user.avatar_url} alt="" />
                      ) : (
                        <span className="dash-cell-avatar is-fallback" aria-hidden>
                          {(user.display_name ?? user.email ?? 'L')
                            .charAt(0)
                            .toUpperCase()}
                        </span>
                      )}
                      <span className="dash-cell-member-text">
                        <span className="dash-cell-name-row">
                          <span className="dash-cell-name">
                            {user.display_name ?? user.email?.split('@')[0] ?? 'Lumina User'}
                          </span>
                          {user.device_count > 1 ? (
                            <span
                              className="dash-device-inline"
                              title={user.device_ids.join(', ')}
                            >
                              {user.device_count} devices
                            </span>
                          ) : null}
                        </span>
                        <span className="dash-cell-email">
                          {user.email ?? `Device ${user.device_id.slice(0, 14)}…`}
                        </span>
                      </span>
                    </td>
                    <td>
                      <div className="dash-plan-stack">
                        <span className={`dash-plan is-${user.tier}`}>{plan}</span>
                        {statusLabel ? (
                          <span className={`dash-status-inline is-${effectiveStatusKey}`}>
                            {statusLabel}
                          </span>
                        ) : null}
                      </div>
                    </td>
                    <td className="dash-cell-date">
                      <span className="dash-tokens-count">
                        {formatCount(user.tokens_remaining)}
                      </span>
                    </td>
                    <td className="dash-cell-date">
                      <div className="dash-period-cell">
                        <span>{formatDate(user.current_period_end)}</span>
                        {win ? (
                          <span
                            className={`dash-days-pill ${
                              win.expired ? 'is-expired' : 'is-active'
                            }`}
                          >
                            {win.text}
                          </span>
                        ) : null}
                      </div>
                    </td>
                    <td className="dash-cell-date" title={formatDate(user.last_seen_at)}>
                      {relativeTime(user.last_seen_at)}
                    </td>
                    <td className="dash-cell-actions">
                      <div className="dash-row-actions">
                        {!isProActive ? (
                          <button
                            type="button"
                            className="dash-row-btn is-pro-grant"
                            disabled={busyUserId === user.id}
                            onClick={() => void handleQuickMakePro(user)}
                            title="Activate Lumina Pro for 30 days (5M tokens)"
                          >
                            <ZapIcon size={11} />
                            <span>{busyUserId === user.id ? '…' : 'Pro'}</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="dash-row-btn is-revoke"
                            disabled={busyUserId === user.id}
                            onClick={() => void handleQuickRevoke(user)}
                            title="Revoke Lumina Pro in Polar.sh and Supabase"
                          >
                            <LockIcon size={11} />
                            <span>{busyUserId === user.id ? '…' : 'Revoke'}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          className="dash-row-btn"
                          onClick={() => setSelectedUserId(user.id)}
                        >
                          <SettingsIcon size={12} />
                          <span>Manage</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                )
              })
            )}
          </tbody>
        </table>
      </div>

      <Pagination
        page={safePage}
        pageSize={pageSize}
        totalItems={filtered.length}
        onPageChange={setPage}
        onPageSizeChange={setPageSize}
        pageSizeOptions={[10, 25, 50, 100]}
        itemLabel="Lumina users"
      />

      {/* Manage Lumina User Modal */}
      {selectedUser
        ? createPortal(
            <div
              className="dash-modal-backdrop"
              role="presentation"
              onMouseDown={() => !modalBusy && setSelectedUserId(null)}
            >
              <div
                className="dash-member-modal"
                role="dialog"
                aria-modal="true"
                aria-labelledby="dash-lumina-modal-title"
                onMouseDown={(e) => e.stopPropagation()}
              >
                <header className="dash-member-modal-head">
                  <div className="dash-member-modal-user">
                    <span className="dash-cell-avatar is-fallback">
                      {(selectedUser.display_name ?? selectedUser.email ?? 'L')
                        .charAt(0)
                        .toUpperCase()}
                    </span>
                    <div>
                      <h3 id="dash-lumina-modal-title" className="dash-member-modal-title">
                        {selectedUser.display_name ?? selectedUser.email ?? 'Lumina User'}
                      </h3>
                      <p className="dash-member-modal-sub">
                        {selectedUser.email ?? selectedUser.device_id} ·{' '}
                        <strong>{PLAN_LABEL[selectedUser.tier] ?? selectedUser.tier}</strong> ·{' '}
                        Lumina Desktop
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="dash-modal-close"
                    onClick={() => setSelectedUserId(null)}
                    disabled={modalBusy}
                    aria-label="Close Lumina user controls"
                  >
                    <CloseIcon size={15} />
                  </button>
                </header>

                <div className="dash-member-modal-body">
                  {/* Summary Strip */}
                  <div className="dash-member-summary-grid">
                    <div className="dash-member-stat">
                      <span className="dash-member-stat-label">Lumina Plan</span>
                      <strong className="dash-member-stat-val">
                        {PLAN_LABEL[selectedUser.tier] ?? 'Free'}
                      </strong>
                    </div>
                    <div className="dash-member-stat">
                      <span className="dash-member-stat-label">Status</span>
                      <strong className="dash-member-stat-val">
                        {STATUS_LABEL[selectedUser.status] ?? selectedUser.status}
                      </strong>
                    </div>
                    <div className="dash-member-stat">
                      <span className="dash-member-stat-label">Remaining Tokens</span>
                      <strong className="dash-member-stat-val">
                        {formatCount(selectedUser.tokens_remaining)}
                      </strong>
                    </div>
                    <div className="dash-member-stat">
                      <span className="dash-member-stat-label">Period Ends</span>
                      <strong className="dash-member-stat-val">
                        {formatDate(selectedUser.current_period_end)}
                      </strong>
                    </div>
                  </div>

                  {modalFeedback ? (
                    <p
                      className={`dash-field-feedback ${
                        modalFeedback.type === 'success' ? 'is-success' : 'is-error'
                      }`}
                    >
                      {modalFeedback.type === 'success' ? (
                        <CheckIcon size={13} />
                      ) : (
                        <AlertIcon size={13} />
                      )}
                      <span>{modalFeedback.text}</span>
                    </p>
                  ) : null}

                  {/* Section A: Lumina Plan Controls */}
                  <div className="dash-control-group">
                    <div className="dash-control-head">
                      <span className="dash-control-title">Lumina Plan &amp; Subscription</span>
                      <DashSelect
                        value={customDaysInput}
                        options={DURATION_OPTIONS.map((opt) => ({
                          value: opt.days,
                          label: opt.label,
                        }))}
                        onChange={(val) => setCustomDaysInput(val)}
                        disabled={modalBusy}
                        size="sm"
                        ariaLabel="Grant duration"
                      />
                    </div>

                    <div className="dash-control-actions">
                      <button
                        type="button"
                        className="dash-btn dash-btn-primary dash-btn-sm"
                        disabled={modalBusy}
                        onClick={() =>
                          void handleModalAction('promote_pro', {
                            tier: 'pro',
                            days: customDaysInput,
                            tokens: 5_000_000,
                            successMessage: `Granted Lumina Pro for ${customDaysInput} days (5,000,000 tokens).`,
                          })
                        }
                      >
                        <ZapIcon size={12} />
                        <span>Make Pro ({customDaysInput}d · 5M)</span>
                      </button>

                      <button
                        type="button"
                        className="dash-btn dash-btn-secondary dash-btn-sm"
                        disabled={modalBusy}
                        onClick={() =>
                          void handleModalAction('grant_enterprise_month', {
                            tier: 'enterprise',
                            days: customDaysInput,
                            tokens: 25_000_000,
                            successMessage: `Granted Lumina Enterprise for ${customDaysInput} days (25,000,000 tokens).`,
                          })
                        }
                      >
                        <span>Make Enterprise ({customDaysInput}d · 25M)</span>
                      </button>

                      <button
                        type="button"
                        className="dash-btn dash-btn-secondary dash-btn-sm"
                        disabled={modalBusy}
                        onClick={() =>
                          void handleModalAction('extend_period', {
                            days: 30,
                            successMessage: 'Extended Lumina period by +30 days.',
                          })
                        }
                      >
                        <span>Extend +30 Days</span>
                      </button>

                      <button
                        type="button"
                        className="dash-btn dash-btn-ghost dash-btn-sm"
                        disabled={modalBusy}
                        onClick={() =>
                          void handleModalAction('revoke_lumina', {
                            reason: reasonInput || 'Revoked by administrator',
                            successMessage:
                              'Revoked Lumina Pro in Polar.sh and Supabase.',
                          })
                        }
                      >
                        <span>Revoke Pro (Polar + DB)</span>
                      </button>
                    </div>
                  </div>

                  {/* Section B: Token Quota Control */}
                  <div className="dash-control-group">
                    <span className="dash-control-title">Lumina Token Quota</span>
                    <div className="dash-token-presets">
                      {TOKEN_PRESETS.map((preset) => (
                        <button
                          key={preset.value}
                          type="button"
                          className={`dash-exit-chip ${
                            Number(customTokensInput) === preset.value ? 'is-active' : ''
                          }`}
                          disabled={modalBusy}
                          onClick={() => setCustomTokensInput(String(preset.value))}
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>
                    <div className="dash-input-row">
                      <input
                        type="number"
                        min={0}
                        max={100000000}
                        step={10000}
                        className="dash-input"
                        value={customTokensInput}
                        onChange={(e) => setCustomTokensInput(e.target.value)}
                        disabled={modalBusy}
                      />
                      <button
                        type="button"
                        className="dash-btn dash-btn-secondary dash-btn-input"
                        disabled={modalBusy}
                        onClick={() => {
                          const parsed = Math.max(0, Math.round(Number(customTokensInput) || 0))
                          void handleModalAction('set_tokens', {
                            tokens: parsed,
                            successMessage: `Lumina token balance updated to ${formatCount(parsed)} tokens.`,
                          })
                        }}
                      >
                        Set Tokens
                      </button>
                    </div>
                  </div>

                  {/* Section C: Linked Devices & Removal */}
                  <div className="dash-control-group is-security">
                    <span className="dash-control-title">
                      Devices ({selectedUser.device_count}) &amp; Polar.sh Sync
                    </span>
                    <p className="dash-pref-hint" style={{ marginBottom: 8 }}>
                      Primary device: <code>{selectedUser.device_id}</code>. Revoking or removing
                      automatically terminates the matching Polar.sh subscription first.
                    </p>

                    <input
                      type="text"
                      className="dash-input"
                      placeholder="Audit note / reason (optional)"
                      value={reasonInput}
                      onChange={(e) => setReasonInput(e.target.value)}
                      maxLength={200}
                      disabled={modalBusy}
                      style={{ marginBottom: 10 }}
                    />

                    {!confirmRemoveDevice ? (
                      <div className="dash-pref-row">
                        <div>
                          <span className="dash-label" style={{ color: 'var(--danger)' }}>
                            Remove Lumina Device Record
                          </span>
                          <p className="dash-pref-hint">
                            Revokes Polar subscription and deletes device record(s) from{' '}
                            <code>desktop_devices</code>. Does not delete their Tabula account.
                          </p>
                        </div>
                        <button
                          type="button"
                          className="dash-btn dash-btn-danger-outline dash-btn-sm"
                          disabled={modalBusy}
                          onClick={() => setConfirmRemoveDevice(true)}
                        >
                          <TrashIcon size={12} />
                          <span>Remove Device</span>
                        </button>
                      </div>
                    ) : (
                      <div className="dash-confirm-box">
                        <p className="dash-confirm-text">
                          <AlertIcon size={14} />
                          <span>
                            Revoke Polar access and remove Lumina device record(s) for{' '}
                            <strong>{selectedUser.email ?? selectedUser.device_id}</strong>?
                          </span>
                        </p>
                        <div className="dash-confirm-actions">
                          <button
                            type="button"
                            className="dash-btn dash-btn-danger dash-btn-sm"
                            disabled={modalBusy}
                            onClick={() =>
                              void handleModalAction('delete_device', {
                                reason: reasonInput || 'Removed by administrator',
                                successMessage: `Removed Lumina device record(s) for ${selectedUser.email ?? selectedUser.device_id}.`,
                                closeAfter: true,
                              })
                            }
                          >
                            <TrashIcon size={12} />
                            <span>{modalBusy ? 'Removing…' : 'Confirm Remove'}</span>
                          </button>
                          <button
                            type="button"
                            className="dash-btn dash-btn-ghost dash-btn-sm"
                            disabled={modalBusy}
                            onClick={() => setConfirmRemoveDevice(false)}
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>,
            document.body,
          )
        : null}
    </div>
  )
}
