import { useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, FileSpreadsheet, Wallet } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { PageHeader } from '@/components/shared/PageHeader'
import { useEncoderCatalog } from '@/features/encoder/useEncoderCatalog'
import {
  buildBatchLines,
  formatCents,
  groupCategories,
  parseAmountToCents,
  todayInManila,
  type EncoderKind,
  type EntryDraft,
} from '@/lib/encoder'
import { supabase } from '@/lib/supabase'

const COPY: Record<EncoderKind, { title: string; description: string; save: string; icon: typeof Wallet }> = {
  receipt: {
    title: 'Daily Collection Report',
    description: 'Type the amounts collected today next to each line. Leave a line blank if nothing was collected.',
    save: 'Post daily collection',
    icon: FileSpreadsheet,
  },
  disbursement: {
    title: 'Cash Disbursement',
    description: 'Type what was paid out today next to each line. Leave a line blank if nothing was paid.',
    save: 'Post disbursement',
    icon: Wallet,
  },
}

const MODULE_LINK: Record<string, string> = {
  member_transactions: '/encoder/members',
  loans: '/admin/loans',
}

type DaySummaryRow = { category_id: string | null; amount: string | number; source: 'ledger' | 'pos' }

export function EncodingSheetPage({ kind }: { kind: EncoderKind }) {
  const qc = useQueryClient()
  const copy = COPY[kind]
  const { categories, funds, isLoading, error } = useEncoderCatalog()
  const [date, setDate] = useState(todayInManila())
  const [draft, setDraft] = useState<EntryDraft>({})
  const [note, setNote] = useState('')
  const [showRemarks, setShowRemarks] = useState(false)
  const [result, setResult] = useState<{ reference: string; total: number } | null>(null)
  const requestId = useRef(crypto.randomUUID())

  const sections = useMemo(
    () =>
      groupCategories(
        categories.filter((c) => c.kind === kind),
        funds,
      ),
    [categories, funds, kind],
  )

  const { data: daySummary = [] } = useQuery({
    queryKey: ['encoder-day', date],
    queryFn: async () => {
      const { data, error: e } = await supabase.rpc('encoder_day_summary', { p_date: date })
      if (e) throw e
      return (data ?? []) as DaySummaryRow[]
    },
    enabled: kind === 'receipt' || kind === 'disbursement',
  })
  const systemAmount = useMemo(() => {
    const m = new Map<string, number>()
    for (const r of daySummary) if (r.category_id) m.set(r.category_id, Math.round(Number(r.amount) * 100))
    return m
  }, [daySummary])
  const posCents = Math.round(Number(daySummary.find((r) => r.source === 'pos')?.amount ?? 0) * 100)

  const { lines, totalCents, invalidCategoryId } = useMemo(() => buildBatchLines(draft), [draft])

  const fundTotals = useMemo(() => {
    const byCategory = new Map(categories.map((c) => [c.id, c]))
    const t = new Map<string, number>()
    for (const l of lines) {
      const c = byCategory.get(l.category_id)
      if (!c) continue
      t.set(c.fund_code, (t.get(c.fund_code) ?? 0) + (parseAmountToCents(l.amount) ?? 0))
    }
    return t
  }, [lines, categories])

  const post = useMutation({
    mutationFn: async () => {
      if (invalidCategoryId) throw new Error('One of the amounts is not a valid number.')
      if (lines.length === 0) throw new Error('Type at least one amount first.')
      const { data, error: e } = await supabase.rpc('post_encoder_batch', {
        payload: { kind, batch_date: date, client_request_id: requestId.current, note: note.trim() || null, lines },
      })
      if (e) throw e
      return data as { reference: string; total?: number }
    },
    onSuccess: (data) => {
      setResult({ reference: data.reference, total: totalCents })
      setDraft({})
      setNote('')
      requestId.current = crypto.randomUUID()
      qc.invalidateQueries({ queryKey: ['encoder-batches'] })
      qc.invalidateQueries({ queryKey: ['encoder-monthly'] })
      qc.invalidateQueries({ queryKey: ['ops-exceptions'] })
      qc.invalidateQueries({ queryKey: ['fs-balances'] })
    },
  })

  function setAmount(id: string, amount: string) {
    setResult(null)
    setDraft((d) => ({ ...d, [id]: { ...d[id], amount } }))
  }

  const Icon = copy.icon

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader title={copy.title} description={copy.description} icon={<Icon className="h-7 w-7" />} />

      <Card className="mb-4">
        <CardContent className="flex flex-wrap items-end gap-4 p-4">
          <div>
            <Label htmlFor="sheet-date">Date</Label>
            <Input
              id="sheet-date"
              type="date"
              value={date}
              max={todayInManila()}
              onChange={(e) => {
                setDate(e.target.value)
                setResult(null)
              }}
            />
          </div>
          <label className="flex items-center gap-2 pb-2 text-sm text-slate-700">
            <input type="checkbox" checked={showRemarks} onChange={(e) => setShowRemarks(e.target.checked)} />
            Add remarks per line
          </label>
          {kind === 'receipt' && posCents > 0 ? (
            <p className="pb-2 text-xs text-slate-600">
              The POS already recorded <strong>₱{formatCents(posCents)}</strong> in confirmed sales today. Do not type those again.
            </p>
          ) : null}
        </CardContent>
      </Card>

      {isLoading ? <p className="text-sm text-slate-500">Loading categories…</p> : null}
      {error ? <p className="text-sm text-red-600">{error.message}</p> : null}

      <div className="space-y-4">
        {sections.map((s) => {
          const fund = funds.find((f) => f.code === s.fund_code)
          return (
            <Card key={`${s.fund_code}-${s.section}`}>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">
                  {fund?.name ?? s.fund_code} fund <span className="font-normal text-slate-500">· {s.section}</span>
                </CardTitle>
              </CardHeader>
              <CardContent className="p-0">
                <table className="w-full text-sm">
                  <tbody>
                    {s.categories.map((c) => {
                      const module = c.entry_mode === 'module'
                      const sys = systemAmount.get(c.id) ?? 0
                      const rowInvalid = invalidCategoryId === c.id
                      return (
                        <tr key={c.id} className="border-t">
                          <td className="px-4 py-2">
                            {c.name}
                            {module ? (
                              <span className="ml-2 text-xs text-slate-500">
                                recorded member by member in{' '}
                                <Link className="text-brand-blue underline" to={MODULE_LINK[c.module_hint ?? ''] ?? '/encoder/members'}>
                                  {c.module_hint === 'loans' ? 'Loans' : 'Member Transactions'}
                                </Link>
                              </span>
                            ) : null}
                          </td>
                          <td className="w-44 px-4 py-2 text-right">
                            {module ? (
                              <span className="tabular-nums text-slate-600">{formatCents(sys)}</span>
                            ) : (
                              <Input
                                aria-label={c.name}
                                inputMode="decimal"
                                placeholder="0.00"
                                className={`text-right tabular-nums ${rowInvalid ? 'border-red-500' : ''}`}
                                value={draft[c.id]?.amount ?? ''}
                                onChange={(e) => setAmount(c.id, e.target.value)}
                              />
                            )}
                          </td>
                          {showRemarks ? (
                            <td className="w-56 px-4 py-2">
                              {module ? null : (
                                <Input
                                  aria-label={`${c.name} remarks`}
                                  placeholder="Remarks"
                                  value={draft[c.id]?.remarks ?? ''}
                                  onChange={(e) => setDraft((d) => ({ ...d, [c.id]: { amount: d[c.id]?.amount ?? '', remarks: e.target.value } }))}
                                />
                              )}
                            </td>
                          ) : null}
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </CardContent>
            </Card>
          )
        })}
      </div>

      <Card className="sticky bottom-3 mt-6 border-brand-blue shadow-lg">
        <CardContent className="space-y-3 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-sm">
              <p className="text-slate-500">Total to post for {date}</p>
              <p className="text-2xl font-bold text-navy tabular-nums">₱{formatCents(totalCents)}</p>
              <p className="text-xs text-slate-500">
                {[...fundTotals.entries()].map(([code, c]) => `${code} ${formatCents(c)}`).join(' · ')}
              </p>
            </div>
            <div className="flex flex-1 flex-wrap items-center justify-end gap-2">
              <Input
                aria-label="Note"
                placeholder="Note for the administrator (optional)"
                className="max-w-xs"
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
              <Button onClick={() => post.mutate()} disabled={post.isPending || lines.length === 0}>
                {post.isPending ? 'Posting…' : copy.save}
              </Button>
            </div>
          </div>
          {post.error ? <p className="text-sm text-red-600">{(post.error as Error).message}</p> : null}
          {result ? (
            <p className="flex items-center gap-2 text-sm font-medium text-green-700">
              <CheckCircle2 className="h-4 w-4" />
              Posted {result.reference} for ₱{formatCents(result.total)}. It is now in the administrator&apos;s books.
            </p>
          ) : null}
        </CardContent>
      </Card>
    </div>
  )
}
