import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeftRight, CheckCircle2, ClipboardList, FileSpreadsheet, QrCode, Users, Wallet, type LucideIcon } from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import { PageHeader } from '@/components/shared/PageHeader'
import { useAuth } from '@/features/auth/AuthProvider'
import { formatCents, todayInManila } from '@/lib/encoder'
import { supabase } from '@/lib/supabase'

const TASKS: { to: string; title: string; text: string; icon: LucideIcon }[] = [
  { to: '/encoder/collection', title: 'Daily Collection Report', text: 'Butaw, fees, sales and other money received today.', icon: FileSpreadsheet },
  { to: '/encoder/disbursement', title: 'Cash Disbursement', text: 'Salaries, supplies, utilities and other money paid out.', icon: Wallet },
  { to: '/encoder/members', title: 'Member Transactions', text: 'Savings, capital share, loan payments and withdrawals.', icon: Users },
  { to: '/encoder/product-balances', title: 'Product Balances', text: 'November 2026 outstanding product balances, matching, and corrections.', icon: Wallet },
  { to: '/encoder/transfer', title: 'Fund Transfer', text: 'Move cash from one fund to another.', icon: ArrowLeftRight },
  { to: '/encoder/driver-qr', title: 'Driver QR', text: 'Print each driver’s QR for the dispatcher to scan.', icon: QrCode },
  { to: '/encoder/entries', title: 'My Entries', text: 'Check or void what you posted.', icon: ClipboardList },
]

export function EncoderHomePage() {
  const { profile } = useAuth()
  const today = todayInManila()
  const { data: batches = [] } = useQuery({
    queryKey: ['encoder-batches', today, today, 'home'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('encoder_batches')
        .select('id, kind, total_amount, status')
        .eq('batch_date', today)
        .eq('status', 'posted')
      if (error) throw error
      return (data ?? []) as { id: string; kind: 'receipt' | 'disbursement' | 'transfer'; total_amount: string }[]
    },
  })
  const sum = (kind: string) =>
    batches.filter((b) => b.kind === kind).reduce((a, b) => a + Math.round(Number(b.total_amount) * 100), 0)
  const collected = batches.some((b) => b.kind === 'receipt')
  const paid = batches.some((b) => b.kind === 'disbursement')

  return (
    <div>
      <PageHeader
        title={`Good day${profile?.full_name ? `, ${profile.full_name.split(' ')[0]}` : ''}`}
        description={`Today is ${today}. What you post here goes straight into the cooperative's books for the administrator to verify.`}
      />

      <div className="mb-6 grid gap-3 sm:grid-cols-2">
        <Card className={collected ? 'border-green-300 bg-green-50' : ''}>
          <CardContent className="p-4">
            <p className="flex items-center gap-2 text-sm font-medium text-navy">
              {collected ? <CheckCircle2 className="h-4 w-4 text-green-700" /> : null}
              Daily collection
            </p>
            <p className="mt-1 text-xl font-bold tabular-nums text-navy">₱{formatCents(sum('receipt'))}</p>
            <p className="text-xs text-slate-500">{collected ? 'Posted today' : 'Not posted yet today'}</p>
          </CardContent>
        </Card>
        <Card className={paid ? 'border-green-300 bg-green-50' : ''}>
          <CardContent className="p-4">
            <p className="flex items-center gap-2 text-sm font-medium text-navy">
              {paid ? <CheckCircle2 className="h-4 w-4 text-green-700" /> : null}
              Cash disbursement
            </p>
            <p className="mt-1 text-xl font-bold tabular-nums text-navy">₱{formatCents(sum('disbursement'))}</p>
            <p className="text-xs text-slate-500">{paid ? 'Posted today' : 'Nothing paid out posted today'}</p>
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {TASKS.map((t) => (
          <Link key={t.to} to={t.to}>
            <Card className="h-full transition-colors hover:border-brand-blue">
              <CardContent className="flex gap-3 p-4">
                <t.icon className="mt-1 h-5 w-5 shrink-0 text-brand-blue" />
                <div>
                  <p className="font-medium text-navy">{t.title}</p>
                  <p className="text-xs text-slate-600">{t.text}</p>
                </div>
              </CardContent>
            </Card>
          </Link>
        ))}
      </div>
    </div>
  )
}
