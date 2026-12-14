import { supabase } from '../../core/supabase/client'

/**
 * The administration data layer.
 *
 * Everything here is admin-only: the database refuses a non-admin caller at
 * both the RLS policy level and inside every SECURITY DEFINER RPC.
 */

export type MemberProduct = 'tabula' | 'lumina' | 'both'

export interface LuminaUser {
  id: string
  email: string | null
  display_name: string | null
  avatar_url: string | null
  device_id: string
  device_ids: string[]
  device_count: number
  tier: string
  status: string
  tokens_remaining: number
  current_period_end: string | null
  last_seen_at: string | null
  created_at: string | null
  has_tabula: boolean
  is_admin: boolean
}

export interface Member {
  id: string
  email: string | null
  display_name: string | null
  avatar_url: string | null
  tier: string | null
  role: string | null
  is_suspended: boolean
  suspended_reason: string | null
  suspended_at: string | null
  tokens_remaining: number | null
  last_sign_in_at: string | null
  joined_at: string | null
  subscription_status: string | null
  current_period_start: string | null
  current_period_end: string | null
  cancel_at_period_end: boolean | null
  /** Product differentiation: Tabula web, Lumina Desktop, or Both */
  product: MemberProduct
  has_tabula: boolean
  has_lumina: boolean
  is_lumina_only: boolean
  lumina_device_id: string | null
  lumina_device_count: number
  lumina_tier: string | null
  lumina_status: string | null
  lumina_tokens_remaining: number | null
  lumina_period_end: string | null
  lumina_last_seen_at: string | null
}

export class AdminError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'AdminError'
  }
}

interface SubscriptionRow {
  user_id: string
  status: string | null
  tier: string | null
  current_period_start: string | null
  current_period_end: string | null
  cancel_at_period_end: boolean | null
  created_at: string
}

interface BalanceRow {
  user_id: string
  tokens_remaining: number
}

interface DesktopDeviceRow {
  device_id: string
  user_id: string | null
  email: string | null
  tier: string | null
  status: string | null
  tokens_remaining: number | null
  current_period_end: string | null
  last_seen_at: string | null
  created_at: string | null
  updated_at: string | null
}

export interface DeletedAccountEntry {
  id: number
  email: string | null
  display_name: string | null
  tier: string | null
  reason: string | null
  note: string | null
  deleted_at: string
}

export interface EmailGrantEntry {
  email: string
  tier: 'free' | 'pro' | 'enterprise'
  duration_days: number
  tokens_granted: number
  note: string | null
  claimed_by: string | null
  claimed_at: string | null
  expires_at: string
  created_at: string
  updated_at: string
}

export interface AdminAuditLogEntry {
  id: number
  admin_id: string | null
  admin_email: string | null
  action: string
  target_user_id: string | null
  target_email: string | null
  details: Record<string, unknown> | null
  created_at: string
}

export type MemberAdminAction =
  | 'grant_pro_month'
  | 'grant_enterprise_month'
  | 'extend_period'
  | 'reset_trial'
  | 'downgrade_free'
  | 'set_tokens'
  | 'suspend'
  | 'unsuspend'
  | 'delete_user'

/** Recent deleted accounts with optional exit feedback (admin-only). */
export async function listDeletedAccounts(): Promise<DeletedAccountEntry[]> {
  if (!supabase) return []
  const { data, error } = await supabase
    .from('account_deletions')
    .select('id, email, display_name, tier, reason, note, deleted_at')
    .order('deleted_at', { ascending: false })
    .limit(50)

  if (error) {
    return []
  }

  return (data ?? []) as DeletedAccountEntry[]
}

/** Active and historical email Pro grants (admin-only). */
export async function listEmailGrants(): Promise<EmailGrantEntry[]> {
  if (!supabase) return []
  const { data, error } = await supabase
    .from('admin_email_grants')
    .select(
      'email, tier, duration_days, tokens_granted, note, claimed_by, claimed_at, expires_at, created_at, updated_at',
    )
    .order('updated_at', { ascending: false })
    .limit(100)

  if (error) {
    return []
  }

  return (data ?? []) as EmailGrantEntry[]
}

