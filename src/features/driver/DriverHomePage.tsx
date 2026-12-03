import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { Bus, CalendarClock, Gauge, MapPin, QrCode, Route as RouteIcon, Truck, Users, Wallet, Coins } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { KpiCard } from '@/components/shared/KpiCard'
import { PageHeader } from '@/components/shared/PageHeader'
import { formatDispatchRoute } from '@/lib/dispatchLocation'
import { DriverNotLinked } from '@/features/driver/DriverNotLinked'
import { useMyDriver } from '@/features/driver/useMyDriver'
import { statusVariant, summarizeTrips, useMyDispatches } from '@/features/driver/useMyDispatches'

export function DriverHomePage() {
  const { driver, isLoading, error } = useMyDriver()
  const { data: dispatches = [] } = useMyDispatches(driver?.driver_id)

  const current = useMemo(
    () =>
      dispatches.find((d) => d.status === 'ongoing') ??
      [...dispatches].filter((d) => d.status === 'scheduled').sort((a, b) => a.scheduled_departure.localeCompare(b.scheduled_departure))[0] ??
      null,
    [dispatches],
  )
  const totals = useMemo(() => summarizeTrips(dispatches), [dispatches])

  if (isLoading) return <p className="text-sm text-slate-600">Loading your driver profile…</p>
  if (!driver) return <DriverNotLinked message={error?.message} />

  return (
    <div>
      <PageHeader
        title={`Hello, ${driver.full_name.split(' ')[0]}`}
        description="Your trips, your vehicle and your personal QR. Your member pages are in the menu on the left."
        icon={<Gauge className="h-7 w-7" />}
        actions={
          <Button asChild>
            <Link to="/driver/qr">
              <QrCode className="mr-2 h-4 w-4" />
              Show my QR
            </Link>
          </Button>
        }
      />

      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard label="Trips today" value={String(totals.tripsToday)} icon={CalendarClock} />
        <KpiCard label="Upcoming" value={String(totals.upcoming)} icon={RouteIcon} iconClassName="bg-purple-50 text-purple-700" />
        <KpiCard label="Completed this month" value={String(totals.completedThisMonth)} icon={Bus} iconClassName="bg-green-50 text-green-700" />
        <KpiCard label="Passengers this month" value={String(totals.passengersThisMonth)} icon={Users} iconClassName="bg-amber-50 text-amber-700" />
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Bus className="h-5 w-5 text-brand-blue" />
              {current ? (current.status === 'ongoing' ? 'Trip in progress' : 'Next trip') : 'Current trip'}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            {current ? (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-navy">{current.dispatch_number}</span>
                  <Badge variant={statusVariant(current.status)}>{current.status}</Badge>
                  <Badge>Passengers: {current.passenger_count ?? 0}</Badge>
                </div>
                <p className="flex items-center gap-2 text-base font-medium text-navy">
                  <MapPin className="h-4 w-4 text-brand-blue" />
                  {formatDispatchRoute(current)}
                </p>
                <p className="text-slate-600">
                  Vehicle: <strong>{current.vehicles?.plate_number ?? '—'}</strong>
                  {current.vehicles?.model ? ` (${current.vehicles.model})` : ''}
                </p>
                <p className="text-slate-600">Departure: {new Date(current.scheduled_departure).toLocaleString()}</p>
                <div className="pt-2">
                  <Button asChild variant="outline">
                    <Link to="/driver/qr">Open boarding QR</Link>
                  </Button>
                </div>
              </>
            ) : (
              <p className="text-slate-600">
                No scheduled or ongoing dispatch yet. When the dispatcher assigns you a trip, it shows up here.
              </p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Quick links</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-2 text-sm">
            <Link className="flex items-center gap-2 rounded-md border p-3 hover:bg-slate-50" to="/driver/trips">
              <RouteIcon className="h-4 w-4 text-brand-blue" /> My trips
            </Link>
            <Link className="flex items-center gap-2 rounded-md border p-3 hover:bg-slate-50" to="/driver/vehicle">
              <Truck className="h-4 w-4 text-brand-blue" /> My vehicle
            </Link>
            <Link className="flex items-center gap-2 rounded-md border p-3 hover:bg-slate-50" to="/member/loans">
              <Wallet className="h-4 w-4 text-brand-blue" /> My loans
            </Link>
            <Link className="flex items-center gap-2 rounded-md border p-3 hover:bg-slate-50" to="/member/savings">
              <Coins className="h-4 w-4 text-brand-blue" /> My savings
            </Link>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
