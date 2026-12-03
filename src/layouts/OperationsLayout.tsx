import { Link, Outlet, useNavigate } from 'react-router-dom'
import { LogOut } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { BrandLogo } from '@/components/branding/BrandLogo'
import { useAuth } from '@/features/auth/AuthProvider'

export function OperationsLayout({ title, homeHref }: { title: string; homeHref: string }) {
  const { profile, signOut } = useAuth()
  const navigate = useNavigate()

  return (
    <div className="min-h-screen bg-slate-100">
      <header className="border-b border-slate-200 bg-navy text-white print:hidden">
        <div className="mx-auto flex max-w-lg items-center justify-between gap-4 px-4 py-3">
          <Link to={homeHref} className="flex items-center gap-3">
            <BrandLogo variant="sidebar" size="sidebar" className="mx-0 w-36 shrink-0" />
            <h1 className="text-sm font-semibold">{title}</h1>
          </Link>
          <div className="flex items-center gap-2 text-xs text-white/80">
            <span className="hidden sm:inline">{profile?.full_name ?? profile?.email}</span>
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
      </header>
      <main className="mx-auto max-w-lg px-4 py-6 print:max-w-none print:p-0">
        <Outlet />
      </main>
    </div>
  )
}
