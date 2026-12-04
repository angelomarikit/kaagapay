import { useState, type ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { AdminHeader } from '@/layouts/AdminHeader'
import { AdminSidebar } from '@/layouts/AdminSidebar'
import { usePositionAccess } from '@/hooks/usePositionAccess'
import { firstAllowedAdminPath } from '@/lib/positionAccess'
import { isSupabaseConfigured } from '@/lib/supabase'

export function AdminLayout({ children }: { children: ReactNode }) {
  const [mobileOpen, setMobileOpen] = useState(false)
  const { pathname } = useLocation()
  const { isLoading, canAccessPath, allowedModules } = usePositionAccess()

  if (!isLoading && !canAccessPath(pathname)) {
    return <Navigate to={firstAllowedAdminPath(allowedModules)} replace />
  }

  return (
    <div className="flex min-h-screen bg-surface">
      <div className="contents print:hidden">
        <AdminSidebar mobileOpen={mobileOpen} onClose={() => setMobileOpen(false)} />
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="contents print:hidden">
          <AdminHeader onMenuClick={() => setMobileOpen(true)} />
        </div>
        {!isSupabaseConfigured ? (
          <div className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-center text-sm text-amber-900">
            Configure <code className="rounded bg-amber-100 px-1">VITE_SUPABASE_URL</code> and{' '}
            <code className="rounded bg-amber-100 px-1">VITE_SUPABASE_ANON_KEY</code> in `.env`, then run
            SQL migrations from `supabase/migrations/`.
          </div>
        ) : null}
        <main className="min-h-0 flex-1 overflow-x-hidden bg-surface px-5 py-5 lg:px-6">{children}</main>
      </div>
    </div>
  )
}