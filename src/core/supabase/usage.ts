import { useSyncExternalStore } from 'react'
import { supabase } from './client'
import { readCachedSupabaseUser } from './session'
import type { PricingTier, SubscriptionStatus } from './types'

export interface UsageStatus {
  tier: PricingTier
  status: SubscriptionStatus | string
  isAdmin: boolean
  isGuest?: boolean
  isSuspended?: boolean
  suspendedReason?: string | null
  hasAccess: boolean
  trialEndsAt: string | null
  trialDaysRemaining: number | null
  trialExpired: boolean
  currentPeriodEnd: string | null
  cancelAtPeriodEnd: boolean
  usedTokens: number
  inputTokens: number
  outputTokens: number
  queryCount: number
  monthlyLimit: number | null
  remainingTokens: number | null
  periodStart: string
  stripeConfigured: boolean
}

export type PricingModalReason = 'trial-expired' | 'quota-exceeded' | 'guest-limit' | 'upgrade' | null

export interface BillingUiSnapshot {
  usage: UsageStatus | null
  loading: boolean
  error: string | null
  pricingModalOpen: boolean
  pricingModalReason: PricingModalReason
}

type Listener = () => void

const CACHED_USAGE_KEY = 'tabula:cached-usage'

function readCachedUsage(userId: string | null | undefined): UsageStatus | null {
  if (!userId || typeof window === 'undefined') return null
  try {
    const raw = window.localStorage?.getItem(CACHED_USAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as { userId?: string; usage?: UsageStatus } | null
    if (parsed && parsed.userId === userId && parsed.usage && typeof parsed.usage.tier === 'string') {
      return parsed.usage
    }
  } catch {
    // Ignore storage errors
  }
  return null
}

function writeCachedUsage(userId: string | null, usage: UsageStatus | null): void {
  if (typeof window === 'undefined') return
  try {
    if (userId && usage && !usage.isGuest) {
      window.localStorage?.setItem(CACHED_USAGE_KEY, JSON.stringify({ userId, usage }))
    } else {
      window.localStorage?.removeItem(CACHED_USAGE_KEY)
    }
  } catch {
    // Ignore storage errors
  }
}

let snapshot: BillingUiSnapshot = {
  usage: readCachedUsage(readCachedSupabaseUser()?.id),
  loading: false,
  error: null,
  pricingModalOpen: false,
  pricingModalReason: null,
}

const listeners = new Set<Listener>()
let inflightRefresh: Promise<UsageStatus | null> | null = null

function emit(next: Partial<BillingUiSnapshot>) {
  snapshot = { ...snapshot, ...next }
  for (const listener of listeners) {
    listener()
  }
}

export function subscribeUsage(listener: Listener): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function getUsageSnapshot(): BillingUiSnapshot {
  return snapshot
}

export function useUsageStatus(): BillingUiSnapshot {
  return useSyncExternalStore(subscribeUsage, getUsageSnapshot, getUsageSnapshot)
}

const GUEST_TOKENS_STORAGE_KEY = 'tabula_guest_tokens_remaining'
const GUEST_MONTHLY_LIMIT = 20_000

function readStoredGuestTokens(): number {
  try {
    const raw = localStorage.getItem(GUEST_TOKENS_STORAGE_KEY)
    if (raw === null) return GUEST_MONTHLY_LIMIT
    const parsed = Number(raw)
    return Number.isFinite(parsed) ? Math.max(0, Math.min(GUEST_MONTHLY_LIMIT, Math.round(parsed))) : GUEST_MONTHLY_LIMIT
  } catch {
    return GUEST_MONTHLY_LIMIT
  }
}

function writeStoredGuestTokens(tokens: number): void {
  try {
    localStorage.setItem(GUEST_TOKENS_STORAGE_KEY, String(Math.max(0, Math.round(tokens))))
  } catch {
    // Ignore storage issues in private browsing
  }
}

function buildLocalGuestUsage(): UsageStatus {
  const remaining = readStoredGuestTokens()
  return {
    tier: 'free',
    status: 'trialing',
    isAdmin: false,
    isGuest: true,
    isSuspended: false,
    suspendedReason: null,
    hasAccess: true,
    trialEndsAt: null,
    trialDaysRemaining: 7,
    trialExpired: false,
    currentPeriodEnd: null,
    cancelAtPeriodEnd: false,
    usedTokens: Math.max(0, GUEST_MONTHLY_LIMIT - remaining),
    inputTokens: 0,
    outputTokens: 0,
    queryCount: 0,
    monthlyLimit: GUEST_MONTHLY_LIMIT,
    remainingTokens: remaining,
    periodStart: new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString(),
    stripeConfigured: false,
  }
}

export function clearUsageState(): void {
  writeCachedUsage(null, null)
  emit({
    usage: buildLocalGuestUsage(),
    loading: false,
    error: null,
    pricingModalOpen: false,
    pricingModalReason: null,
  })
}

export function openPricingModal(reason: PricingModalReason = 'upgrade'): void {
  emit({ pricingModalOpen: true, pricingModalReason: reason })
}

export function closePricingModal(): void {
  emit({ pricingModalOpen: false })
}

export function setLiveTokensRemaining(tokensRemaining: number): void {
  const clamped = Math.max(0, Math.round(tokensRemaining))
  const currentUsage = snapshot.usage ?? buildLocalGuestUsage()
  if (currentUsage.isGuest) {
    writeStoredGuestTokens(clamped)
  }
  const limit = currentUsage.monthlyLimit
  const usedTokens =
    limit !== null ? Math.max(0, limit - clamped) : currentUsage.usedTokens
  emit({
    usage: {
      ...currentUsage,
      remainingTokens: clamped,
      usedTokens,
    },
  })
}

async function fetchLiveBalanceFromSupabase(userId: string): Promise<number | null> {
  if (!supabase) return null
  const { data, error } = await supabase
    .from('user_balances')
    .select('tokens_remaining')
    .eq('user_id', userId)
    .maybeSingle()
  if (error || !data || typeof data.tokens_remaining !== 'number') return null
  return Math.max(0, data.tokens_remaining)
}

async function buildUsageFromSupabaseFallback(
  userId: string,
  isGuest: boolean,
): Promise<UsageStatus | null> {
  if (!supabase) return null
  const [profileRes, subRes, balanceTokens] = await Promise.all([
    supabase.from('profiles').select('*').eq('id', userId).maybeSingle(),
    supabase
      .from('subscriptions')
      .select('tier, status, trial_ends_at, current_period_end, cancel_at_period_end')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
    fetchLiveBalanceFromSupabase(userId),
  ])

  const profileData = (profileRes.data ?? null) as {
    role?: string | null
    tier?: PricingTier | null
    is_suspended?: boolean | null
    suspended_reason?: string | null
  } | null

  const isAdmin = !isGuest && profileData?.role === 'admin'
  const isSuspended = !isAdmin && !isGuest && Boolean(profileData?.is_suspended)
  const suspendedReason = isSuspended ? (profileData?.suspended_reason ?? null) : null
  const tierRank: Record<PricingTier, number> = { free: 0, pro: 1, enterprise: 2 }
  const subTier = (
    subRes.data?.status !== 'canceled' ? subRes.data?.tier : null
  ) as PricingTier | null
  const profileTier = (profileData?.tier ?? null) as PricingTier | null
  const tier: PricingTier =
    subTier && profileTier
      ? tierRank[subTier] >= tierRank[profileTier]
        ? subTier
        : profileTier
      : (subTier ?? profileTier ?? (isAdmin ? 'pro' : 'free'))
  const status = isSuspended
    ? 'suspended'
    : ((subRes.data?.status ??
        (isAdmin || tier !== 'free' ? 'active' : 'trialing')) as
        | SubscriptionStatus
        | string)
  const trialEndsAt = subRes.data?.current_period_end ?? subRes.data?.trial_ends_at ?? null
  const trialMsLeft = trialEndsAt ? Date.parse(trialEndsAt) - Date.now() : null
  const trialDaysRemaining =
    trialMsLeft !== null ? Math.max(0, Math.ceil(trialMsLeft / 86_400_000)) : null
  const periodExpired =
    !isAdmin &&
    !isGuest &&
    (subRes.data?.status === 'canceled' || (trialMsLeft !== null && trialMsLeft <= 0))
  const trialExpired = isSuspended || periodExpired
  const hasAccess = isAdmin || (!isSuspended && !periodExpired)
  const monthlyLimit = isGuest
    ? 20_000
    : isAdmin || tier === 'enterprise'
      ? null
      : tier === 'pro'
        ? 5_000_000
        : 250_000
  const remainingTokens = isSuspended
    ? 0
    : isAdmin || tier === 'enterprise'
      ? null
      : (balanceTokens ?? monthlyLimit)
  const usedTokens =
    monthlyLimit !== null && remainingTokens !== null
      ? Math.max(0, monthlyLimit - remainingTokens)
      : 0

  return {
    tier,
    status,
    isAdmin,
    isGuest,
    isSuspended,
    suspendedReason,
    hasAccess,
    trialEndsAt,
    trialDaysRemaining,
    trialExpired,
    currentPeriodEnd: subRes.data?.current_period_end ?? null,
    cancelAtPeriodEnd: Boolean(subRes.data?.cancel_at_period_end),
    usedTokens,
    inputTokens: 0,
    outputTokens: 0,
    queryCount: 0,
    monthlyLimit,
    remainingTokens,
    periodStart: new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString(),
    stripeConfigured: false,
  }
}

export async function refreshUsage(): Promise<UsageStatus | null> {
  if (!supabase) {
    const guestUsage = buildLocalGuestUsage()
    emit({ usage: guestUsage, loading: false, error: null })
    return guestUsage
  }
  if (inflightRefresh) return inflightRefresh

  inflightRefresh = (async () => {
    emit({ loading: snapshot.usage === null, error: null })
    try {
      const { data } = await supabase.auth.getSession()
      const session = data.session
      const token = session?.access_token
      const userId = session?.user?.id
      const isGuest = Boolean(session?.user?.is_anonymous)
      if (!token || !userId) {
        const guestUsage = buildLocalGuestUsage()
        emit({ usage: guestUsage, loading: false, error: null })
        return guestUsage
      }

      const [apiRes, liveBalance] = await Promise.all([
        fetch('/api/usage', {
          headers: { authorization: `Bearer ${token}` },
        }).catch(() => null),
        fetchLiveBalanceFromSupabase(userId),
      ])

      let usage: UsageStatus | null = null
      if (apiRes && apiRes.ok) {
        const contentType = apiRes.headers.get('content-type') ?? ''
        if (contentType.includes('application/json')) {
          try {
            const parsed = (await apiRes.json()) as Partial<UsageStatus> | null
            if (parsed && typeof parsed.tier === 'string') {
              usage = { ...(parsed as UsageStatus), isGuest }
              if (isGuest) {
                usage.monthlyLimit = 20_000
              }
            }
          } catch {
            // Non-JSON response (e.g. SPA HTML rewrite on production); fall back to Supabase.
          }
        }
      }
      if (!usage) {
        usage = await buildUsageFromSupabaseFallback(userId, isGuest)
      }

      if (!usage) {
        emit({ loading: false, error: 'Could not load usage status.' })
        return null
      }

      if (liveBalance !== null && !usage.isAdmin && usage.tier !== 'enterprise') {
        usage = {
          ...usage,
          remainingTokens: liveBalance,
          usedTokens:
            usage.monthlyLimit !== null
              ? Math.max(0, usage.monthlyLimit - liveBalance)
              : usage.usedTokens,
        }
      }

      writeCachedUsage(userId, usage)
      emit({ usage, loading: false, error: null })
      return usage
    } catch {
      emit({ loading: false, error: 'Could not reach usage service.' })
      return null
    } finally {
      inflightRefresh = null
    }
  })()

  return inflightRefresh
}

export function canUseWorkspaceAnalysis(): boolean {
  if (!snapshot.usage) return true
  return snapshot.usage.hasAccess
}

export function isQuotaExhausted(): boolean {
  const usage = snapshot.usage
  if (!usage || usage.isAdmin) return false
  return usage.monthlyLimit !== null && usage.remainingTokens !== null && usage.remainingTokens <= 0
}

export async function startStripeCheckout(): Promise<string> {
  if (!supabase) {
    throw new Error('Authentication is not configured.')
  }
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  if (!token) {
    throw new Error('Sign in to upgrade your plan.')
  }

  const res = await fetch('/api/billing/checkout', {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ billingCycle: 'monthly' }),
  })

  const body = (await res.json().catch(() => null)) as { url?: string; error?: string } | null
  if (!res.ok || !body?.url) {
    throw new Error(body?.error ?? 'Could not start Stripe Checkout.')
  }
  return body.url
}

export async function openStripeBillingPortal(): Promise<string> {
  if (!supabase) {
    throw new Error('Authentication is not configured.')
  }
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  if (!token) {
    throw new Error('Sign in to manage billing.')
  }

  const res = await fetch('/api/billing/portal', {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
    },
  })

  const body = (await res.json().catch(() => null)) as { url?: string; error?: string } | null
  if (!res.ok || !body?.url) {
    throw new Error(body?.error ?? 'Could not open Stripe Billing Portal.')
  }
  return body.url
}
