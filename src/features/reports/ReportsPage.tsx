import { BarChart3 } from 'lucide-react'
import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { KpiCard } from '@/components/shared/KpiCard'
import { PageHeader } from '@/components/shared/PageHeader'
import { currentYear, fetchBalances, yearRange } from '@/features/operations/statementShared'
import { formatPeso } from '@/lib/money'
import { buildOperations } from '@/lib/statements'
import { supabase } from '@/lib/supabase'

export function ReportsPage() {
  const year = currentYear()

  const { data: stats } = useQuery({
    queryKey: ['reports-overview', year],
    queryFn: async () => {
      const { from, to } = yearRange(year)
      const [
        balances,
        { count: members },
        { data: collections },
        { data: fuel },
        { data: opex },
        { data: loans },
      ] = await Promise.all([
        fetchBalances(from, to),
        supabase.from('members').select('*', { count: 'exact', head: true }),
        supabase.from('collection_transactions').select('total_amount, collected_at').eq('verification_status', 'confirmed'),
        supabase.from('fuel_transactions').select('total_cost, transaction_date'),
        supabase.from('operating_expenses').select('amount, expense_date'),
        supabase.from('loans').select('outstanding_principal, status').in('status', ['active', 'delinquent']),
      ])

      // Revenue, expenses, and net surplus always come from the general ledger (never mixing share capital/savings into income).
      const ops = buildOperations(balances)
      const sum = (rows: { total_amount?: string; amount?: string; total_cost?: string }[], key: 'total_amount' | 'amount' | 'total_cost') =>
        (rows ?? []).reduce((s, r) => s + Number(r[key] ?? 0), 0)
      const loanBal = (loans ?? []).reduce((s, r) => s + Number((r as { outstanding_principal: string }).outstanding_principal), 0)

      const monthly = new Map<string, { income: number; expense: number }>()
      const touch = (d: string, kind: 'income' | 'expense', amt: number) => {
        const key = d.slice(0, 7)
        const row = monthly.get(key) ?? { income: 0, expense: 0 }
        row[kind] += amt
        monthly.set(key, row)
      }
      for (const c of collections ?? []) {
        touch((c as { collected_at: string }).collected_at, 'income', Number((c as { total_amount: string }).total_amount))
      }
      for (const f of fuel ?? []) {
        touch((f as { transaction_date: string }).transaction_date, 'expense', Number((f as { total_cost: string }).total_cost))
      }
      for (const e of opex ?? []) {
        touch((e as { expense_date: string }).expense_date, 'expense', Number((e as { amount: string }).amount))
      }
      const trend = [...monthly.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .slice(-6)
        .map(([key, v]) => ({
          month: new Date(key + '-01').toLocaleString('en-PH', { month: 'short' }),
          income: Math.round(v.income),
          expense: Math.round(v.expense),
        }))

      return {
        totalMembers: members ?? 0,
        income: ops.totalRevenue,
        expense: ops.totalExpenses,
        surplus: ops.netSurplus,
        loanBal,
        trend,
        fuelTotal: sum(fuel ?? [], 'total_cost'),
        opexTotal: sum(opex ?? [], 'amount'),
      }
    },
  })

  const expenseBreakdown = useMemo(() => {
    if (!stats) return []
    const total = stats.fuelTotal + stats.opexTotal || 1
    return [
      { name: 'Fuel', value: Math.round((stats.fuelTotal / total) * 100), color: '#1565c0' },
      { name: 'Operating', value: Math.round((stats.opexTotal / total) * 100), color: '#e53935' },
    ].filter((x) => x.value > 0)
  }, [stats])

  return (
    <div>
      <PageHeader
        title="Reports & Analytics"
        description={`Live ${year} cooperative figures computed directly from the general ledger.`}
        icon={<BarChart3 className="h-7 w-7" />}
        actions={
          <Button variant="outline" onClick={() => window.print()}>
            Print / save PDF
          </Button>
        }
      />
      <div className="mb-6 grid gap-4 md:grid-cols-5">
        <KpiCard label="Total revenue (YTD)" value={formatPeso(stats?.income ?? 0)} icon={BarChart3} />
        <KpiCard label="Total expenses (YTD)" value={formatPeso(stats?.expense ?? 0)} icon={BarChart3} />
        <KpiCard label="Net surplus (YTD)" value={formatPeso(stats?.surplus ?? 0)} icon={BarChart3} iconClassName="bg-green-50 text-green-700" />
        <KpiCard label="Total members" value={String(stats?.totalMembers ?? '—')} icon={BarChart3} />
        <KpiCard label="Outstanding loans" value={formatPeso(stats?.loanBal ?? 0)} icon={BarChart3} />
      </div>
      <div className="grid gap-6 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle>Official cooperative reports</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-2 text-sm">
            <Link className="rounded-md border px-3 py-2 font-medium text-navy hover:bg-slate-50" to="/admin/operations/statements/financial-condition">
              Statement of Financial Condition
            </Link>
            <Link className="rounded-md border px-3 py-2 font-medium text-navy hover:bg-slate-50" to="/admin/operations/statements/operations">
              Statement of Operations
            </Link>
            <Link className="rounded-md border px-3 py-2 font-medium text-navy hover:bg-slate-50" to="/admin/operations/statements/cash-flows">
              Statement of Cash Flows
            </Link>
            <Link className="rounded-md border px-3 py-2 font-medium text-navy hover:bg-slate-50" to="/admin/operations/statements/changes-in-equity">
              Statement of Changes in Equity
            </Link>
            <Link className="rounded-md border px-3 py-2 font-medium text-navy hover:bg-slate-50" to="/admin/operations/collections-report">
              Monthly Collections &amp; Disbursements
            </Link>
          </CardContent>
        </Card>
        <Card className="lg:col-span-1">
          <CardHeader>
            <CardTitle>POS collections vs fleet/opex (6 mo)</CardTitle>
          </CardHeader>
          <CardContent className="h-64">
            {(stats?.trend.length ?? 0) > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={stats?.trend}>
                  <XAxis dataKey="month" />
                  <YAxis />
                  <Tooltip formatter={(v) => formatPeso(Number(v))} />
                  <Bar dataKey="income" fill="#43a047" name="Collections" />
                  <Bar dataKey="expense" fill="#e53935" name="Expenses" />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <p className="text-sm text-slate-500">Post collections or record expenses to see trends.</p>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Fleet &amp; operating expense mix</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            {expenseBreakdown.length ? (
              expenseBreakdown.map((e) => (
                <div key={e.name} className="flex justify-between">
                  <span>{e.name}</span>
                  <span>{e.value}%</span>
                </div>
              ))
            ) : (
              <p className="text-slate-500">No operating expenses yet.</p>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
