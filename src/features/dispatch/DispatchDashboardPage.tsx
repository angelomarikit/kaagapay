import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Calendar, CalendarClock, Pencil, Plus, ScanLine, Trash2, Truck } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { KpiCard } from '@/components/shared/KpiCard'
import { PageHeader } from '@/components/shared/PageHeader'
import { useAuth } from '@/features/auth/AuthProvider'
import { supabase } from '@/lib/supabase'
import { formatDispatchRoute, mergeLocations } from '@/lib/dispatchLocation'
import { relationOne } from '@/lib/supabaseRelation'
import { LocationInput } from '@/features/dispatch/LocationInput'

function localDateKey(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

function startOfWeekKey(now: Date): string {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const day = d.getDay()
  const diff = day === 0 ? 6 : day - 1 // Monday start
  d.setDate(d.getDate() - diff)
  return localDateKey(d)
}

function startOfMonthKey(now: Date): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`
}

type SummaryDispatch = {
  id: string
  dispatch_number: string
  vehicle_id: string | null
  vehicle_plate: string | null
  vehicle_model: string | null
  driver_id: string | null
  driver_name: string | null
  route_id: string | null
  route_name: string | null
  origin: string | null
  destination: string | null
  status: string
  trips_in_range: number
  trips_today: number
  last_trip_at: string | null
}

type TripSummaryPayload = {
  from: string
  to: string
  today: string
  trips_in_range: number
  trips_today: number
  active_dispatches: number
  scans_today: number
  dispatches: SummaryDispatch[]
}

type DailyLogRow = {
  id: string
  dispatch_id: string
  trip_date: string
  trip_count: number
  notes: string | null
  updated_at: string
  dispatches: {
    dispatch_number: string
    origin: string | null
    destination: string | null
    routes: { name: string } | null
    vehicles: { plate_number: string; model: string | null } | null
    drivers: { full_name: string } | null
  } | null
}

export function DispatchDashboardPage() {
  const qc = useQueryClient()
  const { profile } = useAuth()
  const isStaff = profile?.user_type === 'staff'

  const [todayKey] = useState(() => localDateKey(new Date()))
  const [fromDate, setFromDate] = useState(() => localDateKey(new Date()))
  const [toDate, setToDate] = useState(() => localDateKey(new Date()))

  const [showForm, setShowForm] = useState(false)
  const [vehicleId, setVehicleId] = useState('')
  const [driverId, setDriverId] = useState('')
  const [routeId, setRouteId] = useState('')
  const [origin, setOrigin] = useState('')
  const [destination, setDestination] = useState('')
  const [formError, setFormError] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)

  const [editing, setEditing] = useState<{
    dispatchId: string
    dispatchNumber: string
    driverName: string
    tripDate: string
    tripCount: string
    reason: string
  } | null>(null)

  const rangeFrom = fromDate <= toDate ? fromDate : toDate
  const rangeTo = fromDate <= toDate ? toDate : fromDate

  const { data: summary, error: summaryError } = useQuery({
    queryKey: ['dispatch-trip-summary', rangeFrom, rangeTo],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('dispatch_trip_summary', {
        p_from: rangeFrom,
        p_to: rangeTo,
      })
      if (error) throw error
      return data as TripSummaryPayload
    },
  })

  const { data: dailyLogs = [] } = useQuery({
    queryKey: ['dispatch-daily-logs', rangeFrom, rangeTo],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('dispatch_daily_trips')
        .select(
          'id, dispatch_id, trip_date, trip_count, notes, updated_at, dispatches(dispatch_number, origin, destination, routes(name), vehicles(plate_number, model), drivers(full_name))',
        )
        .gte('trip_date', rangeFrom)
        .lte('trip_date', rangeTo)
        .order('trip_date', { ascending: false })
        .order('updated_at', { ascending: false })
        .limit(200)
      if (error) return [] as DailyLogRow[]
      return (data ?? []).map((row) => {
        const raw = row as Record<string, unknown>
        const disp = relationOne(raw.dispatches as Record<string, unknown> | Record<string, unknown>[] | null)
        return {
          id: String(raw.id),
          dispatch_id: String(raw.dispatch_id),
          trip_date: String(raw.trip_date),
          trip_count: Number(raw.trip_count ?? 0),
          notes: (raw.notes as string | null) ?? null,
          updated_at: String(raw.updated_at),
          dispatches: disp
            ? {
                dispatch_number: String(disp.dispatch_number ?? ''),
                origin: (disp.origin as string | null) ?? null,
                destination: (disp.destination as string | null) ?? null,
                routes: relationOne(disp.routes as { name: string } | { name: string }[] | null),
                vehicles: relationOne(
                  disp.vehicles as { plate_number: string; model: string | null } | { plate_number: string; model: string | null }[] | null,
                ),
                drivers: relationOne(disp.drivers as { full_name: string } | { full_name: string }[] | null),
              }
            : null,
        } satisfies DailyLogRow
      })
    },
  })

  const { data: vehicles = [] } = useQuery({
    queryKey: ['vehicles', 'dispatch'],
    queryFn: async () => {
      const { data, error } = await supabase.from('vehicles').select('id, plate_number, model, status').eq('status', 'available')
      if (error) throw error
      return data as { id: string; plate_number: string; model: string | null; status: string }[]
    },
  })

  const { data: drivers = [] } = useQuery({
    queryKey: ['drivers'],
    queryFn: async () => {
      const { data, error } = await supabase.from('drivers').select('id, full_name, status').eq('status', 'available')
      if (error) throw error
      return data as { id: string; full_name: string; status: string }[]
    },
  })

  const { data: routes = [] } = useQuery({
    queryKey: ['routes'],
    queryFn: async () => {
      const { data, error } = await supabase.from('routes').select('id, name, origin, destination').eq('is_active', true)
      if (error) throw error
      return data as { id: string; name: string; origin: string | null; destination: string | null }[]
    },
  })

  const { data: locationNames = [] } = useQuery({
    queryKey: ['dispatch-locations'],
    queryFn: async () => {
      const { data, error } = await supabase.from('dispatch_locations').select('name').eq('is_active', true)
      if (error) return [] as string[]
      return (data as { name: string }[]).map((r) => r.name)
    },
  })
  const locationOptions = mergeLocations(locationNames)

  function pickRoute(id: string) {
    setRouteId(id)
    const r = routes.find((x) => x.id === id)
    if (r) {
      setOrigin((o) => o || r.origin || '')
      setDestination((d) => d || r.destination || '')
    }
  }

  function applyPreset(preset: 'today' | 'week' | 'month') {
    const now = new Date()
    const end = localDateKey(now)
    if (preset === 'today') {
      setFromDate(end)
      setToDate(end)
    } else if (preset === 'week') {
      setFromDate(startOfWeekKey(now))
      setToDate(end)
    } else {
      setFromDate(startOfMonthKey(now))
      setToDate(end)
    }
  }

  function invalidateAll() {
    qc.invalidateQueries({ queryKey: ['dispatch-trip-summary'] })
    qc.invalidateQueries({ queryKey: ['dispatch-daily-logs'] })
    qc.invalidateQueries({ queryKey: ['dispatches'] })
    qc.invalidateQueries({ queryKey: ['dispatch-boarding-stats'] })
    qc.invalidateQueries({ queryKey: ['dashboard-stats'] })
  }

  const createDispatch = useMutation({
    mutationFn: async () => {
      if (!vehicleId || !driverId) throw new Error('Vehicle and driver are required.')
      if (!origin.trim() && !destination.trim() && !routeId) {
        throw new Error('Choose where this dispatch works: a Cavite location, a place you type, or a saved route.')
      }
      const { data, error } = await supabase.rpc('create_dispatch', {
        payload: {
          vehicle_id: vehicleId,
          driver_id: driverId,
          route_id: routeId || null,
          origin: origin.trim() || null,
          destination: destination.trim() || null,
        },
      })
      if (error) throw error
      return data as { dispatch_number?: string }
    },
    onSuccess: () => {
      setFormError(null)
      setActionError(null)
      setShowForm(false)
      setVehicleId('')
      setDriverId('')
      setRouteId('')
      setOrigin('')
      setDestination('')
      qc.invalidateQueries({ queryKey: ['dispatch-locations'] })
      invalidateAll()
    },
    onError: (e: Error) => setFormError(e.message),
  })

  const saveDailyTrips = useMutation({
    mutationFn: async () => {
      if (!editing) return
      const parsed = Number.parseInt(editing.tripCount, 10)
      if (!Number.isFinite(parsed) || parsed < 0) throw new Error('Enter a valid non-negative trip count.')
      const { error } = await supabase.rpc('set_dispatch_daily_trips', {
        p_dispatch_id: editing.dispatchId,
        p_trip_date: editing.tripDate,
        p_trip_count: parsed,
        p_reason: editing.reason.trim() || null,
      })
      if (error) throw error
    },
    onSuccess: () => {
      setActionError(null)
      setEditing(null)
      invalidateAll()
    },
    onError: (e: Error) => setActionError(e.message),
  })

  const deleteDispatch = useMutation({
    mutationFn: async (dispatchId: string) => {
      const { error } = await supabase.rpc('delete_dispatch', { p_dispatch_id: dispatchId })
      if (error) throw error
    },
    onSuccess: () => {
      setActionError(null)
      invalidateAll()
    },
    onError: (e: Error) => setActionError(e.message),
  })

  const dispatches = summary?.dispatches ?? []

  return (
    <div>
      <PageHeader
        title="Dispatch & Trips"
        description="Assign each driver and vehicle to their regular destination once, then track daily trips by QR scan or date range."
        icon={<CalendarClock className="h-7 w-7" />}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline">
              <Link to="/dispatcher">
                <ScanLine className="h-4 w-4" />
                QR Trip Scanner
              </Link>
            </Button>
            <Button onClick={() => setShowForm((v) => !v)}>
              <Plus className="h-4 w-4" />
              Create Dispatch
            </Button>
          </div>
        }
      />

      {summaryError ? (
        <p className="mb-4 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {(summaryError as Error).message}
        </p>
      ) : null}
      {actionError ? (
        <p className="mb-4 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{actionError}</p>
      ) : null}

      {/* Time range calendar bar */}
      <Card className="mb-6">
        <CardContent className="flex flex-wrap items-end justify-between gap-4 pt-5">
          <div className="flex flex-wrap items-end gap-3">
            <div>
              <Label htmlFor="trip-from" className="text-xs text-slate-600">
                From date
              </Label>
              <Input
                id="trip-from"
                type="date"
                className="mt-1 w-44"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="trip-to" className="text-xs text-slate-600">
                To date
              </Label>
              <Input
                id="trip-to"
                type="date"
                className="mt-1 w-44"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
              />
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" variant={rangeFrom === todayKey && rangeTo === todayKey ? 'default' : 'outline'} onClick={() => applyPreset('today')}>
              Today
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={() => applyPreset('week')}>
              This Week
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={() => applyPreset('month')}>
              This Month
            </Button>
          </div>
        </CardContent>
      </Card>

      {showForm ? (
        <Card className="mb-6">
          <CardHeader>
            <CardTitle>New default dispatch</CardTitle>
            <p className="text-xs text-slate-500">
              Assign a driver and vehicle to their regular destination. No scheduled departure is needed — every dispatcher QR scan adds +1 trip for that day.
            </p>
          </CardHeader>
          <CardContent className="grid gap-4 md:grid-cols-2">
            <div>
              <Label>Vehicle</Label>
              <select
                className="mt-1 flex h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm"
                value={vehicleId}
                onChange={(e) => setVehicleId(e.target.value)}
              >
                <option value="">Select vehicle…</option>
                {vehicles.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.plate_number} {v.model ? `— ${v.model}` : ''}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label>Driver</Label>
              <select
                className="mt-1 flex h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm"
                value={driverId}
                onChange={(e) => setDriverId(e.target.value)}
              >
                <option value="">Select driver…</option>
                {drivers.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.full_name}
                  </option>
                ))}
              </select>
            </div>
            <div className="md:col-span-2">
              <p className="text-sm font-medium text-navy">Regular route / destination</p>
              <p className="text-xs text-slate-500">
                Pick a Cavite city or municipality from the list, or type any place yourself. Places you type are remembered for next time.
              </p>
            </div>
            <LocationInput label="From (origin)" value={origin} onChange={setOrigin} options={locationOptions} />
            <LocationInput label="To (destination)" value={destination} onChange={setDestination} options={locationOptions} />
            <div className="md:col-span-2">
              <Label>Saved route (optional)</Label>
              <select
                className="mt-1 flex h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm"
                value={routeId}
                onChange={(e) => pickRoute(e.target.value)}
              >
                <option value="">No saved route</option>
                {routes.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            </div>
            {formError ? <p className="text-sm text-red-600 md:col-span-2">{formError}</p> : null}
            <div className="flex gap-2 md:col-span-2">
              <Button onClick={() => createDispatch.mutate()} disabled={createDispatch.isPending}>
                Save default dispatch
              </Button>
              <Button variant="outline" onClick={() => setShowForm(false)}>
                Cancel
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : null}

      {editing ? (
        <Card className="mb-6 border-brand-blue/40 bg-blue-50/30">
          <CardHeader>
            <CardTitle className="text-base">
              Edit trips — {editing.driverName} ({editing.dispatchNumber})
            </CardTitle>
            <p className="text-xs text-slate-600">
              Use this to correct a missed QR scan or double scan. Every change is recorded in the audit log.
            </p>
          </CardHeader>
          <CardContent className="grid gap-4 md:grid-cols-3">
            <div>
              <Label htmlFor="edit-trip-date">Date</Label>
              <Input
                id="edit-trip-date"
                type="date"
                className="mt-1 bg-white"
                value={editing.tripDate}
                onChange={(e) => setEditing({ ...editing, tripDate: e.target.value })}
              />
            </div>
            <div>
              <Label htmlFor="edit-trip-count">Number of trips</Label>
              <Input
                id="edit-trip-count"
                type="number"
                min={0}
                max={500}
                className="mt-1 bg-white"
                value={editing.tripCount}
                onChange={(e) => setEditing({ ...editing, tripCount: e.target.value })}
              />
            </div>
            <div>
              <Label htmlFor="edit-trip-reason">Reason (optional)</Label>
              <Input
                id="edit-trip-reason"
                className="mt-1 bg-white"
                placeholder="e.g. Missed QR scan at terminal"
                value={editing.reason}
                onChange={(e) => setEditing({ ...editing, reason: e.target.value })}
              />
            </div>
            <div className="flex gap-2 md:col-span-3">
              <Button onClick={() => saveDailyTrips.mutate()} disabled={saveDailyTrips.isPending}>
                Save trip count
              </Button>
              <Button variant="outline" onClick={() => setEditing(null)}>
                Cancel
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : null}

      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard
          label={rangeFrom === rangeTo ? `Trips (${rangeFrom})` : `Trips (${rangeFrom} to ${rangeTo})`}
          value={String(summary?.trips_in_range ?? 0)}
          icon={Calendar}
        />
        <KpiCard label="Trips today" value={String(summary?.trips_today ?? 0)} icon={CalendarClock} iconClassName="bg-green-50 text-green-700" />
        <KpiCard label="Active dispatches" value={String(summary?.active_dispatches ?? 0)} icon={Truck} iconClassName="bg-amber-50 text-amber-700" />
        <KpiCard label="QR scans today" value={String(summary?.scans_today ?? 0)} icon={ScanLine} iconClassName="bg-purple-50 text-purple-700" />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Active default dispatches</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto p-0">
          <table className="w-full text-sm">
            <thead className="bg-slate-50">
              <tr>
                <th className="px-4 py-3 text-left">Dispatch No.</th>
                <th className="px-4 py-3 text-left">Route / Destination</th>
                <th className="px-4 py-3 text-left">Vehicle</th>
                <th className="px-4 py-3 text-left">Driver</th>
                <th className="px-4 py-3 text-right">Trips (selected range)</th>
                <th className="px-4 py-3 text-right">Trips today</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {dispatches.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-6 text-slate-500">
                    No active dispatches yet. Click <strong>Create Dispatch</strong> to assign a driver and vehicle to their regular destination.
                  </td>
                </tr>
              ) : (
                dispatches.map((r) => (
                  <tr key={r.id} className="border-t">
                    <td className="px-4 py-3 font-medium text-brand-blue">{r.dispatch_number}</td>
                    <td className="px-4 py-3">
                      {formatDispatchRoute({
                        origin: r.origin,
                        destination: r.destination,
                        routes: r.route_name ? { name: r.route_name } : null,
                      })}
                    </td>
                    <td className="px-4 py-3">
                      {r.vehicle_plate ?? '—'}
                      {r.vehicle_model ? <span className="text-slate-500"> · {r.vehicle_model}</span> : null}
                    </td>
                    <td className="px-4 py-3 font-medium text-navy">{r.driver_name ?? '—'}</td>
                    <td className="px-4 py-3 text-right">
                      <Badge variant="info">{r.trips_in_range}</Badge>
                    </td>
                    <td className="px-4 py-3 text-right font-semibold text-brand-blue">{r.trips_today}</td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex justify-end gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            setEditing({
                              dispatchId: r.id,
                              dispatchNumber: r.dispatch_number,
                              driverName: r.driver_name ?? 'Driver',
                              tripDate: rangeTo,
                              tripCount: String(rangeFrom === rangeTo ? r.trips_in_range : r.trips_today),
                              reason: '',
                            })
                          }
                        >
                          <Pencil className="mr-1 h-3.5 w-3.5" />
                          Edit trips
                        </Button>
                        {isStaff ? (
                          <Button
                            size="sm"
                            variant="outline"
                            className="border-red-200 text-red-700 hover:bg-red-50"
                            disabled={deleteDispatch.isPending}
                            onClick={() => {
                              if (
                                window.confirm(
                                  `Delete dispatch ${r.dispatch_number} (${r.driver_name ?? 'Driver'} · ${r.vehicle_plate ?? 'Vehicle'})? Its trip history for this dispatch will also be removed.`,
                                )
                              ) {
                                deleteDispatch.mutate(r.id)
                              }
                            }}
                          >
                            <Trash2 className="mr-1 h-3.5 w-3.5" />
                            Delete
                          </Button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </CardContent>
      </Card>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle>
            Daily trip log ({rangeFrom === rangeTo ? rangeFrom : `${rangeFrom} to ${rangeTo}`})
          </CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto p-0">
          <table className="w-full text-sm">
            <thead className="bg-slate-50">
              <tr>
                <th className="px-4 py-3 text-left">Date</th>
                <th className="px-4 py-3 text-left">Dispatch</th>
                <th className="px-4 py-3 text-left">Driver</th>
                <th className="px-4 py-3 text-left">Vehicle</th>
                <th className="px-4 py-3 text-left">Route / Destination</th>
                <th className="px-4 py-3 text-right">Trips</th>
                <th className="px-4 py-3 text-left">Note</th>
                <th className="px-4 py-3 text-right">Edit</th>
              </tr>
            </thead>
            <tbody>
              {dailyLogs.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-6 text-slate-500">
                    No trips logged in this date range yet. Scan a driver QR or click <strong>Edit trips</strong> above to log trips.
                  </td>
                </tr>
              ) : (
                dailyLogs.map((row) => (
                  <tr key={row.id} className="border-t">
                    <td className="px-4 py-3 font-medium">{row.trip_date}</td>
                    <td className="px-4 py-3 text-brand-blue">{row.dispatches?.dispatch_number ?? '—'}</td>
                    <td className="px-4 py-3">{row.dispatches?.drivers?.full_name ?? '—'}</td>
                    <td className="px-4 py-3">{row.dispatches?.vehicles?.plate_number ?? '—'}</td>
                    <td className="px-4 py-3">{row.dispatches ? formatDispatchRoute(row.dispatches) : '—'}</td>
                    <td className="px-4 py-3 text-right font-semibold text-navy">{row.trip_count}</td>
                    <td className="px-4 py-3 text-xs text-slate-600">{row.notes ?? '—'}</td>
                    <td className="px-4 py-3 text-right">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          setEditing({
                            dispatchId: row.dispatch_id,
                            dispatchNumber: row.dispatches?.dispatch_number ?? '',
                            driverName: row.dispatches?.drivers?.full_name ?? 'Driver',
                            tripDate: row.trip_date,
                            tripCount: String(row.trip_count),
                            reason: row.notes ?? '',
                          })
                        }
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </div>
  )
}
