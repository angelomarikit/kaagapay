import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, Inbox } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { EmptyState } from '@/components/shared/EmptyState'
import { PageHeader } from '@/components/shared/PageHeader'
import { formatStatementAmount, toCents } from '@/lib/statements'
import { supabase } from '@/lib/supabase'

type Exception = {
  kind: string
  severity: 'error' | 'warning' | 'info'
  title: string
  detail: string | null
  amount: number | string | null
  ref_id: string | null
  occurred_on: string | null
  action: string
}

const SEVERITY_ORDER = { error: 0, warning: 1, info: 2 } as const
const SEVERITY_BADGE = { error: 'danger', warning: 'warning', info: 'info' } as const

export function OperationsInboxPage() {
  const qc = useQueryClient()
  const { data = [], isLoading, error } = useQuery({
    queryKey: ['ops-exceptions'],
    queryFn: async () => {
      const { data: rows, error: e } = await supabase.rpc('operations_exceptions')
      if (e) throw e
      const all = (rows ?? []) as Exception[]
      // Encoder items come from migration 034. If it is not applied yet the rest of the inbox must still work.
      const enc = await supabase.rpc('encoder_exceptions')
      if (!enc.error) all.push(...((enc.data ?? []) as Exception[]))
      return all
    },
    refetchInterval: 60_000,
  })

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['ops-exceptions'] })
    void qc.invalidateQueries({ queryKey: ['fs-balances'] })
  }

  const verify = useMutation({
    mutationFn: async ({ id, decision }: { id: string; decision: 'confirmed' | 'rejected' }) => {
      const { error: e } = await supabase.rpc('verify_collection', { p_collection_id: id, p_decision: decision })
      if (e) throw e
    },
    onSuccess: refresh,
  })

  const verifyEncoder = useMutation({
    mutationFn: async (id: string) => {
      const { error: e } = await supabase.rpc('verify_encoder_batches', { p_ids: [id] })
      if (e) throw e
    },
    onSuccess: () => {
      refresh()
      void qc.invalidateQueries({ queryKey: ['encoder-batches'] })
    },
  })

  const resolve = useMutation({
    mutationFn: async (id: string) => {
      const { error: e } = await supabase.rpc('resolve_entry_review', { p_entry_id: id })
      if (e) throw e
    },
    onSuccess: refresh,
  })

  const sorted = [...data].sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity])
  const actionError = (verify.error ?? resolve.error ?? verifyEncoder.error) as Error | null

  return (
    <div>
      <PageHeader
        title="Operations Inbox"
        description="Everything that needs a person. Routine postings, depreciation, loan reclassification and statements run on their own."
        icon={<Inbox className="h-7 w-7" />}
        actions={
          <Button variant="outline" onClick={refresh}>
            Refresh
          </Button>
        }
      />

      {error ? (
        <EmptyState
          title="Could not load the inbox"
          description={`${(error as Error).message}. The database does not have this function yet, or the API has not refreshed its list. Run supabase/diagnose_029_034.sql in the Supabase SQL Editor to see which migration is missing, apply 029 to 034 in order (033 on its own), then run: notify pgrst, 'reload schema';`}
        />
      ) : null}
      {isLoading ? <p className="text-sm text-slate-500">Loading…</p> : null}
      {actionError ? <p className="mb-3 text-sm text-red-600">{actionError.message}</p> : null}

      {!isLoading && !error && sorted.length === 0 ? (
        <Card className="border-green-200 bg-green-50">
          <CardContent className="flex items-center gap-3 p-6 text-green-900">
            <CheckCircle2 className="h-6 w-6" />
            <div>
              <p className="font-semibold">All clear</p>
              <p className="text-sm">No payments waiting, no entries to review, books balance and agree with their subledgers.</p>
            </div>
          </CardContent>
        </Card>
      ) : null}

      <div className="space-y-3">
        {sorted.map((x, i) => (
          <Card key={`${x.kind}-${x.ref_id ?? i}`}>
            <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant={SEVERITY_BADGE[x.severity]}>{x.severity}</Badge>
                  <span className="font-medium text-navy">{x.title}</span>
                  {x.occurred_on ? <span className="text-xs text-slate-500">{x.occurred_on}</span> : null}
                </div>
                {x.detail ? <p className="text-sm text-slate-600">{x.detail}</p> : null}
                {x.amount !== null && toCents(x.amount) !== 0 ? (
                  <p className="text-sm font-semibold tabular-nums">{formatStatementAmount(toCents(x.amount))}</p>
                ) : null}
              </div>
              <div className="flex shrink-0 flex-wrap gap-2">
                {x.action === 'verify_collection' && x.ref_id ? (
                  <>
                    <Button
                      size="sm"
                      disabled={verify.isPending}
                      onClick={() => verify.mutate({ id: x.ref_id as string, decision: 'confirmed' })}
                    >
                      Confirm
                    </Button>
                    <Button
                      size="sm"
                      variant="dangerOutline"
                      disabled={verify.isPending}
                      onClick={() => verify.mutate({ id: x.ref_id as string, decision: 'rejected' })}
                    >
                      Reject
                    </Button>
                  </>
                ) : null}
                {x.action === 'review_entry' && x.ref_id ? (
                  <>
                    <Button size="sm" variant="outline" asChild>
                      <Link to="/admin/finance/general-ledger">Open ledger</Link>
                    </Button>
                    <Button size="sm" disabled={resolve.isPending} onClick={() => resolve.mutate(x.ref_id as string)}>
                      Mark reviewed
                    </Button>
                  </>
                ) : null}
                {x.action === 'verify_encoder_batch' && x.ref_id ? (
                  <>
                    <Button size="sm" variant="outline" asChild>
                      <Link to="/admin/operations/encoder-entries">Review</Link>
                    </Button>
                    <Button size="sm" disabled={verifyEncoder.isPending} onClick={() => verifyEncoder.mutate(x.ref_id as string)}>
                      Verify
                    </Button>
                  </>
                ) : null}
                {x.action === 'encoder_categories' ? (
                  <Button size="sm" variant="outline" asChild>
                    <Link to="/admin/operations/account-map">Confirm accounts</Link>
                  </Button>
                ) : null}
                {x.action === 'account_map' ? (
                  <Button size="sm" variant="outline" asChild>
                    <Link to="/admin/operations/account-map">Open account map</Link>
                  </Button>
                ) : null}
                {x.action === 'close_period' ? (
                  <Button size="sm" asChild>
                    <Link to="/admin/operations/period-close">Go to period close</Link>
                  </Button>
                ) : null}
                {x.action === 'settings' ? (
                  <Button size="sm" variant="outline" asChild>
                    <Link to="/admin/settings">Open settings</Link>
                  </Button>
                ) : null}
                {x.action === 'review_ledger' ? (
                  <Button size="sm" variant="outline" asChild>
                    <Link to="/admin/operations/statements/financial-condition">Open statement</Link>
                  </Button>
                ) : null}
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  )
}
