import { Fragment, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { FileSpreadsheet, Printer } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { PageHeader } from '@/components/shared/PageHeader'
import { useEncoderCatalog } from '@/features/encoder/useEncoderCatalog'
import {
  buildMonthlyGrid,
  formatCents,
  MONTH_LABELS,
  type CashFund,
  type MonthlyRow,
} from '@/lib/encoder'
import { supabase } from '@/lib/supabase'

type Grid = ReturnType<typeof buildMonthlyGrid>

function cell(cents: number) {
  return cents === 0 ? '' : formatCents(cents)
}

async function downloadWorkbook(year: number, receipts: Grid, disbursements: Grid, funds: CashFund[]) {
  const ExcelJS = (await import('exceljs')).default
  const wb = new ExcelJS.Workbook()
  const fundName = (code: string) => funds.find((f) => f.code === code)?.name ?? code

  const sheet = (name: string, title: string, grid: Grid) => {
    const ws = wb.addWorksheet(name)
    ws.addRow(['KAAGAPAY Multi-Purpose and Transport Service Cooperative']).font = { bold: true, size: 14 }
    ws.addRow([`${title} - ${year}`]).font = { bold: true }
    ws.addRow([])
    ws.addRow(['PARTICULARS', ...MONTH_LABELS, 'TOTAL']).font = { bold: true }
    for (const s of grid.sections) {
      ws.addRow([`${fundName(s.fund_code)} - ${s.section}`]).font = { bold: true, italic: true }
      for (const r of s.rows) {
        ws.addRow([r.category.name, ...r.months.map((c) => (c ? c / 100 : null)), r.totalCents / 100])
      }
      const sub = ws.addRow([`Subtotal ${s.section}`, ...s.months.map((c) => c / 100), s.totalCents / 100])
      sub.font = { bold: true }
    }
    const total = ws.addRow(['TOTAL', ...grid.months.map((c) => c / 100), grid.totalCents / 100])
    total.font = { bold: true }
    ws.columns.forEach((col, i) => {
      col.width = i === 0 ? 46 : 14
      if (i > 0) col.numFmt = '#,##0.00;(#,##0.00)'
    })
  }
  sheet('Collections', 'Daily Collection Report (monthly summary)', receipts)
  sheet('Disbursements', 'Cash Disbursement (monthly summary)', disbursements)

  const buf = await wb.xlsx.writeBuffer()
  const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `kaagapay-collections-and-disbursements-${year}.xlsx`
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

function GridTable({ title, grid, funds }: { title: string; grid: Grid; funds: CashFund[] }) {
  const fundName = (code: string) => funds.find((f) => f.code === code)?.name ?? code
  return (
    <Card className="mb-6 break-inside-auto">
      <CardContent className="overflow-x-auto p-0">
        <table className="w-full min-w-[1000px] text-xs">
          <thead className="bg-slate-50">
            <tr>
              <th className="px-3 py-2 text-left">{title}</th>
              {MONTH_LABELS.map((m) => (
                <th key={m} className="px-2 py-2 text-right">
                  {m}
                </th>
              ))}
              <th className="px-3 py-2 text-right">TOTAL</th>
            </tr>
          </thead>
          <tbody>
            {grid.sections.map((s) => (
              <Fragment key={`${s.fund_code}-${s.section}`}>
                <tr className="border-t bg-slate-100">
                  <td colSpan={14} className="px-3 py-1 font-semibold text-navy">
                    {fundName(s.fund_code)} · {s.section}
                  </td>
                </tr>
                {s.rows.map((r) => (
                  <tr key={r.category.id} className="border-t">
                    <td className="px-3 py-1">{r.category.name}</td>
                    {r.months.map((c, i) => (
                      <td key={i} className="px-2 py-1 text-right tabular-nums">
                        {cell(c)}
                      </td>
                    ))}
                    <td className="px-3 py-1 text-right font-medium tabular-nums">{cell(r.totalCents)}</td>
                  </tr>
                ))}
                <tr className="border-t font-semibold">
                  <td className="px-3 py-1">Subtotal</td>
                  {s.months.map((c, i) => (
                    <td key={i} className="px-2 py-1 text-right tabular-nums">
                      {cell(c)}
                    </td>
                  ))}
                  <td className="px-3 py-1 text-right tabular-nums">{cell(s.totalCents)}</td>
                </tr>
              </Fragment>
            ))}
            <tr className="border-t-2 border-navy bg-slate-50 font-bold">
              <td className="px-3 py-2">TOTAL</td>
              {grid.months.map((c, i) => (
                <td key={i} className="px-2 py-2 text-right tabular-nums">
                  {cell(c)}
                </td>
              ))}
              <td className="px-3 py-2 text-right tabular-nums">{formatCents(grid.totalCents)}</td>
            </tr>
          </tbody>
        </table>
      </CardContent>
    </Card>
  )
}

/** The workbook view: one row per category, one column per month, built from the books. */
export function CollectionsReportPage() {
  const { categories, funds } = useEncoderCatalog()
  const [year, setYear] = useState(new Date().getFullYear())

  const { data: rows = [], isLoading, error } = useQuery({
    queryKey: ['encoder-monthly', year],
    queryFn: async () => {
      const { data, error: e } = await supabase.rpc('encoder_monthly_report', { p_year: year })
      if (e) throw e
      return (data ?? []) as MonthlyRow[]
    },
  })

  const receipts = useMemo(() => buildMonthlyGrid('receipt', categories, funds, rows), [categories, funds, rows])
  const disbursements = useMemo(() => buildMonthlyGrid('disbursement', categories, funds, rows), [categories, funds, rows])
  const net = receipts.totalCents - disbursements.totalCents
  const thisYear = new Date().getFullYear()

  return (
    <div>
      <style>{'@media print { @page { size: A4 landscape; margin: 8mm; } }'}</style>
      <PageHeader
        title="Collections & Disbursements"
        description="Monthly totals of everything the cooperative collected and paid out, from the books. Voided entries are not counted."
        icon={<FileSpreadsheet className="h-7 w-7" />}
        className="print:mb-2"
        actions={
          <div className="flex flex-wrap items-center gap-2 print:hidden">
            <select aria-label="Year" className="h-10 rounded-md border border-slate-300 bg-white px-3 text-sm" value={year} onChange={(e) => setYear(Number(e.target.value))}>
              {Array.from({ length: 6 }, (_, i) => thisYear - i).map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
            <Button variant="outline" onClick={() => window.print()}>
              <Printer className="mr-2 h-4 w-4" />
              Print / PDF
            </Button>
            <Button variant="outline" onClick={() => void downloadWorkbook(year, receipts, disbursements, funds)}>
              <FileSpreadsheet className="mr-2 h-4 w-4" />
              Excel
            </Button>
          </div>
        }
      />
      <p className="mb-3 hidden text-sm font-semibold print:block">Year {year}</p>
      {isLoading ? <p className="text-sm text-slate-500">Loading…</p> : null}
      {error ? <p className="text-sm text-red-600">{(error as Error).message}</p> : null}

      <GridTable title="COLLECTIONS" grid={receipts} funds={funds} />
      <GridTable title="DISBURSEMENTS" grid={disbursements} funds={funds} />

      <Card className="print:break-inside-avoid">
        <CardContent className="flex items-center justify-between p-4 text-sm">
          <span className="font-medium text-navy">Collections less disbursements for {year}</span>
          <span className={`text-lg font-bold tabular-nums ${net < 0 ? 'text-red-700' : 'text-navy'}`}>₱{formatCents(net)}</span>
        </CardContent>
      </Card>
      <p className="mt-2 text-xs text-slate-500 print:hidden">
        Loans released, loan collections, savings and capital share rows come from the member records, so they always match each member&apos;s ledger.
      </p>
    </div>
  )
}
