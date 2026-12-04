import { useState } from 'react'
import { Link, Outlet, useLocation } from 'react-router-dom'
import { Bell, LogOut, Menu } from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import { driverNavigation, memberNavigation, type NavItem } from '@/config/navigation'
import { Button } from '@/components/ui/button'
import { useAuth } from '@/features/auth/AuthProvider'
import { SidebarBrand } from '@/components/branding/SidebarBrand'
import { supabase } from '@/lib/supabase'
import { cn } from '@/lib/utils'

/**
 * Member portal shell. A driver is also a member, so a driver gets the same member pages
 * plus a "Driver" group with the fleet pages (trip QR, trips, vehicle).
 */
export function MemberLayout() {
  const [mobileOpen, setMobileOpen] = useState(false)
  const location = useLocation()
  const { profile, signOut } = useAuth()

  const { data: memberCode } = useQuery({
    queryKey: ['member-code', profile?.member_id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('members')
        .select('member_code')
        .eq('id', profile!.member_id!)
        .maybeSingle()
      if (error) throw error
      return (data as { member_code: string } | null)?.member_code ?? null
    },
    enabled: !!profile?.member_id,
  })

  const isDriver = profile?.user_type === 'driver'
  const memberLabel =
    memberCode ?? (profile?.user_type === 'pending' ? 'Application pending' : isDriver ? 'Driver' : 'Member')
  const groups: { label: string | null; items: NavItem[] }[] = isDriver
    ? [
        { label: 'Driver', items: driverNavigation },
        { label: 'Member', items: memberNavigation },
      ]
    : [{ label: null, items: memberNavigation }]

  return (
    <div className="flex min-h-screen bg-surface print:block print:min-h-0 print:bg-white">
      {mobileOpen ? (
        <button
          type="button"
          aria-label="Close menu"
          className="fixed inset-0 z-40 bg-black/50 lg:hidden"
          onClick={() => setMobileOpen(false)}
        />
      ) : null}
      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-50 flex w-64 flex-col overflow-y-auto bg-navy text-white lg:static print:hidden',
          mobileOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0',
        )}
      >
        <div className="border-b border-white/10 px-3 py-4">
          <SidebarBrand portal={isDriver ? 'driver' : 'member'} />
        </div>
        <nav className="space-y-1 p-3">
          {groups.map((group) => (
            <div key={group.label ?? 'main'} className="space-y-1">
              {group.label ? (
                <p className="px-3 pb-1 pt-3 text-[11px] font-semibold uppercase tracking-wider text-white/50">
                  {group.label}
                </p>
              ) : null}
              {group.items.map((item) =>
                item.href ? (
                  <Link
                    key={item.title}
                    to={item.href}
                    onClick={() => setMobileOpen(false)}
                    className={cn(
                      'flex items-center gap-2 rounded-lg px-3 py-2.5 text-sm',
                      location.pathname === item.href ? 'bg-brand-blue text-white' : 'text-white/90 hover:bg-white/10',
                    )}
                  >
                    {item.icon ? <item.icon className="h-4 w-4" /> : null}
                    {item.title}
                  </Link>
                ) : null,
              )}
            </div>
          ))}
        </nav>
        <div className="m-3 mt-auto rounded-lg bg-white/10 p-4 text-xs">
          <p className="font-medium">Need Help?</p>
          <p className="mt-1 text-white/70">Contact our support team</p>
          <Button
            asChild
            variant="outline"
            size="sm"
            className="mt-3 w-full border-white/30 bg-white/10 text-white hover:bg-white/20"
          >
            <Link to="/member/services" onClick={() => setMobileOpen(false)}>
              Get Support
            </Link>
          </Button>
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center gap-3 border-b border-slate-200 bg-white px-4 py-3 print:hidden">
          <Button variant="ghost" size="icon" className="lg:hidden" onClick={() => setMobileOpen(true)}>
            <Menu className="h-5 w-5" />
          </Button>
          <p className="flex-1 text-sm font-medium text-navy">KAAGAPAY Cooperative Management System</p>
          <Bell className="h-5 w-5 text-slate-500" />
          <div className="hidden text-right text-xs sm:block">
            <p className="font-semibold text-navy">{profile?.full_name ?? (isDriver ? 'Driver' : 'Member')}</p>
            <p className="text-slate-500">{memberLabel}</p>
          </div>
          <Button variant="ghost" size="icon" onClick={() => void signOut()}>
            <LogOut className="h-4 w-4" />
          </Button>
        </header>
        <main className="flex-1 p-4 lg:p-6 print:p-0">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
