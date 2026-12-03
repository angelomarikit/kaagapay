import { useQuery } from '@tanstack/react-query'
import { useAuth } from '@/features/auth/AuthProvider'
import type { DriverQrInfo } from '@/features/encoder/DriverQrSheet'
import { supabase } from '@/lib/supabase'

type DriverRow = {
  id: string
  full_name: string
  license_number: string | null
  contact_number: string | null
  status: string
  qr_code: string
  member_id: string | null
}

/**
 * The signed-in driver's own record. RLS matches by login or linked member (migration 035).
 * Returns null cleanly (HTTP 200) when fleet staff have not created the driver profile yet,
 * avoiding a 400 from the RPC on unlinked logins or during logout/login transitions.
 */
export function useMyDriver() {
  const { session, profile } = useAuth()
  const query = useQuery({
    queryKey: ['my-driver', profile?.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('drivers')
        .select('id, full_name, license_number, contact_number, status, qr_code, member_id')
        .limit(1)
        .maybeSingle()
      if (error) throw error
      if (!data) return null
      const row = data as DriverRow
      return {
        driver_id: row.id,
        full_name: row.full_name,
        license_number: row.license_number,
        contact_number: row.contact_number,
        status: row.status,
        qr_code: row.qr_code,
        member_id: row.member_id,
      } satisfies DriverQrInfo
    },
    enabled: Boolean(session && profile?.id && profile.user_type === 'driver'),
  })
  return { driver: query.data ?? null, isLoading: query.isLoading, error: query.error as Error | null }
}
