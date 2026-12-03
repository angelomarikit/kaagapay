import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import QRCode from 'qrcode'
import { Bus, Printer, QrCode, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { encodeBoardingQrString } from '@/lib/dispatchQr'
import { relationOne } from '@/lib/supabaseRelation'
import { supabase } from '@/lib/supabase'
import { formatDispatchRoute } from '@/lib/dispatchLocation'
import { DriverQrSheet } from '@/features/encoder/DriverQrSheet'
import { DriverNotLinked } from '@/features/driver/DriverNotLinked'
import { useMyDriver } from '@/features/driver/useMyDriver'

type DriverDispatch = {
  id: string
  dispatch_number: string
  status: string
  passenger_count: number | null
  scheduled_departure: string
  origin: string | null
  destination: string | null
  vehicles: { plate_number: string; model: string | null } | null
  routes: { name: string } | null
}

export function DriverQrPage() {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [token, setToken] = useState<string | null>(null)
  const [tokenExpires, setTokenExpires] = useState<string | null>(null)
  const [qrError, setQrError] = useState<string | null>(null)
  const [refreshing, setRefreshing] = useState(false)

  const { driver: permanentQr, isLoading: loadingDriver, error: permanentQrError } = useMyDriver()
  const driverId = permanentQr ? { id: permanentQr.driver_id, full_name: permanentQr.full_name } : null

  const { data: dispatches = [], refetch: refetchDispatches } = useQuery({
    queryKey: ['driver-dispatches', driverId?.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('dispatches')
        .select(
          'id, dispatch_number, status, passenger_count, scheduled_departure, origin, destination, vehicles(plate_number, model), routes(name)',
        )
        .eq('driver_id', driverId!.id)
        .in('status', ['scheduled', 'ongoing'])
        .order('scheduled_departure', { ascending: true })
      if (error) throw error
      return (data ?? []).map((row) => {
        const r = row as Omit<DriverDispatch, 'vehicles' | 'routes'> & {
          vehicles: DriverDispatch['vehicles'] | NonNullable<DriverDispatch['vehicles']>[]
          routes: DriverDispatch['routes'] | NonNullable<DriverDispatch['routes']>[]
        }
        return {
          ...r,
          vehicles: relationOne(r.vehicles),
          routes: relationOne(r.routes),
        }
      })
    },
    enabled: Boolean(driverId?.id),
    refetchInterval: 15000,
  })

  const activeDispatch = useMemo(() => {
    const ongoing = dispatches.find((d) => d.status === 'ongoing')
    if (ongoing) return ongoing
    const today = new Date().toISOString().slice(0, 10)
    return dispatches.find((d) => d.scheduled_departure.slice(0, 10) === today) ?? dispatches[0] ?? null
  }, [dispatches])

  const issueToken = useCallback(
    async (dispatchId: string) => {
      setRefreshing(true)
      setQrError(null)
      try {
        const { data, error } = await supabase.rpc('issue_dispatch_boarding_token', { p_dispatch_id: dispatchId })
        if (error) throw error
        const row = data as {
          token: string
          expires_at: string
          passenger_count: number
        }
        setToken(row.token)
        setTokenExpires(row.expires_at)
        await refetchDispatches()
      } catch (e) {
        setQrError(e instanceof Error ? e.message : 'Could not refresh QR')
        setToken(null)
      } finally {
        setRefreshing(false)
      }
    },
    [refetchDispatches],
  )

  useEffect(() => {
    if (!activeDispatch?.id) {
      setToken(null)
      return
    }
    void issueToken(activeDispatch.id)
    const interval = window.setInterval(() => {
      void issueToken(activeDispatch.id)
    }, 10 * 60 * 1000)
    return () => window.clearInterval(interval)
  }, [activeDispatch?.id, issueToken])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !token) return
    const payload = encodeBoardingQrString(token)
    QRCode.toCanvas(canvas, payload, { width: 280, margin: 2, errorCorrectionLevel: 'M' }).catch(() => {
      setQrError('Could not render QR image')
    })
  }, [token])

  if (loadingDriver) {
    return <p className="text-sm text-slate-600">Loading driver profile…</p>
  }

  if (!driverId) {
    return <DriverNotLinked message={permanentQrError?.message} />
  }

  return (
    <div className="mx-auto max-w-xl space-y-6">
      <div className="text-center print:hidden">
        <p className="text-sm text-slate-500">Signed in as driver</p>
        <p className="text-lg font-semibold text-navy">{driverId.full_name}</p>
      </div>

      <section className="space-y-3">
        <h2 className="text-center text-sm font-semibold text-navy print:hidden">My trip QR</h2>
        <p className="text-center text-xs text-slate-500 print:hidden">
          This QR is yours alone and never changes. The dispatcher scans it to log your trip. You can print it on A4.
        </p>
        {permanentQr ? (
          <>
            <DriverQrSheet driver={permanentQr} lastOnPage />
            <div className="flex justify-center print:hidden">
              <Button type="button" variant="outline" onClick={() => window.print()}>
                <Printer className="mr-2 h-4 w-4" />
                Print my QR
              </Button>
            </div>
          </>
        ) : permanentQrError ? (
          <p className="text-center text-sm text-red-600 print:hidden">{(permanentQrError as Error).message}</p>
        ) : (
          <p className="text-center text-sm text-slate-500 print:hidden">Loading your QR…</p>
        )}
      </section>

      <div className="space-y-6 print:hidden">
      {!activeDispatch ? (
        <Card>
          <CardContent className="p-6 text-sm text-slate-600">
            No scheduled or ongoing dispatch assigned. When fleet schedules your trip, your boarding QR will appear here.
          </CardContent>
        </Card>
      ) : (
        <>
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-base">
                <Bus className="h-5 w-5 text-brand-blue" />
                {activeDispatch.dispatch_number}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <div className="flex flex-wrap gap-2">
                <Badge variant={activeDispatch.status === 'ongoing' ? 'warning' : 'info'}>{activeDispatch.status}</Badge>
                <Badge variant="default">Passengers: {activeDispatch.passenger_count ?? 0}</Badge>
              </div>
              <p>
                Vehicle: <strong>{activeDispatch.vehicles?.plate_number ?? '—'}</strong>
                {activeDispatch.vehicles?.model ? ` (${activeDispatch.vehicles.model})` : ''}
              </p>
              <p>Location: {formatDispatchRoute(activeDispatch) === '—' ? 'Unassigned' : formatDispatchRoute(activeDispatch)}</p>
              <p>Departure: {new Date(activeDispatch.scheduled_departure).toLocaleString()}</p>
            </CardContent>
          </Card>

          <Card className="overflow-hidden">
            <CardHeader className="text-center">
              <CardTitle className="flex items-center justify-center gap-2 text-base">
                <QrCode className="h-5 w-5" />
                Boarding QR
              </CardTitle>
              <p className="text-xs text-slate-500">Show this to the dispatcher — each scan counts one passenger.</p>
            </CardHeader>
            <CardContent className="flex flex-col items-center gap-4 pb-8">
              {qrError ? <p className="text-sm text-red-600">{qrError}</p> : null}
              <canvas ref={canvasRef} className="rounded-lg border border-slate-200 bg-white p-2" />
              {tokenExpires ? (
                <p className="text-xs text-slate-500">Refreshes by {new Date(tokenExpires).toLocaleTimeString()}</p>
              ) : null}
              <Button
                type="button"
                variant="outline"
                disabled={refreshing}
                onClick={() => activeDispatch && void issueToken(activeDispatch.id)}
              >
                <RefreshCw className={`mr-2 h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
                Refresh QR
              </Button>
            </CardContent>
          </Card>
        </>
      )}
      </div>
    </div>
  )
}