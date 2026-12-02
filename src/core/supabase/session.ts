import type { User } from '@supabase/supabase-js'
import type { UserProfile } from './types'

/**
 * The shared auth store.
 *
 * `useAuth` owns the Supabase listener and must be mounted once. Everything
 * else — the header, the publish button, the dashboard — reads the session
 * from here instead of opening a second listener, which is what keeps a page
 * with a hundred messages from re-rendering on every auth event.
 */

export interface AuthSnapshot {
  user: User | null
  profile: UserProfile | null
  /** True until the first session has been read. */
  loading: boolean
}

type Listener = () => void

/**
 * Synchronously reads any cached Supabase user from localStorage on boot so the
 * very first render after a page refresh already knows the signed-in user's ID
 * and never flashes an empty guest workspace while `getSession()` resolves.
 */
export function readCachedSupabaseUser(): User | null {
  if (typeof window === 'undefined') return null
  try {
    const store = window.localStorage
    if (!store) return null
    for (let i = 0; i < store.length; i += 1) {
      const key = store.key(i)
      if (!key || !key.startsWith('sb-') || !key.endsWith('-auth-token')) continue
      const raw = store.getItem(key)
      if (!raw) continue
      const parsed = JSON.parse(raw) as {
        user?: User
        currentSession?: { user?: User }
        session?: { user?: User }
      } | null
      const candidate =
        parsed?.user ?? parsed?.currentSession?.user ?? parsed?.session?.user ?? null
      if (candidate && typeof candidate.id === 'string' && candidate.id.length > 0) {
        return candidate
      }
    }
  } catch {
    // Ignore storage parse or security errors
  }
  return null
}

const CACHED_PROFILE_KEY = 'tabula:cached-profile'

/**
 * Synchronously reads the last cached UserProfile for `userId` so UI elements
 * like the Premium/Free badge, avatar, and display name render accurately on
 * frame 1 without flashing "Free" while the network request resolves.
 */
export function readCachedUserProfile(userId: string | null | undefined): UserProfile | null {
  if (!userId || typeof window === 'undefined') return null
  try {
    const raw = window.localStorage?.getItem(CACHED_PROFILE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as UserProfile | null
    if (parsed && typeof parsed.id === 'string' && parsed.id === userId) {
      return parsed
    }
  } catch {
    // Ignore storage parse or security errors
  }
  return null
}

function writeCachedUserProfile(profile: UserProfile | null): void {
  if (typeof window === 'undefined') return
  try {
    if (profile && typeof profile.id === 'string') {
      window.localStorage?.setItem(CACHED_PROFILE_KEY, JSON.stringify(profile))
    } else {
      window.localStorage?.removeItem(CACHED_PROFILE_KEY)
    }
  } catch {
    // Ignore storage quota / private browsing errors
  }
}

const initialCachedUser = readCachedSupabaseUser()
let snapshot: AuthSnapshot = {
  user: initialCachedUser,
  profile: readCachedUserProfile(initialCachedUser?.id),
  loading: true,
}
const listeners = new Set<Listener>()

/** The current session. The object identity only changes when it does. */
export function getAuthSnapshot(): AuthSnapshot {
  return snapshot
}

/** Publishes a new session to every subscriber. */
export function setAuthState(next: Partial<AuthSnapshot>): void {
  snapshot = { ...snapshot, ...next }
  if ('profile' in next) {
    writeCachedUserProfile(next.profile ?? null)
  } else if (next.user === null) {
    writeCachedUserProfile(null)
  }
  for (const listener of listeners) {
    listener()
  }
}

/** Subscribes to session changes. Returns an unsubscribe function. */
export function subscribeAuth(listener: Listener): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** Clears the session, for example after signing out. */
export function clearAuthState(): void {
  setAuthState({ user: null, profile: null, loading: false })
}
