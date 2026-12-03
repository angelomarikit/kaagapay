import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Award } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { PageHeader } from '@/components/shared/PageHeader'
import { todayInManila } from '@/lib/encoder'
import { isCurrentTerm, POSITION_BODIES, seatsLeft, type CoopPosition, type PositionHolding } from '@/lib/positions'
import { relationOne } from '@/lib/supabaseRelation'
import { supabase } from '@/lib/supabase'

type Holding = PositionHolding & { members: { full_name: string; member_code: string } | null }
const selectClass = 'flex h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm'

export function PositionsPage() {
  const qc = useQueryClient()
  const today = todayInManila()
  const [memberFilter, setMemberFilter] = useState('')
  const [memberId, setMemberId] = useState('')
  const [positionCode, setPositionCode] = useState('')
  const [termStart, setTermStart] = useState(today)
  const [termEnd, setTermEnd] = useState('')
  const [notes, setNotes] = useState('')
  const [message, setMessage] = useState<string | null>(null)

  const { data: positions = [] } = useQuery({
    queryKey: ['coop-positions'],
    queryFn: async () => {
      const { data, error } = await supabase.from('coop_positions').select('*').eq('is_active', true).order('sort_order')
      if (error) throw error
      return (data ?? []) as CoopPosition[]
    },
  })

  const { data: holdings = [], error } = useQuery({
    queryKey: ['member-positions'],
    queryFn: async () => {
      const { data, error: e } = await supabase
        .from('member_positions')
        .select('id, member_id, position_code, term_start, term_end, ended_on, members(full_name, member_code)')
        .order('term_start', { ascending: false })
      if (e) throw e
      return (data ?? []).map((r) => {
        const row = r as unknown as Omit<Holding, 'members'> & { members: Holding['members'] | NonNullable<Holding['members']>[] }
        return { ...row, members: relationOne(row.members) } as Holding
      })
    },
  })

  const { data: members = [] } = useQuery({
    queryKey: ['members', 'positions-dropdown'],
    queryFn: async () => {
      const { data, error: e } = await supabase.from('members').select('id, member_code, full_name').eq('status', 'active').order('full_name')
      if (e) throw e
      return (data ?? []) as { id: string; member_code: string; full_name: string }[]
    },
  })

  const current = useMemo(() => holdings.filter((h) => isCurrentTerm(h, today)), [holdings, today])
  const shownMembers = useMemo(() => {
    const q = memberFilter.trim().toLowerCase()
    return (q ? members.filter((m) => m.full_name.toLowerCase().includes(q) || m.member_code.toLowerCase().includes(q)) : members).slice(0, 100)
  }, [members, memberFilter])

  const refresh = () => qc.invalidateQueries({ queryKey: ['member-positions'] })

  const assign = useMutation({
    mutationFn: async () => {
      if (!memberId || !positionCode) throw new Error('Choose a member and a position.')
      const { error: e } = await supabase.rpc('assign_member_position', {
        payload: { member_id: memberId, position_code: positionCode, term_start: termStart, term_end: termEnd || null, notes: notes || null },
      })
      if (e) throw e
    },
    onSuccess: () => {
      setMessage('Position assigned.')
      setNotes('')
      setTermEnd('')
      refresh()
    },
    onError: (e: Error) => setMessage(e.message),
  })

  const endTerm = useMutation({
    mutationFn: async (id: string) => {
      const { error: e } = await supabase.rpc('end_member_position', { p_id: id })
      if (e) throw e
    },
    onSuccess: () => {
      setMessage('Term ended.')
      refresh()
    },
    onError: (e: Error) => setMessage(e.message),
  })

  return (
    <div>
      <PageHeader
        title="Officers & Positions"
        description="The cooperative's elected officers, committees and management, assigned to members. Terms are kept, so past officers stay on record."
        icon={<Award className="h-7 w-7" />}
      />
      {error ? <p className="mb-3 text-sm text-red-600">{(error as Error).message}. Run migration 034 first.</p> : null}

      <Card className="mb-6">
        <CardHeader>
          <CardTitle className="text-base">Assign a position</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="mfilter">Member</Label>
            <Input id="mfilter" placeholder="Type a name or member number" value={memberFilter} onChange={(e) => setMemberFilter(e.target.value)} />
            <select aria-label="Select member" className={selectClass} value={memberId} onChange={(e) => setMemberId(e.target.value)}>
              <option value="">Select member…</option>
              {shownMembers.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.full_name} ({m.member_code})
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="position">Position</Label>
            <select id="position" className={selectClass} value={positionCode} onChange={(e) => setPositionCode(e.target.value)}>
              <option value="">Select position…</option>
              {POSITION_BODIES.map((b) => (
                <optgroup key={b.code} label={b.label}>
                  {positions
                    .filter((p) => p.body === b.code)
                    .map((p) => (
                      <option key={p.code} value={p.code}>
                        {p.name}
                      </option>
                    ))}
                </optgroup>
              ))}
            </select>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <Label htmlFor="ts">Term starts</Label>
                <Input id="ts" type="date" value={termStart} onChange={(e) => setTermStart(e.target.value)} />
              </div>
              <div>
                <Label htmlFor="te">Term ends (optional)</Label>
                <Input id="te" type="date" value={termEnd} min={termStart} onChange={(e) => setTermEnd(e.target.value)} />
              </div>
            </div>
          </div>
          <div className="sm:col-span-2">
            <Label htmlFor="pnotes">Notes</Label>
            <Input id="pnotes" value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
          <div className="flex items-center gap-3 sm:col-span-2">
            <Button onClick={() => assign.mutate()} disabled={assign.isPending}>
              Assign
            </Button>
            {message ? <p className="text-sm text-slate-700">{message}</p> : null}
          </div>
        </CardContent>
      </Card>

      <div className="space-y-6">
        {POSITION_BODIES.map((b) => {
          const list = positions.filter((p) => p.body === b.code)
          if (list.length === 0) return null
          return (
            <Card key={b.code}>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">{b.label}</CardTitle>
              </CardHeader>
              <CardContent className="divide-y p-0">
                {list.map((p) => {
                  const holders = current.filter((h) => h.position_code === p.code)
                  const left = seatsLeft(p, holders.length)
                  return (
                    <div key={p.code} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-start sm:justify-between">
                      <div>
                        <p className="text-sm font-medium text-navy">
                          {p.name}{' '}
                          {p.is_elected ? <Badge variant="info">Elected</Badge> : <Badge variant="default">Appointed</Badge>}
                        </p>
                        {p.description ? <p className="text-xs text-slate-500">{p.description}</p> : null}
                      </div>
                      <div className="space-y-1 text-sm sm:text-right">
                        {holders.length === 0 ? (
                          <span className="text-slate-400">Vacant</span>
                        ) : (
                          holders.map((h) => (
                            <div key={h.id} className="flex items-center gap-2 sm:justify-end">
                              <span>
                                {h.members?.full_name ?? 'Member'}
                                <span className="ml-1 text-xs text-slate-500">
                                  since {h.term_start}
                                  {h.term_end ? ` · until ${h.term_end}` : ''}
                                </span>
                              </span>
                              <Button size="sm" variant="outline" disabled={endTerm.isPending} onClick={() => window.confirm('End this term?') && endTerm.mutate(h.id)}>
                                End term
                              </Button>
                            </div>
                          ))
                        )}
                        {left !== null && left > 0 && holders.length > 0 ? <span className="text-xs text-slate-400">{left} seat(s) open</span> : null}
                      </div>
                    </div>
                  )
                })}
              </CardContent>
            </Card>
          )
        })}
      </div>
    </div>
  )
}
