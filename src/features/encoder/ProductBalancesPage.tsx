import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Wallet } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { EmptyState } from '@/components/shared/EmptyState'
import { PageHeader } from '@/components/shared/PageHeader'
import { CurrencyDisplay } from '@/components/shared/CurrencyDisplay'
import {
  ADDABLE_PRODUCTS,
  cleanDateParsed,
  formatOptionalPeso,
  missingSetupMessage,
  OPENING_AGING_AS_OF,
  PRODUCT_BALANCE_AS_OF,
  productName,
  statusLabel,
  statusVariant,
} from '@/lib/loanProductBalances'
import { supabase } from '@/lib/supabase'

type Tab = 'member' | 'unmatched'

type MemberHit = { member_id: string; member_code: string; full_name: string; status: string }

type ProductRow = {
  balance_id: string
  product_code: string
  product_name: string
  sheet_name: string | null
  date_as_written: string | null
  date_parsed: string | null
  outstanding_amount: string | number
  excel_interest: string | number | null
  penalty_memo: string | number | null
  hold_code: string | null
  display_status: string
  origin: string
  is_restructured_list: boolean
}

type UnmatchedName = {
  name_row_id: string
  sheet_name: string
  workbook_name: string
  name_tag: string | null
  match_status: string
  special_kind: string | null
  excel_row: number | null
  product_count: number
  outstanding_total: string | number
}

type NameProduct = {
  id: string
  product_code: string
  sheet_name: string | null
  date_as_written: string | null
  outstanding_amount: string | number
  excel_interest: string | number | null
  penalty_memo: string | number | null
  hold_code: string | null
}

type CorrectionRow = {
  id: string
  balance_id: string
  old_outstanding_amount: string | number
  new_outstanding_amount: string | number
  old_excel_interest: string | number | null
  new_excel_interest: string | number | null
  old_date_as_written: string | null
  new_date_as_written: string | null
  reason: string
  changed_at: string
}

const selectClass = 'flex h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm'

function QueryError({ error }: { error: unknown }) {
  const setup = missingSetupMessage(error)
  return (
    <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
      {setup ?? (error instanceof Error ? error.message : 'Could not load product balances.')}
    </p>
  )
}

