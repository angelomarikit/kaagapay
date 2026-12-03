import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, Network } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { PageHeader } from '@/components/shared/PageHeader'
import { supabase } from '@/lib/supabase'

type Account = { id: string; code: string; name: string }
type EventRow = { event_key: string; account_id: string; description: string | null }
type CategoryRow = { category: string; label: string; account_id: string }
type ContribRow = { id: string; code: string; name: string; gl_account_id: string | null }
type FundRow = { code: string; name: string; cash_account_id: string; sort_order: number }
type EncoderCatRow = {
  id: string
  kind: 'receipt' | 'disbursement'
  code: string
  name: string
  section: string
  fund_code: string
  account_id: string | null
  entry_mode: 'direct' | 'module'
  confirmed: boolean
}

function AccountSelect({
  value,
  accounts,
  onChange,
  disabled,
}: {
  value: string | null
  accounts: Account[]
  onChange: (id: string) => void
  disabled?: boolean
}) {
  return (
    <select
      className="h-9 w-full max-w-sm rounded-md border border-slate-300 bg-white px-2 text-sm"
      value={value ?? ''}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value)}
    >
      <option value="">Select account…</option>
      {accounts.map((a) => (
        <option key={a.id} value={a.id}>
          {a.code} {a.name}
        </option>
      ))}
    </select>
  )
}

