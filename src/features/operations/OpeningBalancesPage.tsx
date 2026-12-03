import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Landmark, Plus, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { PageHeader } from '@/components/shared/PageHeader'
import { formatStatementAmount, toCents } from '@/lib/statements'
import { supabase } from '@/lib/supabase'

type Account = { id: string; code: string; name: string; normal_balance: 'debit' | 'credit'; is_active: boolean }
type Member = { id: string; member_code: string; full_name: string }
type Line = { key: number; accountId: string; amount: string; memberId: string }
type OpeningEntry = { id: string; entry_date: string; reference: string }

const PPE_KNOWN: { code: string; amount: string }[] = [
  { code: '1510', amount: '368497.00' },
  { code: '1511', amount: '98266.00' },
  { code: '1520', amount: '154833.00' },
  { code: '1521', amount: '77417.00' },
]

export function OpeningBalancesPage() {
  const qc = useQueryClient()
  const [asOf, setAsOf] = useState(`${new Date().getFullYear() - 1}-12-31`)
  const [lines, setLines] = useState<Line[]>([{ key: 1, accountId: '', amount: '', memberId: '' }])

  const { data: accounts = [] } = useQuery({
    queryKey: ['coa-all'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('chart_of_accounts')
        .select('id, code, name, normal_balance, is_active')
        .eq('is_active', true)
        .order('code')
      if (error) throw error
      return data as Account[]
    },
  })

  const { data: members = [] } = useQuery({
    queryKey: ['members', 'opening'],
    queryFn: async () => {
      const { data, error } = await supabase.from('members').select('id, member_code, full_name').order('full_name')
      if (error) throw error
      return data as Member[]
    },
  })

  const { data: existing = [] } = useQuery({
    queryKey: ['opening-entries'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('journal_entries')
        .select('id, entry_date, reference')
        .eq('source_type', 'opening')
        .eq('status', 'posted')
        .order('entry_date', { ascending: false })
      if (error) throw error
      return data as OpeningEntry[]
    },
  })

  const byId = new Map(accounts.map((a) => [a.id, a]))
  const byCode = new Map(accounts.map((a) => [a.code, a]))

  const sides = lines.map((l) => {
    const acct = byId.get(l.accountId)
    const cents = toCents(l.amount)
    return {
      line: l,
      debit: acct?.normal_balance === 'debit' ? cents : 0,
      credit: acct?.normal_balance === 'credit' ? cents : 0,
    }
  })
  const totalDebit = sides.reduce((a, s) => a + s.debit, 0)
  const totalCredit = sides.reduce((a, s) => a + s.credit, 0)
  const diff = totalDebit - totalCredit

  const update = (key: number, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)))
  const nextKey = () => Math.max(0, ...lines.map((l) => l.key)) + 1

  const loadPpe = () => {
    let k = nextKey()
    const added: Line[] = PPE_KNOWN.flatMap((p) => {
      const a = byCode.get(p.code)
      return a ? [{ key: k++, accountId: a.id, amount: p.amount, memberId: '' }] : []
    })
    setLines((ls) => [...ls.filter((l) => l.accountId || l.amount), ...added])
  }

  const plug = () => {
    const a = byCode.get('3900')
    if (!a || diff === 0) return
    // debit-normal sum exceeds credits -> add to 3900 (credit-normal); otherwise reduce
    const amount = (Math.abs(diff) / 100).toFixed(2)
    if (diff < 0) {
      window.alert('Credits exceed debits. Add the missing debit-side accounts instead of plugging.')
      return
    }
    setLines((ls) => [...ls, { key: nextKey(), accountId: a.id, amount, memberId: '' }])
  }

  const post = useMutation({
    mutationFn: async () => {
      const payloadLines = sides
        .filter((s) => s.debit > 0 || s.credit > 0)
        .map((s) => ({
          account_id: s.line.accountId,
          debit: (s.debit / 100).toFixed(2),
          credit: (s.credit / 100).toFixed(2),
          member_id: s.line.memberId || null,
          description: 'Opening balance',
        }))
      if (payloadLines.length === 0) throw new Error('Enter at least one balance.')
      const { error } = await supabase.rpc('post_opening_balances', { payload: { as_of: asOf, lines: payloadLines } })
      if (error) throw error
    },
    onSuccess: () => {
      setLines([{ key: 1, accountId: '', amount: '', memberId: '' }])
      void qc.invalidateQueries({ queryKey: ['opening-entries'] })
      void qc.invalidateQueries({ queryKey: ['fs-balances'] })
      void qc.invalidateQueries({ queryKey: ['ops-exceptions'] })
    },
  })

  const voidOpening = useMutation({
    mutationFn: async (date: string) => {
      const { error } = await supabase.rpc('void_opening_balances', { p_as_of: date })
      if (error) throw error
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['opening-entries'] })
      void qc.invalidateQueries({ queryKey: ['fs-balances'] })
    },
  })

  return (
    <div className="space-y-6">
      <PageHeader
        title="Opening Balances"
        description="Enter the balances from the signed Statement of Financial Condition once. Enter each balance in its normal sign (assets debit, liabilities and equity credit; accumulated depreciation is a credit balance)."
        icon={<Landmark className="h-7 w-7" />}
      />

      {existing.length ? (
        <Card className="border-amber-300 bg-amber-50">
          <CardContent className="space-y-2 p-4 text-sm">
            <p className="font-semibold text-amber-900">Opening balances already posted</p>
            {existing.map((e) => (
              <div key={e.id} className="flex items-center justify-between">
                <span>
                  {e.reference} as of {e.entry_date}
                </span>
                <Button
                  size="sm"
                  variant="dangerOutline"
                  disabled={voidOpening.isPending}
                  onClick={() => {
                    if (window.confirm(`Void the opening balances as of ${e.entry_date}? You can then re-enter them.`)) {
                      voidOpening.mutate(e.entry_date)
                    }
                  }}
                >
                  Void
                </Button>
              </div>
            ))}
            {voidOpening.error ? <p className="text-red-600">{(voidOpening.error as Error).message}</p> : null}
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">New opening balance entry</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-end gap-4">
            <div>
              <label className="text-sm text-slate-600" htmlFor="asof">
                As of (last day of the prior year)
              </label>
              <Input id="asof" type="date" value={asOf} onChange={(e) => setAsOf(e.target.value)} className="w-48" />
            </div>
            <Button variant="outline" size="sm" onClick={loadPpe}>
              Load PPE figures from the printed note
            </Button>
          </div>

          <div className="space-y-2">
            {lines.map((l) => {
              const acct = byId.get(l.accountId)
              return (
                <div key={l.key} className="grid gap-2 sm:grid-cols-[2fr_1fr_1.5fr_auto]">
                  <select
                    className="h-10 rounded-md border border-slate-300 bg-white px-3 text-sm"
                    value={l.accountId}
                    onChange={(e) => update(l.key, { accountId: e.target.value })}
                  >
                    <option value="">Account…</option>
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.code} {a.name} ({a.normal_balance})
                      </option>
                    ))}
                  </select>
                  <Input
                    inputMode="decimal"
                    placeholder={acct ? `Balance (${acct.normal_balance})` : 'Balance'}
                    value={l.amount}
                    onChange={(e) => update(l.key, { amount: e.target.value })}
                  />
                  <select
                    className="h-10 rounded-md border border-slate-300 bg-white px-3 text-sm"
                    value={l.memberId}
                    onChange={(e) => update(l.key, { memberId: e.target.value })}
                  >
                    <option value="">No member (control total)</option>
                    {members.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.full_name} ({m.member_code})
                      </option>
                    ))}
                  </select>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Remove line"
                    onClick={() => setLines((ls) => (ls.length > 1 ? ls.filter((x) => x.key !== l.key) : ls))}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              )
            })}
            <Button variant="outline" size="sm" onClick={() => setLines((ls) => [...ls, { key: nextKey(), accountId: '', amount: '', memberId: '' }])}>
              <Plus className="h-4 w-4" /> Add line
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-6 border-t pt-4 text-sm">
            <span>
              Debits <strong className="tabular-nums">{formatStatementAmount(totalDebit)}</strong>
            </span>
            <span>
              Credits <strong className="tabular-nums">{formatStatementAmount(totalCredit)}</strong>
            </span>
            <span className={diff === 0 ? 'text-green-700' : 'text-red-600'}>
              {diff === 0 ? 'Balanced' : `Difference ${formatStatementAmount(diff)}`}
            </span>
            {diff > 0 ? (
              <Button variant="outline" size="sm" onClick={plug}>
                Balance with undistributed surplus (3900)
              </Button>
            ) : null}
          </div>

          <p className="text-xs text-slate-500">
            Tip: for share capital, subscription and savings, enter one line per member so member balances agree with the
            control accounts. Loans should be entered as loans (Loans module) so the loan subledger matches.
          </p>

          <Button variant="navy" disabled={diff !== 0 || post.isPending} onClick={() => post.mutate()}>
            Post opening balances
          </Button>
          {post.error ? <p className="text-sm text-red-600">{(post.error as Error).message}</p> : null}
          {post.isSuccess ? <p className="text-sm text-green-700">Opening balances posted.</p> : null}
        </CardContent>
      </Card>
    </div>
  )
}
