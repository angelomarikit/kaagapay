/** Pure helpers for the encoder screens (the books themselves are always posted by the database). */

export type EncoderKind = 'receipt' | 'disbursement'

export type EncoderCategory = {
  id: string
  kind: EncoderKind
  code: string
  name: string
  section: string
  fund_code: string
  entry_mode: 'direct' | 'module'
  module_hint: string | null
  confirmed: boolean
  sort_order: number
  is_active: boolean
  account_id: string | null
  system_account_codes?: string[] | null
  system_source_types?: string[] | null
  system_side?: 'debit' | 'credit' | null
}

export type CashFund = { code: string; name: string; sort_order: number; is_active: boolean }

export const MONTH_LABELS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'] as const

export type CategorySection = { section: string; fund_code: string; categories: EncoderCategory[] }

/** Group categories as the workbook does: by cash fund, then by section, in the workbook's own order. */
export function groupCategories(categories: EncoderCategory[], funds: CashFund[]): CategorySection[] {
  const fundOrder = new Map(funds.map((f) => [f.code, f.sort_order]))
  const sorted = [...categories]
    .filter((c) => c.is_active)
    .sort((a, b) => (fundOrder.get(a.fund_code) ?? 99) - (fundOrder.get(b.fund_code) ?? 99) || a.sort_order - b.sort_order)
  const sections: CategorySection[] = []
  for (const c of sorted) {
    const last = sections[sections.length - 1]
    if (last && last.section === c.section && last.fund_code === c.fund_code) last.categories.push(c)
    else sections.push({ section: c.section, fund_code: c.fund_code, categories: [c] })
  }
  return sections
}

/** Parse what a person types into cents. Accepts "1,500", "1500.5", blank. Returns null for junk. */
export function parseAmountToCents(input: string): number | null {
  const cleaned = input.replace(/[₱,\s]/g, '')
  if (cleaned === '') return 0
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null
  const [whole, frac = ''] = cleaned.split('.')
  return Number(whole) * 100 + Number(frac.padEnd(2, '0'))
}

export function centsToAmountString(cents: number): string {
  const sign = cents < 0 ? '-' : ''
  const abs = Math.abs(cents)
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`
}

export function formatCents(cents: number): string {
  const sign = cents < 0 ? '-' : ''
  const abs = Math.abs(cents)
  const whole = Math.floor(abs / 100).toLocaleString('en-PH')
  return `${sign}${whole}.${String(abs % 100).padStart(2, '0')}`
}

export type EntryDraft = Record<string, { amount: string; remarks?: string }>

/** Lines for post_encoder_batch (blank rows are left out) plus the first row with unusable input. */
export function buildBatchLines(draft: EntryDraft): {
  lines: { category_id: string; amount: string; remarks?: string }[]
  totalCents: number
  invalidCategoryId: string | null
} {
  const lines: { category_id: string; amount: string; remarks?: string }[] = []
  let totalCents = 0
  for (const [categoryId, row] of Object.entries(draft)) {
    const cents = parseAmountToCents(row.amount ?? '')
    if (cents === null || cents < 0) return { lines: [], totalCents: 0, invalidCategoryId: categoryId }
    if (cents === 0) continue
    totalCents += cents
    lines.push({
      category_id: categoryId,
      amount: centsToAmountString(cents),
      ...(row.remarks?.trim() ? { remarks: row.remarks.trim() } : {}),
    })
  }
  return { lines, totalCents, invalidCategoryId: null }
}

export type MonthlyRow = { category_id: string; month: number; amount: string | number }

export type ReportRow = { category: EncoderCategory; months: number[]; totalCents: number }
export type ReportSection = { section: string; fund_code: string; rows: ReportRow[]; months: number[]; totalCents: number }

/** Build the "one row per category, one column per month" grid, in cents, so totals always add up exactly. */
export function buildMonthlyGrid(
  kind: EncoderKind,
  categories: EncoderCategory[],
  funds: CashFund[],
  data: MonthlyRow[],
): { sections: ReportSection[]; months: number[]; totalCents: number } {
  const byCategory = new Map<string, number[]>()
  for (const r of data) {
    if (r.month < 1 || r.month > 12) continue
    const arr = byCategory.get(r.category_id) ?? Array<number>(12).fill(0)
    arr[r.month - 1] += Math.round(Number(r.amount) * 100)
    byCategory.set(r.category_id, arr)
  }
  const sections: ReportSection[] = []
  const months = Array<number>(12).fill(0)
  for (const g of groupCategories(
    categories.filter((c) => c.kind === kind),
    funds,
  )) {
    const rows: ReportRow[] = g.categories.map((category) => {
      const m = byCategory.get(category.id) ?? Array<number>(12).fill(0)
      return { category, months: m, totalCents: m.reduce((a, b) => a + b, 0) }
    })
    const sectionMonths = Array<number>(12).fill(0)
    for (const r of rows) r.months.forEach((v, i) => (sectionMonths[i] += v))
    sectionMonths.forEach((v, i) => (months[i] += v))
    sections.push({
      section: g.section,
      fund_code: g.fund_code,
      rows,
      months: sectionMonths,
      totalCents: sectionMonths.reduce((a, b) => a + b, 0),
    })
  }
  return { sections, months, totalCents: months.reduce((a, b) => a + b, 0) }
}

/** Today in Manila as yyyy-mm-dd (the cooperative's books are kept on Philippine dates). */
export function todayInManila(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(now)
}

/** Human labels for the cash method a member transaction is taken into. */
export function fundMethodOptions(funds: CashFund[]): { value: string; label: string }[] {
  return [
    ...funds.filter((f) => f.is_active).map((f) => ({ value: `fund:${f.code}`, label: `${f.name} fund` })),
    { value: 'cash', label: 'Cash on hand (not in a fund)' },
  ]
}
