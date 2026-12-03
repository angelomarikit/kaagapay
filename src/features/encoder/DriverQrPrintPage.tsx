import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Printer, QrCode, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { PageHeader } from '@/components/shared/PageHeader'
import { useAuth } from '@/features/auth/AuthProvider'
import { DriverQrSheet, type DriverQrInfo } from '@/features/encoder/DriverQrSheet'
import { supabase } from '@/lib/supabase'

type ListedDriver = DriverQrInfo & { status: string; has_login: boolean }

/** Print one unique QR per driver (about half an A4 page each). Used by the encoder and by administrators. */
export function DriverQrPrintPage() {
  const qc = useQueryClient()
  const { profile } = useAuth()
  const isStaff = profile?.user_type === 'staff'
  const [filter, setFilter] = useState('')
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [message, setMessage] = useState<string | null>(null)

  const { data: drivers = [], isLoading, error } = useQuery({
    queryKey: ['driver-qr-list'],
    queryFn: async () => {
      const { data, error: e } = await supabase.rpc('list_driver_qr', { p_include_inactive: false })
      if (e) throw e
      return (data ?? []) as ListedDriver[]
    },
  })

  const shown = useMemo(() => {
    const q = filter.trim().toLowerCase()
    return q ? drivers.filter((d) => d.full_name.toLowerCase().includes(q) || (d.license_number ?? '').toLowerCase().includes(q)) : drivers
  }, [drivers, filter])
  const chosen = drivers.filter((d) => selected.has(d.driver_id))

  const regenerate = useMutation({
    mutationFn: async (id: string) => {
      const { error: e } = await supabase.rpc('regenerate_driver_qr', { p_driver_id: id })
      if (e) throw e
    },
    onSuccess: () => {
      setMessage('A new QR was issued. Print it and destroy the old paper; the old code no longer works.')
      qc.invalidateQueries({ queryKey: ['driver-qr-list'] })
    },
    onError: (e: Error) => setMessage(e.message),
  })

  function toggle(id: string) {
    setSelected((s) => {
      const next = new Set(s)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  async function printNow(ids: string[]) {
    setSelected(new Set(ids))
    // give React a moment to draw exactly these sheets, and wait until every QR image has loaded
    for (let i = 0; i < 40; i++) {
      await new Promise((r) => window.setTimeout(r, 100))
      const imgs = Array.from(document.querySelectorAll<HTMLImageElement>('.driver-print-area img[alt^="QR code"]'))
      if (imgs.length === ids.length && imgs.every((im) => im.complete)) break
    }
    window.print()
  }
  return (
    <div>
      <div className="print:hidden">
        <PageHeader
          title="Driver QR Codes"
          description="Each driver has one permanent QR. Print it on A4 (the QR fills about half the page). The dispatcher scans it to log the driver's trip. Drivers can also open and print theirs from their own login."
          icon={<QrCode className="h-7 w-7" />}
          actions={
            <>
              <Button variant="outline" onClick={() => setSelected(new Set(shown.map((d) => d.driver_id)))}>
                Select all
              </Button>
              <Button variant="outline" onClick={() => setSelected(new Set())} disabled={selected.size === 0}>
                Clear
              </Button>
              <Button onClick={() => window.print()} disabled={chosen.length === 0}>
                <Printer className="mr-2 h-4 w-4" />
                Print selected ({chosen.length})
              </Button>
            </>
          }
        />

        <div className="mb-4 max-w-sm">
          <Input aria-label="Find driver" placeholder="Find a driver…" value={filter} onChange={(e) => setFilter(e.target.value)} />
        </div>
        {message ? <p className="mb-3 rounded-md bg-blue-50 p-3 text-sm text-navy">{message}</p> : null}
        {error ? <p className="mb-3 text-sm text-red-600">{(error as Error).message}</p> : null}
        {isLoading ? <p className="text-sm text-slate-500">Loading drivers…</p> : null}
        {!isLoading && drivers.length === 0 ? (
          <Card>
            <CardContent className="p-6 text-sm text-slate-600">No drivers yet. Add drivers under Fleet, then come back here to print their QR.</CardContent>
          </Card>
        ) : null}

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {shown.map((d) => (
            <Card key={d.driver_id} className={selected.has(d.driver_id) ? 'border-brand-blue' : ''}>
              <CardContent className="space-y-3 p-4">
                <label className="flex items-start gap-3">
                  <input type="checkbox" className="mt-1" checked={selected.has(d.driver_id)} onChange={() => toggle(d.driver_id)} />
                  <span>
                    <span className="block font-medium text-navy">{d.full_name}</span>
                    <span className="block text-xs text-slate-500">
                      {d.license_number ? `License ${d.license_number}` : 'No license number on file'}
                      {d.has_login ? '' : ' · no driver login linked'}
                    </span>
                  </span>
                </label>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="outline" onClick={() => void printNow([d.driver_id])}>
                    <Printer className="mr-1 h-3 w-3" />
                    Print
                  </Button>
                  {isStaff ? (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={regenerate.isPending}
                      onClick={() => {
                        if (window.confirm(`Issue a new QR for ${d.full_name}? The printed one stops working.`)) regenerate.mutate(d.driver_id)
                      }}
                    >
                      <RefreshCw className="mr-1 h-3 w-3" />
                      Issue new code
                    </Button>
                  ) : null}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      </div>

      <div className="driver-print-area hidden print:block">
        {chosen.map((d, i) => (
          <DriverQrSheet key={d.driver_id} driver={d} lastOnPage={i === chosen.length - 1} />
        ))}
      </div>
    </div>
  )
}
