import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { User, Session } from '@supabase/supabase-js'
import { supabase, isSupabaseConfigured } from '../../core/supabase/client'
import {
  readCachedSupabaseUser,
  readCachedUserProfile,
  setAuthState,
} from '../../core/supabase/session'
import { signOutAccount } from '../../core/supabase/signOut'
import { clearUsageState, refreshUsage } from '../../core/supabase/usage'
import type { AppRole, PricingTier, UserProfile } from '../../core/supabase/types'
import { AuthContext, type AuthState } from './context'

/**
 * The account session.
 *
 * Mounted once, at the root. It owns the Supabase listener and publishes the
 * session to the shared store, so no other component ever opens a second
 * listener or has to know how the session is fetched.
 */

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(() => readCachedSupabaseUser())
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<UserProfile | null>(() =>
    readCachedUserProfile(readCachedSupabaseUser()?.id),
  )
  const [loading, setLoading] = useState(() => isSupabaseConfigured)
  const [passwordRecovery, setPasswordRecovery] = useState(() => {
    if (typeof window === 'undefined') return false
    return (
      window.location.hash.includes('type=recovery') ||
      window.location.search.includes('type=recovery')
    )
  })

  const fetchProfile = useCallback(async (userId: string) => {
    if (!supabase) return null
    try {
      const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', userId)
        .single()
      if (error) {
        console.warn('Could not fetch user profile:', error.message)
        return null
      }
      return data as UserProfile
    } catch {
      return null
    }
  }, [])

  useEffect(() => {
    if (!supabase) return

    void supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session)
      setUser(session?.user ?? null)
      setAuthState({ user: session?.user ?? null, loading: Boolean(session?.user) })
      if (session?.user) {
        void refreshUsage()
        void fetchProfile(session.user.id).then((p) => {
          if (p) {
            setProfile(p)
            setAuthState({ user: session.user, profile: p, loading: false })
          } else {
            setAuthState({ user: session.user, loading: false })
          }
          setLoading(false)
        })
      } else {
        clearUsageState()
        setLoading(false)
        setAuthState({ user: null, profile: null, loading: false })
      }
    })

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') {
        setPasswordRecovery(true)
      }
      setSession(session)
      setUser(session?.user ?? null)
      setAuthState({ user: session?.user ?? null })
      if (session?.user) {
        void refreshUsage()
        void fetchProfile(session.user.id).then((p) => {
          if (p) {
            setProfile(p)
            setAuthState({ user: session.user, profile: p })
          }
        })
      } else {
        clearUsageState()
        setProfile(null)
        setAuthState({ user: null, profile: null })
      }
    })

    const onFocus = () => {
      void refreshUsage()
      void supabase?.auth.getSession().then(({ data: { session: activeSession } }) => {
        if (activeSession?.user) {
          void fetchProfile(activeSession.user.id).then((p) => {
            if (p) {
              setProfile(p)
              setAuthState({ user: activeSession.user, profile: p })
            }
          })
        }
      })
    }
    window.addEventListener('focus', onFocus)

    return () => {
      subscription.unsubscribe()
      window.removeEventListener('focus', onFocus)
    }
  }, [fetchProfile])

  // Publish the session so any component can read it without a listener.
  useEffect(() => {
    setAuthState({ user, profile, loading })
  }, [user, profile, loading])

  const signOut = useCallback(async () => {
    setUser(null)
    setSession(null)
    setProfile(null)
    await signOutAccount()
  }, [])

  const refreshSession = useCallback(async () => {
    if (!supabase) return null
    try {
      const { data, error } = await supabase.auth.refreshSession()
      if (error) {
        const { data: fallback } = await supabase.auth.getSession()
        if (fallback.session) {
          setSession(fallback.session)
          setUser(fallback.session.user)
          return fallback.session
        }
        return null
      }
      if (data.session) {
        setSession(data.session)
        setUser(data.session.user)
        return data.session
      }
      return null
    } catch {
      return null
    }
  }, [])

  const resendVerificationEmail = useCallback(async (targetEmail?: string) => {
    if (!supabase) return { error: new Error('Supabase is not configured.') }
    const emailToSend = targetEmail || user?.email
    if (!emailToSend) return { error: new Error('No email address provided.') }
    const { error } = await supabase.auth.resend({
      type: 'signup',
      email: emailToSend,
    })
    return { error: error ? new Error(error.message) : null }
  }, [user])

  const resetPasswordForEmail = useCallback(async (targetEmail: string) => {
    if (!supabase) return { error: new Error('Supabase is not configured.') }
    const cleanEmail = targetEmail.trim().toLowerCase()
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return { error: new Error('Please enter a valid email address.') }
    }

    // Verify whether this email is registered before sending a reset link
    let registered: boolean | null = null
    try {
      const checkRes = await fetch('/api/check-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail }),
      })
      const contentType = checkRes.headers.get('content-type') ?? ''
      if (checkRes.ok && contentType.includes('application/json')) {
        const body = (await checkRes.json()) as { registered?: boolean | null }
        if (typeof body?.registered === 'boolean') {
          registered = body.registered
        }
      }
    } catch {
      // Fallback below
    }

    if (registered === null) {
      try {
        const { data, error: lookupError } = await supabase
          .from('profiles')
          .select('id')
          .ilike('email', cleanEmail)
          .limit(1)
        if (!lookupError && Array.isArray(data) && data.length > 0) {
          registered = true
        }
      } catch {
        // Ignore lookup error and allow Supabase reset fallback
      }
    }

    if (registered === false) {
      return {
        error: new Error(
          'No account is registered with this email address. Please check for typos or create a new account.',
        ),
      }
    }

    const { error } = await supabase.auth.resetPasswordForEmail(cleanEmail, {
      redirectTo: `${window.location.origin}/login?type=recovery`,
    })
    return { error: error ? new Error(error.message) : null }
  }, [])

  const updatePassword = useCallback(async (newPassword: string) => {
    if (!supabase) return { error: new Error('Supabase is not configured.') }
    const { error } = await supabase.auth.updateUser({ password: newPassword })
    if (!error) {
      setPasswordRecovery(false)
    }
    return { error: error ? new Error(error.message) : null }
  }, [])

  const clearPasswordRecovery = useCallback(() => {
    setPasswordRecovery(false)
  }, [])

  const signInWithOAuth = useCallback(async (provider: 'google' | 'github') => {
    if (!supabase) return { error: new Error('Supabase is not configured.') }
    const { error } = await supabase.auth.signInWithOAuth({
      provider,
      options: {
        redirectTo: `${window.location.origin}/workspace`,
      },
    })
    return { error: error ? new Error(error.message) : null }
  }, [])

  const signInWithOtp = useCallback(async (targetEmail: string) => {
    if (!supabase) return { error: new Error('Supabase is not configured.') }
    const { error } = await supabase.auth.signInWithOtp({
      email: targetEmail,
      options: {
        emailRedirectTo: `${window.location.origin}/workspace`,
      },
    })
    return { error: error ? new Error(error.message) : null }
  }, [])

  const refreshProfile = useCallback(async (): Promise<UserProfile | null> => {
    if (!user) return null
    const next = await fetchProfile(user.id)
    setProfile(next)
    return next
  }, [user, fetchProfile])

  const tier: PricingTier = profile?.tier ?? 'free'
  const role: AppRole = profile?.role ?? 'user'
  const isPro = tier === 'pro' || tier === 'enterprise' || role === 'admin'
  const isVerified = Boolean(user && (!user.email || user.email_confirmed_at))
  const needsVerification = Boolean(user && user.email && !user.email_confirmed_at)

  const value = useMemo<AuthState>(
    () => ({
      user,
      session,
      profile,
      tier,
      role,
      isPro,
      isAdmin: role === 'admin',
      isVerified,
      needsVerification,
      loading,
      isConfigured: isSupabaseConfigured,
      signOut,
      refreshSession,
      resendVerificationEmail,
      resetPasswordForEmail,
      updatePassword,
      passwordRecovery,
      clearPasswordRecovery,
      signInWithOAuth,
      signInWithOtp,
      refreshProfile,
    }),
    [
      user,
      session,
      profile,
      tier,
      role,
      isPro,
      isVerified,
      needsVerification,
      loading,
      signOut,
      refreshSession,
      resendVerificationEmail,
      resetPasswordForEmail,
      updatePassword,
      passwordRecovery,
      clearPasswordRecovery,
      signInWithOAuth,
      signInWithOtp,
      refreshProfile,
    ],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