export function ProductBalancesPage() {
  const qc = useQueryClient()
  const [tab, setTab] = useState<Tab>('member')
  const [query, setQuery] = useState('')
  const [debounced, setDebounced] = useState('')
  const [member, setMember] = useState<MemberHit | null>(null)
  const [correcting, setCorrecting] = useState<ProductRow | null>(null)
  const [addProduct, setAddProduct] = useState('rice')
  const [addAmount, setAddAmount] = useState('')
  const [addDateWritten, setAddDateWritten] = useState('')
  const [addDateParsed, setAddDateParsed] = useState('')
  const [addInterest, setAddInterest] = useState('')
  const [corrAmount, setCorrAmount] = useState('')
  const [corrDateWritten, setCorrDateWritten] = useState('')
  const [corrDateParsed, setCorrDateParsed] = useState('')
  const [corrInterest, setCorrInterest] = useState('')
  const [corrReason, setCorrReason] = useState('')
  const [unmatchedId, setUnmatchedId] = useState('')
  const [matchQuery, setMatchQuery] = useState('')
  const [matchDebounced, setMatchDebounced] = useState('')
  const [matchMember, setMatchMember] = useState<MemberHit | null>(null)
  const [message, setMessage] = useState<string | null>(null)

  useEffect(() => {
    const id = window.setTimeout(() => setDebounced(query.trim()), 200)
    return () => window.clearTimeout(id)
  }, [query])

  useEffect(() => {
    const id = window.setTimeout(() => setMatchDebounced(matchQuery.trim()), 200)
    return () => window.clearTimeout(id)
  }, [matchQuery])

  const membersQuery = useQuery({
    queryKey: ['loan-balance-member-search', debounced],
    enabled: tab === 'member' && debounced.length >= 1,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('search_members_for_loan_balance', { p_query: debounced })
      if (error) throw error
      return (data ?? []) as MemberHit[]
    },
  })

  const balancesQuery = useQuery({
    queryKey: ['loan-balance-member-rows', member?.member_id],
    enabled: Boolean(member?.member_id),
    queryFn: async () => {
      const { data, error } = await supabase.rpc('list_member_loan_product_balances', {
        p_member_id: member!.member_id,
      })
      if (error) throw error
      return (data ?? []) as ProductRow[]
    },
  })

  const unmatchedQuery = useQuery({
    queryKey: ['loan-balance-unmatched'],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('list_unmatched_loan_balance_names')
      if (error) throw error
      return (data ?? []) as UnmatchedName[]
    },
  })

  const selectedUnmatched = unmatchedQuery.data?.find((row) => row.name_row_id === unmatchedId) ?? null

  const unmatchedProductsQuery = useQuery({
    queryKey: ['loan-balance-unmatched-products', unmatchedId],
    enabled: Boolean(unmatchedId),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('loan_product_balances')
        .select('id, product_code, sheet_name, date_as_written, outstanding_amount, excel_interest, penalty_memo, hold_code')
        .eq('name_row_id', unmatchedId)
        .order('product_code')
      if (error) throw error
      return (data ?? []) as NameProduct[]
    },
  })

  const matchMembersQuery = useQuery({
    queryKey: ['loan-balance-match-search', matchDebounced],
    enabled: tab === 'unmatched' && matchDebounced.length >= 1,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('search_members_for_loan_balance', { p_query: matchDebounced })
      if (error) throw error
      return (data ?? []) as MemberHit[]
    },
  })

  const correctionsQuery = useQuery({
    queryKey: ['loan-balance-corrections', correcting?.balance_id],
    enabled: Boolean(correcting?.balance_id),
    queryFn: async () => {
      const { data, error } = await supabase.rpc('list_loan_balance_corrections', {
        p_balance_id: correcting!.balance_id,
      })
      if (error) throw error
      return (data ?? []) as CorrectionRow[]
    },
  })

  const heldMatch =
    selectedUnmatched?.special_kind === 'perjoda' ||
    selectedUnmatched?.special_kind === 'identity_unconfirmed' ||
    selectedUnmatched?.special_kind === 'other_receivable'

  const add = useMutation({
    mutationFn: async () => {
      if (!member) throw new Error('Choose an existing member first. This page does not create members.')
      const amount = Number(addAmount)
      if (!Number.isFinite(amount) || amount <= 0) throw new Error('Outstanding amount must be greater than zero.')
      const payload: Record<string, string | null> = {
        member_id: member.member_id,
        product_code: addProduct,
        outstanding_amount: amount.toFixed(2),
        date_as_written: addDateWritten.trim() || null,
        date_parsed: cleanDateParsed(addDateParsed),
      }
      if (addInterest.trim()) payload.excel_interest = Number(addInterest).toFixed(2)
      const { error } = await supabase.rpc('add_loan_product_balance', { payload })
      if (error) throw error
    },
    onSuccess: async () => {
      setAddAmount('')
      setAddDateWritten('')
      setAddDateParsed('')
      setAddInterest('')
      setMessage('Product row added. This is an outstanding balance, not a cash release.')
      await qc.invalidateQueries({ queryKey: ['loan-balance-member-rows'] })
    },
  })

  const correct = useMutation({
    mutationFn: async () => {
      if (!correcting) throw new Error('Choose a product row to correct.')
      if (!corrReason.trim()) throw new Error('A correction needs a reason. A correction is an encoding fix, not a collection.')
      const amount = Number(corrAmount)
      if (!Number.isFinite(amount) || amount <= 0) throw new Error('Outstanding amount must be greater than zero.')
      const { error } = await supabase.rpc('correct_loan_product_balance', {
        payload: {
          balance_id: correcting.balance_id,
          outstanding_amount: amount.toFixed(2),
          excel_interest: corrInterest.trim() ? Number(corrInterest).toFixed(2) : '',
          date_as_written: corrDateWritten,
          date_parsed: cleanDateParsed(corrDateParsed) ?? '',
          reason: corrReason.trim(),
        },
      })
      if (error) throw error
    },
    onSuccess: async () => {
      setMessage('Correction saved. The old amount, new amount, and reason are on the correction log.')
      setCorrecting(null)
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['loan-balance-member-rows'] }),
        qc.invalidateQueries({ queryKey: ['loan-balance-corrections'] }),
      ])
    },
  })

  const match = useMutation({
    mutationFn: async () => {
      if (!selectedUnmatched) throw new Error('Choose an unmatched workbook name.')
      if (!matchMember) throw new Error('Match an existing member. Do not create a member from the workbook name.')
      const { error } = await supabase.rpc('match_loan_balance_name', {
        payload: { name_row_id: selectedUnmatched.name_row_id, member_id: matchMember.member_id },
      })
      if (error) throw error
    },
    onSuccess: async () => {
      setMessage(`Matched ${selectedUnmatched?.workbook_name} to ${matchMember?.full_name}.`)
      setUnmatchedId('')
      setMatchMember(null)
      setMatchQuery('')
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['loan-balance-unmatched'] }),
        qc.invalidateQueries({ queryKey: ['loan-balance-member-rows'] }),
      ])
    },
  })

  const memberHits = membersQuery.data ?? []
  const matchHits = matchMembersQuery.data ?? []
  const rows = balancesQuery.data ?? []

  const existingProducts = useMemo(() => new Set((rows ?? []).map((r) => r.product_code)), [rows])

  function startCorrect(row: ProductRow) {
    setCorrecting(row)
    setCorrAmount(String(row.outstanding_amount))
    setCorrDateWritten(row.date_as_written ?? '')
    setCorrDateParsed(row.date_parsed ?? '')
    setCorrInterest(row.excel_interest == null || row.excel_interest === '' ? '' : String(row.excel_interest))
    setCorrReason('')
    setMessage(null)
  }

  return (
    <div>
      <PageHeader
        title="Product Balances"
        description={`Outstanding product balances as of 30 November 2026. Opening aging stays ${OPENING_AGING_AS_OF}. This page does not post a payment.`}
        icon={<Wallet className="h-7 w-7" />}
      />

      <div className="mb-4 flex flex-wrap gap-2">
        <Button type="button" variant={tab === 'member' ? 'default' : 'outline'} onClick={() => setTab('member')}>
          Member balances
        </Button>
        <Button type="button" variant={tab === 'unmatched' ? 'default' : 'outline'} onClick={() => setTab('unmatched')}>
          Unmatched names
        </Button>
      </div>

      {message ? <p className="mb-4 rounded-md border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-900">{message}</p> : null}

      {tab === 'member' ? (
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Find a member</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div>
                <Label htmlFor="member-search">Member name or member number</Label>
                <Input
                  id="member-search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Type a name or member number"
                />
              </div>
              {membersQuery.error ? <QueryError error={membersQuery.error} /> : null}
              {debounced && memberHits.length === 0 && !membersQuery.isFetching ? (
                <p className="text-sm text-slate-600">No existing member matches that search. Unmatched workbook names stay on the unmatched list.</p>
              ) : null}
              <div className="grid gap-2 sm:grid-cols-2">
                {memberHits.map((hit) => (
                  <button
                    key={hit.member_id}
                    type="button"
                    className={`rounded-lg border px-3 py-2 text-left text-sm ${member?.member_id === hit.member_id ? 'border-brand-blue bg-blue-50' : 'border-slate-200 bg-white'}`}
                    onClick={() => {
                      setMember(hit)
                      setCorrecting(null)
                      setMessage(null)
                    }}
                  >
                    <span className="font-medium text-navy">{hit.full_name}</span>
                    <span className="block text-xs text-slate-500">
                      {hit.member_code}
                      {hit.status !== 'active' ? ` · ${hit.status}` : ''}
                    </span>
                  </button>
                ))}
              </div>
            </CardContent>
          </Card>

          {member ? (
            <>
              <Card>
                <CardHeader>
                  <CardTitle>
                    {member.full_name} ({member.member_code})
                  </CardTitle>
                  <p className="text-sm text-slate-600">
                    Snapshot {PRODUCT_BALANCE_AS_OF}. A person on more than one sheet sees every product.
                  </p>
                </CardHeader>
                <CardContent className="overflow-x-auto p-0">
                  {balancesQuery.error ? (
                    <div className="p-4">
                      <QueryError error={balancesQuery.error} />
                    </div>
                  ) : rows.length === 0 ? (
                    <div className="p-4">
                      <EmptyState
                        title="No product rows for this member"
                        description="Match a workbook name first, or add a product row below. This page does not create a monthly loan schedule."
                      />
                    </div>
                  ) : (
                    <table className="w-full text-sm">
                      <thead className="bg-slate-50">
                        <tr>
                          <th className="px-3 py-2 text-left">Product</th>
                          <th className="px-3 py-2 text-left">Sheet</th>
                          <th className="px-3 py-2 text-left">Date as written</th>
                          <th className="px-3 py-2 text-right">Outstanding</th>
                          <th className="px-3 py-2 text-right">Excel interest</th>
                          <th className="px-3 py-2 text-left">Status</th>
                          <th className="px-3 py-2 text-left" />
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map((row) => (
                          <tr key={row.balance_id} className="border-t">
                            <td className="px-3 py-2">{row.product_name}</td>
                            <td className="px-3 py-2">{row.sheet_name ?? (row.origin === 'encoder_added' ? 'Encoder added' : '—')}</td>
                            <td className="px-3 py-2">{row.date_as_written ?? '—'}</td>
                            <td className="px-3 py-2 text-right">
                              <CurrencyDisplay amount={row.outstanding_amount} />
                            </td>
                            <td className="px-3 py-2 text-right">{formatOptionalPeso(row.excel_interest)}</td>
                            <td className="px-3 py-2">
                              <Badge variant={statusVariant(row.display_status)}>{statusLabel(row.display_status)}</Badge>
                            </td>
                            <td className="px-3 py-2">
                              <Button type="button" size="sm" variant="outline" onClick={() => startCorrect(row)}>
                                Correct
                              </Button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </CardContent>
              </Card>

              {correcting ? (
                <Card>
                  <CardHeader>
                    <CardTitle>Correct {correcting.product_name}</CardTitle>
                    <p className="text-sm text-slate-600">
                      A correction saves the old amount, the new amount, who changed it, and why. It is not a collection.
                      Leave interest empty when the sheet cell is blank.
                    </p>
                  </CardHeader>
                  <CardContent className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <Label htmlFor="corr-amount">Outstanding amount</Label>
                      <Input id="corr-amount" value={corrAmount} onChange={(e) => setCorrAmount(e.target.value)} />
                    </div>
                    <div>
                      <Label htmlFor="corr-interest">Excel interest (blank stays blank)</Label>
                      <Input id="corr-interest" value={corrInterest} onChange={(e) => setCorrInterest(e.target.value)} />
                    </div>
                    <div>
                      <Label htmlFor="corr-date-written">Date as written</Label>
                      <Input id="corr-date-written" value={corrDateWritten} onChange={(e) => setCorrDateWritten(e.target.value)} />
                    </div>
                    <div>
                      <Label htmlFor="corr-date-parsed">Clean date, if known</Label>
                      <Input id="corr-date-parsed" type="date" value={corrDateParsed} onChange={(e) => setCorrDateParsed(e.target.value)} />
                    </div>
                    <div className="sm:col-span-2">
                      <Label htmlFor="corr-reason">Reason</Label>
                      <Input id="corr-reason" value={corrReason} onChange={(e) => setCorrReason(e.target.value)} />
                    </div>
                    {correct.error ? <QueryError error={correct.error} /> : null}
                    {correctionsQuery.data && correctionsQuery.data.length > 0 ? (
                      <div className="sm:col-span-2 text-sm text-slate-600">
                        Last correction: {correctionsQuery.data[0].reason} ({correctionsQuery.data[0].old_outstanding_amount} →{' '}
                        {correctionsQuery.data[0].new_outstanding_amount})
                      </div>
                    ) : null}
                    <div className="flex gap-2 sm:col-span-2">
                      <Button type="button" onClick={() => correct.mutate()} disabled={correct.isPending}>
                        Save correction
                      </Button>
                      <Button type="button" variant="outline" onClick={() => setCorrecting(null)}>
                        Cancel
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              ) : null}

              <Card>
                <CardHeader>
                  <CardTitle>Add a product row</CardTitle>
                  <p className="text-sm text-slate-600">
                    Rice stays rice. Salary stays salary. Do not merge products into one Regular Loan. Coffee and grocery stay unused.
                  </p>
                </CardHeader>
                <CardContent className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <Label htmlFor="add-product">Product</Label>
                    <select id="add-product" className={selectClass} value={addProduct} onChange={(e) => setAddProduct(e.target.value)}>
                      {ADDABLE_PRODUCTS.map((p) => (
                        <option key={p.code} value={p.code} disabled={existingProducts.has(p.code)}>
                          {p.name}
                          {existingProducts.has(p.code) ? ' — already on this member' : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <Label htmlFor="add-amount">Outstanding amount</Label>
                    <Input id="add-amount" value={addAmount} onChange={(e) => setAddAmount(e.target.value)} />
                  </div>
                  <div>
                    <Label htmlFor="add-date-written">Date as written (optional)</Label>
                    <Input id="add-date-written" value={addDateWritten} onChange={(e) => setAddDateWritten(e.target.value)} />
                  </div>
                  <div>
                    <Label htmlFor="add-date-parsed">Clean date, if known</Label>
                    <Input id="add-date-parsed" type="date" value={addDateParsed} onChange={(e) => setAddDateParsed(e.target.value)} />
                  </div>
                  <div>
                    <Label htmlFor="add-interest">Excel interest (leave blank if unknown)</Label>
                    <Input id="add-interest" value={addInterest} onChange={(e) => setAddInterest(e.target.value)} />
                  </div>
                  {add.error ? (
                    <div className="sm:col-span-2">
                      <QueryError error={add.error} />
                    </div>
                  ) : null}
                  <div className="sm:col-span-2">
                    <Button type="button" onClick={() => add.mutate()} disabled={add.isPending}>
                      Add product row
                    </Button>
                  </div>
                </CardContent>
              </Card>
            </>
          ) : (
            <EmptyState title="Search a member" description="The member list is the app member file. November names stay unmatched until someone matches them." />
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {unmatchedQuery.error ? <QueryError error={unmatchedQuery.error} /> : null}
          <Card>
            <CardHeader>
              <CardTitle>Unmatched workbook names</CardTitle>
              <p className="text-sm text-slate-600">
                Match a name to an existing member. PERJODA TSC stays a separate receivable. J4 FRADEZ, ZALDE stays unmatched until admin confirms the identity.
              </p>
            </CardHeader>
            <CardContent className="overflow-x-auto p-0">
              {(unmatchedQuery.data ?? []).length === 0 && !unmatchedQuery.isLoading ? (
                <div className="p-4">
                  <EmptyState
                    title="No unmatched names"
                    description="If the November workbook has not been loaded yet, names will appear here after that later load. This page does not import the Excel rows."
                  />
                </div>
              ) : (
                <table className="w-full text-sm">
                  <thead className="bg-slate-50">
                    <tr>
                      <th className="px-3 py-2 text-left">Workbook name</th>
                      <th className="px-3 py-2 text-left">Sheet</th>
                      <th className="px-3 py-2 text-right">Products</th>
                      <th className="px-3 py-2 text-right">Outstanding</th>
                      <th className="px-3 py-2 text-left">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(unmatchedQuery.data ?? []).map((row) => (
                      <tr
                        key={row.name_row_id}
                        className={`cursor-pointer border-t ${unmatchedId === row.name_row_id ? 'bg-blue-50' : ''}`}
                        onClick={() => {
                          setUnmatchedId(row.name_row_id)
                          setMatchMember(null)
                          setMessage(null)
                        }}
                      >
                        <td className="px-3 py-2">
                          {row.workbook_name}
                          {row.name_tag ? <span className="block text-xs text-slate-500">{row.name_tag}</span> : null}
                        </td>
                        <td className="px-3 py-2">{row.sheet_name}</td>
                        <td className="px-3 py-2 text-right">{row.product_count}</td>
                        <td className="px-3 py-2 text-right">
                          <CurrencyDisplay amount={row.outstanding_total} />
                        </td>
                        <td className="px-3 py-2">{row.special_kind ?? row.match_status}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </CardContent>
          </Card>

          {selectedUnmatched ? (
            <Card>
              <CardHeader>
                <CardTitle>{selectedUnmatched.workbook_name}</CardTitle>
                <p className="text-sm text-slate-600">
                  {selectedUnmatched.sheet_name}
                  {selectedUnmatched.excel_row ? ` · sheet row ${selectedUnmatched.excel_row}` : ''}
                </p>
              </CardHeader>
              <CardContent className="space-y-4">
                {unmatchedProductsQuery.error ? <QueryError error={unmatchedProductsQuery.error} /> : null}
                <table className="w-full text-sm">
                  <thead className="bg-slate-50">
                    <tr>
                      <th className="px-3 py-2 text-left">Product</th>
                      <th className="px-3 py-2 text-left">Date as written</th>
                      <th className="px-3 py-2 text-right">Outstanding</th>
                      <th className="px-3 py-2 text-right">Excel interest</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(unmatchedProductsQuery.data ?? []).map((row) => (
                      <tr key={row.id} className="border-t">
                        <td className="px-3 py-2">{productName(row.product_code)}</td>
                        <td className="px-3 py-2">{row.date_as_written ?? '—'}</td>
                        <td className="px-3 py-2 text-right">
                          <CurrencyDisplay amount={row.outstanding_amount} />
                        </td>
                        <td className="px-3 py-2 text-right">{formatOptionalPeso(row.excel_interest)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>

                {heldMatch ? (
                  <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
                    {selectedUnmatched.special_kind === 'perjoda'
                      ? 'PERJODA TSC stays a separate receivable. Do not attach it to a member.'
                      : 'This name stays unmatched until admin confirms whether it is a member, a group, or another receivable.'}
                  </p>
                ) : (
                  <div className="space-y-3">
                    <div>
                      <Label htmlFor="match-search">Existing member</Label>
                      <Input
                        id="match-search"
                        value={matchQuery}
                        onChange={(e) => setMatchQuery(e.target.value)}
                        placeholder="Search the member file"
                      />
                    </div>
                    {matchMembersQuery.error ? <QueryError error={matchMembersQuery.error} /> : null}
                    <div className="grid gap-2 sm:grid-cols-2">
                      {matchHits.map((hit) => (
                        <button
                          key={hit.member_id}
                          type="button"
                          className={`rounded-lg border px-3 py-2 text-left text-sm ${matchMember?.member_id === hit.member_id ? 'border-brand-blue bg-blue-50' : 'border-slate-200'}`}
                          onClick={() => setMatchMember(hit)}
                        >
                          <span className="font-medium text-navy">{hit.full_name}</span>
                          <span className="block text-xs text-slate-500">{hit.member_code}</span>
                        </button>
                      ))}
                    </div>
                    {match.error ? <QueryError error={match.error} /> : null}
                    <Button type="button" onClick={() => match.mutate()} disabled={match.isPending || !matchMember}>
                      Match to selected member
                    </Button>
                  </div>
                )}
              </CardContent>
            </Card>
          ) : null}
        </div>
      )}
    </div>
  )
}
