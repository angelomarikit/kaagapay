import { useQuery } from '@tanstack/react-query'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { CurrencyDisplay } from '@/components/shared/CurrencyDisplay'
import { NOTE_BY_KEY } from '@/lib/fsConfig'
import { supabase } from '@/lib/supabase'

export type MemberLedgerRow = {
  entry_date: string
  reference: string
  description: string | null
  account_code: string
  account_name: string
  note_key: string | null
  debit: number
  credit: number
}

export type MemberBalanceRow = { note_key: string; balance: number }

/** Subledger rows from the cooperative's books (cash lines excluded; RLS-style check is inside the RPC). */
export function useMemberLedger(memberId: string | null | undefined, enabled: boolean) {
  return useQuery({
    queryKey: ['member-ledger', memberId],
    enabled: !!memberId && enabled,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('member_ledger', { p_member_id: memberId })
      if (error) throw error
      return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
        ...r,
        debit: Number(r.debit),
        credit: Number(r.credit),
      })) as MemberLedgerRow[]
    },
  })
}

export function useMemberBalances(memberId: string | null | undefined, enabled: boolean) {
  return useQuery({
    queryKey: ['member-balances', memberId],
    enabled: !!memberId && enabled,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('member_balances', { p_member_id: memberId })
      if (error) throw error
      return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
        note_key: String(r.note_key),
        balance: Number(r.balance),
      })) as MemberBalanceRow[]
    },
  })
}

/** Member-facing summary of what the cooperative holds for / is owed by the member, straight from the ledger. */
export function MemberBalancesCard({ balances }: { balances: MemberBalanceRow[] }) {
  const rows = balances.filter((b) => Math.abs(b.balance) >= 0.005)
  return (
    <Card className="mb-6">
      <CardHeader>
        <CardTitle className="text-base">My balances</CardTitle>
      </CardHeader>
      <CardContent className="p-0">
        {rows.length === 0 ? (
          <p className="px-4 py-6 text-sm text-slate-500">No ledger balances yet.</p>
        ) : (
          <table className="w-full text-sm">
            <tbody>
              {rows.map((b) => (
                <tr key={b.note_key} className="border-t first:border-t-0">
                  <td className="px-4 py-2">{NOTE_BY_KEY[b.note_key]?.title ?? b.note_key}</td>
                  <td className="px-4 py-2 text-right font-medium">
                    <CurrencyDisplay amount={b.balance.toFixed(2)} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </CardContent>
    </Card>
  )
}

export function MemberLedgerTable({ rows }: { rows: MemberLedgerRow[] }) {
  return (
    <Card className="mb-6">
      <CardHeader>
        <CardTitle className="text-base">Ledger activity</CardTitle>
      </CardHeader>
      <CardContent className="overflow-x-auto p-0">
        {rows.length === 0 ? (
          <p className="px-4 py-6 text-sm text-slate-500">No ledger activity yet.</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="bg-slate-50">
              <tr>
                <th className="px-4 py-2 text-left">Date</th>
                <th className="px-4 py-2 text-left">Reference</th>
                <th className="px-4 py-2 text-left">Account</th>
                <th className="px-4 py-2 text-right">Debit</th>
                <th className="px-4 py-2 text-right">Credit</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={`${r.reference}-${r.account_code}-${i}`} className="border-t">
                  <td className="px-4 py-2">{r.entry_date}</td>
                  <td className="px-4 py-2">{r.reference}</td>
                  <td className="px-4 py-2">
                    {r.account_code} {r.account_name}
                  </td>
                  <td className="px-4 py-2 text-right">{r.debit ? <CurrencyDisplay amount={r.debit.toFixed(2)} /> : ''}</td>
                  <td className="px-4 py-2 text-right">{r.credit ? <CurrencyDisplay amount={r.credit.toFixed(2)} /> : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </CardContent>
    </Card>
  )
}
