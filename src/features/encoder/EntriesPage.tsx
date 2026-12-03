import { Fragment, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, ChevronDown, ChevronRight, ClipboardList, Undo2 } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { PageHeader } from '@/components/shared/PageHeader'
import { useAuth } from '@/features/auth/AuthProvider'
import { formatCents, todayInManila } from '@/lib/encoder'
import { relationOne } from '@/lib/supabaseRelation'
import { supabase } from '@/lib/supabase'

type BatchRow = {
  id: string
  kind: 'receipt' | 'disbursement' | 'transfer'
  batch_date: string
  reference: string
  status: 'posted' | 'void'
  total_amount: string
  note: string | null
  created_by: string | null
  verified_at: string | null
  void_reason: string | null
  profiles: { full_name: string | null; email: string | null } | null
  encoder_batch_lines: {
    id: string
    amount: string
    fund_code: string | null
    counter_fund_code: string | null
    remarks: string | null
    encoder_categories: { name: string } | null
  }[]
}

const KIND_LABEL: Record<BatchRow['kind'], string> = {
  receipt: 'Daily collection',
  disbursement: 'Cash disbursement',
  transfer: 'Fund transfer',
}

function monthStart(d: string) {
  return `${d.slice(0, 8)}01`
}

/** Entries the encoder posted. Administrators also verify and void here. */
export function EntriesPage({ adminMode = false }: { adminMode?: boolean }) {
  const qc = useQueryClient()
  const { profile } = useAuth()
  const isStaff = profile?.user_type === 'staff'
  const today = todayInManila()
  const [from, setFrom] = useState(monthStart(today))
  const [to, setTo] = useState(today)
  const [onlyUnverified, setOnlyUnverified] = useState(adminMode)
  const [openId, setOpenId] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)

  const { data: rows = [], isLoading, error } = useQuery({
    queryKey: ['encoder-batches', from, to],
    queryFn: async () => {
      const { data, error: e } = await supabase
        .from('encoder_batches')
        .select(
          'id, kind, batch_date, reference, status, total_amount, note, created_by, verified_at, void_reason, profiles:created_by(full_name, email), encoder_batch_lines(id, amount, fund_code, counter_fund_code, remarks, encoder_categories(name))',
        )
        .gte('batch_date', from)
        .lte('batch_date', to)
        .order('batch_date', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(300)
      if (e) throw e
      return (data ?? []).map((r) => {
        const row = r as unknown as Omit<BatchRow, 'profiles' | 'encoder_batch_lines'> & {
          profiles: BatchRow['profiles'] | NonNullable<BatchRow['profiles']>[]
          encoder_batch_lines: (Omit<BatchRow['encoder_batch_lines'][number], 'encoder_categories'> & {
            encoder_categories: { name: string } | { name: string }[] | null
          })[]
        }
        return {
          ...row,
          profiles: relationOne(row.profiles),
          encoder_batch_lines: row.encoder_batch_lines.map((l) => ({ ...l, encoder_categories: relationOne(l.encoder_categories) })),
        } as BatchRow
      })
    },
  })

  const visible = useMemo(() => rows.filter((r) => !onlyUnverified || (r.status === 'posted' && !r.verified_at)), [rows, onlyUnverified])
  const unverifiedIds = visible.filter((r) => r.status === 'posted' && !r.verified_at).map((r) => r.id)

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['encoder-batches'] })
    qc.invalidateQueries({ queryKey: ['encoder-monthly'] })
    qc.invalidateQueries({ queryKey: ['encoder-day'] })
    qc.invalidateQueries({ queryKey: ['ops-exceptions'] })
    qc.invalidateQueries({ queryKey: ['fs-balances'] })
  }

  const verify = useMutation({
    mutationFn: async (ids: string[]) => {
      const { data, error: e } = await supabase.rpc('verify_encoder_batches', { p_ids: ids })
      if (e) throw e
      return data as number
    },
    onSuccess: (n) => {
      setMessage(`${n} entr${n === 1 ? 'y' : 'ies'} verified.`)
      refresh()
    },
    onError: (e: Error) => setMessage(e.message),
  })

  const voidBatch = useMutation({
    mutationFn: async (input: { id: string; reason: string }) => {
      const { error: e } = await supabase.rpc('void_encoder_batch', { p_batch_id: input.id, p_reason: input.reason })
      if (e) throw e
    },
    onSuccess: () => {
      setMessage('Entry voided. A reversing entry was posted; the original stays on record.')
      refresh()
    },
    onError: (e: Error) => setMessage(e.message),
  })

  function askVoid(r: BatchRow) {
    const reason = window.prompt(`Void ${r.reference}? Say why (required):`)
    if (reason && reason.trim()) voidBatch.mutate({ id: r.id, reason: reason.trim() })
  }

  return (
    <div>
      <PageHeader
        title={adminMode ? 'Encoder Entries' : 'My Entries'}
        description={
          adminMode
            ? 'Everything the encoder posted. Look it over, then verify it. Verifying does not change the books; it records that you checked.'
            : 'What you have posted. You can void your own entry until the administrator verifies it.'
        }
        icon={<ClipboardList className="h-7 w-7" />}
        actions={
          adminMode && unverifiedIds.length > 0 ? (
            <Button onClick={() => verify.mutate(unverifiedIds)} disabled={verify.isPending}>
              <CheckCircle2 className="mr-2 h-4 w-4" />
              Verify all shown ({unverifiedIds.length})
            </Button>
          ) : null
        }
      />

      <Card className="mb-4">
        <CardContent className="flex flex-wrap items-end gap-4 p-4">
          <div>
            <Label htmlFor="from">From</Label>
            <Input id="from" type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} />
          </div>
          <div>
            <Label htmlFor="to">To</Label>
            <Input id="to" type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} />
          </div>
          <label className="flex items-center gap-2 pb-2 text-sm text-slate-700">
            <input type="checkbox" checked={onlyUnverified} onChange={(e) => setOnlyUnverified(e.target.checked)} />
            Only entries not yet verified
          </label>
        </CardContent>
      </Card>

      {message ? <p className="mb-3 rounded-md bg-blue-50 p-3 text-sm text-navy">{message}</p> : null}
      {error ? <p className="mb-3 text-sm text-red-600">{(error as Error).message}</p> : null}

      <Card>
        <CardContent className="overflow-x-auto p-0">
          {isLoading ? (
            <p className="p-4 text-sm text-slate-500">Loading…</p>
          ) : visible.length === 0 ? (
            <p className="p-4 text-sm text-slate-500">No entries in this range.</p>
          ) : (
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-left">
                <tr>
                  <th className="w-8 px-2 py-3" />
                  <th className="px-3 py-3">Date</th>
                  <th className="px-3 py-3">Reference</th>
                  <th className="px-3 py-3">Type</th>
                  <th className="px-3 py-3">Entered by</th>
                  <th className="px-3 py-3 text-right">Total</th>
                  <th className="px-3 py-3">Status</th>
                  <th className="px-3 py-3" />
                </tr>
              </thead>
              <tbody>
                {visible.map((r) => {
                  const open = openId === r.id
                  const canVoid = r.status === 'posted' && (isStaff || (r.created_by === profile?.id && !r.verified_at))
                  return (
                    <Fragment key={r.id}>
                      <tr className={`border-t ${r.status === 'void' ? 'text-slate-400 line-through' : ''}`}>
                        <td className="px-2 py-3">
                          <button type="button" aria-label="Show lines" onClick={() => setOpenId(open ? null : r.id)}>
                            {open ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                          </button>
                        </td>
                        <td className="px-3 py-3">{r.batch_date}</td>
                        <td className="px-3 py-3 font-mono text-xs">{r.reference}</td>
                        <td className="px-3 py-3">{KIND_LABEL[r.kind]}</td>
                        <td className="px-3 py-3">{r.profiles?.full_name ?? r.profiles?.email ?? '—'}</td>
                        <td className="px-3 py-3 text-right tabular-nums">{formatCents(Math.round(Number(r.total_amount) * 100))}</td>
                        <td className="px-3 py-3">
                          {r.status === 'void' ? (
                            <Badge variant="default">Voided</Badge>
                          ) : r.verified_at ? (
                            <Badge variant="success">Verified</Badge>
                          ) : (
                            <Badge variant="warning">Awaiting verification</Badge>
                          )}
                        </td>
                        <td className="space-x-2 px-3 py-3 text-right whitespace-nowrap">
                          {adminMode && r.status === 'posted' && !r.verified_at ? (
                            <Button size="sm" variant="outline" onClick={() => verify.mutate([r.id])} disabled={verify.isPending}>
                              Verify
                            </Button>
                          ) : null}
                          {canVoid ? (
                            <Button size="sm" variant="outline" onClick={() => askVoid(r)} disabled={voidBatch.isPending}>
                              <Undo2 className="mr-1 h-3 w-3" />
                              Void
                            </Button>
                          ) : null}
                        </td>
                      </tr>
                      {open ? (
                        <tr className="bg-slate-50">
                          <td />
                          <td colSpan={7} className="px-3 py-3">
                            {r.note ? <p className="mb-2 text-xs text-slate-600">Note: {r.note}</p> : null}
                            {r.void_reason ? <p className="mb-2 text-xs text-red-700">Void reason: {r.void_reason}</p> : null}
                            <table className="w-full text-xs">
                              <tbody>
                                {r.encoder_batch_lines.map((l) => (
                                  <tr key={l.id}>
                                    <td className="py-1 pr-4">
                                      {l.encoder_categories?.name ?? `${l.fund_code} → ${l.counter_fund_code}`}
                                      {l.remarks ? <span className="text-slate-500"> — {l.remarks}</span> : null}
                                    </td>
                                    <td className="py-1 pr-4 text-slate-500">{l.fund_code}</td>
                                    <td className="py-1 text-right tabular-nums">{formatCents(Math.round(Number(l.amount) * 100))}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </td>
                        </tr>
                      ) : null}
                    </Fragment>
                  )
                })}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
