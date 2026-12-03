import { useCallback, useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Html5Qrcode } from 'html5-qrcode'
import { Camera, Hash, ScanLine, Users } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { KpiCard } from '@/components/shared/KpiCard'
import { classifyScannedQr, type ScannedQr } from '@/lib/dispatchQr'
import { relationOne } from '@/lib/supabaseRelation'
import { supabase } from '@/lib/supabase'

const SCANNER_ELEMENT_ID = 'dispatcher-qr-reader'

type ScanResult = {
  dispatch_number: string
  passenger_count: number
  scanned_at: string
  driver_name?: string
  vehicle_plate?: string | null
  route_name?: string | null
  trips_today?: number
}

export function DispatcherScannerPage() {
  const qc = useQueryClient()
  const [manualToken, setManualToken] = useState('')
  const [lastScan, setLastScan] = useState<ScanResult | null>(null)
  const [scanMessage, setScanMessage] = useState<string | null>(null)
  const [scanError, setScanMessageError] = useState<string | null>(null)
  const [cameraOn, setCameraOn] = useState(false)
  const scannerRef = useRef<Html5Qrcode | null>(null)
  const cooldownRef = useRef(0)

  const { data: stats } = useQuery({
    queryKey: ['dispatch-boarding-stats'],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('dispatch_boarding_stats', { p_day: new Date().toISOString().slice(0, 10) })
      if (error) throw error
      return data as {
        scans_today: number
        passengers_boarded_today: number
        dispatches_today: number
      }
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
      setScanMessage(
        data.driver_name
          ? `${data.driver_name} · ${data.vehicle_plate ?? 'no plate'} · ${data.dispatch_number} (trip ${data.trips_today ?? 1} today) — count ${data.passenger_count}.`
          : `Counted — ${data.dispatch_number} now at ${data.passenger_count} passenger(s).`,
      )
      qc.invalidateQueries({ queryKey: ['dispatch-boarding-stats'] })
      qc.invalidateQueries({ queryKey: ['dispatch-boarding-recent'] })
      qc.invalidateQueries({ queryKey: ['dispatches'] })
    },
    onError: (e: Error) => {
      setScanMessage(null)
      setScanMessageError(e.message)
    },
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
        <KpiCard label="Scans today" value={String(stats?.scans_today ?? '—')} icon={ScanLine} />
        <KpiCard
          label="Passengers counted"
          value={String(stats?.passengers_boarded_today ?? '—')}
          icon={Users}
          iconClassName="bg-green-50 text-green-700"
        />
        <KpiCard label="Active dispatches" value={String(stats?.dispatches_today ?? '—')} icon={Camera} />
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Scan driver QR</CardTitle>
          <p className="text-xs text-slate-500">Scan the driver&apos;s printed QR to log the trip. Each successful scan adds 1 to that dispatch&apos;s count and starts the trip if needed.</p>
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
              Last: {lastScan.dispatch_number} · count {lastScan.passenger_count} ·{' '}
              {new Date(lastScan.scanned_at).toLocaleTimeString()}
            </p>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Recent scans</CardTitle>
        </CardHeader>
        <CardContent className="divide-y p-0 text-sm">
          {recentScans.length === 0 ? (
            <p className="p-4 text-slate-500">No boarding scans yet today.</p>
          ) : (
            recentScans.map((row) => (
              <div key={row.id} className="flex items-center justify-between px-4 py-3">
                <div>
                  <p className="font-medium text-navy">{row.dispatches?.dispatch_number ?? '—'}</p>
                  <p className="text-xs text-slate-500">{row.dispatches?.drivers?.full_name ?? 'Driver'}</p>
                </div>
                <div className="text-right text-xs">
                  <p className="font-semibold text-brand-blue">#{row.passenger_count_after}</p>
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