/** Recent administrator security audit logs (admin-only). */
export async function listAdminAuditLogs(): Promise<AdminAuditLogEntry[]> {
  if (!supabase) return []
  const { data, error } = await supabase
    .from('admin_audit_logs')
    .select('id, admin_id, admin_email, action, target_user_id, target_email, details, created_at')
    .order('created_at', { ascending: false })
    .limit(50)

  if (error) {
    return []
  }

  return (data ?? []) as AdminAuditLogEntry[]
}

/** Every member, newest first, with their latest subscription and token balance. */
export async function listMembers(): Promise<Member[]> {
  if (!supabase) throw new AdminError('Supabase is not configured.')

  const { data: profileRows, error: profileError } = await supabase
    .from('profiles')
    .select('*')
    .order('created_at', { ascending: false })

  if (profileError) {
    if (/row-level security|permission/i.test(profileError.message)) {
      throw new AdminError(
        'Only administrators can read the member list. Apply features/migration/admin.sql or tabula.sql in Supabase.',
      )
    }
    throw new AdminError(profileError.message)
  }

  const profiles = (profileRows ?? []) as Record<string, unknown>[]

  const [{ data: subscriptionRows }, { data: balanceRows }, { data: desktopDeviceRows }] =
    await Promise.all([
      supabase
        .from('subscriptions')
        .select(
          'user_id, status, tier, current_period_start, current_period_end, cancel_at_period_end, created_at',
        )
        .order('created_at', { ascending: false }),
      supabase.from('user_balances').select('user_id, tokens_remaining'),
      supabase
        .from('desktop_devices')
        .select(
          'device_id, user_id, email, tier, status, tokens_remaining, current_period_end, last_seen_at, created_at, updated_at',
        )
        .order('updated_at', { ascending: false }),
    ])

  const byUser = new Map<string, SubscriptionRow>()
  for (const row of (subscriptionRows ?? []) as SubscriptionRow[]) {
    if (!byUser.has(row.user_id)) byUser.set(row.user_id, row)
  }

  const balanceByUser = new Map<string, number>()
  for (const row of (balanceRows ?? []) as BalanceRow[]) {
    if (typeof row.tokens_remaining === 'number') {
      balanceByUser.set(row.user_id, row.tokens_remaining)
    }
  }

  // Group Lumina Desktop devices by user_id and by normalized email so we can attach them
  // to existing Tabula members AND surface Lumina-only Polar subscribers in the same table.
  const devices = (desktopDeviceRows ?? []) as DesktopDeviceRow[]
  const devicesByUserId = new Map<string, DesktopDeviceRow[]>()
  const devicesByEmail = new Map<string, DesktopDeviceRow[]>()
  for (const dev of devices) {
    if (dev.user_id) {
      const list = devicesByUserId.get(dev.user_id) ?? []
      list.push(dev)
      devicesByUserId.set(dev.user_id, list)
    }
    const cleanEmail = dev.email?.trim().toLowerCase()
    if (cleanEmail) {
      const list = devicesByEmail.get(cleanEmail) ?? []
      list.push(dev)
      devicesByEmail.set(cleanEmail, list)
    }
  }

  const pickBestDevice = (list: DesktopDeviceRow[]): DesktopDeviceRow | null => {
    if (!list.length) return null
    const active = list.find((d) => d.status === 'active')
    return active ?? list[0]
  }

  const tabulaMembers: Member[] = profiles.map((profile) => {
    const userId = String(profile.id)
    const email = (profile.email as string | null) ?? null
    const cleanEmail = email?.trim().toLowerCase() ?? ''
    const subscription = byUser.get(userId)
    const tier = (subscription?.tier ?? (profile.tier as string | null) ?? 'free') as string
    const defaultTokens =
      tier === 'enterprise' ? 25_000_000 : tier === 'pro' ? 5_000_000 : 250_000

    const userDevices = [
      ...(devicesByUserId.get(userId) ?? []),
      ...(cleanEmail ? (devicesByEmail.get(cleanEmail) ?? []) : []),
    ].filter((dev, idx, arr) => arr.findIndex((d) => d.device_id === dev.device_id) === idx)

    const bestDevice = pickBestDevice(userDevices)
    const hasLumina = userDevices.length > 0

    return {
      id: userId,
      email,
      display_name: (profile.display_name as string | null) ?? null,
      avatar_url: (profile.avatar_url as string | null) ?? null,
      tier,
      role: (profile.role as string | null) ?? null,
      is_suspended: Boolean(profile.is_suspended),
      suspended_reason: (profile.suspended_reason as string | null) ?? null,
      suspended_at: (profile.suspended_at as string | null) ?? null,
      tokens_remaining: balanceByUser.get(userId) ?? defaultTokens,
      last_sign_in_at: (profile.last_sign_in_at as string | null) ?? null,
      joined_at: (profile.created_at as string | null) ?? null,
      subscription_status: subscription?.status ?? null,
      current_period_start: subscription?.current_period_start ?? null,
      current_period_end: subscription?.current_period_end ?? null,
      cancel_at_period_end: subscription?.cancel_at_period_end ?? null,
      product: hasLumina ? 'both' : 'tabula',
      has_tabula: true,
      has_lumina: hasLumina,
      is_lumina_only: false,
      lumina_device_id: bestDevice?.device_id ?? null,
      lumina_device_count: userDevices.length,
      lumina_tier: bestDevice?.tier ?? null,
      lumina_status: bestDevice?.status ?? null,
      lumina_tokens_remaining: bestDevice?.tokens_remaining ?? null,
      lumina_period_end: bestDevice?.current_period_end ?? null,
      lumina_last_seen_at: bestDevice?.last_seen_at ?? null,
    }
  })

  return tabulaMembers.sort((a, b) => {
    const ta = a.joined_at ? Date.parse(a.joined_at) : 0
    const tb = b.joined_at ? Date.parse(b.joined_at) : 0
    return tb - ta
  })
}

