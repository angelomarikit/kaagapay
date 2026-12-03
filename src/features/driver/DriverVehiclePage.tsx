import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Truck, Wrench } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { CurrencyDisplay } from '@/components/shared/CurrencyDisplay'
import { PageHeader } from '@/components/shared/PageHeader'
import { DriverNotLinked } from '@/features/driver/DriverNotLinked'
import { useMyDriver } from '@/features/driver/useMyDriver'
import { useMyDispatches } from '@/features/driver/useMyDispatches'
import { supabase } from '@/lib/supabase'

type VehicleRow = {
  id: string
  plate_number: string
  unit_number: string | null
  vehicle_type: string | null
  model: string | null
  capacity: number | null
  status: string
  assigned_driver_id: string | null
}

type MaintenanceRow = {
  id: string
  vehicle_id: string
  maintenance_type: string
  status: string
  scheduled_at: string | null
  completed_at: string | null
  total_cost: string | number | null
  notes: string | null
}

/** The vehicle assigned to the driver, plus any vehicle used on their dispatches. Read-only. */
export function DriverVehiclePage() {
  const { driver, isLoading, error } = useMyDriver()
  const { data: dispatches = [] } = useMyDispatches(driver?.driver_id)

  const { data: vehicles = [], isLoading: loadingVehicles } = useQuery({
    queryKey: ['my-vehicles', driver?.driver_id],
    enabled: Boolean(driver?.driver_id),
    queryFn: async () => {
      const { data, error: e } = await supabase
        .from('vehicles')
        .select('id, plate_number, unit_number, vehicle_type, model, capacity, status, assigned_driver_id')
        .order('plate_number')
      if (e) throw e
      return data as VehicleRow[]
    },
  })

  const { data: maintenance = [] } = useQuery({
    queryKey: ['my-vehicle-maintenance', driver?.driver_id],
    enabled: Boolean(driver?.driver_id),
    queryFn: async () => {
      const { data, error: e } = await supabase
        .from('maintenance_records')
        .select('id, vehicle_id, maintenance_type, status, scheduled_at, completed_at, total_cost, notes')
        .order('created_at', { ascending: false })
        .limit(50)
      if (e) throw e
      return data as MaintenanceRow[]
    },
  })

  const tripsByVehicle = useMemo(() => {
    const m = new Map<string, number>()
    for (const d of dispatches) {
      const plate = d.vehicles?.plate_number
      if (plate) m.set(plate, (m.get(plate) ?? 0) + 1)
    }
    return m
  }, [dispatches])

  if (isLoading) return <p className="text-sm text-slate-600">Loading…</p>
  if (!driver) return <DriverNotLinked message={error?.message} />

  const assigned = vehicles.filter((v) => v.assigned_driver_id === driver.driver_id)
  const others = vehicles.filter((v) => v.assigned_driver_id !== driver.driver_id)

  return (
    <div>
      <PageHeader
        title="My Vehicle"
        description="The unit assigned to you and its service history. Only fleet staff can change this."
        icon={<Truck className="h-7 w-7" />}
      />

      {loadingVehicles ? <p className="text-sm text-slate-500">Loading vehicle…</p> : null}
      {!loadingVehicles && !vehicles.length ? (
        <Card>
          <CardContent className="p-6 text-sm text-slate-600">
            No vehicle is assigned to you yet. Fleet staff assign one on the Vehicles page or through a dispatch.
          </CardContent>
        </Card>
      ) : null}

      <div className="grid gap-6 md:grid-cols-2">
        {[...assigned, ...others].map((v) => (
          <Card key={v.id}>
            <CardHeader>
              <CardTitle className="flex items-center justify-between gap-2 text-base">
                <span>{v.plate_number}</span>
                <span className="flex gap-2">
                  {v.assigned_driver_id === driver.driver_id ? <Badge variant="info">Assigned to me</Badge> : <Badge>Used on my trips</Badge>}
                  <Badge variant={v.status === 'available' ? 'success' : v.status === 'maintenance' ? 'warning' : 'default'}>{v.status}</Badge>
                </span>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <dl className="grid grid-cols-2 gap-2 text-slate-600">
                <dt>Model</dt>
                <dd className="font-medium text-navy">{v.model ?? '—'}</dd>
                <dt>Type</dt>
                <dd className="font-medium text-navy">{v.vehicle_type ?? '—'}</dd>
                <dt>Unit no.</dt>
                <dd className="font-medium text-navy">{v.unit_number ?? '—'}</dd>
                <dt>Seats</dt>
                <dd className="font-medium text-navy">{v.capacity ?? '—'}</dd>
                <dt>My trips on it</dt>
                <dd className="font-medium text-navy">{tripsByVehicle.get(v.plate_number) ?? 0}</dd>
              </dl>
              <div>
                <p className="mb-1 flex items-center gap-1 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <Wrench className="h-3 w-3" /> Service history
                </p>
                {maintenance.filter((m) => m.vehicle_id === v.id).length ? (
                  <ul className="space-y-1">
                    {maintenance
                      .filter((m) => m.vehicle_id === v.id)
                      .slice(0, 5)
                      .map((m) => (
                        <li key={m.id} className="flex items-center justify-between gap-2 rounded border px-2 py-1.5">
                          <span>
                            {m.maintenance_type}
                            <span className="ml-2 text-xs text-slate-500">
                              {m.completed_at
                                ? new Date(m.completed_at).toLocaleDateString()
                                : m.scheduled_at
                                  ? `due ${new Date(m.scheduled_at).toLocaleDateString()}`
                                  : ''}
                            </span>
                          </span>
                          <span className="flex items-center gap-2">
                            {m.total_cost != null ? <CurrencyDisplay amount={m.total_cost} /> : null}
                            <Badge variant={m.status === 'completed' ? 'success' : 'warning'}>{m.status}</Badge>
                          </span>
                        </li>
                      ))}
                  </ul>
                ) : (
                  <p className="text-slate-500">No service records.</p>
                )}
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  )
}
