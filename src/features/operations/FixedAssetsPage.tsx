import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Building2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { PageHeader } from '@/components/shared/PageHeader'
import { formatStatementAmount, toCents } from '@/lib/statements'
import { supabase } from '@/lib/supabase'

type Asset = {
  id: string
  asset_code: string
  name: string
  asset_class: string
  cost: number | string
  salvage_value: number | string
  useful_life_months: number
  depreciation_start: string
  accumulated_depreciation: number | string
  status: string
}

const CLASS_LABEL: Record<string, string> = {
  building: 'Building and improvements',
  leased_building: 'Building on leased/usufruct land',
  furniture: 'Furniture, fixtures and equipment',
  transport: 'Transportation equipment',
}

function monthString(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

export function FixedAssetsPage() {
  const qc = useQueryClient()
  const [month, setMonth] = useState(monthString(new Date()))
  const [open, setOpen] = useState(false)
  const [form, setForm] = useState({
    name: '',
    asset_class: 'furniture',
    cost: '',
    life_years: '5',
    acquired_on: '',
    payment: 'cash',
    historical: false,
    accumulated: '',
  })

  const { data: assets = [], error } = useQuery({
    queryKey: ['fixed-assets'],
    queryFn: async () => {
      const { data, error: e } = await supabase.from('fixed_assets').select('*').order('asset_code')
      if (e) throw e
      return data as Asset[]
    },
  })

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['fixed-assets'] })
    void qc.invalidateQueries({ queryKey: ['fs-balances'] })
    void qc.invalidateQueries({ queryKey: ['ops-exceptions'] })
  }

  const depreciate = useMutation({
    mutationFn: async () => {
      const { data, error: e } = await supabase.rpc('run_depreciation', { p_month: `${month}-01` })
      if (e) throw e
      return data as { posted: boolean; total?: number; message?: string }
    },
    onSuccess: refresh,
  })

  const add = useMutation({
    mutationFn: async () => {
      const cost = Number(form.cost)
      const years = Number(form.life_years)
      if (!form.name.trim()) throw new Error('Enter an asset name.')
      if (!cost || cost <= 0) throw new Error('Enter the cost.')
      if (!years || years <= 0) throw new Error('Enter the useful life in years.')
      const { error: e } = await supabase.rpc('add_fixed_asset', {
        payload: {
          name: form.name.trim(),
          asset_class: form.asset_class,
          cost: cost.toFixed(2),
          useful_life_months: Math.round(years * 12),
          acquired_on: form.acquired_on || null,
          payment: form.payment,
          // historical assets are already in the opening balances: register only, no acquisition entry
          post_acquisition: !form.historical,
          accumulated_depreciation: form.historical ? Number(form.accumulated || 0).toFixed(2) : '0.00',
        },
      })
      if (e) throw e
    },
    onSuccess: () => {
      setOpen(false)
      setForm({ ...form, name: '', cost: '', accumulated: '' })
      refresh()
    },
  })

  const totalCost = assets.reduce((a, x) => a + toCents(x.cost), 0)
  const totalAccum = assets.reduce((a, x) => a + toCents(x.accumulated_depreciation), 0)

  return (
    <div className="space-y-6">
      <PageHeader
        title="Fixed Assets"
        description="Register of property, plant and equipment. Depreciation is straight-line and posts monthly with one click."
        icon={<Building2 className="h-7 w-7" />}
        actions={<Button onClick={() => setOpen((v) => !v)}>Add asset</Button>}
      />

      {error ? <p className="text-sm text-red-600">{(error as Error).message}</p> : null}

      <Card>
        <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-end">
          <div>
            <Label htmlFor="dep-month">Depreciation month</Label>
            <Input id="dep-month" type="month" value={month} onChange={(e) => setMonth(e.target.value)} className="w-48" />
          </div>
          <Button onClick={() => depreciate.mutate()} disabled={depreciate.isPending || !/^\d{4}-\d{2}$/.test(month)}>
            Run depreciation
          </Button>
          {depreciate.data ? (
            <p className="text-sm text-slate-700">
              {depreciate.data.posted
                ? `Posted ${formatStatementAmount(toCents(depreciate.data.total))}`
                : (depreciate.data.message ?? 'Nothing to post')}
            </p>
          ) : null}
          {depreciate.error ? <p className="text-sm text-red-600">{(depreciate.error as Error).message}</p> : null}
        </CardContent>
      </Card>

      {open ? (
        <Card className="border-brand-blue">
          <CardHeader>
            <CardTitle className="text-base">Add fixed asset</CardTitle>
          </CardHeader>
          <CardContent className="grid max-w-xl gap-4">
            <div>
              <Label htmlFor="fa-name">Name</Label>
              <Input id="fa-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <Label htmlFor="fa-class">Class</Label>
                <select
                  id="fa-class"
                  className="flex h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm"
                  value={form.asset_class}
                  onChange={(e) => setForm({ ...form, asset_class: e.target.value })}
                >
                  {Object.entries(CLASS_LABEL).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <Label htmlFor="fa-life">Useful life (years)</Label>
                <Input id="fa-life" inputMode="decimal" value={form.life_years} onChange={(e) => setForm({ ...form, life_years: e.target.value })} />
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <Label htmlFor="fa-cost">Cost (PHP)</Label>
                <Input id="fa-cost" inputMode="decimal" value={form.cost} onChange={(e) => setForm({ ...form, cost: e.target.value })} />
              </div>
              <div>
                <Label htmlFor="fa-date">Acquired on</Label>
                <Input id="fa-date" type="date" value={form.acquired_on} onChange={(e) => setForm({ ...form, acquired_on: e.target.value })} />
              </div>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={form.historical} onChange={(e) => setForm({ ...form, historical: e.target.checked })} />
              Already in the opening balances (register only, post no acquisition entry)
            </label>
            {form.historical ? (
              <div>
                <Label htmlFor="fa-accum">Accumulated depreciation to date (PHP)</Label>
                <Input id="fa-accum" inputMode="decimal" value={form.accumulated} onChange={(e) => setForm({ ...form, accumulated: e.target.value })} />
              </div>
            ) : (
              <div>
                <Label htmlFor="fa-pay">Paid by</Label>
                <select
                  id="fa-pay"
                  className="flex h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm"
                  value={form.payment}
                  onChange={(e) => setForm({ ...form, payment: e.target.value })}
                >
                  <option value="cash">Cash</option>
                  <option value="payable">On credit (creates a payable)</option>
                </select>
              </div>
            )}
            <div className="flex gap-2">
              <Button onClick={() => add.mutate()} disabled={add.isPending}>
                Save asset
              </Button>
              <Button variant="outline" onClick={() => setOpen(false)}>
                Cancel
              </Button>
            </div>
            {add.error ? <p className="text-sm text-red-600">{(add.error as Error).message}</p> : null}
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardContent className="overflow-x-auto p-0">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-2 text-left">Asset</th>
                <th className="px-4 py-2 text-left">Class</th>
                <th className="px-4 py-2 text-right">Cost</th>
                <th className="px-4 py-2 text-right">Accumulated</th>
                <th className="px-4 py-2 text-right">Net book value</th>
                <th className="px-4 py-2 text-right">Monthly</th>
                <th className="px-4 py-2 text-right">Life</th>
              </tr>
            </thead>
            <tbody>
              {assets.map((a) => {
                const cost = toCents(a.cost)
                const accum = toCents(a.accumulated_depreciation)
                const monthly = Math.round((cost - toCents(a.salvage_value)) / a.useful_life_months)
                return (
                  <tr key={a.id} className="border-t">
                    <td className="px-4 py-2">
                      {a.name} <span className="text-xs text-slate-500">({a.asset_code})</span>
                    </td>
                    <td className="px-4 py-2 text-slate-600">{CLASS_LABEL[a.asset_class] ?? a.asset_class}</td>
                    <td className="px-4 py-2 text-right tabular-nums">{formatStatementAmount(cost)}</td>
                    <td className="px-4 py-2 text-right tabular-nums">{formatStatementAmount(accum)}</td>
                    <td className="px-4 py-2 text-right tabular-nums">{formatStatementAmount(cost - accum)}</td>
                    <td className="px-4 py-2 text-right tabular-nums">{formatStatementAmount(monthly)}</td>
                    <td className="px-4 py-2 text-right">{a.useful_life_months / 12} yrs</td>
                  </tr>
                )
              })}
              <tr className="border-t-2 border-navy bg-slate-50 font-bold text-navy">
                <td className="px-4 py-2" colSpan={2}>
                  Total
                </td>
                <td className="px-4 py-2 text-right tabular-nums">{formatStatementAmount(totalCost)}</td>
                <td className="px-4 py-2 text-right tabular-nums">{formatStatementAmount(totalAccum)}</td>
                <td className="px-4 py-2 text-right tabular-nums">{formatStatementAmount(totalCost - totalAccum)}</td>
                <td colSpan={2} />
              </tr>
            </tbody>
          </table>
        </CardContent>
      </Card>
    </div>
  )
}