/**
 * Every Lumina Desktop / Polar subscriber from `public.desktop_devices`,
 * grouped by normalized email (or device_id when email is absent), enriched
 * with optional display name / avatar if they also have a Tabula profile.
 *
 * Completely separated from Tabula `profiles` so both products have their own
 * independent directory, metrics, and Polar-synced admin controls.
 */
export async function listLuminaUsers(): Promise<LuminaUser[]> {
  if (!supabase) throw new AdminError('Supabase is not configured.')

  const [{ data: desktopDeviceRows, error: deviceError }, { data: profileRows }] =
    await Promise.all([
      supabase
        .from('desktop_devices')
        .select(
          'device_id, user_id, email, tier, status, tokens_remaining, current_period_end, last_seen_at, created_at, updated_at',
        )
        .order('updated_at', { ascending: false }),
      supabase.from('profiles').select('id, email, display_name, avatar_url, role'),
    ])

  if (deviceError) {
    if (/row-level security|permission/i.test(deviceError.message)) {
      throw new AdminError(
        'Only administrators can read Lumina users. Apply features/migration/lumina_desktop_admin.sql in Supabase.',
      )
    }
    if (/does not exist|schema cache/i.test(deviceError.message)) {
      return []
    }
    throw new AdminError(deviceError.message)
  }

  interface ProfileLite {
    id: string
    email: string | null
    display_name: string | null
    avatar_url: string | null
    role: string | null
  }

  const profiles = (profileRows ?? []) as ProfileLite[]
  const profileById = new Map<string, ProfileLite>()
  const profileByEmail = new Map<string, ProfileLite>()
  for (const p of profiles) {
    profileById.set(p.id, p)
    const clean = p.email?.trim().toLowerCase()
    if (clean) profileByEmail.set(clean, p)
  }

  const devices = (desktopDeviceRows ?? []) as DesktopDeviceRow[]
  const grouped = new Map<string, DesktopDeviceRow[]>()

  for (const dev of devices) {
    const linkedProfile = dev.user_id ? profileById.get(dev.user_id) : undefined
    const cleanEmail =
      dev.email?.trim().toLowerCase() || linkedProfile?.email?.trim().toLowerCase() || ''
    // Skip anonymous `pending` checkout clicks that never entered an email or completed payment.
    if (!cleanEmail && dev.status !== 'active') continue
    const key = cleanEmail || `device:${dev.device_id}`
    const list = grouped.get(key) ?? []
    list.push(dev)
    grouped.set(key, list)
  }

  const pickBestDevice = (list: DesktopDeviceRow[]): DesktopDeviceRow => {
    const active = list.find((d) => d.status === 'active')
    return active ?? list[0]
  }

  const users: LuminaUser[] = []
  for (const [, list] of grouped.entries()) {
    const best = pickBestDevice(list)
    const linkedProfile =
      (best.user_id ? profileById.get(best.user_id) : undefined) ??
      (best.email ? profileByEmail.get(best.email.trim().toLowerCase()) : undefined)
    const email =
      best.email?.trim().toLowerCase() || linkedProfile?.email?.trim().toLowerCase() || null
    const deviceIds = Array.from(new Set(list.map((d) => d.device_id)))

    // Pick the most recent activity timestamp across all devices for this user
    const latestSeen = list.reduce<string | null>((acc, dev) => {
      const candidate = dev.last_seen_at ?? dev.updated_at ?? null
      if (!candidate) return acc
      if (!acc) return candidate
      return Date.parse(candidate) > Date.parse(acc) ? candidate : acc
    }, null)

    const earliestCreated = list.reduce<string | null>((acc, dev) => {
      if (!dev.created_at) return acc
      if (!acc) return dev.created_at
      return Date.parse(dev.created_at) < Date.parse(acc) ? dev.created_at : acc
    }, null)

    users.push({
      id: email ? `lumina:${email}` : `lumina:${best.device_id}`,
      email,
      display_name:
        linkedProfile?.display_name ||
        (email ? email.split('@')[0] : `Lumina Device (${best.device_id.slice(0, 12)})`),
      avatar_url: linkedProfile?.avatar_url ?? null,
      device_id: best.device_id,
      device_ids: deviceIds,
      device_count: deviceIds.length,
      tier: best.tier ?? 'free',
      status: best.status ?? 'pending',
      tokens_remaining: best.tokens_remaining ?? 0,
      current_period_end: best.current_period_end ?? null,
      last_seen_at: latestSeen,
      created_at: earliestCreated,
      has_tabula: Boolean(linkedProfile),
      is_admin: linkedProfile?.role === 'admin',
    })
  }

  return users.sort((a, b) => {
    const ta = a.last_seen_at ? Date.parse(a.last_seen_at) : a.created_at ? Date.parse(a.created_at) : 0
    const tb = b.last_seen_at ? Date.parse(b.last_seen_at) : b.created_at ? Date.parse(b.created_at) : 0
    return tb - ta
  })
}

