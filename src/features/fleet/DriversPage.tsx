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
        .select('id, email, full_name, user_type, is_active')
        .in('user_type', ['driver', 'pending', 'staff'])
        .order('email')
      if (error) throw error
      return data as { id: string; email: string | null; full_name: string | null; user_type: string; is_active: boolean }[]
    },
    enabled: showForm,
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
      const { error } = await supabase.from('drivers').update({ user_id: userId }).eq('id', driverId)
      if (error) throw error
      if (userId) {
        const { error: profErr } = await supabase.from('profiles').update({ user_type: 'driver', is_active: true }).eq('id', userId)
        if (profErr) throw profErr
      }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['fleet-drivers'] })
    },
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