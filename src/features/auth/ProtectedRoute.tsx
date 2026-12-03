import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { LoadingSkeleton } from '@/components/shared/LoadingSkeleton'
import { SupabaseSetupRequired } from '@/components/shared/SupabaseSetupRequired'
import { useAuth } from '@/features/auth/AuthProvider'
import { isSupabaseConfigured } from '@/lib/supabase'

export function RequireAuth() {
  const { session, loading } = useAuth()
  const location = useLocation()

  if (!isSupabaseConfigured) {
    return <SupabaseSetupRequired />
  }

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-surface p-8">
        <LoadingSkeleton className="h-10 w-64" />
      </div>
    )
  }

  if (!session) {
    return <Navigate to="/login" replace state={{ from: location }} />
  }

  return <Outlet />
}

type UserType = 'staff' | 'member' | 'pending' | 'driver' | 'dispatcher' | 'encoder'

const HOME_BY_TYPE: Record<UserType, string> = {
  staff: '/admin',
  member: '/member',
  pending: '/pending-approval',
  driver: '/driver',
  dispatcher: '/dispatcher',
  encoder: '/encoder',
}

/** Where a signed-in user belongs. Each guard sends people home when they open the wrong area. */
export function homePathForUserType(userType: string | undefined | null): string {
  return HOME_BY_TYPE[userType as UserType] ?? '/login'
}

function RequireUserTypes({ allow }: { allow: UserType[] }) {
  const { profile, loading } = useAuth()

  if (loading) return <LoadingSkeleton className="m-8 h-10 w-64" />

  if (profile?.user_type === 'pending') {
    return <Navigate to="/pending-approval" replace />
  }

  if (!profile || !allow.includes(profile.user_type)) {
    return <Navigate to={homePathForUserType(profile?.user_type)} replace />
  }

  return <Outlet />
}

export function RequireStaffRole() {
  return <RequireUserTypes allow={['staff']} />
}

export function RequireDriverRole() {
  return <RequireUserTypes allow={['driver']} />
}

export function RequireDispatcherRole() {
  return <RequireUserTypes allow={['dispatcher', 'staff']} />
}

export function RequireEncoderRole() {
  return <RequireUserTypes allow={['encoder', 'staff']} />
}

export function RequireMemberRole() {
  // A driver is also a member, so drivers get every member page too
  return <RequireUserTypes allow={['member', 'driver']} />
}