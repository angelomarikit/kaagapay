import { useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { CurrencyDisplay } from '@/components/shared/CurrencyDisplay'
import { supabase } from '@/lib/supabase'

type Payable = {
  id: string
  reference: string
  description: string | null
  amount: number | string
  amount_paid: number | string
  due_date: string | null
  status: string
  suppliers: { name: string } | { name: string }[] | null
}

function supplierName(s: Payable['suppliers']) {
  if (!s) return '—'
  return Array.isArray(s) ? (s[0]?.name ?? '—') : s.name
}

export function AccountsPayableSection() {
  const qc = useQueryClient()
  const [open, setOpen] = useState(false)
  const [supplier, setSupplier] = useState('')
  const [reference, setReference] = useState('')
  const [description, setDescription] = useState('')
  const [amount, setAmount] = useState('')
  const [dueDate, setDueDate] = useState('')
  const [category, setCategory] = useState('operating')
  const [payId, setPayId] = useState<string | null>(null)
  const [payAmount, setPayAmount] = useState('')
  const [payMethod, setPayMethod] = useState('cash')

  const { data: payables = [], error } = useQuery({
    queryKey: ['finance-ap'],
    queryFn: async () => {
      const { data, error: e } = await supabase
        .from('accounts_payable')
        .select('id, reference, description, amount, amount_paid, due_date, status, suppliers(name)')
        .order('due_date', { ascending: true })
        .limit(100)
      if (e) throw e
      return data as unknown as Payable[]
    },
  })

  const { data: categories = [] } = useQuery({
    queryKey: ['expense-categories'],
    queryFn: async () => {
      const { data, error: e } = await supabase
        .from('expense_category_map')
        .select('category, label')
        .eq('is_active', true)
        .order('label')
      if (e) throw e
      return data as { category: string; label: string }[]
    },
  })

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['finance-ap'] })
    void qc.invalidateQueries({ queryKey: ['fs-balances'] })
    void qc.invalidateQueries({ queryKey: ['ops-exceptions'] })
  }

  const record = useMutation({
    mutationFn: async () => {
      const amt = Number(amount)
      if (!amt || amt <= 0) throw new Error('Enter a valid amount.')
      const { error: e } = await supabase.rpc('record_ap_invoice', {
        payload: {
          supplier_name: supplier.trim() || null,
          reference: reference.trim() || null,
          description: description.trim() || null,
          amount: amt.toFixed(2),
          due_date: dueDate || null,
          expense_category: category,
        },
      })
      if (e) throw e
    },
    onSuccess: () => {
      setOpen(false)
      setSupplier('')
      setReference('')
      setDescription('')
      setAmount('')
      refresh()
    },
  })

  const payRequestId = useRef(crypto.randomUUID())
  useEffect(() => {
    payRequestId.current = crypto.randomUUID()
  }, [payId, payAmount, payMethod])

  const pay = useMutation({
    mutationFn: async () => {
      const amt = Number(payAmount)
      if (!payId) return
      if (!amt || amt <= 0) throw new Error('Enter a valid amount.')
      const { error: e } = await supabase.rpc('pay_ap_invoice', {
        p_id: payId,
        p_amount: amt,
        p_method: payMethod,
        p_request_id: payRequestId.current,
      })
      if (e) throw e
    },
    onSuccess: () => {
      payRequestId.current = crypto.randomUUID()
      setPayId(null)
      setPayAmount('')
      refresh()
    },
  })

  return (
    <div className="space-y-6">
      <div className="flex justify-end">
        <Button onClick={() => setOpen((v) => !v)}>Record supplier invoice</Button>
      </div>

      {error ? <p className="text-sm text-red-600">{(error as Error).message}</p> : null}

      {open ? (
        <Card className="border-brand-blue">
          <CardHeader>
            <CardTitle className="text-base">New supplier invoice</CardTitle>
          </CardHeader>
          <CardContent className="grid max-w-xl gap-4">
            <div>
              <Label htmlFor="ap-supplier">Supplier</Label>
              <Input id="ap-supplier" value={supplier} onChange={(e) => setSupplier(e.target.value)} />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <Label htmlFor="ap-ref">Invoice reference</Label>
                <Input id="ap-ref" value={reference} onChange={(e) => setReference(e.target.value)} />
              </div>
              <div>
                <Label htmlFor="ap-amount">Amount (PHP)</Label>
                <Input id="ap-amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
              </div>
            </div>
            <div>
              <Label htmlFor="ap-desc">Description</Label>
              <Input id="ap-desc" value={description} onChange={(e) => setDescription(e.target.value)} />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <Label htmlFor="ap-cat">Category</Label>
                <select
                  id="ap-cat"
                  className="flex h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                >
                  <option value="inventory">Inventory purchase</option>
                  {categories.map((c) => (
                    <option key={c.category} value={c.category}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <Label htmlFor="ap-due">Due date</Label>
                <Input id="ap-due" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
              </div>
            </div>
            <div className="flex gap-2">
              <Button onClick={() => record.mutate()} disabled={record.isPending}>
                Save invoice
              </Button>
              <Button variant="outline" onClick={() => setOpen(false)}>
                Cancel
              </Button>
            </div>
            {record.error ? <p className="text-sm text-red-600">{(record.error as Error).message}</p> : null}
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardContent className="overflow-x-auto p-0">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-2 text-left">Reference</th>
                <th className="px-4 py-2 text-left">Supplier</th>
                <th className="px-4 py-2 text-left">Due</th>
                <th className="px-4 py-2 text-right">Amount</th>
                <th className="px-4 py-2 text-right">Balance</th>
                <th className="px-4 py-2 text-left">Status</th>
                <th className="px-4 py-2" />
              </tr>
            </thead>
            <tbody>
              {payables.length === 0 ? (
                <tr>
                  <td className="px-4 py-6 text-slate-500" colSpan={7}>
                    No payables recorded.
                  </td>
                </tr>
              ) : null}
              {payables.map((p) => {
                const balance = Number(p.amount) - Number(p.amount_paid)
                return (
                  <tr key={p.id} className="border-t">
                    <td className="px-4 py-2">
                      <p className="font-mono text-xs">{p.reference}</p>
                      {p.description ? <p className="text-xs text-slate-500">{p.description}</p> : null}
                    </td>
                    <td className="px-4 py-2">{supplierName(p.suppliers)}</td>
                    <td className="px-4 py-2">{p.due_date ?? '—'}</td>
                    <td className="px-4 py-2 text-right">
                      <CurrencyDisplay amount={p.amount} />
                    </td>
                    <td className="px-4 py-2 text-right">
                      <CurrencyDisplay amount={balance} />
                    </td>
                    <td className="px-4 py-2">
                      <Badge variant={p.status === 'paid' ? 'success' : p.status === 'partial' ? 'info' : 'warning'}>{p.status}</Badge>
                    </td>
                    <td className="px-4 py-2 text-right">
                      {balance > 0 ? (
                        payId === p.id ? (
                          <div className="flex items-center justify-end gap-2">
                            <Input
                              className="h-8 w-28"
                              inputMode="decimal"
                              placeholder={balance.toFixed(2)}
                              value={payAmount}
                              onChange={(e) => setPayAmount(e.target.value)}
                            />
                            <select
                              className="h-8 rounded-md border border-slate-300 bg-white px-1 text-xs"
                              value={payMethod}
                              onChange={(e) => setPayMethod(e.target.value)}
                            >
                              <option value="cash">Cash</option>
                              <option value="bank_transfer">Bank</option>
                            </select>
                            <Button size="sm" disabled={pay.isPending} onClick={() => pay.mutate()}>
                              Pay
                            </Button>
                          </div>
                        ) : (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setPayId(p.id)
                              setPayAmount(balance.toFixed(2))
                            }}
                          >
                            Pay
                          </Button>
                        )
                      ) : null}
                      {pay.error && payId === p.id ? <p className="mt-1 text-xs text-red-600">{(pay.error as Error).message}</p> : null}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </div>
  )
}
