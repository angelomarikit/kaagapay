import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, Navigate, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { EmptyState } from '@/components/shared/EmptyState'
import { PageHeader } from '@/components/shared/PageHeader'
import {
  YearSelect,
  currentYear,
  useBalances,
  yearRange,
} from '@/features/operations/statementShared'
import { NOTE_BY_KEY, NOTE_SPECS, type NoteAction, type NoteKind } from '@/lib/fsConfig'
import { buildNote, formatStatementAmount, toCents } from '@/lib/statements'
import { supabase } from '@/lib/supabase'

const KIND_LABEL: Record<NoteKind, string> = {
  asset: 'Assets',
  liability: 'Liabilities',
  equity: 'Equity',
  income: 'Income',
  expense: 'Expenses',
}

export function NotesIndexPage() {
  const [year, setYear] = useState(currentYear())
  const { current, prior, isLoading, error } = useBalances(year)

  return (
    <div>
      <PageHeader
        title="Notes to the Financial Statements"
        description="One page per account group. Each note lists its accounts, current and prior year, with drill-down to the journal lines."
        actions={<YearSelect year={year} onChange={setYear} />}
      />
      {error ? <EmptyState title="Could not load notes" description={error.message} /> : null}
      {isLoading ? <p className="text-sm text-slate-500">Loading…</p> : null}
      {current ? (
        <div className="space-y-6">
          {(Object.keys(KIND_LABEL) as NoteKind[]).map((kind) => (
            <div key={kind}>
              <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-slate-500">{KIND_LABEL[kind]}</h2>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {NOTE_SPECS.filter((n) => n.kind === kind).map((n) => {
                  const summary = buildNote(n.key, n.kind, current, prior ?? [])
                  return (
                    <Link key={n.key} to={`/admin/operations/notes/${n.key}`}>
                      <Card className="h-full transition-colors hover:border-brand-blue">
                        <CardContent className="p-4">
                          <p className="font-medium text-navy">{n.title}</p>
                          <p className="mt-1 text-lg font-bold tabular-nums">{formatStatementAmount(summary.current)}</p>
                          <p className="text-xs text-slate-500">Prior year {formatStatementAmount(summary.prior)}</p>
                        </CardContent>
                      </Card>
                    </Link>
                  )
                })}
              </div>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  )
}

type LedgerLine = {
  entry_date: string
  reference: string
  description: string | null
  source_type: string | null
  account_code: string
  account_name: string
  debit: number | string
  credit: number | string
  member_name: string | null
}

export function NotePage() {
  const { noteKey = '' } = useParams()
  const spec = NOTE_BY_KEY[noteKey]
  const qc = useQueryClient()
  const [year, setYear] = useState(currentYear())
  const [accountFilter, setAccountFilter] = useState<string | null>(null)
  const { current, prior, isLoading, error } = useBalances(year)

  const summary = useMemo(
    () => (spec && current ? buildNote(spec.key, spec.kind, current, prior ?? []) : null),
    [spec, current, prior],
  )

  const range = yearRange(year)
  const { data: ledger = [] } = useQuery({
    queryKey: ['note-ledger', noteKey, range.from, range.to, accountFilter],
    queryFn: async () => {
      const { data, error: e } = await supabase.rpc('note_ledger', {
        p_note_key: noteKey,
        p_from: range.from,
        p_to: range.to,
        p_account_id: accountFilter,
      })
      if (e) throw e
      return (data ?? []) as LedgerLine[]
    },
    enabled: Boolean(spec),
  })

  const { data: assets = [] } = useQuery({
    queryKey: ['fixed-assets'],
    queryFn: async () => {
      const { data, error: e } = await supabase.from('fixed_assets').select('*').order('asset_code')
      if (e) throw e
      return data as {
        id: string
        asset_code: string
        name: string
        cost: number | string
        accumulated_depreciation: number | string
        useful_life_months: number
        status: string
      }[]
    },
    enabled: noteKey === 'ppe',
  })

  if (!spec) return <Navigate to="/admin/operations/notes" replace />

  const accounts = (current ?? []).filter((b) => b.noteKey === spec.key)

  return (
    <div className="space-y-6">
      <PageHeader
        title={spec.title}
        description={spec.description}
        icon={
          <Link to="/admin/operations/notes" className="text-brand-blue" aria-label="All notes">
            <ArrowLeft className="h-6 w-6" />
          </Link>
        }
        actions={<YearSelect year={year} onChange={setYear} />}
      />

      {error ? <EmptyState title="Could not load note" description={error.message} /> : null}
      {isLoading ? <p className="text-sm text-slate-500">Loading…</p> : null}

      {summary ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              {spec.key === 'other_noncurrent_assets' ? 'Schedule of other funds and deposits' : 'Accounts'}
            </CardTitle>
          </CardHeader>
          <CardContent className="overflow-x-auto p-0">
            {summary.lines.length === 0 ? (
              <p className="p-6 text-sm text-slate-500">
                No balances for {year} or {year - 1}. Enter opening balances from the signed statements (Operations &gt;
                Opening Balances) or record activity.
              </p>
            ) : (
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-2 text-left">Account</th>
                    <th className="px-4 py-2 text-right">{year}</th>
                    <th className="px-4 py-2 text-right">{year - 1}</th>
                    <th className="px-4 py-2" />
                  </tr>
                </thead>
                <tbody>
                  {summary.lines.map((l) => (
                    <tr key={l.accountId} className="border-t">
                      <td className="px-4 py-2">
                        <span className="font-mono text-xs text-slate-500">{l.code}</span> {l.name}
                      </td>
                      <td className="px-4 py-2 text-right tabular-nums">{formatStatementAmount(l.current)}</td>
                      <td className="px-4 py-2 text-right tabular-nums text-slate-600">{formatStatementAmount(l.prior)}</td>
                      <td className="px-4 py-2 text-right">
                        <button
                          type="button"
                          className="text-xs text-brand-blue hover:underline"
                          onClick={() => setAccountFilter(accountFilter === l.accountId ? null : l.accountId)}
                        >
                          {accountFilter === l.accountId ? 'Show all' : 'Journal lines'}
                        </button>
                      </td>
                    </tr>
                  ))}
                  <tr className="border-t-2 border-navy bg-slate-50 font-bold text-navy">
                    <td className="px-4 py-2">Total</td>
                    <td className="px-4 py-2 text-right tabular-nums">{formatStatementAmount(summary.current)}</td>
                    <td className="px-4 py-2 text-right tabular-nums">{formatStatementAmount(summary.prior)}</td>
                    <td />
                  </tr>
                </tbody>
              </table>
            )}
          </CardContent>
        </Card>
      ) : null}

      {noteKey === 'ppe' ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Property, plant and equipment register</CardTitle>
          </CardHeader>
          <CardContent className="overflow-x-auto p-0">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2 text-left">Asset</th>
                  <th className="px-4 py-2 text-right">Cost</th>
                  <th className="px-4 py-2 text-right">Accumulated depreciation</th>
                  <th className="px-4 py-2 text-right">Net book value</th>
                  <th className="px-4 py-2 text-right">Life</th>
                </tr>
              </thead>
              <tbody>
                {assets.map((a) => (
                  <tr key={a.id} className="border-t">
                    <td className="px-4 py-2">
                      {a.name} <span className="text-xs text-slate-500">({a.asset_code})</span>
                    </td>
                    <td className="px-4 py-2 text-right tabular-nums">{formatStatementAmount(toCents(a.cost))}</td>
                    <td className="px-4 py-2 text-right tabular-nums">
                      {formatStatementAmount(toCents(a.accumulated_depreciation))}
                    </td>
                    <td className="px-4 py-2 text-right tabular-nums">
                      {formatStatementAmount(toCents(a.cost) - toCents(a.accumulated_depreciation))}
                    </td>
                    <td className="px-4 py-2 text-right">{a.useful_life_months / 12} yrs</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="border-t p-4 text-sm">
              <Link className="text-brand-blue hover:underline" to="/admin/operations/fixed-assets">
                Manage the fixed assets register and run depreciation
              </Link>
            </p>
          </CardContent>
        </Card>
      ) : null}

      {spec.moduleLink ? (
        <p className="text-sm text-slate-600">
          Entries for this note are posted by{' '}
          <Link className="font-medium text-brand-blue hover:underline" to={spec.moduleLink.href}>
            {spec.moduleLink.label}
          </Link>
          .
        </p>
      ) : null}

      {spec.actions?.length ? (
        <MovementForm
          actions={spec.actions}
          accounts={accounts.map((a) => ({ id: a.accountId, label: `${a.code} ${a.name}` }))}
          onDone={() => {
            void qc.invalidateQueries({ queryKey: ['fs-balances'] })
            void qc.invalidateQueries({ queryKey: ['note-ledger'] })
            void qc.invalidateQueries({ queryKey: ['ops-exceptions'] })
          }}
        />
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Journal lines {accountFilter ? '(one account)' : ''}</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto p-0">
          {ledger.length === 0 ? (
            <p className="p-6 text-sm text-slate-500">No posted lines in {year}.</p>
          ) : (
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2 text-left">Date</th>
                  <th className="px-4 py-2 text-left">Reference</th>
                  <th className="px-4 py-2 text-left">Account</th>
                  <th className="px-4 py-2 text-left">Description</th>
                  <th className="px-4 py-2 text-right">Debit</th>
                  <th className="px-4 py-2 text-right">Credit</th>
                </tr>
              </thead>
              <tbody>
                {ledger.map((l, i) => (
                  <tr key={`${l.reference}-${i}`} className="border-t">
                    <td className="whitespace-nowrap px-4 py-2">{l.entry_date}</td>
                    <td className="px-4 py-2 font-mono text-xs">{l.reference}</td>
                    <td className="px-4 py-2">
                      {l.account_code} {l.account_name}
                    </td>
                    <td className="px-4 py-2 text-slate-600">
                      {l.description ?? ''}
                      {l.member_name ? ` · ${l.member_name}` : ''}
                    </td>
                    <td className="px-4 py-2 text-right tabular-nums">{toCents(l.debit) ? formatStatementAmount(toCents(l.debit)) : ''}</td>
                    <td className="px-4 py-2 text-right tabular-nums">{toCents(l.credit) ? formatStatementAmount(toCents(l.credit)) : ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>
    </div>
  )
}

function MovementForm({
  actions,
  accounts,
  onDone,
}: {
  actions: NoteAction[]
  accounts: { id: string; label: string }[]
  onDone: () => void
}) {
  const [actionId, setActionId] = useState(actions[0].id)
  const [accountId, setAccountId] = useState('')
  const [amount, setAmount] = useState('')
  const [method, setMethod] = useState('cash')
  const [description, setDescription] = useState('')
  const [date, setDate] = useState('')
  const action = actions.find((a) => a.id === actionId) ?? actions[0]

  const requestId = useRef(crypto.randomUUID())
  useEffect(() => {
    requestId.current = crypto.randomUUID()
  }, [actionId, accountId, amount, method, description, date])

  const post = useMutation({
    mutationFn: async () => {
      const amt = Number(amount)
      if (!accountId) throw new Error('Select an account.')
      if (!amt || amt <= 0) throw new Error('Enter a valid amount.')
      const { error } = await supabase.rpc('post_cash_movement', {
        payload: {
          direction: action.direction,
          account_id: accountId,
          amount: amt.toFixed(2),
          payment_method: method,
          description: description || action.label,
          entry_date: date || null,
          client_request_id: requestId.current,
        },
      })
      if (error) throw error
    },
    onSuccess: () => {
      requestId.current = crypto.randomUUID()
      setAmount('')
      setDescription('')
      onDone()
    },
  })

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Record entry</CardTitle>
      </CardHeader>
      <CardContent className="grid max-w-xl gap-4">
        <div>
          <Label htmlFor="mv-action">Entry type</Label>
          <select
            id="mv-action"
            className="flex h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm"
            value={actionId}
            onChange={(e) => setActionId(e.target.value)}
          >
            {actions.map((a) => (
              <option key={a.id} value={a.id}>
                {a.label}
              </option>
            ))}
          </select>
          <p className="mt-1 text-xs text-slate-500">{action.hint}</p>
        </div>
        <div>
          <Label htmlFor="mv-account">Account</Label>
          <select
            id="mv-account"
            className="flex h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm"
            value={accountId}
            onChange={(e) => setAccountId(e.target.value)}
          >
            <option value="">Select account…</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.label}
              </option>
            ))}
          </select>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <Label htmlFor="mv-amount">Amount (PHP)</Label>
            <Input id="mv-amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </div>
          <div>
            <Label htmlFor="mv-method">Cash / bank</Label>
            <select
              id="mv-method"
              className="flex h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm"
              value={method}
              onChange={(e) => setMethod(e.target.value)}
            >
              <option value="cash">Cash on hand</option>
              <option value="bank_transfer">Bank (sales account)</option>
            </select>
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <Label htmlFor="mv-desc">Description</Label>
            <Input id="mv-desc" value={description} onChange={(e) => setDescription(e.target.value)} />
          </div>
          <div>
            <Label htmlFor="mv-date">Date (defaults to today)</Label>
            <Input id="mv-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
        </div>
        <div>
          <Button onClick={() => post.mutate()} disabled={post.isPending}>
            Post entry
          </Button>
        </div>
        {post.error ? <p className="text-sm text-red-600">{(post.error as Error).message}</p> : null}
        {post.isSuccess ? <p className="text-sm text-green-700">Posted.</p> : null}
      </CardContent>
    </Card>
  )
}