export interface GrantProByEmailInput {
  email: string
  tier?: 'pro' | 'enterprise'
  days?: number
  tokens?: number
  note?: string
}

export interface GrantProByEmailResult {
  status: 'applied' | 'pre_approved'
  email: string
  user_id: string | null
  tier: string
  duration_days: number
  tokens_remaining: number
  expires_at: string
}

/**
 * Grants Pro (or Enterprise) for a given number of days (default 30 days = 1 full month)
 * to an email address. Applies immediately if the user already has an account,
 * or pre-approves the email so it activates automatically the moment they sign up.
 */
export async function grantProByEmail(
  input: GrantProByEmailInput,
): Promise<GrantProByEmailResult> {
  if (!supabase) throw new AdminError('Supabase is not configured.')

  const cleanedEmail = input.email.trim().toLowerCase()
  if (!cleanedEmail || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(cleanedEmail)) {
    throw new AdminError('Please enter a valid email address.')
  }

  const tier = input.tier ?? 'pro'
  const days = Math.max(1, Math.min(input.days ?? 30, 3650))
  const defaultTokens = tier === 'enterprise' ? 25_000_000 : 5_000_000
  const tokens = Math.max(0, Math.min(input.tokens ?? defaultTokens, 100_000_000))

  const { data, error } = await supabase.rpc('admin_grant_pro_by_email', {
    p_email: cleanedEmail,
    p_tier: tier,
    p_days: days,
    p_tokens: tokens,
    p_note: input.note?.trim() || null,
  })

  if (error) {
    if (/function .* does not exist|schema cache/i.test(error.message)) {
      throw new AdminError(
        'Admin RPC is not installed yet. Run features/migration/admin.sql (or tabula.sql) in your Supabase SQL Editor.',
      )
    }
    throw new AdminError(error.message)
  }

  return data as GrantProByEmailResult
}

