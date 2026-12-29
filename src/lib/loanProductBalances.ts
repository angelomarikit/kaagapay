/** Helpers for the 30 November 2026 outstanding product-balance working copy.
 * Opening aging stays 31 December 2025. These rows are not public.loans.
 */

export const PRODUCT_BALANCE_AS_OF = '2026-11-30'
export const OPENING_AGING_AS_OF = '2025-12-31'

export const WORKBOOK_SHEETS = ['RICE TIRE', 'RESTRUCTURED', 'REG.LOAN'] as const
export type WorkbookSheet = (typeof WORKBOOK_SHEETS)[number]

export const ADDABLE_PRODUCTS = [
  { code: 'rice', name: 'Rice' },
  { code: 'tire', name: 'Tire' },
  { code: 'oil', name: 'Oil' },
  { code: 'radio', name: 'Radio / battery' },
  { code: 'regular', name: 'Regular' },
  { code: 'salary', name: 'Salary' },
  { code: 'emergency', name: 'Emergency' },
  { code: 'documentation', name: 'Documentation' },
  { code: 'cab', name: 'Cab' },
  { code: 'product', name: 'Product' },
  { code: 'restructured', name: 'Restructured' },
  { code: 'calamity', name: 'Calamity' },
] as const

export type AddableProductCode = (typeof ADDABLE_PRODUCTS)[number]['code']

export type DisplayStatus =
  | 'unmatched'
  | 'ready'
  | 'needs_spelling_check'
  | 'dated_after_snapshot'
  | 'held'
  | 'restructured'

export const STATUS_LABEL: Record<string, string> = {
  unmatched: 'Unmatched',
  ready: 'Ready',
  needs_spelling_check: 'Needs spelling check',
  dated_after_snapshot: 'Dated after 30 November 2026',
  held: 'Held',
  restructured: 'Restructured',
}

export function statusLabel(status: string | null | undefined): string {
  if (!status) return '—'
  return STATUS_LABEL[status] ?? status
}

export function statusVariant(
  status: string | null | undefined,
): 'default' | 'success' | 'warning' | 'danger' | 'info' | 'purple' {
  switch (status) {
    case 'ready':
      return 'success'
    case 'held':
      return 'danger'
    case 'dated_after_snapshot':
    case 'needs_spelling_check':
    case 'unmatched':
      return 'warning'
    case 'restructured':
      return 'purple'
    default:
      return 'default'
  }
}

export function productName(code: string): string {
  return ADDABLE_PRODUCTS.find((p) => p.code === code)?.name ?? code
}

/** Blank Excel interest stays blank. Do not show ₱0.00 for a null cell. */
export function formatOptionalPeso(amount: string | number | null | undefined): string {
  if (amount === null || amount === undefined || amount === '') return '—'
  const n = typeof amount === 'number' ? amount : Number.parseFloat(String(amount))
  if (!Number.isFinite(n)) return '—'
  return new Intl.NumberFormat('en-PH', {
    style: 'currency',
    currency: 'PHP',
    minimumFractionDigits: 2,
  }).format(n)
}

export function asNumber(value: string | number | null | undefined): number {
  if (value === null || value === undefined || value === '') return 0
  const n = typeof value === 'number' ? value : Number.parseFloat(String(value))
  return Number.isFinite(n) ? n : 0
}

export function moneyOrBlank(value: string | number | null | undefined): number | '' {
  if (value === null || value === undefined || value === '') return ''
  const n = typeof value === 'number' ? value : Number.parseFloat(String(value))
  return Number.isFinite(n) ? n : ''
}

/** Keep date text as written. Only a clean ISO date is sent as date_parsed. */
export function cleanDateParsed(value: string): string | null {
  const trimmed = value.trim()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return null
  return trimmed
}

export type SheetExportRow = {
  workbook_name: string
  match_status: string
  member_id: string | null
  products: Record<
    string,
    {
      date_as_written: string | null
      outstanding_amount: string | number | null
      excel_interest: string | number | null
      penalty_memo: string | number | null
    }
  >
}

function productOf(row: SheetExportRow, code: string) {
  return row.products?.[code]
}

function amountPlusInterest(amount: string | number | null | undefined, interest: string | number | null | undefined) {
  if (amount === null || amount === undefined || amount === '') return ''
  return asNumber(amount) + asNumber(interest)
}

export const RICE_TIRE_HEADERS = [
  'NAME',
  'RICE DATE',
  'RICE AMOUNT',
  'RICE INTEREST',
  'RICE TOTAL',
  'TIRE DATE',
  'TIRE AMOUNT',
  'TIRE INTEREST',
  'TIRE TOTAL',
  'OIL',
  'RADIO',
  'COFFEE',
  'GRAND TOTAL',
] as const

export const RESTRUCTURED_HEADERS = [
  'NAME',
  'RESTRUCTURE DATE',
  'RESTRUCTURED AMOUNT',
  'INTEREST/PENALTY',
  'EMERGENCY DATE',
  'EMERGENCY AMOUNT',
  'EMERGENCY INTEREST',
  'CALAMITY',
  'DOCUMENTATION',
  'GROCERY',
  'CAB',
  'PRODUCT DATE',
  'PRODUCT AMOUNT',
  'TOTAL',
] as const

export const REG_LOAN_HEADERS = [
  'NAME',
  'REGULAR DATE',
  'REGULAR AMOUNT',
  'REGULAR INTEREST',
  'SALARY DATE',
  'SALARY AMOUNT',
  'PENALTY',
  'EMERGENCY DATE',
  'EMERGENCY AMOUNT',
  'EMERGENCY INTEREST',
  'DOCUMENTATION',
  'CAB',
  'PRODUCT DATE',
  'PRODUCT AMOUNT',
  'TOTAL',
] as const

