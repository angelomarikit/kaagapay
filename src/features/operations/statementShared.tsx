import { useMemo, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { AlertTriangle, CheckCircle2, FileSpreadsheet, FileText, Printer } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { useSystemSetting } from '@/features/settings/useSystemSetting'
import { downloadTextFile } from '@/lib/download'
import {
  DEFAULT_DISTRIBUTION,
  formatStatementAmount,
  normalizeBalances,
  type AccountBalance,
  type AccountBalanceRaw,
  type DistributionPercentages,
  type StatementRow,
} from '@/lib/statements'
import { supabase } from '@/lib/supabase'
import { cn } from '@/lib/utils'

export function currentYear() {
  return new Date().getFullYear()
}

export function yearRange(year: number) {
  return { from: `${year}-01-01`, to: `${year}-12-31` }
}

export async function fetchBalances(from: string, to: string): Promise<AccountBalance[]> {
  const { data, error } = await supabase.rpc('fs_account_balances', { p_from: from, p_to: to })
  if (error) throw error
  return normalizeBalances((data ?? []) as AccountBalanceRaw[])
}

export function useBalances(year: number) {
  const cur = yearRange(year)
  const prev = yearRange(year - 1)
  const current = useQuery({
    queryKey: ['fs-balances', cur.from, cur.to],
    queryFn: () => fetchBalances(cur.from, cur.to),
  })
  const prior = useQuery({
    queryKey: ['fs-balances', prev.from, prev.to],
    queryFn: () => fetchBalances(prev.from, prev.to),
  })
  return {
    current: current.data,
    prior: prior.data,
    isLoading: current.isLoading || prior.isLoading,
    error: (current.error ?? prior.error) as Error | null,
  }
}

export function useDistributionPercentages(): DistributionPercentages {
  const { data } = useSystemSetting<Record<string, unknown>>('surplus_distribution', { ...DEFAULT_DISTRIBUTION })
  return useMemo(() => {
    const d = data ?? {}
    const num = (k: keyof DistributionPercentages) => {
      const v = Number(d[k])
      return Number.isFinite(v) ? v : DEFAULT_DISTRIBUTION[k]
    }
    return {
      reserve: num('reserve'),
      cetf_local: num('cetf_local'),
      cetf_apex: num('cetf_apex'),
      optional: num('optional'),
      community: num('community'),
    }
  }, [data])
}

export function YearSelect({ year, onChange }: { year: number; onChange: (y: number) => void }) {
  const years = Array.from({ length: 6 }, (_, i) => currentYear() - i)
  return (
    <label className="flex items-center gap-2 text-sm text-slate-600 print:hidden">
      Fiscal year
      <select
        className="h-10 rounded-md border border-slate-300 bg-white px-3 text-sm"
        value={year}
        onChange={(e) => onChange(Number(e.target.value))}
      >
        {years.map((y) => (
          <option key={y} value={y}>
            {y}
          </option>
        ))}
      </select>
    </label>
  )
}

export type ComparativeRow = StatementRow & { prior?: number }

export function withPrior(current: StatementRow[], prior: StatementRow[] | undefined): ComparativeRow[] {
  const byKey = new Map((prior ?? []).map((r) => [r.key, r.amount]))
  return current.map((r) => ({ ...r, prior: r.amount === undefined ? undefined : (byKey.get(r.key) ?? 0) }))
}

export function StatementTable({
  rows,
  year,
  currentLabel,
  priorLabel,
}: {
  rows: ComparativeRow[]
  year: number
  currentLabel?: string
  priorLabel?: string
}) {
  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="border-b-2 border-navy text-xs uppercase tracking-wide text-slate-500">
          <th className="py-2 text-left font-semibold">Particulars</th>
          <th className="w-16 py-2 text-center font-semibold">Note</th>
          <th className="w-40 py-2 text-right font-semibold">{currentLabel ?? year}</th>
          <th className="w-40 py-2 text-right font-semibold">{priorLabel ?? year - 1}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr
            key={r.key}
            className={cn(
              r.kind === 'header' && 'bg-slate-50 font-semibold text-navy',
              r.kind === 'subtotal' && 'border-t border-slate-300 font-semibold',
              r.kind === 'total' && 'border-y-2 border-navy bg-slate-50 font-bold text-navy',
            )}
          >
            <td className={cn('py-1.5', r.kind === 'line' && 'pl-4')}>{r.label}</td>
            <td className="py-1.5 text-center text-xs">
              {r.noteKey ? (
                <Link className="text-brand-blue hover:underline print:text-black" to={`/admin/operations/notes/${r.noteKey}`}>
                  View
                </Link>
              ) : null}
            </td>
            <td className="py-1.5 text-right tabular-nums">{formatStatementAmount(r.amount)}</td>
            <td className="py-1.5 text-right tabular-nums text-slate-600">{formatStatementAmount(r.prior)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

/** Plain table rows -> CSV */
export function rowsToCsv(title: string, year: number, rows: ComparativeRow[], headers?: [string, string]): string {
  const esc = (s: string) => (/[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s)
  const fmt = (c: number | undefined) => (c === undefined ? '' : (c / 100).toFixed(2))
  const lines = [`KAAGAPAY Cooperative - ${title}`, `Fiscal year ${year}`, '', `Particulars,${headers?.[0] ?? year},${headers?.[1] ?? year - 1}`]
  for (const r of rows) lines.push([esc(r.label), fmt(r.amount), fmt(r.prior)].join(','))
  return lines.join('\r\n')
}

export async function downloadXlsx(title: string, year: number, rows: ComparativeRow[], headers?: [string, string]) {
  const ExcelJS = (await import('exceljs')).default
  const wb = new ExcelJS.Workbook()
  const ws = wb.addWorksheet(title.slice(0, 31))
  ws.addRow(['KAAGAPAY Cooperative']).font = { bold: true, size: 14 }
  ws.addRow([title]).font = { bold: true }
  ws.addRow([`Fiscal year ${year}`])
  ws.addRow([])
  const head = ws.addRow(['Particulars', String(headers?.[0] ?? year), String(headers?.[1] ?? year - 1)])
  head.font = { bold: true }
  for (const r of rows) {
    const row = ws.addRow([r.label, r.amount === undefined ? null : r.amount / 100, r.prior === undefined ? null : r.prior / 100])
    if (r.kind !== 'line') row.font = { bold: true }
    row.getCell(2).numFmt = '#,##0.00;(#,##0.00)'
    row.getCell(3).numFmt = '#,##0.00;(#,##0.00)'
  }
  ws.getColumn(1).width = 56
  ws.getColumn(2).width = 18
  ws.getColumn(3).width = 18
  const buf = await wb.xlsx.writeBuffer()
  const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `kaagapay-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${year}.xlsx`
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

export function ExportBar({
  title,
  year,
  rows,
  headers,
}: {
  title: string
  year: number
  rows: ComparativeRow[]
  headers?: [string, string]
}) {
  return (
    <div className="flex flex-wrap gap-2 print:hidden">
      <Button variant="outline" size="sm" onClick={() => window.print()}>
        <Printer className="h-4 w-4" /> Print / Save as PDF
      </Button>
      <Button
        variant="outline"
        size="sm"
        onClick={() => downloadTextFile(`kaagapay-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${year}.csv`, rowsToCsv(title, year, rows, headers))}
      >
        <FileText className="h-4 w-4" /> CSV
      </Button>
      <Button variant="outline" size="sm" onClick={() => void downloadXlsx(title, year, rows, headers)}>
        <FileSpreadsheet className="h-4 w-4" /> Excel
      </Button>
    </div>
  )
}

export function CheckBanner({ items }: { items: { ok: boolean; label: string; detail?: string }[] }) {
  const bad = items.filter((i) => !i.ok)
  return (
    <Card className={cn('mb-4 print:hidden', bad.length ? 'border-amber-300 bg-amber-50' : 'border-green-200 bg-green-50')}>
      <CardContent className="space-y-1 p-4 text-sm">
        {items.map((i) => (
          <div key={i.label} className="flex items-start gap-2">
            {i.ok ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-green-700" />
            ) : (
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            )}
            <span className={i.ok ? 'text-green-900' : 'text-amber-900'}>
              {i.label}
              {!i.ok && i.detail ? ` - ${i.detail}` : ''}
            </span>
          </div>
        ))}
      </CardContent>
    </Card>
  )
}

export function StatementShell({
  title,
  subtitle,
  year,
  onYear,
  rows,
  headers,
  banner,
  children,
}: {
  title: string
  subtitle: string
  year: number
  onYear: (y: number) => void
  rows: ComparativeRow[]
  headers?: [string, string]
  banner?: ReactNode
  children?: ReactNode
}) {
  return (
    <div>
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between print:hidden">
        <div>
          <h1 className="text-2xl font-bold text-navy">{title}</h1>
          <p className="mt-1 text-sm text-slate-600">{subtitle}</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <YearSelect year={year} onChange={onYear} />
          <ExportBar title={title} year={year} rows={rows} headers={headers} />
        </div>
      </div>
      {banner}
      <Card>
        <CardContent className="p-6">
          <div className="mb-4 text-center">
            <p className="text-lg font-bold text-navy">KAAGAPAY Cooperative</p>
            <p className="font-semibold">{title}</p>
            <p className="text-xs text-slate-500">For the year ended December 31, {year}</p>
          </div>
          {children}
        </CardContent>
      </Card>
    </div>
  )
}