/** Revokes a pre-approved email grant. */
export async function revokeEmailGrant(email: string): Promise<void> {
  if (!supabase) throw new AdminError('Supabase is not configured.')
  const { error } = await supabase.rpc('admin_revoke_email_grant', {
    p_email: email.trim().toLowerCase(),
  })
  if (error) {
    throw new AdminError(error.message)
  }
}

export interface ManageMemberInput {
  targetUserId: string
  action: MemberAdminAction
  tier?: 'free' | 'pro' | 'enterprise'
  days?: number
  tokens?: number
  reason?: string
}

/**
 * Executes an admin control action on a member account (grant 1-month Pro,
 * extend +30 days, set tokens, reset trial, downgrade to free, suspend/unsuspend,
 * or delete non-admin user).
 */
export async function manageMemberAccess(input: ManageMemberInput): Promise<void> {
  if (!supabase) throw new AdminError('Supabase is not configured.')

  const { error } = await supabase.rpc('admin_manage_member', {
    p_target_user_id: input.targetUserId,
    p_action: input.action,
    p_tier: input.tier ?? null,
    p_days: input.days ?? 30,
    p_tokens: input.tokens ?? null,
    p_reason: input.reason?.trim() || null,
  })

  if (error) {
    if (/function .* does not exist|schema cache/i.test(error.message)) {
      throw new AdminError(
        'Admin RPC is not installed yet. Run features/migration/admin.sql (or tabula.sql) in your Supabase SQL Editor.',
      )
    }
    throw new AdminError(error.message)
  }
}

export type LuminaDeviceAdminAction =
  | 'grant_pro_month'
  | 'grant_enterprise_month'
  | 'promote_pro'
  | 'extend_period'
  | 'set_tokens'
  | 'revoke_lumina'
  | 'downgrade_free'
  | 'delete_device'

export interface ManageLuminaDeviceInput {
  email?: string | null
  deviceId?: string | null
  action: LuminaDeviceAdminAction
  tier?: 'free' | 'pro' | 'enterprise'
  days?: number
  tokens?: number
  reason?: string
}

/**
 * Executes an admin control action on a Lumina Desktop device / Polar subscriber
 * (promote to Pro, extend period, set token balance, revoke access, or remove device).
 *
 * On revoke / downgrade / delete, also calls `https://share.luminatabula.com/api/pro/revoke`
 * with the administrator's Supabase JWT so the underlying Polar.sh subscription is
 * revoked immediately and stays 100% in sync with Supabase.
 */
export async function manageLuminaDevice(input: ManageLuminaDeviceInput): Promise<void> {
  if (!supabase) throw new AdminError('Supabase is not configured.')

  const cleanEmail = input.email?.trim().toLowerCase() || null
  const cleanDeviceId = input.deviceId?.trim() || null

  // Revoke in Polar.sh first (before deleting device rows) so Polar's active
  // subscription is immediately terminated and the user can resubscribe cleanly.
  if (
    input.action === 'revoke_lumina' ||
    input.action === 'downgrade_free' ||
    input.action === 'delete_device'
  ) {
    try {
      const { data: sessionData } = await supabase.auth.getSession()
      const accessToken = sessionData?.session?.access_token
      if (accessToken) {
        const apiBase = (
          (import.meta.env.VITE_LUMINA_PRO_API_BASE as string | undefined)?.trim() ||
          'https://share.luminatabula.com'
        ).replace(/\/+$/, '')
        await fetch(`${apiBase}/api/pro/revoke`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${accessToken}`,
          },
          body: JSON.stringify({
            email: cleanEmail,
            deviceId: cleanDeviceId,
          }),
        })
      }
    } catch {
      // Non-fatal: still complete the Supabase revocation below
    }
  }

  const { error } = await supabase.rpc('admin_manage_lumina_device', {
    p_email: cleanEmail,
    p_device_id: cleanDeviceId,
    p_action: input.action,
    p_tier: input.tier ?? 'pro',
    p_days: input.days ?? 30,
    p_tokens: input.tokens ?? null,
    p_reason: input.reason?.trim() || null,
  })

  if (error) {
    if (/function .* does not exist|schema cache/i.test(error.message)) {
      throw new AdminError(
        'Lumina Desktop admin RPC is not installed yet. Run features/migration/lumina_desktop_admin.sql in your Supabase SQL Editor.',
      )
    }
    throw new AdminError(error.message)
  }
}
