import { useQuery } from '@tanstack/react-query'
import { useAuth } from '@/features/auth/AuthProvider'
import type { DriverQrInfo } from '@/features/encoder/DriverQrSheet'
import { supabase } from '@/lib/supabase'

/**
 * The signed-in driver's own record. Resolved on the server by login, or by the member the driver is linked to.
 * `driver` is null when fleet staff have not created the driver profile yet.
 */
export function useMyDriver() {
  const { profile } = useAuth()
  const query = useQuery({
    queryKey: ['my-driver', profile?.id],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_driver_qr')
      if (error) {
        if (/driver not found/i.test(error.message)) return null
        throw error
      }
      return data as DriverQrInfo
    },
    enabled: Boolean(profile?.id),
  })
  return { driver: query.data ?? null, isLoading: query.isLoading, error: query.error as Error | null }
}
