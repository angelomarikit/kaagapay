import { useMemo, useState } from 'react'
import { Route as RouteIcon } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent } from '@/components/ui/card'
import { KpiCard } from '@/components/shared/KpiCard'
import { PageHeader } from '@/components/shared/PageHeader'
import { formatDispatchRoute } from '@/lib/dispatchLocation'
import { DriverNotLinked } from '@/features/driver/DriverNotLinked'
import { useMyDriver } from '@/features/driver/useMyDriver'
import { statusVariant, summarizeTrips, useMyDispatches } from '@/features/driver/useMyDispatches'
import { Bus, CalendarClock, Users } from 'lucide-react'

const FILTERS = ['all', 'scheduled', 'ongoing', 'completed'] as const

export function DriverTripsPage() {
  const { driver, isLoading, error } = useMyDriver()
  const { data: rows = [], isLoading: loadingTrips, error: tripsError } = useMyDispatches(driver?.driver_id)
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>('all')

  const totals = useMemo(() => summarizeTrips(rows), [rows])
  const shown = filter === 'all' ? rows : rows.filter((r) => r.status === filter)

  if (isLoading) return <p className="text-sm text-slate-600">Loading…</p>
  if (!driver) return <DriverNotLinked message={error?.message} />

  return (
    <div>
      <PageHeader
        title="My Trips"
        description="Every dispatch assigned to you, with where it works, the vehicle, and the passengers counted at boarding."
        icon={<RouteIcon className="h-7 w-7" />}
      />

      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <KpiCard label="Trips today" value={String(totals.tripsToday)} icon={CalendarClock} />
        <KpiCard label="Completed this month" value={String(totals.completedThisMonth)} icon={Bus} iconClassName="bg-green-50 text-green-700" />
        <KpiCard label="Passengers this month" value={String(totals.passengersThisMonth)} icon={Users} iconClassName="bg-amber-50 text-amber-700" />
      </div>

      <div className="mb-3 flex flex-wrap gap-2">
        {FILTERS.map((f) => (
          <button
            key={f}
            type="button"
            onClick={() => setFilter(f)}
            className={`rounded-full border px-3 py-1 text-xs font-medium capitalize ${
              filter === f ? 'border-brand-blue bg-brand-blue text-white' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            {f}
          </button>
        ))}
      </div>

      <Card>
        <CardContent className="overflow-x-auto p-0">
          <table className="w-full text-sm">
            <thead className="bg-slate-50">
              <tr>
                <th className="px-4 py-3 text-left">Dispatch</th>
                <th className="px-4 py-3 text-left">Location</th>
                <th className="px-4 py-3 text-left">Vehicle</th>
                <th className="px-4 py-3 text-left">Departure</th>
                <th className="px-4 py-3 text-right">Passengers</th>
                <th className="px-4 py-3 text-left">Status</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.id} className="border-t">
                  <td className="px-4 py-3 font-medium text-brand-blue">{r.dispatch_number}</td>
                  <td className="px-4 py-3">{formatDispatchRoute(r)}</td>
                  <td className="px-4 py-3">
                    {r.vehicles?.plate_number ?? '—'}
                    {r.vehicles?.model ? <span className="text-slate-500"> · {r.vehicles.model}</span> : null}
                  </td>
                  <td className="px-4 py-3">{new Date(r.scheduled_departure).toLocaleString()}</td>
                  <td className="px-4 py-3 text-right font-medium">{r.passenger_count ?? 0}</td>
                  <td className="px-4 py-3">
                    <Badge variant={statusVariant(r.status)}>{r.status}</Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {tripsError ? (
            <p className="p-6 text-sm text-red-600">{(tripsError as Error).message}</p>
          ) : !shown.length ? (
            <p className="p-6 text-sm text-slate-500">{loadingTrips ? 'Loading trips…' : 'No trips to show.'}</p>
          ) : null}
        </CardContent>
      </Card>
    </div>
  )
}
