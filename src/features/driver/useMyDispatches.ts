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

export type MyDailyTrip = {
  id: string
  dispatch_id: string
  trip_date: string
  trip_count: number
  notes: string | null
  dispatches: {
    dispatch_number: string
    origin: string | null
    destination: string | null
    routes: { name: string } | null
    vehicles: { plate_number: string; model: string | null } | null
  } | null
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
        .order('created_at', { ascending: false })
        .limit(50)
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

/** Daily trip counts for the signed-in driver's dispatches */
export function useMyDailyTrips(driverId: string | undefined) {
  return useQuery({
    queryKey: ['my-daily-trips', driverId],
    enabled: Boolean(driverId),
    refetchInterval: 30000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('dispatch_daily_trips')
        .select('id, dispatch_id, trip_date, trip_count, notes, dispatches(dispatch_number, origin, destination, routes(name), vehicles(plate_number, model))')
        .order('trip_date', { ascending: false })
        .limit(365)
      if (error) return [] as MyDailyTrip[]
      return (data ?? []).map((row) => {
        const raw = row as Record<string, unknown>
        const disp = relationOne(raw.dispatches as Record<string, unknown> | Record<string, unknown>[] | null)
        return {
          id: String(raw.id),
          dispatch_id: String(raw.dispatch_id),
          trip_date: String(raw.trip_date),
          trip_count: Number(raw.trip_count ?? 0),
          notes: (raw.notes as string | null) ?? null,
          dispatches: disp
            ? {
                dispatch_number: String(disp.dispatch_number ?? ''),
                origin: (disp.origin as string | null) ?? null,
                destination: (disp.destination as string | null) ?? null,
                routes: relationOne(disp.routes as { name: string } | { name: string }[] | null),
                vehicles: relationOne(
                  disp.vehicles as { plate_number: string; model: string | null } | { plate_number: string; model: string | null }[] | null,
                ),
              }
            : null,
        } satisfies MyDailyTrip
      })
    },
  })
}

export function statusVariant(status: string): 'warning' | 'success' | 'info' | 'default' {
  if (status === 'ongoing') return 'success'
  if (status === 'completed') return 'success'
  if (status === 'scheduled') return 'info'
  return 'default'
}

export function localDayKey(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

export function summarizeDailyTrips(dailyRows: MyDailyTrip[], now = new Date()) {
  const today = localDayKey(now)
  const month = today.slice(0, 7)
  const tripsToday = dailyRows.filter((r) => r.trip_date === today).reduce((s, r) => s + r.trip_count, 0)
  const tripsThisMonth = dailyRows.filter((r) => r.trip_date.slice(0, 7) === month).reduce((s, r) => s + r.trip_count, 0)
  const activeDaysThisMonth = dailyRows.filter((r) => r.trip_date.slice(0, 7) === month && r.trip_count > 0).length
  const totalAllTime = dailyRows.reduce((s, r) => s + r.trip_count, 0)
  return { tripsToday, tripsThisMonth, activeDaysThisMonth, totalAllTime }
}
