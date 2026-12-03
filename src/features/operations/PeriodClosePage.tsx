import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Lock } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { PageHeader } from '@/components/shared/PageHeader'
import { formatStatementAmount, toCents } from '@/lib/statements'
import { supabase } from '@/lib/supabase'

function monthString(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

function lastDay(period: string) {
  const [y, m] = period.split('-').map(Number)
  const d = new Date(y, m, 0).getDate()
  return `${period}-${String(d).padStart(2, '0')}`
}

type TrialRow = { code: string; name: string; debit: number | string; credit: number | string }
type PeriodRow = { period: string; status: 'open' | 'closed'; closed_at: string | null }

export function PeriodClosePage() {
  const qc = useQueryClient()
  const now = new Date()
  const prev = new Date(now.getFullYear(), now.getMonth() - 1, 1)
  const [period, setPeriod] = useState(monthString(prev))
  const [reason, setReason] = useState('')
  const [report, setReport] = useState<string | null>(null)

  const { data: periods = [] } = useQuery({
    queryKey: ['fiscal-periods'],
    queryFn: async () => {
      const { data, error } = await supabase.from('fiscal_periods').select('*').order('period', { ascending: false }).limit(36)
      if (error) throw error
      return data as PeriodRow[]
    },
  })

  const status = periods.find((p) => p.period === period)?.status ?? 'open'
  const asOf = lastDay(period)

  const { data: trial = [], error: trialError } = useQuery({
    queryKey: ['trial-balance', asOf],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('trial_balance', { p_as_of: asOf })
      if (error) throw error
      return (data ?? []) as TrialRow[]
    },
    enabled: /^\d{4}-\d{2}$/.test(period),
  })

  const debit = trial.reduce((a, r) => a + toCents(r.debit), 0)
  const credit = trial.reduce((a, r) => a + toCents(r.credit), 0)

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['fiscal-periods'] })
    void qc.invalidateQueries({ queryKey: ['trial-balance'] })
    void qc.invalidateQueries({ queryKey: ['fs-balances'] })
    void qc.invalidateQueries({ queryKey: ['ops-exceptions'] })
  }

  const monthEnd = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.rpc('run_month_end', { p_month: `${period}-01` })
      if (error) throw error
      return data as {
        depreciation: { posted: boolean; total?: number; message?: string }
        reclassification: { moved: number }
        provision: { posted: boolean; adjustment?: number; required: number }
      }
    },
    onSuccess: (r) => {
      setReport(
        [
          r.depreciation.posted
            ? `Depreciation posted: ${formatStatementAmount(toCents(r.depreciation.total))}`
            : `Depreciation: ${r.depreciation.message ?? 'nothing to post'}`,
          `Loans reclassified: ${r.reclassification.moved}`,
          r.provision.posted
            ? `Provision adjusted by ${formatStatementAmount(toCents(r.provision.adjustment))} (required ${formatStatementAmount(toCents(r.provision.required))})`
            : `Provision unchanged (required ${formatStatementAmount(toCents(r.provision.required))})`,
        ].join(' · '),
      )
      refresh()
    },
  })

  const close = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc('close_fiscal_period', { p_period: period })
      if (error) throw error
    },
    onSuccess: refresh,
  })

  const reopen = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc('reopen_fiscal_period', { p_period: period, p_reason: reason })
      if (error) throw error
    },
    onSuccess: () => {
      setReason('')
      refresh()
    },
  })

  const err = (monthEnd.error ?? close.error ?? reopen.error) as Error | null

  return (
    <div className="space-y-6">
      <PageHeader
        title="Period Close"
        description="Month-end is one click: depreciation, loan reclassification and provision run together, then the month is locked after a trial balance check."
        icon={<Lock className="h-7 w-7" />}
      />

      <Card>
        <CardContent className="flex flex-col gap-4 p-4 sm:flex-row sm:items-end">
          <div>
            <label className="text-sm text-slate-600" htmlFor="period">
              Month
            </label>
            <Input id="period" type="month" value={period} onChange={(e) => setPeriod(e.target.value)} className="w-48" />
          </div>
          <Badge variant={status === 'closed' ? 'success' : 'warning'}>{status === 'closed' ? 'Closed' : 'Open'}</Badge>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => monthEnd.mutate()} disabled={monthEnd.isPending || status === 'closed'}>
              1. Run month-end
            </Button>
            <Button variant="navy" onClick={() => close.mutate()} disabled={close.isPending || status === 'closed'}>
              2. Close month
            </Button>
          </div>
        </CardContent>
        {report ? <p className="border-t px-4 py-3 text-sm text-slate-700">{report}</p> : null}
        {err ? <p className="border-t px-4 py-3 text-sm text-red-600">{err.message}</p> : null}
      </Card>

      {status === 'closed' ? (
        <Card>
          <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-end">
            <div className="flex-1">
              <label className="text-sm text-slate-600" htmlFor="reason">
                Reason to reopen (recorded in the audit log)
              </label>
              <Input id="reason" value={reason} onChange={(e) => setReason(e.target.value)} />
            </div>
            <Button variant="dangerOutline" disabled={!reason.trim() || reopen.isPending} onClick={() => reopen.mutate()}>
              Reopen month
            </Button>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Trial balance as of {asOf}</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto p-0">
          {trialError ? <p className="p-4 text-sm text-red-600">{(trialError as Error).message}</p> : null}
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-2 text-left">Account</th>
                <th className="px-4 py-2 text-right">Debit</th>
                <th className="px-4 py-2 text-right">Credit</th>
              </tr>
            </thead>
            <tbody>
              {trial.map((r) => (
                <tr key={r.code} className="border-t">
                  <td className="px-4 py-1.5">
                    <span className="font-mono text-xs text-slate-500">{r.code}</span> {r.name}
                  </td>
                  <td className="px-4 py-1.5 text-right tabular-nums">{toCents(r.debit) ? formatStatementAmount(toCents(r.debit)) : ''}</td>
                  <td className="px-4 py-1.5 text-right tabular-nums">{toCents(r.credit) ? formatStatementAmount(toCents(r.credit)) : ''}</td>
                </tr>
              ))}
              <tr className="border-t-2 border-navy bg-slate-50 font-bold text-navy">
                <td className="px-4 py-2">Total {debit === credit ? '(balanced)' : `(OUT OF BALANCE by ${formatStatementAmount(debit - credit)})`}</td>
                <td className="px-4 py-2 text-right tabular-nums">{formatStatementAmount(debit)}</td>
                <td className="px-4 py-2 text-right tabular-nums">{formatStatementAmount(credit)}</td>
              </tr>
            </tbody>
          </table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Period history</CardTitle>
        </CardHeader>
        <CardContent className="space-y-1 text-sm">
          {periods.length === 0 ? <p className="text-slate-500">No periods closed yet.</p> : null}
          {periods.map((p) => (
            <div key={p.period} className="flex items-center justify-between border-b pb-1">
              <span>{p.period}</span>
              <Badge variant={p.status === 'closed' ? 'success' : 'warning'}>{p.status}</Badge>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  )
}
