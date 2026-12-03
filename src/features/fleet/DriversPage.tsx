import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { IdCard, UserPlus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { PageHeader } from '@/components/shared/PageHeader'
import { relationOne } from '@/lib/supabaseRelation'
import { supabase } from '@/lib/supabase'

type DriverRow = {
  id: string
  full_name: string
  license_number: string | null
  contact_number: string | null
  status: string
  user_id: string | null
  profiles: { email: string | null; full_name: string | null } | null
}

type LinkableUser = {
  id: string
  email: string | null
  full_name: string | null
  user_type: string
  is_active: boolean
  member_id: string | null
}

export function DriversPage() {
  const qc = useQueryClient()
  const [showForm, setShowForm] = useState(false)
  const [name, setName] = useState('')
  const [license, setLicense] = useState('')
  const [contact, setContact] = useState('')
  const [linkUserId, setLinkUserId] = useState('')
  const [formError, setFormError] = useState<string | null>(null)

  const { data: drivers = [] } = useQuery({
    queryKey: ['fleet-drivers'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('drivers')
        .select('id, full_name, license_number, contact_number, status, user_id, profiles(email, full_name)')
        .order('full_name')
      if (error) throw error
      return (data ?? []).map((row) => {
        const r = row as Omit<DriverRow, 'profiles'> & {
          profiles: { email: string | null; full_name: string | null } | { email: string | null; full_name: string | null }[] | null
        }
        return { ...r, profiles: relationOne(r.profiles) }
      })
    },
  })

  const { data: linkableUsers = [] } = useQuery({
    queryKey: ['fleet-driver-users'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('profiles')
        .select('id, email, full_name, user_type, is_active, member_id')
        .in('user_type', ['driver', 'member', 'pending'])
        .order('email')
      if (error) throw error
      return data as LinkableUser[]
    },
  })

  const driversWithoutProfile = linkableUsers.filter(
    (u) => u.user_type === 'driver' && !drivers.some((d) => d.user_id === u.id),
  )

  const createForLogin = useMutation({
    mutationFn: async (userId: string) => {
      const { error } = await supabase.rpc('create_driver_for_login', { p_user_id: userId })
      if (error) throw error
    },
    onSuccess: () => {
      setFormError(null)
      qc.invalidateQueries({ queryKey: ['fleet-drivers'] })
      qc.invalidateQueries({ queryKey: ['drivers'] })
    },
    onError: (e: Error) => setFormError(e.message),
  })

  const addDriver = useMutation({
    mutationFn: async () => {
      if (!name.trim()) throw new Error('Driver name is required.')
      const { data: inserted, error } = await supabase
        .from('drivers')
        .insert({
          full_name: name.trim(),
          license_number: license.trim() || null,
          contact_number: contact.trim() || null,
          status: 'available',
          user_id: linkUserId || null,
          // the driver is also a member: keep the link so the member pages and the driver pages match up
          member_id: linkableUsers.find((u) => u.id === linkUserId)?.member_id ?? null,
        })
        .select('id')
        .single()
      if (error) throw error

      if (linkUserId) {
        const { error: profErr } = await supabase
          .from('profiles')
          .update({ user_type: 'driver', is_active: true })
          .eq('id', linkUserId)
        if (profErr) throw profErr
      }

      return inserted
    },
    onSuccess: () => {
      setFormError(null)
      setShowForm(false)
      setName('')
      setLicense('')
      setContact('')
      setLinkUserId('')
      qc.invalidateQueries({ queryKey: ['fleet-drivers'] })
      qc.invalidateQueries({ queryKey: ['drivers'] })
    },
    onError: (e: Error) => setFormError(e.message),
  })

  const linkUser = useMutation({
    mutationFn: async ({ driverId, userId }: { driverId: string; userId: string | null }) => {
      const memberId = linkableUsers.find((u) => u.id === userId)?.member_id
      const { error } = await supabase
        .from('drivers')
        .update(memberId ? { user_id: userId, member_id: memberId } : { user_id: userId })
        .eq('id', driverId)
      if (error) throw error
      if (userId) {
        const { error: profErr } = await supabase.from('profiles').update({ user_type: 'driver', is_active: true }).eq('id', userId)
        if (profErr) throw profErr
      }
    },
    onSuccess: () => {
      setFormError(null)
      qc.invalidateQueries({ queryKey: ['fleet-drivers'] })
      qc.invalidateQueries({ queryKey: ['fleet-driver-users'] })
    },
    onError: (e: Error) => setFormError(e.message),
  })

  return (
    <div>
      <PageHeader
        title="Drivers"
        description="Register drivers and link login accounts for the mobile boarding QR."
        icon={<IdCard className="h-7 w-7" />}
        actions={
          <Button type="button" onClick={() => setShowForm((v) => !v)}>
            <UserPlus className="mr-2 h-4 w-4" />
            Add driver
          </Button>
        }
      />

      {driversWithoutProfile.length ? (
        <Card className="mb-6 border-amber-300 bg-amber-50">
          <CardContent className="space-y-3 p-4 text-sm">
            <p className="font-semibold text-amber-900">
              These logins are set to Driver but have no driver profile, so they see a "not set up" message
            </p>
            {driversWithoutProfile.map((u) => (
              <div key={u.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-white p-3">
                <span>
                  {u.full_name ?? '—'} <span className="text-slate-500">({u.email})</span>
                </span>
                <Button type="button" size="sm" disabled={createForLogin.isPending} onClick={() => createForLogin.mutate(u.id)}>
                  Create driver profile
                </Button>
              </div>
            ))}
            {formError ? <p className="text-red-600">{formError}</p> : null}
          </CardContent>
        </Card>
      ) : null}

      {showForm ? (
        <Card className="mb-6">
          <CardHeader>
            <CardTitle className="text-base">New driver</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4 md:grid-cols-2">
            <div>
              <Label htmlFor="drv-name">Full name</Label>
              <Input id="drv-name" value={name} onChange={(e) => setName(e.target.value)} className="mt-1" />
            </div>
            <div>
              <Label htmlFor="drv-license">License no.</Label>
              <Input id="drv-license" value={license} onChange={(e) => setLicense(e.target.value)} className="mt-1" />
            </div>
            <div>
              <Label htmlFor="drv-contact">Contact</Label>
              <Input id="drv-contact" value={contact} onChange={(e) => setContact(e.target.value)} className="mt-1" />
            </div>
            <div>
              <Label htmlFor="drv-user">Link login (optional)</Label>
              <select
                id="drv-user"
                className="mt-1 flex h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm"
                value={linkUserId}
                onChange={(e) => setLinkUserId(e.target.value)}
              >
                <option value="">No login linked yet</option>
                {linkableUsers.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.email ?? u.full_name} ({u.user_type})
                  </option>
                ))}
              </select>
            </div>
            {formError ? <p className="text-sm text-red-600 md:col-span-2">{formError}</p> : null}
            <div className="flex gap-2 md:col-span-2">
              <Button type="button" onClick={() => addDriver.mutate()} disabled={addDriver.isPending}>
                Save driver
              </Button>
              <Button type="button" variant="outline" onClick={() => setShowForm(false)}>
                Cancel
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardContent className="overflow-x-auto p-0">
          <table className="w-full text-sm">
            <thead className="bg-slate-50">
              <tr>
                <th className="px-4 py-3 text-left">Name</th>
                <th className="px-4 py-3 text-left">License</th>
                <th className="px-4 py-3 text-left">Status</th>
                <th className="px-4 py-3 text-left">Login</th>
                <th className="px-4 py-3 text-left">Link account</th>
              </tr>
            </thead>
            <tbody>
              {drivers.map((d) => (
                <tr key={d.id} className="border-t">
                  <td className="px-4 py-3 font-medium">{d.full_name}</td>
                  <td className="px-4 py-3">{d.license_number ?? '—'}</td>
                  <td className="px-4 py-3">
                    <Badge variant={d.status === 'available' ? 'success' : 'warning'}>{d.status}</Badge>
                  </td>
                  <td className="px-4 py-3 text-xs">{d.profiles?.email ?? (d.user_id ? 'Linked' : '—')}</td>
                  <td className="px-4 py-3">
                    <select
                      className="h-9 rounded-md border px-2 text-xs"
                      value={d.user_id ?? ''}
                      onChange={(e) => linkUser.mutate({ driverId: d.id, userId: e.target.value || null })}
                    >
                      <option value="">Unlinked</option>
                      {linkableUsers.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.email ?? u.full_name}
                        </option>
                      ))}
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!drivers.length ? <p className="p-6 text-slate-500">No drivers yet.</p> : null}
        </CardContent>
      </Card>
    </div>
  )
}