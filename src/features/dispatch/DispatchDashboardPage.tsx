import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CalendarClock, Plus, ScanLine } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { KpiCard } from '@/components/shared/KpiCard'
import { PageHeader } from '@/components/shared/PageHeader'
import { supabase } from '@/lib/supabase'
import { formatDispatchRoute, mergeLocations } from '@/lib/dispatchLocation'
import { LocationInput } from '@/features/dispatch/LocationInput'

export function DispatchDashboardPage() {
  const qc = useQueryClient()
  const [showForm, setShowForm] = useState(false)
  const [vehicleId, setVehicleId] = useState('')
  const [driverId, setDriverId] = useState('')
  const [routeId, setRouteId] = useState('')
  const [origin, setOrigin] = useState('')
  const [destination, setDestination] = useState('')
  const [departure, setDeparture] = useState('')
  const [formError, setFormError] = useState<string | null>(null)

  const { data = [], error: listError } = useQuery({
    queryKey: ['dispatches'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('dispatches')
        .select('*, vehicles(plate_number, model), drivers(full_name), routes(name)')
        .order('scheduled_departure', { ascending: false })
        .limit(20)
      if (error) throw error
      return data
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
      // before migration 035 the table does not exist; the built-in Cavite list still works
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

  const { data: tripRecords = [] } = useQuery({
    queryKey: ['trip-records'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('trip_records')
        .select('*, dispatches(dispatch_number, origin, destination, routes(name))')
        .order('completed_at', { ascending: false })
        .limit(30)
      if (error) throw error
      return data
    },
  })

  const todayKey = new Date().toISOString().slice(0, 10)

  const { data: boardingStats } = useQuery({
    queryKey: ['dispatch-boarding-stats', todayKey],
    queryFn: async () => {
      const { data: statsData, error } = await supabase.rpc('dispatch_boarding_stats', { p_day: todayKey })
      if (error) throw error
      return statsData as { scans_today: number; passengers_boarded_today: number }
    },
  })

  const stats = {
    today: data.filter((d) => (d as { scheduled_departure: string }).scheduled_departure?.slice(0, 10) === todayKey).length,
    completed: data.filter((d) => (d as { status: string }).status === 'completed').length,
    ongoing: data.filter((d) => (d as { status: string }).status === 'ongoing').length,
    scheduled: data.filter((d) => (d as { status: string }).status === 'scheduled').length,
    boarded: boardingStats?.passengers_boarded_today ?? 0,
    scans: boardingStats?.scans_today ?? 0,
  }

  const createDispatch = useMutation({
    mutationFn: async () => {
      if (!vehicleId || !driverId || !departure) throw new Error('Vehicle, driver, and departure are required.')
      if (!origin.trim() && !destination.trim() && !routeId) {
        throw new Error('Choose where this dispatch will work: a Cavite location, a place you type, or a saved route.')
      }
      const { data, error } = await supabase.rpc('create_dispatch', {
        payload: {
          vehicle_id: vehicleId,
          driver_id: driverId,
          route_id: routeId || null,
          origin: origin.trim() || null,
          destination: destination.trim() || null,
          scheduled_departure: new Date(departure).toISOString(),
        },
      })
      if (error) throw error
      return data as { dispatch_number?: string }
    },
    onSuccess: () => {
      setFormError(null)
      setShowForm(false)
      setVehicleId('')
      setDriverId('')
      setRouteId('')
      setOrigin('')
      setDestination('')
      setDeparture('')
      qc.invalidateQueries({ queryKey: ['dispatch-locations'] })
      qc.invalidateQueries({ queryKey: ['dispatches'] })
      qc.invalidateQueries({ queryKey: ['dashboard-stats'] })
    },
    onError: (e: Error) => setFormError(e.message),
  })

  const startTrip = useMutation({
    mutationFn: async (dispatchId: string) => {
      const { error } = await supabase
        .from('dispatches')
        .update({ status: 'ongoing', actual_departure: new Date().toISOString() })
        .eq('id', dispatchId)
        .eq('status', 'scheduled')
      if (error) throw error
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['dispatches'] }),
  })

  const completeTrip = useMutation({
    mutationFn: async (dispatchId: string) => {
      const tripNo = `TRP-${new Date().getFullYear()}-${String(Date.now()).slice(-6)}`
      const now = new Date().toISOString()
      const { error: dErr } = await supabase
        .from('dispatches')
        .update({ status: 'completed', actual_arrival: now })
        .eq('id', dispatchId)
      if (dErr) throw dErr
      const { error: tErr } = await supabase.from('trip_records').upsert(
        {
          dispatch_id: dispatchId,
          trip_number: tripNo,
          completed_at: now,
        },
        { onConflict: 'dispatch_id' },
      )
      if (tErr) throw tErr
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['dispatches'] })
      qc.invalidateQueries({ queryKey: ['trip-records'] })
    },
  })

  return (
    <div>
      <PageHeader
        title="Dispatch & Trips"
        description="Schedule dispatches, run trips, and review completed trip records — under Transport & Fleet."
        icon={<CalendarClock className="h-7 w-7" />}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline">
              <Link to="/dispatcher">
                <ScanLine className="h-4 w-4" />
                Boarding scanner
              </Link>
            </Button>
            <Button onClick={() => setShowForm((v) => !v)}>
              <Plus className="h-4 w-4" />
              Create Dispatch
            </Button>
          </div>
        }
      />
      {listError ? <p className="mb-4 text-sm text-red-600">{(listError as Error).message}</p> : null}

      {showForm ? (
        <Card className="mb-6">
          <CardHeader>
            <CardTitle>New dispatch</CardTitle>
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
              <p className="text-sm font-medium text-navy">Where will this dispatch work?</p>
              <p className="text-xs text-slate-500">
                Pick a Cavite city or municipality from the list, or type any place yourself (a barangay, terminal or landmark).
                Places you type are remembered for next time.
              </p>
            </div>
            <LocationInput label="From (origin)" value={origin} onChange={setOrigin} options={locationOptions} />
            <LocationInput label="To (destination)" value={destination} onChange={setDestination} options={locationOptions} />
            <div>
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
            <div>
              <Label>Scheduled departure</Label>
              <Input type="datetime-local" className="mt-1" value={departure} onChange={(e) => setDeparture(e.target.value)} />
            </div>
            {formError ? <p className="text-sm text-red-600 md:col-span-2">{formError}</p> : null}
            <div className="flex gap-2 md:col-span-2">
              <Button onClick={() => createDispatch.mutate()} disabled={createDispatch.isPending}>
                Save dispatch
              </Button>
              <Button variant="outline" onClick={() => setShowForm(false)}>
                Cancel
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : null}

      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <KpiCard label="Today's Trips" value={String(stats.today)} icon={CalendarClock} />
        <KpiCard label="QR scans today" value={String(stats.scans)} icon={ScanLine} />
        <KpiCard label="Passengers counted" value={String(stats.boarded)} icon={ScanLine} iconClassName="bg-green-50 text-green-700" />
        <KpiCard label="Completed" value={String(stats.completed)} icon={CalendarClock} iconClassName="bg-green-50 text-green-700" />
        <KpiCard label="Ongoing" value={String(stats.ongoing)} icon={CalendarClock} iconClassName="bg-amber-50 text-amber-700" />
        <KpiCard label="Scheduled" value={String(stats.scheduled)} icon={CalendarClock} iconClassName="bg-purple-50 text-purple-700" />
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Dispatches</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto p-0">
          <table className="w-full text-sm">
            <thead className="bg-slate-50">
              <tr>
                <th className="px-4 py-3 text-left">Dispatch No.</th>
                <th className="px-4 py-3 text-left">Route</th>
                <th className="px-4 py-3 text-left">Vehicle</th>
                <th className="px-4 py-3 text-left">Driver</th>
                <th className="px-4 py-3 text-left">Passengers</th>
                <th className="px-4 py-3 text-left">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {data.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-6 text-slate-500">
                    No dispatches yet. Add vehicles, drivers, and routes (seed 014), then create a dispatch.
                  </td>
                </tr>
              ) : (
                data.map((row) => {
                  const r = row as {
                    id: string
                    dispatch_number: string
                    status: string
                    passenger_count: number | null
                    vehicles: { plate_number: string; model: string | null } | null
                    drivers: { full_name: string } | null
                    routes: { name: string } | null
                    origin: string | null
                    destination: string | null
                  }
                  return (
                    <tr key={r.id} className="border-t">
                      <td className="px-4 py-3 text-brand-blue">{r.dispatch_number}</td>
                      <td className="px-4 py-3">{formatDispatchRoute(r)}</td>
                      <td className="px-4 py-3">
                        {r.vehicles?.model} ({r.vehicles?.plate_number})
                      </td>
                      <td className="px-4 py-3">{r.drivers?.full_name}</td>
                      <td className="px-4 py-3 font-medium text-brand-blue">{r.passenger_count ?? 0}</td>
                      <td className="px-4 py-3">
                        <Badge variant={r.status === 'ongoing' ? 'warning' : r.status === 'completed' ? 'success' : 'info'}>
                          {r.status}
                        </Badge>
                      </td>
                      <td className="space-x-2 px-4 py-3 text-right">
                        {r.status === 'scheduled' ? (
                          <Button size="sm" variant="outline" onClick={() => startTrip.mutate(r.id)} disabled={startTrip.isPending}>
                            Start
                          </Button>
                        ) : null}
                        {r.status !== 'completed' ? (
                          <Button size="sm" onClick={() => completeTrip.mutate(r.id)} disabled={completeTrip.isPending}>
                            Complete
                          </Button>
                        ) : null}
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </CardContent>
      </Card>
      <Card className="mt-6">
        <CardHeader>
          <CardTitle>Completed trip records</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto p-0">
          <table className="w-full text-sm">
            <thead className="bg-slate-50">
              <tr>
                <th className="px-4 py-3 text-left">Trip No.</th>
                <th className="px-4 py-3 text-left">Dispatch</th>
                <th className="px-4 py-3 text-left">Route</th>
                <th className="px-4 py-3 text-left">Completed</th>
                <th className="px-4 py-3 text-left">Distance (km)</th>
              </tr>
            </thead>
            <tbody>
              {tripRecords.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-slate-500">
                    No completed trips yet. Mark a dispatch as completed to create a trip record.
                  </td>
                </tr>
              ) : (
                tripRecords.map((row) => {
                  const r = row as {
                    id: string
                    trip_number: string
                    completed_at: string | null
                    distance_km: string | null
                    dispatches: {
                      dispatch_number: string
                      origin: string | null
                      destination: string | null
                      routes: { name: string } | null
                    } | null
                  }
                  return (
                    <tr key={r.id} className="border-t">
                      <td className="px-4 py-3">{r.trip_number}</td>
                      <td className="px-4 py-3">{r.dispatches?.dispatch_number ?? '—'}</td>
                      <td className="px-4 py-3">{r.dispatches ? formatDispatchRoute(r.dispatches) : '—'}</td>
                      <td className="px-4 py-3">{r.completed_at ? new Date(r.completed_at).toLocaleString() : '—'}</td>
                      <td className="px-4 py-3">{r.distance_km ?? '—'}</td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </div>
  )
}