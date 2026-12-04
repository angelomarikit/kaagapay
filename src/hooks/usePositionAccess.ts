import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useAuth } from '@/features/auth/AuthProvider'
import { ALL_MODULE_KEYS, moduleForAdminPath, type AccessModuleKey } from '@/lib/positionAccess'
import { supabase } from '@/lib/supabase'

type PositionAccessPayload = {
  unrestricted: boolean
  positions: string[]
  modules: AccessModuleKey[]
}

/**
 * Loads the signed-in staff user's allowed Admin Portal modules based on their active
 * cooperative officer/position(s). Super admins with no assigned position receive full access.
 * If migration 036 has not been applied yet, safely falls back to unrestricted for staff.
 */
export function usePositionAccess() {
  const { session, profile } = useAuth()
  const isStaff = profile?.user_type === 'staff'

  const query = useQuery({
    queryKey: ['my-position-access', profile?.id, profile?.member_id],
    enabled: Boolean(session && isStaff),
    staleTime: 60_000,
    queryFn: async (): Promise<PositionAccessPayload> => {
      const { data, error } = await supabase.rpc('my_position_access')
      if (error) {
        // Before migration 036 is applied on live DB, keep staff working smoothly.
        if (/my_position_access|does not exist|schema cache/i.test(error.message)) {
          return { unrestricted: true, positions: [], modules: ALL_MODULE_KEYS }
        }
        throw error
      }
      const row = data as Partial<PositionAccessPayload> | null
      return {
        unrestricted: Boolean(row?.unrestricted),
        positions: Array.isArray(row?.positions) ? row!.positions : [],
        modules: Array.isArray(row?.modules) ? row!.modules : [],
      }
    },
  })

  const allowedSet = useMemo(() => {
    if (!isStaff) return new Set<AccessModuleKey>()
    if (!query.data || query.data.unrestricted) return new Set<AccessModuleKey>(ALL_MODULE_KEYS)
    return new Set<AccessModuleKey>(query.data.modules)
  }, [isStaff, query.data])

  const canAccessModule = (moduleKey: AccessModuleKey | null) => {
    if (!moduleKey) return true
    return allowedSet.has(moduleKey)
  }

  const canAccessPath = (pathname: string) => canAccessModule(moduleForAdminPath(pathname))

  return {
    isLoading: query.isLoading,
    unrestricted: query.data?.unrestricted ?? true,
    positions: query.data?.positions ?? [],
    allowedModules: allowedSet,
    canAccessModule,
    canAccessPath,
  }
}
