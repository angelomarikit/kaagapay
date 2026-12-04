import { useMemo, useState } from 'react'
import { Bus, Calendar, CalendarClock, Route as RouteIcon } from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { KpiCard } from '@/components/shared/KpiCard'
import { PageHeader } from '@/components/shared/PageHeader'
import { formatDispatchRoute } from '@/lib/dispatchLocation'
import { DriverNotLinked } from '@/features/driver/DriverNotLinked'
import { useMyDriver } from '@/features/driver/useMyDriver'
import { localDayKey, summarizeDailyTrips, useMyDailyTrips } from '@/features/driver/useMyDispatches'

export function DriverTripsPage() {
  const { driver, isLoading, error } = useMyDriver()
  const { data: dailyRows = [], isLoading: loadingTrips, error: tripsError } = useMyDailyTrips(driver?.driver_id)

  const [fromDate, setFromDate] = useState(() => {
    const now = new Date()
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`
  })
  const [toDate, setToDate] = useState(() => localDayKey(new Date()))

  const rangeFrom = fromDate <= toDate ? fromDate : toDate
  const rangeTo = fromDate <= toDate ? toDate : fromDate

  const totals = useMemo(() => summarizeDailyTrips(dailyRows), [dailyRows])
  const shown = useMemo(
    () => dailyRows.filter((r) => r.trip_date >= rangeFrom && r.trip_date <= rangeTo),
    [dailyRows, rangeFrom, rangeTo],
  )
  const tripsInRange = useMemo(() => shown.reduce((s, r) => s + r.trip_count, 0), [shown])

  if (isLoading) return <p className="text-sm text-slate-600">Loading…</p>
  if (!driver) return <DriverNotLinked message={error?.message} />

  return (
    <div>
      <PageHeader
        title="My Trips"
        description="Your daily trip counts recorded by the dispatcher, filterable by date range."
        icon={<RouteIcon className="h-7 w-7" />}
      />

      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <KpiCard label="Trips today" value={String(totals.tripsToday)} icon={CalendarClock} />
        <KpiCard label="Trips in selected range" value={String(tripsInRange)} icon={Calendar} iconClassName="bg-blue-50 text-brand-blue" />
        <KpiCard label="Trips this month" value={String(totals.tripsThisMonth)} icon={Bus} iconClassName="bg-green-50 text-green-700" />
      </div>

      <Card className="mb-4">
        <CardContent className="flex flex-wrap items-end gap-4 pt-5">
          <div>
            <Label htmlFor="drv-from" className="text-xs text-slate-600">
              From date
            </Label>
            <Input id="drv-from" type="date" className="mt-1 w-44" value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
          </div>
          <div>
            <Label htmlFor="drv-to" className="text-xs text-slate-600">
              To date
            </Label>
            <Input id="drv-to" type="date" className="mt-1 w-44" value={toDate} onChange={(e) => setToDate(e.target.value)} />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="overflow-x-auto p-0">
          <table className="w-full text-sm">
            <thead className="bg-slate-50">
              <tr>
                <th className="px-4 py-3 text-left">Date</th>
                <th className="px-4 py-3 text-left">Dispatch</th>
                <th className="px-4 py-3 text-left">Route / Destination</th>
                <th className="px-4 py-3 text-left">Vehicle</th>
                <th className="px-4 py-3 text-right">Trips</th>
                <th className="px-4 py-3 text-left">Note</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.id} className="border-t">
                  <td className="px-4 py-3 font-medium">{r.trip_date}</td>
                  <td className="px-4 py-3 text-brand-blue">{r.dispatches?.dispatch_number ?? '—'}</td>
                  <td className="px-4 py-3">{r.dispatches ? formatDispatchRoute(r.dispatches) : '—'}</td>
                  <td className="px-4 py-3">
                    {r.dispatches?.vehicles?.plate_number ?? '—'}
                    {r.dispatches?.vehicles?.model ? <span className="text-slate-500"> · {r.dispatches.vehicles.model}</span> : null}
                  </td>
                  <td className="px-4 py-3 text-right font-semibold text-navy">{r.trip_count}</td>
                  <td className="px-4 py-3 text-xs text-slate-600">{r.notes ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {tripsError ? (
            <p className="p-6 text-sm text-red-600">{(tripsError as Error).message}</p>
          ) : !shown.length ? (
            <p className="p-6 text-sm text-slate-500">{loadingTrips ? 'Loading trips…' : 'No trips recorded in this date range.'}</p>
          ) : null}
        </CardContent>
      </Card>
    </div>
  )
}
