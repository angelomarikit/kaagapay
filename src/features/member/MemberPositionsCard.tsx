import { useQuery } from '@tanstack/react-query'
import { isCurrentTerm } from '@/lib/positions'
import { todayInManila } from '@/lib/encoder'
import { relationOne } from '@/lib/supabaseRelation'
import { supabase } from '@/lib/supabase'

type Row = {
  id: string
  term_start: string
  term_end: string | null
  ended_on: string | null
  coop_positions: { name: string } | null
}

/** The member's own offices in the cooperative (empty for most members, so it hides itself). */
export function MemberPositionsCard({ memberId }: { memberId: string | null | undefined }) {
  const { data = [] } = useQuery({
    queryKey: ['my-positions', memberId],
    queryFn: async () => {
      const { data: rows, error } = await supabase
        .from('member_positions')
        .select('id, term_start, term_end, ended_on, coop_positions(name)')
        .eq('member_id', memberId!)
        .order('term_start', { ascending: false })
      if (error) throw error
      return (rows ?? []).map((r) => {
        const row = r as unknown as Omit<Row, 'coop_positions'> & { coop_positions: Row['coop_positions'] | NonNullable<Row['coop_positions']>[] }
        return { ...row, coop_positions: relationOne(row.coop_positions) } as Row
      })
    },
    enabled: Boolean(memberId),
    retry: false,
  })
  const today = todayInManila()
  const current = data.filter((p) => isCurrentTerm(p, today))
  if (current.length === 0) return null
  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm">
      <p className="mb-1 font-medium text-navy">My position in the cooperative</p>
      <ul className="space-y-1">
        {current.map((p) => (
          <li key={p.id}>
            {p.coop_positions?.name ?? 'Position'}{' '}
            <span className="text-xs text-slate-500">
              since {p.term_start}
              {p.term_end ? ` · until ${p.term_end}` : ''}
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}
