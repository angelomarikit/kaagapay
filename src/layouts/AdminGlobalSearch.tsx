import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Bus, FileText, IdCard, Loader2, Route, Search, Users, Wallet, X } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { adminNavigation, type NavItem } from '@/config/navigation'
import { usePositionAccess } from '@/hooks/usePositionAccess'
import { formatDispatchRoute } from '@/lib/dispatchLocation'
import { supabase } from '@/lib/supabase'

type FlatNavItem = { title: string; group: string; href: string }

function flattenNav(items: NavItem[], parentGroup = ''): FlatNavItem[] {
  const out: FlatNavItem[] = []
  for (const item of items) {
    if (item.href) {
      out.push({ title: item.title, group: parentGroup || 'Menu', href: item.href })
    }
    if (item.children?.length) {
      out.push(...flattenNav(item.children, parentGroup ? `${parentGroup} › ${item.title}` : item.title))
    }
  }
  return out
}

const ALL_PAGES = flattenNav(adminNavigation)

type SearchHit = {
  id: string
  category: 'Page' | 'Member' | 'Vehicle' | 'Driver' | 'Dispatch' | 'Loan' | 'Transaction'
  title: string
  subtitle?: string
  href: string
}

function safeFilterTerm(raw: string): string {
  return raw.replace(/[,()%*]/g, ' ').trim()
}

