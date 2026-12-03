import { useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ArrowLeftRight, CheckCircle2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { PageHeader } from '@/components/shared/PageHeader'
import { useEncoderCatalog } from '@/features/encoder/useEncoderCatalog'
import { parseAmountToCents, todayInManila } from '@/lib/encoder'
import { supabase } from '@/lib/supabase'

const selectClass = 'flex h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm'

export function FundTransferPage() {
  const qc = useQueryClient()
  const { funds } = useEncoderCatalog()
  const active = funds.filter((f) => f.is_active)
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [amount, setAmount] = useState('')
  const [date, setDate] = useState(todayInManila())
  const [remarks, setRemarks] = useState('')
  const [done, setDone] = useState<string | null>(null)
  const requestId = useRef(crypto.randomUUID())

  const transfer = useMutation({
    mutationFn: async () => {
      const cents = parseAmountToCents(amount)
      if (!from || !to) throw new Error('Choose both funds.')
      if (!cents || cents <= 0) throw new Error('Enter an amount greater than zero.')
      const { data, error } = await supabase.rpc('post_fund_transfer', {
        payload: {
          from_fund: from,
          to_fund: to,
          amount: (cents / 100).toFixed(2),
          transfer_date: date,
          remarks: remarks.trim() || null,
          client_request_id: requestId.current,
        },
      })
      if (error) throw error
      return data as { reference: string }
    },
    onSuccess: (d) => {
      setDone(`Moved ₱${amount} from ${from} to ${to}. Reference ${d.reference}.`)
      setAmount('')
      setRemarks('')
      requestId.current = crypto.randomUUID()
      qc.invalidateQueries({ queryKey: ['encoder-batches'] })
      qc.invalidateQueries({ queryKey: ['ops-exceptions'] })
    },
    onError: () => setDone(null),
  })

  return (
    <div className="mx-auto max-w-xl">
      <PageHeader
        title="Fund Transfer"
        description="Move money from one fund to another, for example cash returned to Butaw or cash deposited to the bank."
        icon={<ArrowLeftRight className="h-7 w-7" />}
      />
      <Card>
        <CardContent className="grid gap-4 p-6">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="from">From fund</Label>
              <select id="from" className={selectClass} value={from} onChange={(e) => setFrom(e.target.value)}>
                <option value="">Select…</option>
                {active.map((f) => (
                  <option key={f.code} value={f.code}>
                    {f.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label htmlFor="to">To fund</Label>
              <select id="to" className={selectClass} value={to} onChange={(e) => setTo(e.target.value)}>
                <option value="">Select…</option>
                {active
                  .filter((f) => f.code !== from)
                  .map((f) => (
                    <option key={f.code} value={f.code}>
                      {f.name}
                    </option>
                  ))}
              </select>
            </div>
            <div>
              <Label htmlFor="amount">Amount (PHP)</Label>
              <Input id="amount" inputMode="decimal" placeholder="0.00" value={amount} onChange={(e) => setAmount(e.target.value)} />
            </div>
            <div>
              <Label htmlFor="date">Date</Label>
              <Input id="date" type="date" value={date} max={todayInManila()} onChange={(e) => setDate(e.target.value)} />
            </div>
          </div>
          <div>
            <Label htmlFor="remarks">Remarks</Label>
            <Input id="remarks" value={remarks} onChange={(e) => setRemarks(e.target.value)} />
          </div>
          <div className="flex items-center gap-3">
            <Button onClick={() => transfer.mutate()} disabled={transfer.isPending}>
              {transfer.isPending ? 'Posting…' : 'Post transfer'}
            </Button>
            {done ? (
              <span className="flex items-center gap-2 text-sm font-medium text-green-700">
                <CheckCircle2 className="h-4 w-4" />
                {done}
              </span>
            ) : null}
          </div>
          {transfer.error ? <p className="text-sm text-red-600">{(transfer.error as Error).message}</p> : null}
        </CardContent>
      </Card>
    </div>
  )
}