export function riceTireExportValues(row: SheetExportRow): (string | number)[] {
  const rice = productOf(row, 'rice')
  const tire = productOf(row, 'tire')
  const oil = productOf(row, 'oil')
  const radio = productOf(row, 'radio')
  const coffee = productOf(row, 'coffee')
  const riceTotal = amountPlusInterest(rice?.outstanding_amount, rice?.excel_interest)
  const tireTotal = amountPlusInterest(tire?.outstanding_amount, tire?.excel_interest)
  const grand =
    asNumber(riceTotal === '' ? 0 : riceTotal) +
    asNumber(tireTotal === '' ? 0 : tireTotal) +
    asNumber(oil?.outstanding_amount) +
    asNumber(radio?.outstanding_amount) +
    asNumber(coffee?.outstanding_amount)
  return [
    row.workbook_name,
    rice?.date_as_written ?? '',
    moneyOrBlank(rice?.outstanding_amount),
    moneyOrBlank(rice?.excel_interest),
    riceTotal,
    tire?.date_as_written ?? '',
    moneyOrBlank(tire?.outstanding_amount),
    moneyOrBlank(tire?.excel_interest),
    tireTotal,
    moneyOrBlank(oil?.outstanding_amount),
    moneyOrBlank(radio?.outstanding_amount),
    moneyOrBlank(coffee?.outstanding_amount),
    grand || '',
  ]
}

export function restructuredExportValues(row: SheetExportRow): (string | number)[] {
  const restructured = productOf(row, 'restructured')
  const emergency = productOf(row, 'emergency')
  const calamity = productOf(row, 'calamity')
  const documentation = productOf(row, 'documentation')
  const grocery = productOf(row, 'grocery')
  const cab = productOf(row, 'cab')
  const product = productOf(row, 'product')
  const total =
    asNumber(restructured?.outstanding_amount) +
    asNumber(restructured?.excel_interest) +
    asNumber(emergency?.outstanding_amount) +
    asNumber(emergency?.excel_interest) +
    asNumber(calamity?.outstanding_amount) +
    asNumber(documentation?.outstanding_amount) +
    asNumber(cab?.outstanding_amount) +
    asNumber(product?.outstanding_amount)
  return [
    row.workbook_name,
    restructured?.date_as_written ?? '',
    moneyOrBlank(restructured?.outstanding_amount),
    moneyOrBlank(restructured?.excel_interest),
    emergency?.date_as_written ?? '',
    moneyOrBlank(emergency?.outstanding_amount),
    moneyOrBlank(emergency?.excel_interest),
    moneyOrBlank(calamity?.outstanding_amount),
    moneyOrBlank(documentation?.outstanding_amount),
    moneyOrBlank(grocery?.outstanding_amount),
    moneyOrBlank(cab?.outstanding_amount),
    product?.date_as_written ?? '',
    moneyOrBlank(product?.outstanding_amount),
    total || '',
  ]
}

export function regLoanExportValues(row: SheetExportRow): (string | number)[] {
  const regular = productOf(row, 'regular')
  const salary = productOf(row, 'salary')
  const emergency = productOf(row, 'emergency')
  const documentation = productOf(row, 'documentation')
  const cab = productOf(row, 'cab')
  const product = productOf(row, 'product')
  const total =
    asNumber(regular?.outstanding_amount) +
    asNumber(regular?.excel_interest) +
    asNumber(salary?.outstanding_amount) +
    asNumber(regular?.penalty_memo) +
    asNumber(emergency?.outstanding_amount) +
    asNumber(emergency?.excel_interest) +
    asNumber(documentation?.outstanding_amount) +
    asNumber(cab?.outstanding_amount) +
    asNumber(product?.outstanding_amount)
  return [
    row.workbook_name,
    regular?.date_as_written ?? '',
    moneyOrBlank(regular?.outstanding_amount),
    moneyOrBlank(regular?.excel_interest),
    salary?.date_as_written ?? '',
    moneyOrBlank(salary?.outstanding_amount),
    moneyOrBlank(regular?.penalty_memo),
    emergency?.date_as_written ?? '',
    moneyOrBlank(emergency?.outstanding_amount),
    moneyOrBlank(emergency?.excel_interest),
    moneyOrBlank(documentation?.outstanding_amount),
    moneyOrBlank(cab?.outstanding_amount),
    product?.date_as_written ?? '',
    moneyOrBlank(product?.outstanding_amount),
    total || '',
  ]
}

export function sheetTitle(sheet: WorkbookSheet): string {
  if (sheet === 'RESTRUCTURED') return 'OUTSTANDING BALANCE OF DIFFERENT TYPES OF RESTRUCTURED LOANS'
  if (sheet === 'REG.LOAN') return 'OUTSTANDING BALANCE OF DIFFERENT TYPES OF LOAN'
  return 'OUTSTANDING BALANCES OF DIFFERENT TYPES OF LOAN'
}

export function missingSetupMessage(error: unknown): string | null {
  const message = error instanceof Error ? error.message : String(error ?? '')
  if (/loan_product_balance|loan_balance_|schema cache|does not exist|Could not find the function/i.test(message)) {
    return 'Migration 038 is not on this database yet. Product Balances uses the 30 November 2026 working copy after that SQL has been applied. Opening aging stays 31 December 2025.'
  }
  return null
}
