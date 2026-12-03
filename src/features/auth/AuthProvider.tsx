import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { Session, User } from '@supabase/supabase-js'
import { isSupabaseConfigured, supabase } from '@/lib/supabase'

export type Profile = {
  id: string
  email: string | null
  full_name: string | null
  user_type: 'staff' | 'member' | 'pending' | 'driver' | 'dispatcher' | 'encoder'
  member_id: string | null
  is_active: boolean
}

type AuthContextValue = {
  session: Session | null
  user: User | null
  profile: Profile | null
  loading: boolean
  signOut: () => Promise<void>
  refreshProfile: () => Promise<Profile | null>
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined)

async function fetchProfile(userId: string): Promise<Profile | null> {
  const { data, error } = await supabase.from('profiles').select('*').eq('id', userId).maybeSingle()
  if (error) {
    console.error('Profile fetch error', error)
    return null
  }
  return data as Profile | null
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient()
  const [session, setSession] = useState<Session | null>(null)
  const [user, setUser] = useState<User | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [loading, setLoading] = useState(isSupabaseConfigured)

  const profileRef = useRef<Profile | null>(null)
  const reqIdRef = useRef(0)

  const syncSession = useCallback(
    async (nextSession: Session | null, options?: { forceProfile?: boolean }): Promise<Profile | null> => {
      const reqId = ++reqIdRef.current
      const nextUser = nextSession?.user ?? null

      setSession(nextSession)
      setUser(nextUser)

      if (!nextUser) {
        profileRef.current = null
        setProfile(null)
        setLoading(false)
        queryClient.clear()
        return null
      }

      const sameUserLoaded = profileRef.current?.id === nextUser.id
      if (!sameUserLoaded) {
        profileRef.current = null
        setProfile(null)
        setLoading(true)
      } else if (!options?.forceProfile) {
        setLoading(false)
        return profileRef.current
      }

      const nextProfile = await fetchProfile(nextUser.id)
      if (reqId !== reqIdRef.current) return profileRef.current

      profileRef.current = nextProfile
      setProfile(nextProfile)
      setLoading(false)
      return nextProfile
    },
    [queryClient],
  )

  const refreshProfile = useCallback(async (): Promise<Profile | null> => {
    if (!isSupabaseConfigured) return null
    const { data } = await supabase.auth.getSession()
    return syncSession(data.session, { forceProfile: true })
  }, [syncSession])

  useEffect(() => {
    if (!isSupabaseConfigured) return

    let mounted = true

    void supabase.auth.getSession().then(({ data }) => {
      if (!mounted) return
      void syncSession(data.session)
    })

    const { data: sub } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (!mounted) return
      if (event === 'SIGNED_OUT') {
        void syncSession(null)
      } else if (event === 'TOKEN_REFRESHED') {
        void syncSession(nextSession)
      } else {
        void syncSession(nextSession, { forceProfile: event === 'SIGNED_IN' || event === 'USER_UPDATED' })
      }
    })

    return () => {
      mounted = false
      sub.subscription.unsubscribe()
    }
  }, [syncSession])

  const signOut = useCallback(async () => {
    reqIdRef.current += 1
    profileRef.current = null
    setSession(null)
    setUser(null)
    setProfile(null)
    setLoading(false)
    queryClient.clear()
    await supabase.auth.signOut()
  }, [queryClient])

  const value = useMemo(
    () => ({ session, user, profile, loading, signOut, refreshProfile }),
    [session, user, profile, loading, signOut, refreshProfile],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within AuthProvider')
  return ctx
}

export function useHomePath() {
  const { profile } = useAuth()
  if (profile?.user_type === 'member') return '/member'
  if (profile?.user_type === 'driver') return '/driver'
  if (profile?.user_type === 'dispatcher') return '/dispatcher'
  if (profile?.user_type === 'encoder') return '/encoder'
  if (profile?.user_type === 'staff') return '/admin'
  return '/login'
}
