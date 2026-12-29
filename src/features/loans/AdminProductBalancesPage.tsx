import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Download, Wallet } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { KpiCard } from '@/components/shared/KpiCard'
import { PageHeader } from '@/components/shared/PageHeader'
import { CurrencyDisplay } from '@/components/shared/CurrencyDisplay'
import { EmptyState } from '@/components/shared/EmptyState'
import { formatPeso } from '@/lib/money'
import {
  ADDABLE_PRODUCTS,
  formatOptionalPeso,
  missingSetupMessage,
  OPENING_AGING_AS_OF,
  PRODUCT_BALANCE_AS_OF,
  productName,
  REG_LOAN_HEADERS,
  regLoanExportValues,
  RESTRUCTURED_HEADERS,
  restructuredExportValues,
  RICE_TIRE_HEADERS,
  riceTireExportValues,
  sheetTitle,
  statusLabel,
  statusVariant,
  WORKBOOK_SHEETS,
  type SheetExportRow,
  type WorkbookSheet,
} from '@/lib/loanProductBalances'
import { relationOne } from '@/lib/supabaseRelation'
import { supabase } from '@/lib/supabase'

type Totals = {
  snapshot_id: string
  as_of_date: string
  is_opening_aging: boolean
  opening_aging_as_of: string
  printed_sheet_totals: Record<string, string | number | null>
  row_sheet_totals: Record<string, string | number | null>
  product_totals: Record<string, string | number | null>
  imported_row_sum: string | number
  perjoda_held_out: string | number
  documentation_held_out: string | number
  member_outstanding_excluding_perjoda_and_unconfirmed_documentation: string | number
  note: string
}

type UnmatchedName = {
  name_row_id: string
  sheet_name: string
  workbook_name: string
  name_tag: string | null
  match_status: string
  special_kind: string | null
  product_count: number
  outstanding_total: string | number
}

type SpellingPair = {
  id: string
  name_a: string
  name_b: string
  pair_kind: string
  status: string
  notes: string | null
  confirmed_member_id: string | null
}

type RestructuredRow = {
  name_row_id: string
  workbook_name: string
  member_id: string | null
  match_status: string
  product_code: string
  date_as_written: string | null
  outstanding_amount: string | number
  excel_interest: string | number | null
  display_status: string
}

type AfterSnapshotRow = {
  id: string
  product_code: string
  date_as_written: string | null
  outstanding_amount: string | number
  excel_interest: string | number | null
  after_snapshot_reviewed: boolean
  hold_code: string | null
  loan_balance_name_rows: { workbook_name: string; sheet_name: string } | { workbook_name: string; sheet_name: string }[] | null
  members: { full_name: string; member_code: string } | { full_name: string; member_code: string }[] | null
}

type CorrectionRow = {
  id: string
  old_outstanding_amount: string | number
  new_outstanding_amount: string | number
  reason: string
  changed_at: string
}

type MemberHit = { member_id: string; member_code: string; full_name: string }

function QueryError({ error }: { error: unknown }) {
  const setup = missingSetupMessage(error)
  return (
    <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
      {setup ?? (error instanceof Error ? error.message : 'Could not load product balances.')}
    </p>
  )
}

function headersFor(sheet: WorkbookSheet) {
  if (sheet === 'RICE TIRE') return RICE_TIRE_HEADERS
  if (sheet === 'RESTRUCTURED') return RESTRUCTURED_HEADERS
  return REG_LOAN_HEADERS
}

function valuesFor(sheet: WorkbookSheet, row: SheetExportRow) {
  if (sheet === 'RICE TIRE') return riceTireExportValues(row)
  if (sheet === 'RESTRUCTURED') return restructuredExportValues(row)
  return regLoanExportValues(row)
}

