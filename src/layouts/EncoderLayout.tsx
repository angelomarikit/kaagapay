import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import { LogOut } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { BrandLogo } from '@/components/branding/BrandLogo'
import { useAuth } from '@/features/auth/AuthProvider'
import { cn } from '@/lib/utils'

const LINKS = [
  { to: '/encoder', label: 'Today', end: true },
  { to: '/encoder/collection', label: 'Daily Collection' },
  { to: '/encoder/disbursement', label: 'Cash Disbursement' },
  { to: '/encoder/members', label: 'Member Transactions' },
  { to: '/encoder/product-balances', label: 'Product Balances' },
  { to: '/encoder/transfer', label: 'Fund Transfer' },
  { to: '/encoder/driver-qr', label: 'Driver QR' },
  { to: '/encoder/report', label: 'Monthly Report' },
  { to: '/encoder/entries', label: 'My Entries' },
  { to: '/encoder/user-guides', label: 'User Guides' },
]

export function EncoderLayout() {
  const { profile, signOut } = useAuth()
  const navigate = useNavigate()
  const isStaff = profile?.user_type === 'staff'

  return (
    <div className="min-h-screen bg-slate-100">
      <header className="border-b border-slate-200 bg-navy text-white print:hidden">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3">
          <div className="flex items-center gap-3">
            <BrandLogo variant="sidebar" size="sidebar" className="mx-0 w-36 shrink-0" />
            <h1 className="text-sm font-semibold">Encoder desk</h1>
          </div>
          <div className="flex items-center gap-2 text-xs text-white/80">
            <span className="hidden sm:inline">{profile?.full_name ?? profile?.email}</span>
            {isStaff ? (
              <Button type="button" size="sm" variant="outline" className="border-white/30 bg-transparent text-white hover:bg-white/10" onClick={() => navigate('/admin')}>
                Admin
              </Button>
            ) : null}
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="border-white/30 bg-transparent text-white hover:bg-white/10"
              onClick={async () => {
                await signOut()
                navigate('/login', { replace: true })
              }}
            >
              <LogOut className="h-4 w-4" />
            </Button>
          </div>
        </div>
        <nav className="mx-auto flex max-w-6xl gap-1 overflow-x-auto px-4 pb-2">
          {LINKS.map((l) => (
            <NavLink
              key={l.to}
              to={l.to}
              end={l.end}
              className={({ isActive }) =>
                cn(
                  'whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium',
                  isActive ? 'bg-white text-navy' : 'text-white/80 hover:bg-white/10',
                )
              }
            >
              {l.label}
            </NavLink>
          ))}
        </nav>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6 print:max-w-none print:p-0">
        <Outlet />
      </main>
    </div>
  )
}