export function AccountMapPage() {
  const qc = useQueryClient()

  const { data: accounts = [] } = useQuery({
    queryKey: ['coa-map'],
    queryFn: async () => {
      const { data, error } = await supabase.from('chart_of_accounts').select('id, code, name').eq('is_active', true).order('code')
      if (error) throw error
      return data as Account[]
    },
  })

  const events = useQuery({
    queryKey: ['gl-account-map'],
    queryFn: async () => {
      const { data, error } = await supabase.from('gl_account_map').select('*').order('event_key')
      if (error) throw error
      return data as EventRow[]
    },
  })

  const categories = useQuery({
    queryKey: ['expense-category-map'],
    queryFn: async () => {
      const { data, error } = await supabase.from('expense_category_map').select('category, label, account_id').order('label')
      if (error) throw error
      return data as CategoryRow[]
    },
  })

  const contribs = useQuery({
    queryKey: ['contribution-categories-map'],
    queryFn: async () => {
      const { data, error } = await supabase.from('contribution_categories').select('id, code, name, gl_account_id').order('name')
      if (error) throw error
      return data as ContribRow[]
    },
  })

  const setEvent = useMutation({
    mutationFn: async ({ key, accountId }: { key: string; accountId: string }) => {
      const { error } = await supabase.from('gl_account_map').update({ account_id: accountId }).eq('event_key', key)
      if (error) throw error
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['gl-account-map'] }),
  })

  const setCategory = useMutation({
    mutationFn: async ({ category, accountId }: { category: string; accountId: string }) => {
      const { error } = await supabase.from('expense_category_map').update({ account_id: accountId }).eq('category', category)
      if (error) throw error
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['expense-category-map'] }),
  })

  const setContrib = useMutation({
    mutationFn: async ({ id, accountId }: { id: string; accountId: string }) => {
      const { error } = await supabase.from('contribution_categories').update({ gl_account_id: accountId }).eq('id', id)
      if (error) throw error
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['contribution-categories-map'] }),
  })

  const funds = useQuery({
    queryKey: ['cash-funds-map'],
    queryFn: async () => {
      const { data, error } = await supabase.from('cash_funds').select('code, name, cash_account_id, sort_order').order('sort_order')
      if (error) throw error
      return data as FundRow[]
    },
  })

  const encoderCats = useQuery({
    queryKey: ['encoder-categories-map'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('encoder_categories')
        .select('id, kind, code, name, section, fund_code, account_id, entry_mode, confirmed')
        .eq('entry_mode', 'direct')
        .order('kind', { ascending: false })
        .order('sort_order')
      if (error) throw error
      return data as EncoderCatRow[]
    },
  })

  const setFund = useMutation({
    mutationFn: async ({ code, accountId }: { code: string; accountId: string }) => {
      const { error } = await supabase.from('cash_funds').update({ cash_account_id: accountId }).eq('code', code)
      if (error) throw error
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['cash-funds-map'] }),
  })

  const setEncoderCat = useMutation({
    mutationFn: async ({ ids, accountId }: { ids: string[]; accountId?: string }) => {
      const patch: { confirmed: boolean; account_id?: string } = { confirmed: true }
      if (accountId) patch.account_id = accountId
      const { error } = await supabase.from('encoder_categories').update(patch).in('id', ids)
      if (error) throw error
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['encoder-categories-map'] })
      void qc.invalidateQueries({ queryKey: ['encoder-categories'] })
      void qc.invalidateQueries({ queryKey: ['ops-exceptions'] })
    },
  })

  const unconfirmed = (encoderCats.data ?? []).filter((c) => !c.confirmed)

  const err = (setEvent.error ?? setCategory.error ?? setContrib.error ?? events.error ?? setFund.error ?? setEncoderCat.error) as Error | null

  return (
    <div className="space-y-6">
      <PageHeader
        title="Account Map"
        description="Which ledger account each business event posts to. Change a mapping here instead of editing code. Changes apply to new postings only."
        icon={<Network className="h-7 w-7" />}
      />
      {err ? <p className="text-sm text-red-600">{err.message}</p> : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Business events</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {(events.data ?? []).map((e) => (
            <div key={e.event_key} className="grid items-center gap-2 sm:grid-cols-[1fr_2fr]">
              <div>
                <p className="text-sm font-medium">{e.description ?? e.event_key}</p>
                <p className="font-mono text-xs text-slate-500">{e.event_key}</p>
              </div>
              <AccountSelect
                value={e.account_id}
                accounts={accounts}
                disabled={setEvent.isPending}
                onChange={(id) => id && setEvent.mutate({ key: e.event_key, accountId: id })}
              />
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Expense categories</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {(categories.data ?? []).map((c) => (
            <div key={c.category} className="grid items-center gap-2 sm:grid-cols-[1fr_2fr]">
              <p className="text-sm font-medium">{c.label}</p>
              <AccountSelect
                value={c.account_id}
                accounts={accounts}
                disabled={setCategory.isPending}
                onChange={(id) => id && setCategory.mutate({ category: c.category, accountId: id })}
              />
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Member contribution categories</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {(contribs.data ?? []).map((c) => (
            <div key={c.id} className="grid items-center gap-2 sm:grid-cols-[1fr_2fr]">
              <p className="text-sm font-medium">{c.name}</p>
              <AccountSelect
                value={c.gl_account_id}
                accounts={accounts}
                disabled={setContrib.isPending}
                onChange={(id) => id && setContrib.mutate({ id: c.id, accountId: id })}
              />
            </div>
          ))}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Cash funds (the encoder&apos;s pockets)</CardTitle>
          <p className="text-xs text-slate-500">Each fund is a cash or bank account in the ledger. Money the encoder records in a fund lands in this account.</p>
        </CardHeader>
        <CardContent className="space-y-2">
          {(funds.data ?? []).map((f) => (
            <div key={f.code} className="grid items-center gap-2 sm:grid-cols-[1fr_2fr]">
              <p className="text-sm font-medium">{f.name}</p>
              <AccountSelect
                value={f.cash_account_id}
                accounts={accounts}
                disabled={setFund.isPending}
                onChange={(id) => id && setFund.mutate({ code: f.code, accountId: id })}
              />
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-start justify-between gap-3">
          <div>
            <CardTitle className="text-base">Encoder categories</CardTitle>
            <p className="text-xs text-slate-500">
              The lines on the Daily Collection Report and Cash Disbursement. Each posts to the account chosen here. Lines marked
              &quot;to confirm&quot; are my best reading of the workbook: check them once and confirm.
            </p>
          </div>
          {unconfirmed.length > 0 ? (
            <Button size="sm" disabled={setEncoderCat.isPending} onClick={() => setEncoderCat.mutate({ ids: unconfirmed.map((c) => c.id) })}>
              <CheckCircle2 className="mr-1 h-4 w-4" />
              Confirm all ({unconfirmed.length})
            </Button>
          ) : null}
        </CardHeader>
        <CardContent className="space-y-2">
          {(encoderCats.data ?? []).map((c) => (
            <div key={c.id} className="grid items-center gap-2 sm:grid-cols-[1fr_2fr_auto]">
              <div>
                <p className="text-sm font-medium">{c.name}</p>
                <p className="text-xs text-slate-500">
                  {c.kind === 'receipt' ? 'Collection' : 'Disbursement'} · {c.fund_code} · {c.section}
                </p>
              </div>
              <AccountSelect
                value={c.account_id}
                accounts={accounts}
                disabled={setEncoderCat.isPending}
                onChange={(id) => id && setEncoderCat.mutate({ ids: [c.id], accountId: id })}
              />
              {c.confirmed ? (
                <Badge variant="success">Confirmed</Badge>
              ) : (
                <Button size="sm" variant="outline" disabled={setEncoderCat.isPending} onClick={() => setEncoderCat.mutate({ ids: [c.id] })}>
                  To confirm
                </Button>
              )}
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  )
}