async function downloadThreeSheets(sheets: Record<WorkbookSheet, SheetExportRow[]>) {
  const ExcelJS = (await import('exceljs')).default
  const wb = new ExcelJS.Workbook()
  for (const sheet of WORKBOOK_SHEETS) {
    const ws = wb.addWorksheet(sheet)
    ws.addRow([sheetTitle(sheet)]).font = { bold: true, size: 14 }
    ws.addRow(['AS OF NOVEMBER 30, 2026']).font = { bold: true }
    ws.addRow(['Opening aging stays 31 December 2025. This export is the later outstanding list.'])
    ws.addRow([])
    ws.addRow([...headersFor(sheet)]).font = { bold: true }
    for (const row of sheets[sheet]) ws.addRow(valuesFor(sheet, row))
    ws.columns.forEach((col, i) => {
      col.width = i === 0 ? 32 : 16
    })
  }
  const buf = await wb.xlsx.writeBuffer()
  const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `kaagapay-loans-as-of-nov-30-2026.xlsx`
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

export function AdminProductBalancesPage() {
  const qc = useQueryClient()
  const [pairMemberQuery, setPairMemberQuery] = useState('')
  const [pairMember, setPairMember] = useState<MemberHit | null>(null)
  const [activePair, setActivePair] = useState<string | null>(null)
  const [exporting, setExporting] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [exportError, setExportError] = useState<string | null>(null)

  const totalsQuery = useQuery({
    queryKey: ['admin-loan-balance-totals'],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('admin_loan_balance_totals')
      if (error) throw error
      return data as Totals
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

  const pairsQuery = useQuery({
    queryKey: ['loan-balance-spelling-pairs'],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('list_loan_balance_spelling_pairs')
      if (error) throw error
      return (data ?? []) as SpellingPair[]
    },
  })

  const restructuredQuery = useQuery({
    queryKey: ['loan-balance-restructured'],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('list_restructured_loan_balances')
      if (error) throw error
      return (data ?? []) as RestructuredRow[]
    },
  })

  const afterQuery = useQuery({
    queryKey: ['loan-balance-after-snapshot'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('loan_product_balances')
        .select(
          'id, product_code, date_as_written, outstanding_amount, excel_interest, after_snapshot_reviewed, hold_code, loan_balance_name_rows(workbook_name, sheet_name), members(full_name, member_code)',
        )
        .eq('dated_after_snapshot', true)
        .order('date_as_written')
      if (error) throw error
      return ((data ?? []) as AfterSnapshotRow[]).map((row) => ({
        ...row,
        loan_balance_name_rows: relationOne(row.loan_balance_name_rows),
        members: relationOne(row.members),
      }))
    },
  })

  const documentationQuery = useQuery({
    queryKey: ['loan-balance-documentation'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('loan_product_balances')
        .select('id, outstanding_amount, documentation_confirmed, hold_code, loan_balance_name_rows(workbook_name)')
        .eq('product_code', 'documentation')
        .order('outstanding_amount', { ascending: false })
      if (error) throw error
      return (data ?? []) as {
        id: string
        outstanding_amount: string | number
        documentation_confirmed: boolean
        hold_code: string | null
        loan_balance_name_rows: { workbook_name: string } | { workbook_name: string }[] | null
      }[]
    },
  })

  const correctionsQuery = useQuery({
    queryKey: ['loan-balance-corrections-all'],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('list_loan_balance_corrections')
      if (error) throw error
      return (data ?? []) as CorrectionRow[]
    },
  })

  const pairSearch = useQuery({
    queryKey: ['loan-balance-pair-member', pairMemberQuery],
    enabled: Boolean(activePair) && pairMemberQuery.trim().length >= 1,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('search_members_for_loan_balance', { p_query: pairMemberQuery.trim() })
      if (error) throw error
      return (data ?? []) as MemberHit[]
    },
  })

  const confirmPair = useMutation({
    mutationFn: async (input: { pair_id: string; status: 'confirmed_same' | 'confirmed_different' }) => {
      if (input.status === 'confirmed_same' && !pairMember) {
        throw new Error('Confirm the existing member these two names belong to. Do not merge on spelling alone.')
      }
      const { error } = await supabase.rpc('confirm_loan_balance_spelling_pair', {
        payload: {
          pair_id: input.pair_id,
          status: input.status,
          member_id: input.status === 'confirmed_same' ? pairMember?.member_id : null,
        },
      })
      if (error) throw error
    },
    onSuccess: async () => {
      setActivePair(null)
      setPairMember(null)
      setPairMemberQuery('')
      setMessage('Spelling pair updated. Borrower count stays at the names as written until a pair is confirmed.')
      await qc.invalidateQueries({ queryKey: ['loan-balance-spelling-pairs'] })
    },
  })

  const confirmIdentity = useMutation({
    mutationFn: async (input: { name_row_id: string; decision: 'member' | 'other_receivable' }) => {
      const { error } = await supabase.rpc('confirm_loan_balance_identity', { payload: input })
      if (error) throw error
    },
    onSuccess: async () => {
      setMessage('Identity decision saved. A member decision still leaves the name unmatched until someone matches it.')
      await qc.invalidateQueries({ queryKey: ['loan-balance-unmatched'] })
    },
  })

  const confirmDocs = useMutation({
    mutationFn: async (balanceId: string) => {
      const { error } = await supabase.rpc('confirm_loan_balance_documentation', { p_balance_id: balanceId })
      if (error) throw error
    },
    onSuccess: async () => {
      setMessage('Documentation confirmed as a receivable.')
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['loan-balance-documentation'] }),
        qc.invalidateQueries({ queryKey: ['admin-loan-balance-totals'] }),
      ])
    },
  })

  const reviewDate = useMutation({
    mutationFn: async (input: { id: string; include: boolean }) => {
      const { error } = await supabase.rpc('review_loan_balance_after_snapshot_date', {
        p_balance_id: input.id,
        p_include_in_member_totals: input.include,
      })
      if (error) throw error
    },
    onSuccess: async () => {
      setMessage('Date review saved.')
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['loan-balance-after-snapshot'] }),
        qc.invalidateQueries({ queryKey: ['admin-loan-balance-totals'] }),
      ])
    },
  })

  const restructuredGroups = useMemo(() => {
    const map = new Map<string, RestructuredRow[]>()
    for (const row of restructuredQuery.data ?? []) {
      const list = map.get(row.name_row_id) ?? []
      list.push(row)
      map.set(row.name_row_id, list)
    }
    return [...map.values()]
  }, [restructuredQuery.data])

  const totals = totalsQuery.data
  const setupError =
    totalsQuery.error || unmatchedQuery.error || pairsQuery.error || restructuredQuery.error || afterQuery.error

  async function exportSheets() {
    setExporting(true)
    setExportError(null)
    try {
      const sheets = {} as Record<WorkbookSheet, SheetExportRow[]>
      for (const sheet of WORKBOOK_SHEETS) {
        const { data, error } = await supabase.rpc('export_loan_balance_sheet', { p_sheet_name: sheet })
        if (error) throw error
        sheets[sheet] = (data ?? []) as SheetExportRow[]
      }
      await downloadThreeSheets(sheets)
    } catch (error) {
      setExportError(error instanceof Error ? error.message : 'Export failed.')
    } finally {
      setExporting(false)
    }
  }

  return (
    <div>
      <PageHeader
        title="Product Balances"
        description={`Later outstanding list as of 30 November 2026. Opening aging stays ${OPENING_AGING_AS_OF}. Re-add the rows. Do not import a later workbook edit from the bottom totals.`}
        icon={<Wallet className="h-7 w-7" />}
        actions={
          <Button type="button" onClick={() => void exportSheets()} disabled={exporting}>
            <Download className="h-4 w-4" />
            Export three sheets
          </Button>
        }
      />

      {setupError ? (
        <div className="mb-4">
          <QueryError error={setupError} />
        </div>
      ) : null}
      {message ? <p className="mb-4 rounded-md border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-900">{message}</p> : null}
      {exportError ? <p className="mb-4 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">{exportError}</p> : null}

      <div className="mb-4 grid gap-4 md:grid-cols-4">
        <KpiCard label="Printed three-sheet total" value={formatPeso(totals?.printed_sheet_totals?.three_sheets ?? 0)} icon={Wallet} />
        <KpiCard label="Imported row sum" value={formatPeso(totals?.imported_row_sum ?? 0)} icon={Wallet} />
        <KpiCard label="PERJODA held out" value={formatPeso(totals?.perjoda_held_out ?? 0)} icon={Wallet} />
        <KpiCard
          label="Member outstanding"
          value={formatPeso(totals?.member_outstanding_excluding_perjoda_and_unconfirmed_documentation ?? 0)}
          icon={Wallet}
        />
      </div>

      <Card className="mb-4">
        <CardHeader>
          <CardTitle>Sheet totals</CardTitle>
          <p className="text-sm text-slate-600">
            Snapshot {totals?.as_of_date ?? PRODUCT_BALANCE_AS_OF}. Member totals hold PERJODA and unconfirmed documentation out.
            Unconfirmed documentation is {formatPeso(totals?.documentation_held_out ?? 0)}.
          </p>
        </CardHeader>
        <CardContent className="overflow-x-auto p-0">
          <table className="w-full text-sm">
            <thead className="bg-slate-50">
              <tr>
                <th className="px-4 py-2 text-left">Sheet</th>
                <th className="px-4 py-2 text-right">Printed total</th>
                <th className="px-4 py-2 text-right">Row sum</th>
              </tr>
            </thead>
            <tbody>
              {WORKBOOK_SHEETS.map((sheet) => (
                <tr key={sheet} className="border-t">
                  <td className="px-4 py-2">{sheet}</td>
                  <td className="px-4 py-2 text-right">
                    <CurrencyDisplay amount={totals?.printed_sheet_totals?.[sheet] ?? 0} />
                  </td>
                  <td className="px-4 py-2 text-right">
                    <CurrencyDisplay amount={totals?.row_sheet_totals?.[sheet] ?? 0} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>

      <Card className="mb-4">
        <CardHeader>
          <CardTitle>Product totals</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-2 sm:grid-cols-3">
          {ADDABLE_PRODUCTS.map((product) => (
            <div key={product.code} className="rounded-lg border border-slate-200 px-3 py-2 text-sm">
              <p className="text-slate-500">{product.name}</p>
              <p className="font-medium text-navy">
                <CurrencyDisplay amount={totals?.product_totals?.[product.code] ?? 0} />
              </p>
            </div>
          ))}
        </CardContent>
      </Card>

      <Card className="mb-4">
        <CardHeader>
          <CardTitle>Documentation held until confirmed</CardTitle>
          <p className="text-sm text-slate-600">The sheet does not say whether documentation is a loan receivable. Confirm a row only after that decision.</p>
        </CardHeader>
        <CardContent className="overflow-x-auto p-0">
          {(documentationQuery.data ?? []).length === 0 ? (
            <div className="p-4 text-sm text-slate-600">No documentation rows on this snapshot.</div>
          ) : (
            <table className="w-full text-sm">
              <thead className="bg-slate-50">
                <tr>
                  <th className="px-4 py-2 text-left">Name</th>
                  <th className="px-4 py-2 text-right">Amount</th>
                  <th className="px-4 py-2 text-left">Status</th>
                  <th className="px-4 py-2 text-left" />
                </tr>
              </thead>
              <tbody>
                {(documentationQuery.data ?? []).map((row) => {
                  const name = relationOne(row.loan_balance_name_rows)?.workbook_name ?? 'Encoder added'
                  return (
                    <tr key={row.id} className="border-t">
                      <td className="px-4 py-2">{name}</td>
                      <td className="px-4 py-2 text-right">
                        <CurrencyDisplay amount={row.outstanding_amount} />
                      </td>
                      <td className="px-4 py-2">{row.documentation_confirmed ? 'Confirmed' : 'Held'}</td>
                      <td className="px-4 py-2">
                        {!row.documentation_confirmed ? (
                          <Button type="button" size="sm" variant="outline" onClick={() => confirmDocs.mutate(row.id)}>
                            Confirm receivable
                          </Button>
                        ) : null}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>

      <Card className="mb-4">
        <CardHeader>
          <CardTitle>Unmatched names</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto p-0">
          {(unmatchedQuery.data ?? []).length === 0 ? (
            <div className="p-4">
              <EmptyState title="No unmatched names" description="Workbook names appear here after a later load. This page does not import the Excel rows." />
            </div>
          ) : (
            <table className="w-full text-sm">
              <thead className="bg-slate-50">
                <tr>
                  <th className="px-4 py-2 text-left">Name</th>
                  <th className="px-4 py-2 text-left">Sheet</th>
                  <th className="px-4 py-2 text-right">Outstanding</th>
                  <th className="px-4 py-2 text-left">Hold</th>
                  <th className="px-4 py-2 text-left" />
                </tr>
              </thead>
              <tbody>
                {(unmatchedQuery.data ?? []).map((row) => (
                  <tr key={row.name_row_id} className="border-t">
                    <td className="px-4 py-2">{row.workbook_name}</td>
                    <td className="px-4 py-2">{row.sheet_name}</td>
                    <td className="px-4 py-2 text-right">
                      <CurrencyDisplay amount={row.outstanding_total} />
                    </td>
                    <td className="px-4 py-2">{row.special_kind ?? row.match_status}</td>
                    <td className="px-4 py-2">
                      {row.special_kind === 'identity_unconfirmed' ? (
                        <div className="flex flex-wrap gap-2">
                          <Button type="button" size="sm" variant="outline" onClick={() => confirmIdentity.mutate({ name_row_id: row.name_row_id, decision: 'member' })}>
                            Treat as member
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => confirmIdentity.mutate({ name_row_id: row.name_row_id, decision: 'other_receivable' })}
                          >
                            Other receivable
                          </Button>
                        </div>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>

      <Card className="mb-4">
        <CardHeader>
          <CardTitle>Spelling pairs</CardTitle>
          <p className="text-sm text-slate-600">Keep both names until someone confirms they are one person.</p>
        </CardHeader>
        <CardContent className="space-y-3">
          {(pairsQuery.data ?? []).map((pair) => (
            <div key={pair.id} className="rounded-lg border border-slate-200 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-medium text-navy">
                    {pair.name_a} / {pair.name_b}
                  </p>
                  <p className="text-xs text-slate-500">
                    {pair.pair_kind === 'punctuation' ? 'Punctuation or capitalization only' : 'Likely the same person; the sheet does not prove it'}
                  </p>
                </div>
                <Badge variant={pair.status === 'unconfirmed' ? 'warning' : 'success'}>{pair.status.replaceAll('_', ' ')}</Badge>
              </div>
              {pair.status === 'unconfirmed' ? (
                <div className="mt-3 space-y-2">
                  {activePair === pair.id ? (
                    <>
                      <Label htmlFor={`pair-${pair.id}`}>Existing member, if they are the same person</Label>
                      <Input id={`pair-${pair.id}`} value={pairMemberQuery} onChange={(e) => setPairMemberQuery(e.target.value)} />
                      <div className="flex flex-wrap gap-2">
                        {(pairSearch.data ?? []).map((hit) => (
                          <Button
                            key={hit.member_id}
                            type="button"
                            size="sm"
                            variant={pairMember?.member_id === hit.member_id ? 'default' : 'outline'}
                            onClick={() => setPairMember(hit)}
                          >
                            {hit.full_name} ({hit.member_code})
                          </Button>
                        ))}
                      </div>
                    </>
                  ) : null}
                  {confirmPair.error && activePair === pair.id ? <QueryError error={confirmPair.error} /> : null}
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => {
                        if (activePair !== pair.id) {
                          setActivePair(pair.id)
                          setPairMember(null)
                          setPairMemberQuery('')
                          return
                        }
                        confirmPair.mutate({ pair_id: pair.id, status: 'confirmed_same' })
                      }}
                    >
                      Same person
                    </Button>
                    <Button type="button" size="sm" variant="outline" onClick={() => confirmPair.mutate({ pair_id: pair.id, status: 'confirmed_different' })}>
                      Different people
                    </Button>
                  </div>
                </div>
              ) : null}
            </div>
          ))}
        </CardContent>
      </Card>

      <Card className="mb-4">
        <CardHeader>
          <CardTitle>Restructured list</CardTitle>
          <p className="text-sm text-slate-600">Eighteen names on RESTRUCTURED. Interest/penalty stays one memo and is not split.</p>
        </CardHeader>
        <CardContent className="space-y-3">
          {restructuredGroups.length === 0 ? (
            <p className="text-sm text-slate-600">No restructured rows loaded yet.</p>
          ) : (
            restructuredGroups.map((group) => (
              <div key={group[0].name_row_id} className="rounded-lg border border-slate-200 p-3">
                <p className="font-medium text-navy">
                  {group[0].workbook_name}{' '}
                  <Badge variant={statusVariant(group[0].display_status)}>{statusLabel(group[0].display_status)}</Badge>
                </p>
                <table className="mt-2 w-full text-sm">
                  <tbody>
                    {group.map((row) => (
                      <tr key={`${row.name_row_id}-${row.product_code}`}>
                        <td className="py-1">{productName(row.product_code)}</td>
                        <td className="py-1">{row.date_as_written ?? '—'}</td>
                        <td className="py-1 text-right">
                          <CurrencyDisplay amount={row.outstanding_amount} />
                        </td>
                        <td className="py-1 text-right">{formatOptionalPeso(row.excel_interest)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      <Card className="mb-4">
        <CardHeader>
          <CardTitle>Dates after 30 November 2026</CardTitle>
          <p className="text-sm text-slate-600">Keep the rows. Review them before they join the member totals used for the snapshot.</p>
        </CardHeader>
        <CardContent className="overflow-x-auto p-0">
          {(afterQuery.data ?? []).length === 0 ? (
            <div className="p-4 text-sm text-slate-600">No balances dated after 30 November 2026.</div>
          ) : (
            <table className="w-full text-sm">
              <thead className="bg-slate-50">
                <tr>
                  <th className="px-4 py-2 text-left">Name</th>
                  <th className="px-4 py-2 text-left">Product</th>
                  <th className="px-4 py-2 text-left">Date as written</th>
                  <th className="px-4 py-2 text-right">Outstanding</th>
                  <th className="px-4 py-2 text-left">Review</th>
                </tr>
              </thead>
              <tbody>
                {(afterQuery.data ?? []).map((row) => (
                  <tr key={row.id} className="border-t">
                    <td className="px-4 py-2">{row.loan_balance_name_rows?.workbook_name ?? row.members?.full_name ?? '—'}</td>
                    <td className="px-4 py-2">{productName(row.product_code)}</td>
                    <td className="px-4 py-2">{row.date_as_written ?? '—'}</td>
                    <td className="px-4 py-2 text-right">
                      <CurrencyDisplay amount={row.outstanding_amount} />
                    </td>
                    <td className="px-4 py-2">
                      {row.after_snapshot_reviewed ? (
                        'Reviewed'
                      ) : (
                        <div className="flex flex-wrap gap-2">
                          <Button type="button" size="sm" variant="outline" onClick={() => reviewDate.mutate({ id: row.id, include: true })}>
                            Include in member totals
                          </Button>
                          <Button type="button" size="sm" variant="outline" onClick={() => reviewDate.mutate({ id: row.id, include: false })}>
                            Keep held
                          </Button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Corrections</CardTitle>
          <p className="text-sm text-slate-600">Encoding fixes only. This working copy has no payment posting.</p>
        </CardHeader>
        <CardContent className="overflow-x-auto p-0">
          {(correctionsQuery.data ?? []).length === 0 ? (
            <div className="p-4 text-sm text-slate-600">No corrections yet.</div>
          ) : (
            <table className="w-full text-sm">
              <thead className="bg-slate-50">
                <tr>
                  <th className="px-4 py-2 text-left">When</th>
                  <th className="px-4 py-2 text-right">Old amount</th>
                  <th className="px-4 py-2 text-right">New amount</th>
                  <th className="px-4 py-2 text-left">Reason</th>
                </tr>
              </thead>
              <tbody>
                {(correctionsQuery.data ?? []).slice(0, 25).map((row) => (
                  <tr key={row.id} className="border-t">
                    <td className="px-4 py-2">{new Date(row.changed_at).toLocaleString('en-PH', { timeZone: 'Asia/Singapore' })}</td>
                    <td className="px-4 py-2 text-right">
                      <CurrencyDisplay amount={row.old_outstanding_amount} />
                    </td>
                    <td className="px-4 py-2 text-right">
                      <CurrencyDisplay amount={row.new_outstanding_amount} />
                    </td>
                    <td className="px-4 py-2">{row.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
