import { Card, CardContent } from '@/components/ui/card'
import { useAuth } from '@/features/auth/AuthProvider'

export function DriverNotLinked({ message }: { message?: string }) {
  const { profile } = useAuth()
  return (
    <Card className="mx-auto max-w-xl">
      <CardContent className="space-y-3 p-6 text-sm text-slate-700">
        <p className="text-base font-semibold text-navy">Your driver profile is not set up yet</p>
        {message ? <p className="text-red-600">{message}</p> : null}
        <p>
          You are signed in as <strong>{profile?.email ?? '—'}</strong>, but fleet staff have not created a driver profile for this login.
        </p>
        <p className="rounded-md bg-slate-50 p-3 text-slate-600">
          Ask the administrator to open <strong>Fleet → Drivers</strong> and either press <em>Create driver profile</em> next to your
          login, or link your login to your driver record. Once that is done, reload this page.
        </p>
        <p className="text-slate-600">Your member pages (account, loans, savings, statements) work in the meantime from the menu.</p>
      </CardContent>
    </Card>
  )
}