export function AdminGlobalSearch({ placeholder }: { placeholder: string }) {
  const navigate = useNavigate()
  const { canAccessPath } = usePositionAccess()
  const containerRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState('')
  const [debounced, setDebounced] = useState('')
  const [open, setOpen] = useState(false)

  useEffect(() => {
    const id = window.setTimeout(() => setDebounced(query.trim()), 220)
    return () => window.clearTimeout(id)
  }, [query])

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', handleOutside)
    return () => document.removeEventListener('mousedown', handleOutside)
  }, [])

  const term = query.trim().toLowerCase()
  const pageHits: SearchHit[] = useMemo(() => {
    if (!term) return []
    return ALL_PAGES.filter(
      (p) => canAccessPath(p.href) && (p.title.toLowerCase().includes(term) || p.group.toLowerCase().includes(term)),
    )
      .slice(0, 5)
      .map((p) => ({
        id: `page:${p.href}`,
        category: 'Page',
        title: p.title,
        subtitle: p.group,
        href: p.href,
      }))
  }, [term, canAccessPath])

  const clean = safeFilterTerm(debounced)
  const { data: recordHits = [], isFetching } = useQuery({
    queryKey: ['admin-global-search', clean],
    enabled: open && clean.length >= 2,
    staleTime: 15_000,
    queryFn: async (): Promise<SearchHit[]> => {
      const pattern = `%${clean}%`
      const [membersRes, vehiclesRes, driversRes, dispatchesRes, loansRes, journalsRes] = await Promise.all([
        supabase
          .from('members')
          .select('id, full_name, member_code, contact_number')
          .or(`full_name.ilike.${pattern},member_code.ilike.${pattern},contact_number.ilike.${pattern}`)
          .limit(5),
        supabase
          .from('vehicles')
          .select('id, plate_number, model, unit_number')
          .or(`plate_number.ilike.${pattern},model.ilike.${pattern},unit_number.ilike.${pattern}`)
          .limit(4),
        supabase
          .from('drivers')
          .select('id, full_name, license_number')
          .or(`full_name.ilike.${pattern},license_number.ilike.${pattern}`)
          .limit(4),
        supabase
          .from('dispatches')
          .select('id, dispatch_number, origin, destination, status')
          .or(`dispatch_number.ilike.${pattern},origin.ilike.${pattern},destination.ilike.${pattern}`)
          .limit(4),
        supabase
          .from('loans')
          .select('id, loan_number, status')
          .ilike('loan_number', pattern)
          .limit(4),
        supabase
          .from('journal_entries')
          .select('id, reference, description, entry_date')
          .eq('status', 'posted')
          .or(`reference.ilike.${pattern},description.ilike.${pattern}`)
          .order('entry_date', { ascending: false })
          .limit(4),
      ])

      const hits: SearchHit[] = []

      if (!membersRes.error && membersRes.data) {
        for (const m of membersRes.data as { id: string; full_name: string; member_code: string | null; contact_number: string | null }[]) {
          hits.push({
            id: `member:${m.id}`,
            category: 'Member',
            title: m.full_name,
            subtitle: [m.member_code, m.contact_number].filter(Boolean).join(' · ') || 'Member',
            href: `/admin/membership/members?q=${encodeURIComponent(m.member_code || m.full_name)}`,
          })
        }
      }

      if (!vehiclesRes.error && vehiclesRes.data) {
        for (const v of vehiclesRes.data as { id: string; plate_number: string; model: string | null; unit_number: string | null }[]) {
          hits.push({
            id: `vehicle:${v.id}`,
            category: 'Vehicle',
            title: v.plate_number,
            subtitle: [v.model, v.unit_number ? `Unit ${v.unit_number}` : null].filter(Boolean).join(' · ') || 'Fleet vehicle',
            href: '/admin/fleet/vehicles',
          })
        }
      }

      if (!driversRes.error && driversRes.data) {
        for (const d of driversRes.data as { id: string; full_name: string; license_number: string | null }[]) {
          hits.push({
            id: `driver:${d.id}`,
            category: 'Driver',
            title: d.full_name,
            subtitle: d.license_number ? `License ${d.license_number}` : 'Driver',
            href: '/admin/fleet/drivers',
          })
        }
      }

      if (!dispatchesRes.error && dispatchesRes.data) {
        for (const d of dispatchesRes.data as { id: string; dispatch_number: string; origin: string | null; destination: string | null; status: string }[]) {
          hits.push({
            id: `dispatch:${d.id}`,
            category: 'Dispatch',
            title: d.dispatch_number,
            subtitle: `${formatDispatchRoute(d)} · ${d.status}`,
            href: '/admin/fleet/dispatch',
          })
        }
      }

      if (!loansRes.error && loansRes.data) {
        for (const l of loansRes.data as { id: string; loan_number: string; status: string }[]) {
          hits.push({
            id: `loan:${l.id}`,
            category: 'Loan',
            title: l.loan_number,
            subtitle: `Status: ${l.status}`,
            href: '/admin/loans/active',
          })
        }
      }

      if (!journalsRes.error && journalsRes.data) {
        for (const j of journalsRes.data as { id: string; reference: string | null; description: string | null; entry_date: string }[]) {
          hits.push({
            id: `journal:${j.id}`,
            category: 'Transaction',
            title: j.reference || j.description || 'Journal entry',
            subtitle: [j.entry_date, j.reference && j.description ? j.description : null].filter(Boolean).join(' · '),
            href: `/admin/finance/general-ledger?q=${encodeURIComponent(j.reference || clean)}`,
          })
        }
      }

      return hits
    },
  })

  const allHits = useMemo(() => [...pageHits, ...recordHits], [pageHits, recordHits])

  function selectHit(hit: SearchHit) {
    setOpen(false)
    navigate(hit.href)
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!query.trim()) {
      inputRef.current?.focus()
      return
    }
    setOpen(true)
    if (allHits.length > 0) {
      selectHit(allHits[0])
    }
  }

  function iconFor(category: SearchHit['category']) {
    if (category === 'Member') return <Users className="h-4 w-4 text-brand-blue" />
    if (category === 'Vehicle') return <Bus className="h-4 w-4 text-brand-blue" />
    if (category === 'Driver') return <IdCard className="h-4 w-4 text-brand-blue" />
    if (category === 'Dispatch') return <Route className="h-4 w-4 text-brand-blue" />
    if (category === 'Loan') return <Wallet className="h-4 w-4 text-brand-blue" />
    return <FileText className="h-4 w-4 text-slate-500" />
  }

  return (
    <div ref={containerRef} className="relative w-full">
      <form onSubmit={handleSubmit} className="relative w-full">
        <button
          type="submit"
          aria-label="Search"
          className="absolute left-2.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full text-slate-500 hover:bg-slate-200/70 hover:text-navy"
        >
          {isFetching ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
        </button>
        <Input
          ref={inputRef}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setOpen(true)
          }}
          onFocus={() => {
            if (query.trim()) setOpen(true)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setOpen(false)
          }}
          className="h-10 rounded-full border-slate-200 bg-slate-50 pl-10 pr-9 text-sm"
          placeholder={placeholder}
          aria-label="Global search"
        />
        {query ? (
          <button
            type="button"
            aria-label="Clear search"
            onClick={() => {
              setQuery('')
              setDebounced('')
              setOpen(false)
              inputRef.current?.focus()
            }}
            className="absolute right-2.5 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full text-slate-400 hover:bg-slate-200/70 hover:text-navy"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        ) : null}
      </form>

      {open && query.trim().length > 0 ? (
        <div className="absolute left-0 right-0 top-12 z-50 max-h-[70vh] overflow-y-auto rounded-xl border border-slate-200 bg-white py-2 shadow-xl">
          {allHits.length === 0 ? (
            <p className="px-4 py-3 text-sm text-slate-500">
              {isFetching
                ? 'Searching…'
                : clean.length < 2
                  ? 'Type at least 2 characters to search members, vehicles, dispatches, loans, or transactions.'
                  : `No matches found for “${query.trim()}”.`}
            </p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {allHits.map((hit) => (
                <li key={hit.id}>
                  <button
                    type="button"
                    onClick={() => selectHit(hit)}
                    className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-slate-50"
                  >
                    <span className="shrink-0">{iconFor(hit.category)}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-navy">{hit.title}</span>
                      {hit.subtitle ? <span className="block truncate text-xs text-slate-500">{hit.subtitle}</span> : null}
                    </span>
                    <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                      {hit.category}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
    </div>
  )
}
