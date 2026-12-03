import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { PieChart } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { PageHeader } from '@/components/shared/PageHeader'
import { YearSelect, currentYear } from '@/features/operations/statementShared'
import { formatStatementAmount, toCents } from '@/lib/statements'
import { supabase } from '@/lib/supabase'

type Preview = {
  year: number
  net_surplus: number | string
  reserve: number | string
  cetf_local: number | string
  cetf_apex: number | string
  optional: number | string
  community: number | string
  remainder: number | string
  percentages: Record<string, number | string>
  already_closed: boolean
}

export function SurplusDistributionPage() {
  const qc = useQueryClient()
  const [year, setYear] = useState(currentYear() - 1)
  const [interestPct, setInterestPct] = useState('')
  const [confirmed, setConfirmed] = useState(false)

  const { data, error, isLoading } = useQuery({
    queryKey: ['surplus-preview', year],
    queryFn: async () => {
      const { data: d, error: e } = await supabase.rpc('get_surplus_preview', { p_year: year })
      if (e) throw e
      return d as Preview
    },
  })

  const close = useMutation({
    mutationFn: async () => {
      const pct = interestPct.trim() === '' ? null : Number(interestPct)
      const { data: d, error: e } = await supabase.rpc('close_fiscal_year', { p_year: year, p_interest_pct: pct })
      if (e) throw e
      return d
    },
    onSuccess: () => {
      setConfirmed(false)
      void qc.invalidateQueries({ queryKey: ['surplus-preview'] })
      void qc.invalidateQueries({ queryKey: ['fs-balances'] })
      void qc.invalidateQueries({ queryKey: ['fiscal-periods'] })
      void qc.invalidateQueries({ queryKey: ['ops-exceptions'] })
    },
  })

  const net = data ? toCents(data.net_surplus) : 0
  const remainder = data ? toCents(data.remainder) : 0
  const pctNum = interestPct.trim() === '' ? null : Number(interestPct)
  const pctValid = pctNum !== null && Number.isFinite(pctNum) && pctNum >= 0 && pctNum <= 100
  const interest = pctValid ? Math.round((remainder * (pctNum as number)) / 100) : 0
  const patronage = remainder - interest
  const needsSplit = net > 0 && remainder > 0
  const canClose = !!data && !data.already_closed && (!needsSplit || pctValid)

  const rows: [string, string, number][] = data
    ? [
        ['Reserve Fund', `${data.percentages.reserve}%`, toCents(data.reserve)],
        ['Cooperative Education and Training Fund (local)', `${data.percentages.cetf_local}%`, toCents(data.cetf_local)],
        ['Due to CETF (Apex)', `${data.percentages.cetf_apex}%`, toCents(data.cetf_apex)],
        ['Optional Fund', `${data.percentages.optional}%`, toCents(data.optional)],
        ['Community Development Fund', `${data.percentages.community}%`, toCents(data.community)],
      ]
    : []

  return (
    <div className="space-y-6">
      <PageHeader
        title="Surplus Distribution and Year-End Close"
        description="Closes income and expense into net surplus, distributes it using the configured percentages, and locks the year. The Board only decides how the remainder splits."
        icon={<PieChart className="h-7 w-7" />}
        actions={<YearSelect year={year} onChange={(y) => { setYear(y); setConfirmed(false) }} />}
      />

      {error ? <p className="text-sm text-red-600">{(error as Error).message}</p> : null}
      {isLoading ? <p className="text-sm text-slate-500">Loading…</p> : null}

      {data ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Net surplus for {year}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-3xl font-bold tabular-nums text-navy">{formatStatementAmount(net)}</p>

            {data.already_closed ? (
              <p className="rounded-md bg-green-50 p-3 text-sm text-green-900">
                Fiscal year {year} is already closed and distributed. See the{' '}
                <Link className="underline" to="/admin/operations/statements/operations">
                  Statement of Operations
                </Link>{' '}
                for the posted distribution.
              </p>
            ) : null}

            {net <= 0 && !data.already_closed ? (
              <p className="rounded-md bg-amber-50 p-3 text-sm text-amber-900">
                Net surplus is not positive, so nothing is distributed. Closing still zeroes income and expense and locks the year.
              </p>
            ) : null}

            {net > 0 ? (
              <table className="w-full max-w-2xl text-sm">
                <tbody>
                  {rows.map(([label, pct, amount]) => (
                    <tr key={label} className="border-b">
                      <td className="py-1.5">{label}</td>
                      <td className="py-1.5 text-right text-slate-500">{pct}</td>
                      <td className="py-1.5 text-right tabular-nums">{formatStatementAmount(amount)}</td>
                    </tr>
                  ))}
                  <tr className="border-b font-semibold">
                    <td className="py-1.5">Remainder for interest on share capital and patronage refund</td>
                    <td />
                    <td className="py-1.5 text-right tabular-nums">{formatStatementAmount(remainder)}</td>
                  </tr>
                  {needsSplit ? (
                    <>
                      <tr>
                        <td className="py-1.5 pl-4 text-slate-600">Interest on share capital payable</td>
                        <td />
                        <td className="py-1.5 text-right tabular-nums">{pctValid ? formatStatementAmount(interest) : '-'}</td>
                      </tr>
                      <tr>
                        <td className="py-1.5 pl-4 text-slate-600">Patronage refund payable</td>
                        <td />
                        <td className="py-1.5 text-right tabular-nums">{pctValid ? formatStatementAmount(patronage) : '-'}</td>
                      </tr>
                    </>
                  ) : null}
                </tbody>
              </table>
            ) : null}

            {needsSplit && !data.already_closed ? (
              <div className="max-w-sm">
                <label className="text-sm text-slate-600" htmlFor="interest-pct">
                  Board decision: % of the remainder paid as interest on share capital (the rest is patronage refund)
                </label>
                <Input
                  id="interest-pct"
                  inputMode="decimal"
                  value={interestPct}
                  onChange={(e) => setInterestPct(e.target.value)}
                  placeholder="e.g. 50"
                />
              </div>
            ) : null}

            {!data.already_closed ? (
              <div className="space-y-3 border-t pt-4">
                <label className="flex items-start gap-2 text-sm">
                  <input type="checkbox" className="mt-1" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
                  <span>
                    I confirm all twelve months of {year} are complete. Closing posts the closing and distribution entries
                    and locks the year. Reopen individual months in Period Close if a correction is needed.
                  </span>
                </label>
                <Button variant="navy" disabled={!canClose || !confirmed || close.isPending} onClick={() => close.mutate()}>
                  Close fiscal year {year}
                </Button>
                {close.error ? <p className="text-sm text-red-600">{(close.error as Error).message}</p> : null}
                {close.isSuccess ? <p className="text-sm text-green-700">Year closed and surplus distributed.</p> : null}
              </div>
            ) : null}

            <p className="text-xs text-slate-500">
              Percentages are editable in{' '}
              <Link className="underline" to="/admin/settings/surplus-distribution">
                Settings
              </Link>
              .
            </p>
          </CardContent>
        </Card>
      ) : null}
    </div>
  )
}
