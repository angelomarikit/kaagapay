import { useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, Users } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { CurrencyDisplay } from '@/components/shared/CurrencyDisplay'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { PageHeader } from '@/components/shared/PageHeader'
import { useEncoderCatalog } from '@/features/encoder/useEncoderCatalog'
import { fundMethodOptions, parseAmountToCents, todayInManila } from '@/lib/encoder'
import { relationOne } from '@/lib/supabaseRelation'
import { supabase } from '@/lib/supabase'

type Tab = 'contribution' | 'repayment' | 'withdrawal'

const TABS: { id: Tab; label: string; hint: string }[] = [
  { id: 'contribution', label: 'Savings / capital share', hint: 'A member pays savings, capital share, subscription, butaw or a membership fee.' },
  { id: 'repayment', label: 'Loan payment', hint: 'A member pays on a loan. Interest is taken first, then principal, automatically.' },
  { id: 'withdrawal', label: 'Withdrawal', hint: 'A member takes out savings or capital share. It cannot be more than their balance.' },
]

const selectClass = 'flex h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm'

function defaultFundFor(categoryCode: string | undefined): string {
  switch (categoryCode) {
    case 'savings':
      return 'fund:SAVINGS'
    case 'butaw':
    case 'membership_fee':
      return 'fund:BUTAW'
    default:
      return 'fund:C-SHARE'
  }
}

type MemberOption = { id: string; member_code: string; full_name: string; status: string }

