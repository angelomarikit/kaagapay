import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ShieldCheck, Info } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { PageHeader } from '@/components/shared/PageHeader'
import { EmptyState } from '@/components/shared/EmptyState'
import { POSITION_BODIES, bodyLabel, isCurrentTerm, type CoopPosition, type PositionHolding } from '@/lib/positions'
import { ACCESS_MODULES, FINANCIAL_EXPERT_NOTES, type AccessModuleKey } from '@/lib/positionAccess'
import { supabase } from '@/lib/supabase'

type AccessRow = {
  position_code: string
  module_key: AccessModuleKey
  can_access: boolean
}

type HoldingWithMember = PositionHolding & {
  members: { full_name: string } | { full_name: string }[] | null
}

function holderName(m: HoldingWithMember['members']): string {
  if (!m) return '—'
  return Array.isArray(m) ? (m[0]?.full_name ?? '—') : m.full_name
}

export function PositionAccessPage() {
  const qc = useQueryClient()
  const [bodyFilter, setBodyFilter] = useState<string>('all')
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [savingKey, setSavingKey] = useState<string | null>(null)
  const [today] = useState(() => new Date().toISOString().slice(0, 10))

  const { data: positions = [], isLoading: loadingPos, error: posError } = useQuery({
    queryKey: ['coop-positions'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('coop_positions')
        .select('*')
        .eq('is_active', true)
        .order('sort_order')
      if (error) throw error
      return data as CoopPosition[]
    },
  })

  const { data: accessRows = [], isLoading: loadingAccess, error: accessError } = useQuery({
    queryKey: ['position-module-access'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('position_module_access')
        .select('position_code, module_key, can_access')
      if (error) throw error
      return data as AccessRow[]
    },
  })

  const { data: holdings = [] } = useQuery({
    queryKey: ['member-positions-active-holders'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('member_positions')
        .select('id, member_id, position_code, term_start, term_end, ended_on, members(full_name)')
        .is('ended_on', null)
      if (error) throw error
      return (data ?? []) as unknown as HoldingWithMember[]
    },
  })

  const accessMap = useMemo(() => {
    const map = new Map<string, boolean>()
    for (const r of accessRows) {
      map.set(`${r.position_code}:${r.module_key}`, r.can_access)
    }
    return map
  }, [accessRows])

  const holdersByPosition = useMemo(() => {
    const map = new Map<string, string[]>()
    for (const h of holdings) {
      if (!isCurrentTerm(h, today)) continue
      const list = map.get(h.position_code) ?? []
      list.push(holderName(h.members))
      map.set(h.position_code, list)
    }
    return map
  }, [holdings, today])

  const toggleAccess = useMutation({
    mutationFn: async (input: { positionCode: string; moduleKey: AccessModuleKey; next: boolean }) => {
      setSavingKey(`${input.positionCode}:${input.moduleKey}`)
      const { error } = await supabase.rpc('set_position_module_access', {
        p_position_code: input.positionCode,
        p_module_key: input.moduleKey,
        p_can_access: input.next,
      })
      if (error) throw error
    },
    onSuccess: () => {
      setErrorMsg(null)
      setSavingKey(null)
      void qc.invalidateQueries({ queryKey: ['position-module-access'] })
      void qc.invalidateQueries({ queryKey: ['my-position-access'] })
    },
    onError: (e: Error) => {
      setSavingKey(null)
      setErrorMsg(e.message)
    },
  })

  const visiblePositions = useMemo(
    () => (bodyFilter === 'all' ? positions : positions.filter((p) => p.body === bodyFilter)),
    [positions, bodyFilter],
  )

  const grouped = useMemo(() => {
    const groups: { body: string; label: string; rows: CoopPosition[] }[] = []
    for (const b of POSITION_BODIES) {
      const rows = visiblePositions.filter((p) => p.body === b.code)
      if (rows.length) groups.push({ body: b.code, label: b.label, rows })
    }
    return groups
  }, [visiblePositions])

  const loadError = posError ?? accessError

  return (
    <div className="space-y-6">
      <PageHeader
        title="Officer & Position Access"
        description="Control which Admin Portal modules each cooperative officer or position can open. Defaults follow cooperative segregation-of-duties best practices."
        icon={<ShieldCheck className="h-7 w-7" />}
      />

      <Card className="border-blue-200 bg-blue-50/60">
        <CardContent className="flex items-start gap-3 p-4 text-sm text-slate-700">
          <Info className="mt-0.5 h-5 w-5 shrink-0 text-brand-blue" />
          <div className="space-y-1">
            <p className="font-semibold text-navy">How position access works</p>
            <p className="text-xs leading-relaxed text-slate-600">
              When a staff login is linked to a member who holds an active cooperative position (assigned under{' '}
              <strong>Membership → Officers &amp; Positions</strong>), their Admin Portal sidebar and screens automatically match the
              boxes checked below. System administrators with no assigned position always keep full access so you can never lock yourself
              out. Every checkbox change is recorded in the Activity Log.
            </p>
          </div>
        </CardContent>
      </Card>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setBodyFilter('all')}
          className={`rounded-full border px-3 py-1 text-xs font-medium ${
            bodyFilter === 'all'
              ? 'border-brand-blue bg-brand-blue text-white'
              : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
          }`}
        >
          All bodies ({positions.length})
        </button>
        {POSITION_BODIES.map((b) => {
          const count = positions.filter((p) => p.body === b.code).length
          if (!count) return null
          return (
            <button
              key={b.code}
              type="button"
              onClick={() => setBodyFilter(b.code)}
              className={`rounded-full border px-3 py-1 text-xs font-medium ${
                bodyFilter === b.code
                  ? 'border-brand-blue bg-brand-blue text-white'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              {b.label} ({count})
            </button>
          )
        })}
      </div>

      {errorMsg ? <p className="rounded-md bg-red-50 p-3 text-sm text-red-700">{errorMsg}</p> : null}

      {loadError ? (
        <EmptyState
          title="Could not load position access matrix"
          description={(loadError as Error).message}
        />
      ) : loadingPos || loadingAccess ? (
        <p className="text-sm text-slate-500">Loading positions and access rules…</p>
      ) : (
        <div className="space-y-6">
          {grouped.map((group) => (
            <Card key={group.body} className="overflow-hidden">
              <CardHeader className="border-b border-slate-100 bg-slate-50/70 py-3">
                <CardTitle className="flex items-center justify-between text-base text-navy">
                  <span>{group.label}</span>
                  <span className="text-xs font-normal text-slate-500">{group.rows.length} position(s)</span>
                </CardTitle>
              </CardHeader>
              <CardContent className="overflow-x-auto p-0">
                <table className="w-full text-xs">
                  <thead className="border-b bg-slate-50 text-slate-600">
                    <tr>
                      <th className="sticky left-0 z-10 min-w-[240px] bg-slate-50 px-4 py-3 text-left font-semibold text-navy">
                        Position &amp; Recommended Scope
                      </th>
                      {ACCESS_MODULES.map((m) => (
                        <th
                          key={m.key}
                          title={`${m.label}: ${m.description}`}
                          className="min-w-[74px] px-2 py-3 text-center font-semibold"
                        >
                          {m.shortLabel}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {group.rows.map((pos) => {
                      const activeHolders = holdersByPosition.get(pos.code) ?? []
                      const expertNote = FINANCIAL_EXPERT_NOTES[pos.code] ?? pos.description
                      return (
                        <tr key={pos.code} className="hover:bg-slate-50/60">
                          <td className="sticky left-0 z-10 bg-white px-4 py-3 align-top">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-semibold text-navy">{pos.name}</span>
                              <Badge variant={pos.is_elected ? 'info' : 'default'} className="text-[10px]">
                                {pos.is_elected ? 'Elected' : 'Appointed'}
                              </Badge>
                            </div>
                            {expertNote ? (
                              <p className="mt-1 text-[11px] leading-snug text-slate-500">{expertNote}</p>
                            ) : null}
                            {activeHolders.length ? (
                              <p className="mt-1 text-[11px] font-medium text-brand-blue">
                                Current: {activeHolders.join(', ')}
                              </p>
                            ) : (
                              <p className="mt-1 text-[11px] text-slate-400">
                                Vacant ({bodyLabel(pos.body)})
                              </p>
                            )}
                          </td>
                          {ACCESS_MODULES.map((m) => {
                            const key = `${pos.code}:${m.key}`
                            const checked = accessMap.get(key) ?? false
                            const isBusy = savingKey === key
                            return (
                              <td key={m.key} className="px-2 py-3 text-center align-middle">
                                <input
                                  type="checkbox"
                                  aria-label={`${pos.name} — ${m.label}`}
                                  checked={checked}
                                  disabled={isBusy}
                                  onChange={(e) =>
                                    toggleAccess.mutate({
                                      positionCode: pos.code,
                                      moduleKey: m.key,
                                      next: e.target.checked,
                                    })
                                  }
                                  className="h-4 w-4 cursor-pointer rounded border-slate-300 accent-brand-blue disabled:opacity-50"
                                />
                              </td>
                            )
                          })}
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  )
}
