import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Network } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { PageHeader } from '@/components/shared/PageHeader'
import { supabase } from '@/lib/supabase'

type Account = { id: string; code: string; name: string }
type EventRow = { event_key: string; account_id: string; description: string | null }
type CategoryRow = { category: string; label: string; account_id: string }
type ContribRow = { id: string; code: string; name: string; gl_account_id: string | null }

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

  const err = (setEvent.error ?? setCategory.error ?? setContrib.error ?? events.error) as Error | null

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
    </div>
  )
}
