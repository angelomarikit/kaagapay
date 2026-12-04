import { useCallback, useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Html5Qrcode } from 'html5-qrcode'
import { Camera, Hash, Pencil, Route as RouteIcon, ScanLine, Truck } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { KpiCard } from '@/components/shared/KpiCard'
import { classifyScannedQr, type ScannedQr } from '@/lib/dispatchQr'
import { formatDispatchRoute } from '@/lib/dispatchLocation'
import { relationOne } from '@/lib/supabaseRelation'
import { supabase } from '@/lib/supabase'

const SCANNER_ELEMENT_ID = 'dispatcher-qr-reader'

function localTodayKey(): string {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

type ScanResult = {
  dispatch_number: string
  passenger_count: number
  scanned_at: string
  driver_name?: string
  vehicle_plate?: string | null
  route_name?: string | null
  trips_today?: number
}

type TodayDispatchRow = {
  id: string
  dispatch_number: string
  vehicle_plate: string | null
  driver_name: string | null
  route_name: string | null
  origin: string | null
  destination: string | null
  trips_today: number
}

type TodaySummary = {
  trips_today: number
  active_dispatches: number
  scans_today: number
  dispatches: TodayDispatchRow[]
}

export function DispatcherScannerPage() {
  const qc = useQueryClient()
  const [todayKey] = useState(localTodayKey)
  const [manualToken, setManualToken] = useState('')
  const [lastScan, setLastScan] = useState<ScanResult | null>(null)
  const [scanMessage, setScanMessage] = useState<string | null>(null)
  const [scanError, setScanMessageError] = useState<string | null>(null)
  const [cameraOn, setCameraOn] = useState(false)
  const [editRow, setEditRow] = useState<{ id: string; driver: string; count: string; reason: string } | null>(null)
  const scannerRef = useRef<Html5Qrcode | null>(null)
  const cooldownRef = useRef(0)

  const { data: todaySummary } = useQuery({
    queryKey: ['dispatch-trip-summary', todayKey, todayKey],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('dispatch_trip_summary', { p_from: todayKey, p_to: todayKey })
      if (error) throw error
      return data as TodaySummary
    },
    refetchInterval: 10000,
  })

  const { data: recentScans = [] } = useQuery({
    queryKey: ['dispatch-boarding-recent'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('dispatch_boarding_scans')
        .select('id, passenger_count_after, scanned_at, dispatches(dispatch_number, drivers(full_name))')
        .order('scanned_at', { ascending: false })
        .limit(12)
      if (error) throw error
      return (data ?? []).map((row) => {
        const r = row as {
          id: string
          passenger_count_after: number
          scanned_at: string
          dispatches:
            | { dispatch_number: string; drivers: { full_name: string } | { full_name: string }[] | null }
            | { dispatch_number: string; drivers: { full_name: string } | { full_name: string }[] | null }[]
            | null
        }
        const dispatch = relationOne(r.dispatches)
        const drivers = dispatch ? relationOne(dispatch.drivers) : null
        return {
          id: r.id,
          passenger_count_after: r.passenger_count_after,
          scanned_at: r.scanned_at,
          dispatches: dispatch ? { ...dispatch, drivers } : null,
        }
      })
    },
    refetchInterval: 10000,
  })

  const scanBoarding = useMutation({
    mutationFn: async (scan: ScannedQr) => {
      const { data, error } =
        scan.kind === 'driver'
          ? await supabase.rpc('scan_driver_qr', { p_code: scan.code })
          : await supabase.rpc('scan_dispatch_boarding', { p_token: scan.token })
      if (error) throw error
      return data as ScanResult
    },
    onSuccess: (data) => {
      setScanMessageError(null)
      setLastScan(data)
      const tripCount = data.trips_today ?? data.passenger_count
      setScanMessage(
        data.driver_name
          ? `${data.driver_name} · ${data.vehicle_plate ?? 'no plate'} · ${data.route_name ?? data.dispatch_number} — Trip #${tripCount} today.`
          : `Logged — ${data.dispatch_number} now at ${tripCount} trip(s) today.`,
      )
      qc.invalidateQueries({ queryKey: ['dispatch-trip-summary'] })
      qc.invalidateQueries({ queryKey: ['dispatch-boarding-stats'] })
      qc.invalidateQueries({ queryKey: ['dispatch-boarding-recent'] })
      qc.invalidateQueries({ queryKey: ['dispatches'] })
    },
    onError: (e: Error) => {
      setScanMessage(null)
      setScanMessageError(e.message)
    },
  })

  const saveEdit = useMutation({
    mutationFn: async () => {
      if (!editRow) return
      const n = Number.parseInt(editRow.count, 10)
      if (!Number.isFinite(n) || n < 0) throw new Error('Enter a valid trip count.')
      const { error } = await supabase.rpc('set_dispatch_daily_trips', {
        p_dispatch_id: editRow.id,
        p_trip_date: todayKey,
        p_trip_count: n,
        p_reason: editRow.reason.trim() || 'Manual adjustment from scanner',
      })
      if (error) throw error
    },
    onSuccess: () => {
      setEditRow(null)
      setScanMessageError(null)
      qc.invalidateQueries({ queryKey: ['dispatch-trip-summary'] })
      qc.invalidateQueries({ queryKey: ['dispatch-daily-logs'] })
    },
    onError: (e: Error) => setScanMessageError(e.message),
  })

  const handlePayload = useCallback(
    (raw: string) => {
      const now = Date.now()
      if (now - cooldownRef.current < 1200) return
      const scan = classifyScannedQr(raw)
      if (!scan) {
        setScanMessageError('Unrecognized QR format')
        return
      }
      cooldownRef.current = now
      scanBoarding.mutate(scan)
    },
    [scanBoarding],
  )

  const stopCamera = useCallback(async () => {
    const scanner = scannerRef.current
    if (!scanner) return
    try {
      if (scanner.isScanning) await scanner.stop()
    } catch {
      /* ignore */
    }
    scannerRef.current = null
    setCameraOn(false)
  }, [])

  const startCamera = useCallback(async () => {
    setScanMessageError(null)
    if (scannerRef.current?.isScanning) return
    const scanner = new Html5Qrcode(SCANNER_ELEMENT_ID)
    scannerRef.current = scanner
    try {
      await scanner.start(
        { facingMode: 'environment' },
        { fps: 8, qrbox: { width: 260, height: 260 } },
        (decoded) => handlePayload(decoded),
        () => undefined,
      )
      setCameraOn(true)
    } catch {
      setScanMessageError('Camera unavailable — use manual token entry or allow camera permission.')
      scannerRef.current = null
    }
  }, [handlePayload])

  useEffect(() => {
    return () => {
      void stopCamera()
    }
  }, [stopCamera])

  return (
    <div className="space-y-6">
      <div className="grid gap-3 sm:grid-cols-3">
        <KpiCard label="Trips today" value={String(todaySummary?.trips_today ?? 0)} icon={RouteIcon} iconClassName="bg-green-50 text-green-700" />
        <KpiCard label="QR scans today" value={String(todaySummary?.scans_today ?? 0)} icon={ScanLine} />
        <KpiCard label="Active dispatches" value={String(todaySummary?.active_dispatches ?? 0)} icon={Truck} />
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Scan driver QR</CardTitle>
          <p className="text-xs text-slate-500">
            Scan the driver&apos;s printed QR each time they complete a trip. Each scan adds +1 trip to their default dispatch for today.
          </p>
        </CardHeader>
        <CardContent className="space-y-4">
          <div id={SCANNER_ELEMENT_ID} className="overflow-hidden rounded-lg border border-slate-200 bg-black/5" />
          <div className="flex flex-wrap gap-2">
            {!cameraOn ? (
              <Button type="button" onClick={() => void startCamera()}>
                <Camera className="mr-2 h-4 w-4" />
                Start camera
              </Button>
            ) : (
              <Button type="button" variant="outline" onClick={() => void stopCamera()}>
                Stop camera
              </Button>
            )}
          </div>

          <div>
            <Label htmlFor="manual-token" className="text-xs text-slate-600">
              Manual code (fallback)
            </Label>
            <div className="mt-1 flex gap-2">
              <Input
                id="manual-token"
                value={manualToken}
                onChange={(e) => setManualToken(e.target.value)}
                placeholder="KAAGAPAY:DRIVER:… (printed under the QR)"
                className="font-mono text-xs"
              />
              <Button
                type="button"
                variant="secondary"
                disabled={!manualToken.trim() || scanBoarding.isPending}
                onClick={() => handlePayload(manualToken)}
              >
                <Hash className="h-4 w-4" />
              </Button>
            </div>
          </div>

          {scanMessage ? <p className="text-sm font-medium text-green-700">{scanMessage}</p> : null}
          {scanError ? <p className="text-sm text-red-600">{scanError}</p> : null}
          {lastScan ? (
            <p className="text-xs text-slate-500">
              Last: {lastScan.dispatch_number} · Trip #{lastScan.trips_today ?? lastScan.passenger_count} ·{' '}
              {new Date(lastScan.scanned_at).toLocaleTimeString()}
            </p>
          ) : null}
        </CardContent>
      </Card>

      {/* Today's trip counts with quick human-error correction */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Today&apos;s trips by driver ({todayKey})</CardTitle>
          <p className="text-xs text-slate-500">Forgot to scan a driver&apos;s QR? Tap Edit to adjust their trip count for today.</p>
        </CardHeader>
        <CardContent className="space-y-3 p-0">
          {editRow ? (
            <div className="mx-4 mb-2 rounded-lg border border-brand-blue/30 bg-blue-50/40 p-3">
              <p className="mb-2 text-sm font-medium text-navy">Edit today&apos;s trips — {editRow.driver}</p>
              <div className="grid gap-2 sm:grid-cols-3">
                <Input
                  type="number"
                  min={0}
                  max={500}
                  className="bg-white"
                  value={editRow.count}
                  onChange={(e) => setEditRow({ ...editRow, count: e.target.value })}
                />
                <Input
                  className="bg-white sm:col-span-2"
                  placeholder="Reason (e.g. Missed QR scan)"
                  value={editRow.reason}
                  onChange={(e) => setEditRow({ ...editRow, reason: e.target.value })}
                />
              </div>
              <div className="mt-2 flex gap-2">
                <Button size="sm" onClick={() => saveEdit.mutate()} disabled={saveEdit.isPending}>
                  Save
                </Button>
                <Button size="sm" variant="outline" onClick={() => setEditRow(null)}>
                  Cancel
                </Button>
              </div>
            </div>
          ) : null}

          <div className="divide-y text-sm">
            {(todaySummary?.dispatches ?? []).length === 0 ? (
              <p className="p-4 text-slate-500">No active default dispatches yet.</p>
            ) : (
              (todaySummary?.dispatches ?? []).map((d) => (
                <div key={d.id} className="flex items-center justify-between gap-2 px-4 py-3">
                  <div>
                    <p className="font-medium text-navy">{d.driver_name ?? 'Driver'}</p>
                    <p className="text-xs text-slate-500">
                      {d.vehicle_plate ?? '—'} ·{' '}
                      {formatDispatchRoute({
                        origin: d.origin,
                        destination: d.destination,
                        routes: d.route_name ? { name: d.route_name } : null,
                      })}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-semibold text-brand-blue">{d.trips_today} trip(s)</span>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        setEditRow({
                          id: d.id,
                          driver: d.driver_name ?? 'Driver',
                          count: String(d.trips_today),
                          reason: '',
                        })
                      }
                    >
                      <Pencil className="mr-1 h-3.5 w-3.5" />
                      Edit
                    </Button>
                  </div>
                </div>
              ))
            )}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Recent scans</CardTitle>
        </CardHeader>
        <CardContent className="divide-y p-0 text-sm">
          {recentScans.length === 0 ? (
            <p className="p-4 text-slate-500">No QR scans yet today.</p>
          ) : (
            recentScans.map((row) => (
              <div key={row.id} className="flex items-center justify-between px-4 py-3">
                <div>
                  <p className="font-medium text-navy">{row.dispatches?.dispatch_number ?? '—'}</p>
                  <p className="text-xs text-slate-500">{row.dispatches?.drivers?.full_name ?? 'Driver'}</p>
                </div>
                <div className="text-right text-xs">
                  <p className="font-semibold text-brand-blue">Trip #{row.passenger_count_after}</p>
                  <p className="text-slate-500">{new Date(row.scanned_at).toLocaleTimeString()}</p>
                </div>
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  )
}