function MemberPicker({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const [filter, setFilter] = useState('')
  const { data: members = [] } = useQuery({
    queryKey: ['members', 'encoder-dropdown'],
    queryFn: async () => {
      const { data, error } = await supabase.from('members').select('id, member_code, full_name, status').order('full_name')
      if (error) throw error
      return (data ?? []) as MemberOption[]
    },
    staleTime: 60_000,
  })
  const shown = useMemo(() => {
    const q = filter.trim().toLowerCase()
    const list = q ? members.filter((m) => m.full_name.toLowerCase().includes(q) || m.member_code.toLowerCase().includes(q)) : members
    return list.slice(0, 100)
  }, [members, filter])
  return (
    <div className="space-y-2">
      <Label htmlFor="member-filter">Member</Label>
      <Input id="member-filter" placeholder="Type a name or member number to find them" value={filter} onChange={(e) => setFilter(e.target.value)} />
      <select aria-label="Select member" className={selectClass} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Select member…</option>
        {shown.map((m) => (
          <option key={m.id} value={m.id}>
            {m.full_name} ({m.member_code}){m.status !== 'active' ? ` — ${m.status}` : ''}
          </option>
        ))}
      </select>
    </div>
  )
}

export function MemberTransactionsPage() {
  const qc = useQueryClient()
  const { funds } = useEncoderCatalog()
  const methods = fundMethodOptions(funds)
  const [tab, setTab] = useState<Tab>('contribution')
  const [memberId, setMemberId] = useState('')
  const [amount, setAmount] = useState('')
  const [receipt, setReceipt] = useState('')
  const [notes, setNotes] = useState('')
  const [date, setDate] = useState(todayInManila())
  const [categoryId, setCategoryId] = useState('')
  const [loanId, setLoanId] = useState('')
  const [kind, setKind] = useState<'savings' | 'share'>('savings')
  const [method, setMethod] = useState('')
  const [done, setDone] = useState<string | null>(null)
  const requestId = useRef(crypto.randomUUID())

  const { data: categories = [] } = useQuery({
    queryKey: ['contribution-categories'],
    queryFn: async () => {
      const { data, error } = await supabase.from('contribution_categories').select('id, code, name').order('name')
      if (error) throw error
      return (data ?? []) as { id: string; code: string; name: string }[]
    },
  })

  const { data: loans = [] } = useQuery({
    queryKey: ['member-active-loans', memberId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('loans')
        .select('id, loan_number, outstanding_principal, status')
        .eq('member_id', memberId)
        .in('status', ['active', 'delinquent'])
      if (error) throw error
      return (data ?? []) as { id: string; loan_number: string; outstanding_principal: string; status: string }[]
    },
    enabled: tab === 'repayment' && Boolean(memberId),
  })

  const { data: recentContributions = [] } = useQuery({
    queryKey: ['contributions', 'encoder-recent'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('contributions')
        .select('id, amount, contributed_at, receipt_reference, members(full_name), contribution_categories(name)')
        .order('contributed_at', { ascending: false })
        .limit(10)
      if (error) throw error
      return (data ?? []).map((r) => {
        const row = r as unknown as {
          id: string
          amount: string
          contributed_at: string
          receipt_reference: string | null
          members: { full_name: string } | { full_name: string }[] | null
          contribution_categories: { name: string } | { name: string }[] | null
        }
        return { ...row, members: relationOne(row.members), contribution_categories: relationOne(row.contribution_categories) }
      })
    },
    enabled: tab === 'contribution',
  })

  const selectedCategory = categories.find((c) => c.id === categoryId) ?? categories.find((c) => c.code === 'share_capital')
  const effectiveMethod =
    method ||
    (tab === 'contribution'
      ? defaultFundFor(selectedCategory?.code)
      : tab === 'withdrawal'
        ? kind === 'savings'
          ? 'fund:SAVINGS'
          : 'fund:C-SHARE'
        : 'fund:C-SHARE')

  function reset() {
    setAmount('')
    setReceipt('')
    setNotes('')
    setMethod('')
    requestId.current = crypto.randomUUID()
  }

  const save = useMutation({
    mutationFn: async () => {
      if (!memberId) throw new Error('Select a member first.')
      const cents = parseAmountToCents(amount)
      if (!cents || cents <= 0) throw new Error('Enter an amount greater than zero.')
      const amt = (cents / 100).toFixed(2)
      if (tab === 'contribution') {
        const { error } = await supabase.rpc('record_contribution', {
          payload: {
            member_id: memberId,
            amount: amt,
            category_id: categoryId || null,
            payment_method: effectiveMethod,
            receipt_reference: receipt || null,
            notes: notes || null,
            contributed_at: `${date}T12:00:00+08:00`,
            client_request_id: requestId.current,
          },
        })
        if (error) throw error
        return `${selectedCategory?.name ?? 'Contribution'} of ₱${amt} recorded.`
      }
      if (tab === 'repayment') {
        if (!loanId) throw new Error('Select the loan being paid.')
        const { error } = await supabase.rpc('record_loan_repayment', {
          payload: {
            loan_id: loanId,
            amount: amt,
            payment_method: effectiveMethod,
            receipt_reference: receipt || null,
            client_request_id: requestId.current,
          },
        })
        if (error) throw error
        return `Loan payment of ₱${amt} recorded.`
      }
      const { error } = await supabase.rpc('record_member_withdrawal', {
        payload: {
          member_id: memberId,
          kind,
          amount: amt,
          payment_method: effectiveMethod,
          receipt_reference: receipt || null,
          withdrawn_on: date,
          client_request_id: requestId.current,
        },
      })
      if (error) throw error
      return `${kind === 'savings' ? 'Savings' : 'Capital share'} withdrawal of ₱${amt} recorded.`
    },
    onSuccess: (msg) => {
      setDone(msg)
      reset()
      qc.invalidateQueries({ queryKey: ['contributions'] })
      qc.invalidateQueries({ queryKey: ['member-active-loans'] })
      qc.invalidateQueries({ queryKey: ['encoder-day'] })
      qc.invalidateQueries({ queryKey: ['encoder-monthly'] })
      qc.invalidateQueries({ queryKey: ['fs-balances'] })
    },
    onError: () => setDone(null),
  })

  const current = TABS.find((t) => t.id === tab)!

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title="Member Transactions"
        description="Savings, capital share, loan payments and withdrawals are recorded one member at a time so each member's ledger stays correct."
        icon={<Users className="h-7 w-7" />}
      />

      <div className="mb-4 flex flex-wrap gap-2">
        {TABS.map((t) => (
          <Button
            key={t.id}
            type="button"
            variant={tab === t.id ? 'default' : 'outline'}
            onClick={() => {
              setTab(t.id)
              setDone(null)
              setMethod('')
            }}
          >
            {t.label}
          </Button>
        ))}
      </div>

      <Card className="mb-6">
        <CardHeader>
          <CardTitle className="text-base">{current.label}</CardTitle>
          <p className="text-xs text-slate-500">{current.hint}</p>
        </CardHeader>
        <CardContent className="grid gap-4">
          <MemberPicker
            value={memberId}
            onChange={(id) => {
              setMemberId(id)
              setLoanId('')
              setDone(null)
            }}
          />

          {tab === 'contribution' ? (
            <div>
              <Label htmlFor="category">Type</Label>
              <select id="category" className={selectClass} value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
                <option value="">Capital share (default)</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          ) : null}

          {tab === 'repayment' ? (
            <div>
              <Label htmlFor="loan">Loan</Label>
              <select id="loan" className={selectClass} value={loanId} onChange={(e) => setLoanId(e.target.value)} disabled={!memberId}>
                <option value="">{memberId ? (loans.length ? 'Select loan…' : 'This member has no active loan') : 'Select a member first'}</option>
                {loans.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.loan_number} — balance ₱{Number(l.outstanding_principal).toLocaleString('en-PH', { minimumFractionDigits: 2 })}
                  </option>
                ))}
              </select>
            </div>
          ) : null}

          {tab === 'withdrawal' ? (
            <div>
              <Label htmlFor="kind">Taken from</Label>
              <select id="kind" className={selectClass} value={kind} onChange={(e) => setKind(e.target.value as 'savings' | 'share')}>
                <option value="savings">Savings</option>
                <option value="share">Capital share</option>
              </select>
            </div>
          ) : null}

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="amount">Amount (PHP)</Label>
              <Input id="amount" inputMode="decimal" placeholder="0.00" value={amount} onChange={(e) => setAmount(e.target.value)} />
            </div>
            {tab !== 'repayment' ? (
              <div>
                <Label htmlFor="date">Date</Label>
                <Input id="date" type="date" value={date} max={todayInManila()} onChange={(e) => setDate(e.target.value)} />
              </div>
            ) : null}
            <div>
              <Label htmlFor="method">{tab === 'withdrawal' ? 'Paid out of' : 'Goes into'}</Label>
              <select id="method" className={selectClass} value={effectiveMethod} onChange={(e) => setMethod(e.target.value)}>
                {methods.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label htmlFor="receipt">OR / voucher number</Label>
              <Input id="receipt" value={receipt} onChange={(e) => setReceipt(e.target.value)} />
            </div>
          </div>

          {tab === 'contribution' ? (
            <div>
              <Label htmlFor="notes">Notes</Label>
              <Input id="notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
            </div>
          ) : null}

          <div className="flex items-center gap-3">
            <Button onClick={() => save.mutate()} disabled={save.isPending}>
              {save.isPending ? 'Saving…' : 'Save'}
            </Button>
            {done ? (
              <span className="flex items-center gap-2 text-sm font-medium text-green-700">
                <CheckCircle2 className="h-4 w-4" />
                {done}
              </span>
            ) : null}
          </div>
          {save.error ? <p className="text-sm text-red-600">{(save.error as Error).message}</p> : null}
        </CardContent>
      </Card>

      {tab === 'contribution' ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Latest savings and share entries</CardTitle>
          </CardHeader>
          <CardContent className="overflow-x-auto p-0">
            <table className="w-full text-sm">
              <tbody>
                {recentContributions.map((r) => (
                  <tr key={r.id} className="border-t">
                    <td className="px-4 py-2">{r.members?.full_name ?? '—'}</td>
                    <td className="px-4 py-2 text-slate-600">{r.contribution_categories?.name ?? ''}</td>
                    <td className="px-4 py-2 text-right">
                      <CurrencyDisplay amount={r.amount} />
                    </td>
                    <td className="px-4 py-2 text-xs text-slate-500">{new Date(r.contributed_at).toLocaleDateString()}</td>
                  </tr>
                ))}
                {recentContributions.length === 0 ? (
                  <tr>
                    <td className="p-4 text-sm text-slate-500">Nothing yet.</td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </CardContent>
        </Card>
      ) : null}
    </div>
  )
}
