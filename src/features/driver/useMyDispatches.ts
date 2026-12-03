import { useQuery } from '@tanstack/react-query'
import { relationOne } from '@/lib/supabaseRelation'
import { supabase } from '@/lib/supabase'

export type MyDispatch = {
  id: string
  dispatch_number: string
  status: string
  passenger_count: number | null
  scheduled_departure: string
  actual_departure: string | null
  actual_arrival: string | null
  origin: string | null
  destination: string | null
  vehicles: { plate_number: string; model: string | null } | null
  routes: { name: string } | null
}

/** The driver's own dispatches (row level security already limits this to the signed-in driver) */
export function useMyDispatches(driverId: string | undefined) {
  return useQuery({
    queryKey: ['my-dispatches', driverId],
    enabled: Boolean(driverId),
    refetchInterval: 30000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('dispatches')
        .select(
          'id, dispatch_number, status, passenger_count, scheduled_departure, actual_departure, actual_arrival, origin, destination, vehicles(plate_number, model), routes(name)',
        )
        .eq('driver_id', driverId!)
        .order('scheduled_departure', { ascending: false })
        .limit(200)
      if (error) throw error
      return (data ?? []).map((row) => {
        const r = row as Omit<MyDispatch, 'vehicles' | 'routes'> & {
          vehicles: MyDispatch['vehicles'] | NonNullable<MyDispatch['vehicles']>[]
          routes: MyDispatch['routes'] | NonNullable<MyDispatch['routes']>[]
        }
        return { ...r, vehicles: relationOne(r.vehicles), routes: relationOne(r.routes) } as MyDispatch
      })
    },
  })
}

export function statusVariant(status: string): 'warning' | 'success' | 'info' | 'default' {
  if (status === 'ongoing') return 'warning'
  if (status === 'completed') return 'success'
  if (status === 'scheduled') return 'info'
  return 'default'
}

/** Totals used on the driver's home and trips pages */
export function localDayKey(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

export function summarizeTrips(rows: MyDispatch[], now = new Date()) {
  const day = localDayKey(now)
  const month = day.slice(0, 7)
  const dayOf = (r: MyDispatch) => localDayKey(new Date(r.scheduled_departure))
  const inMonth = rows.filter((r) => dayOf(r).slice(0, 7) === month)
  return {
    tripsToday: rows.filter((r) => dayOf(r) === day && r.status !== 'cancelled').length,
    completedThisMonth: inMonth.filter((r) => r.status === 'completed').length,
    passengersThisMonth: inMonth.reduce((s, r) => s + (r.passenger_count ?? 0), 0),
    upcoming: rows.filter((r) => r.status === 'scheduled').length,
  }
}
