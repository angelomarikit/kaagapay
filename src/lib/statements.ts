/**
 * Pure statement builders. Inputs are per-account balances from the `fs_account_balances` RPC.
 * All math is integer centavos; sign convention of inputs is debit minus credit.
 * Formulas are specified in docs/FINANCIAL_EXPERT.md section 5 - change them together.
 */
import {
  CASHFLOW_LAYOUT,
  FS_LINE_LABELS,
  OPERATING_SEGMENTS,
  SEGMENT_FS_LINE,
  SFC_LAYOUT,
} from '@/lib/fsConfig'

export type AccountBalanceRaw = {
  account_id: string
  code: string
  name: string
  account_type: string
  normal_balance: string
  statement: string | null
  fs_line: string | null
  note_key: string | null
  segment: string | null
  segment_role: string | null
  cashflow_class: string | null
  is_contra: boolean | null
  opening: number | string
  movement: number | string
  special: number | string
  closing: number | string
}

/** Balances in centavos, signed debit minus credit. */
export type AccountBalance = {
  accountId: string
  code: string
  name: string
  accountType: string
  normalBalance: 'debit' | 'credit'
  statement: string | null
  fsLine: string | null
  noteKey: string | null
  segment: string | null
  segmentRole: string | null
  cashflowClass: string | null
  isContra: boolean
  opening: number
  movement: number
  special: number
  closing: number
}

export const toCents = (value: number | string | null | undefined): number => {
  const n = typeof value === 'number' ? value : Number.parseFloat(String(value ?? '0'))
  return Number.isFinite(n) ? Math.round(n * 100) : 0
}

export function normalizeBalances(rows: AccountBalanceRaw[]): AccountBalance[] {
  return rows.map((r) => ({
    accountId: r.account_id,
    code: r.code,
    name: r.name,
    accountType: r.account_type,
    normalBalance: r.normal_balance === 'credit' ? 'credit' : 'debit',
    statement: r.statement,
    fsLine: r.fs_line,
    noteKey: r.note_key,
    segment: r.segment,
    segmentRole: r.segment_role,
    cashflowClass: r.cashflow_class,
    isContra: Boolean(r.is_contra),
    opening: toCents(r.opening),
    movement: toCents(r.movement),
    special: toCents(r.special),
    closing: toCents(r.closing),
  }))
}

type Field = 'opening' | 'movement' | 'special' | 'closing'

const sum = (rows: AccountBalance[], field: Field) => rows.reduce((acc, r) => acc + r[field], 0)

/** Amount shown in the account's normal-balance sign (assets/expenses debit, others credit). */
export const shown = (r: AccountBalance, field: Field) => (r.normalBalance === 'credit' ? -r[field] : r[field])

const isPnl = (r: AccountBalance) => r.accountType === 'income' || r.accountType === 'expense'

export type StatementRow = {
  key: string
  label: string
  kind: 'header' | 'line' | 'subtotal' | 'total' | 'info'
  amount?: number
  noteKey?: string
}

// ---------------------------------------------------------------------------
// Statement of Financial Condition
// ---------------------------------------------------------------------------

export type FinancialCondition = {
  rows: StatementRow[]
  totalAssets: number
  totalLiabilities: number
  totalEquity: number
  undistributedSurplus: number
  /** assets - liabilities - equity; must be zero */
  imbalance: number
}

export function buildFinancialCondition(balances: AccountBalance[], field: Field = 'closing'): FinancialCondition {
  const byLine = (key: string) => balances.filter((b) => b.fsLine === key)
  const assetLine = (key: string) => sum(byLine(key), field)
  const creditLine = (key: string) => -sum(byLine(key), field)

  const rows: StatementRow[] = []
  const section = (label: string, keys: readonly string[], amountOf: (k: string) => number, totalKey: string, totalLabel: string) => {
    rows.push({ key: `${totalKey}-h`, label, kind: 'header' })
    let total = 0
    for (const k of keys) {
      const amount = amountOf(k)
      total += amount
      rows.push({ key: k, label: FS_LINE_LABELS[k], kind: 'line', amount, noteKey: k })
    }
    rows.push({ key: totalKey, label: totalLabel, kind: 'subtotal', amount: total })
    return total
  }

  rows.push({ key: 'assets-h', label: 'ASSETS', kind: 'header' })
  const currentAssets = section('Current assets', SFC_LAYOUT.currentAssets, assetLine, 'total-current-assets', 'Total current assets')
  const nonCurrentAssets = section('Non-current assets', SFC_LAYOUT.nonCurrentAssets, assetLine, 'total-noncurrent-assets', 'Total non-current assets')
  const totalAssets = currentAssets + nonCurrentAssets
  rows.push({ key: 'total-assets', label: 'TOTAL ASSETS', kind: 'total', amount: totalAssets })

  rows.push({ key: 'liabilities-h', label: 'LIABILITIES', kind: 'header' })
  const currentLiabilities = section('Current liabilities', SFC_LAYOUT.currentLiabilities, creditLine, 'total-current-liabilities', 'Total current liabilities')
  const nonCurrentLiabilities = section('Non-current liabilities', SFC_LAYOUT.nonCurrentLiabilities, creditLine, 'total-noncurrent-liabilities', 'Total non-current liabilities')
  const totalLiabilities = currentLiabilities + nonCurrentLiabilities
  rows.push({ key: 'total-liabilities', label: 'TOTAL LIABILITIES', kind: 'total', amount: totalLiabilities })

  // Equity includes undistributed net surplus: P&L balances not yet closed plus the closing account (3900)
  const undistributedSurplus = -(
    sum(balances.filter(isPnl), field) + sum(balances.filter((b) => b.code === '3900'), field)
  )
  rows.push({ key: 'equity-h', label: 'MEMBERS\u2019 EQUITY', kind: 'header' })
  let equity = 0
  for (const k of SFC_LAYOUT.equity) {
    const amount = creditLine(k)
    equity += amount
    rows.push({ key: k, label: FS_LINE_LABELS[k], kind: 'line', amount, noteKey: k })
  }
  equity += undistributedSurplus
  rows.push({ key: 'undistributed', label: 'Undistributed net surplus', kind: 'line', amount: undistributedSurplus })
  rows.push({ key: 'total-equity', label: 'TOTAL MEMBERS\u2019 EQUITY', kind: 'total', amount: equity })
  rows.push({
    key: 'total-le',
    label: 'TOTAL LIABILITIES AND EQUITY',
    kind: 'total',
    amount: totalLiabilities + equity,
  })

  return {
    rows,
    totalAssets,
    totalLiabilities,
    totalEquity: equity,
    undistributedSurplus,
    imbalance: totalAssets - totalLiabilities - equity,
  }
}

// ---------------------------------------------------------------------------
// Statement of Operations
// ---------------------------------------------------------------------------

export type DistributionPercentages = {
  reserve: number
  cetf_local: number
  cetf_apex: number
  optional: number
  community: number
}

export const DEFAULT_DISTRIBUTION: DistributionPercentages = {
  reserve: 10,
  cetf_local: 5,
  cetf_apex: 5,
  optional: 7,
  community: 3,
}

export type SurplusAllocation = {
  netSurplus: number
  reserve: number
  cetfLocal: number
  cetfApex: number
  optional: number
  community: number
  remainder: number
  interestOnShareCapital: number
  patronageRefund: number
}

/** Mirrors get_surplus_preview / close_fiscal_year: round each share to the centavo, remainder is last. */
export function allocateSurplus(
  netSurplusCents: number,
  pct: DistributionPercentages = DEFAULT_DISTRIBUTION,
  interestPct: number | null = null,
): SurplusAllocation {
  const empty: SurplusAllocation = {
    netSurplus: netSurplusCents,
    reserve: 0,
    cetfLocal: 0,
    cetfApex: 0,
    optional: 0,
    community: 0,
    remainder: 0,
    interestOnShareCapital: 0,
    patronageRefund: 0,
  }
  if (netSurplusCents <= 0) return empty
  const part = (p: number) => Math.round((netSurplusCents * p) / 100)
  const reserve = part(pct.reserve)
  const cetfLocal = part(pct.cetf_local)
  const cetfApex = part(pct.cetf_apex)
  const optional = part(pct.optional)
  const community = part(pct.community)
  const remainder = netSurplusCents - reserve - cetfLocal - cetfApex - optional - community
  const interest = interestPct === null ? 0 : Math.round((remainder * interestPct) / 100)
  return {
    netSurplus: netSurplusCents,
    reserve,
    cetfLocal,
    cetfApex,
    optional,
    community,
    remainder,
    interestOnShareCapital: interest,
    patronageRefund: remainder - interest,
  }
}

export type Operations = {
  rows: StatementRow[]
  totalRevenue: number
  totalExpenses: number
  netBeforeOtherItems: number
  otherItems: number
  netSurplus: number
  segmentNet: Record<string, number>
}

export function buildOperations(balances: AccountBalance[], field: Field = 'movement'): Operations {
  const pnl = balances.filter(isPnl)

  const segmentNet: Record<string, number> = {}
  for (const seg of OPERATING_SEGMENTS) {
    const inSeg = pnl.filter((b) => b.segment === seg)
    const revenue = sum(inSeg.filter((b) => b.segmentRole === 'revenue'), field) * -1
    const cost = sum(inSeg.filter((b) => b.segmentRole === 'cost'), field)
    const opex = sum(inSeg.filter((b) => b.segmentRole === 'opex'), field)
    segmentNet[seg] = revenue - cost - opex
  }

  const financing = sum(pnl.filter((b) => b.fsLine === 'financing_cost'), field)
  const admin = sum(pnl.filter((b) => b.fsLine === 'admin_cost'), field)
  const otherItems = -sum(pnl.filter((b) => b.fsLine === 'other_items'), field)

  const totalRevenue = OPERATING_SEGMENTS.reduce((acc, s) => acc + segmentNet[s], 0)
  const totalExpenses = financing + admin
  const netBeforeOtherItems = totalRevenue - totalExpenses
  const netSurplus = netBeforeOtherItems + otherItems

  const rows: StatementRow[] = [
    { key: 'revenue-h', label: 'Revenue from business operations', kind: 'header' },
    ...OPERATING_SEGMENTS.map((s): StatementRow => ({
      key: SEGMENT_FS_LINE[s],
      label: FS_LINE_LABELS[SEGMENT_FS_LINE[s]],
      kind: 'line',
      amount: segmentNet[s],
      noteKey: SEGMENT_FS_LINE[s],
    })),
    { key: 'total-revenue', label: 'Total revenue', kind: 'subtotal', amount: totalRevenue },
    { key: 'expenses-h', label: 'Less: expenses', kind: 'header' },
    { key: 'financing_cost', label: FS_LINE_LABELS.financing_cost, kind: 'line', amount: financing, noteKey: 'financing_cost' },
    { key: 'admin_cost', label: FS_LINE_LABELS.admin_cost, kind: 'line', amount: admin, noteKey: 'admin_cost' },
    { key: 'total-expenses', label: 'Total expenses', kind: 'subtotal', amount: totalExpenses },
    { key: 'net-before', label: 'Net surplus before other items', kind: 'subtotal', amount: netBeforeOtherItems },
    { key: 'other_items', label: FS_LINE_LABELS.other_items, kind: 'line', amount: otherItems, noteKey: 'other_items' },
    { key: 'net-surplus', label: 'NET SURPLUS', kind: 'total', amount: netSurplus },
  ]

  return { rows, totalRevenue, totalExpenses, netBeforeOtherItems, otherItems, netSurplus, segmentNet }
}

export function distributionRows(
  allocation: SurplusAllocation,
  pct: DistributionPercentages = DEFAULT_DISTRIBUTION,
  /** true once the Board's split has been posted; false shows the remainder as one pending line */
  splitDecided = false,
): StatementRow[] {
  const tail: StatementRow[] = splitDecided
    ? [
        { key: 'dist-interest', label: 'Interest on share capital payable', kind: 'line', amount: allocation.interestOnShareCapital },
        { key: 'dist-patronage', label: 'Patronage refund payable', kind: 'line', amount: allocation.patronageRefund },
      ]
    : [
        {
          key: 'dist-remainder',
          label: 'Interest on share capital and patronage refund payable (split decided by the Board)',
          kind: 'line',
          amount: allocation.remainder,
        },
      ]
  return [
    { key: 'dist-h', label: 'Distributed as follows', kind: 'header' },
    { key: 'dist-reserve', label: `Reserve Fund (${pct.reserve}%)`, kind: 'line', amount: allocation.reserve },
    { key: 'dist-cetf-local', label: `Cooperative Education and Training Fund - local (${pct.cetf_local}%)`, kind: 'line', amount: allocation.cetfLocal },
    { key: 'dist-cetf-apex', label: `Due to CETF - Apex (${pct.cetf_apex}%)`, kind: 'line', amount: allocation.cetfApex },
    { key: 'dist-optional', label: `Optional Fund (${pct.optional}%)`, kind: 'line', amount: allocation.optional },
    { key: 'dist-community', label: `Community Development Fund (${pct.community}%)`, kind: 'line', amount: allocation.community },
    ...tail,
  ]
}

// ---------------------------------------------------------------------------
// Statement of Cash Flows (indirect)
// ---------------------------------------------------------------------------

export type CashFlows = {
  rows: StatementRow[]
  netSurplus: number
  operating: number
  investing: number
  financing: number
  netChange: number
  cashBeginning: number
  cashEnding: number
  /** Cash accounts' own movement; must equal netChange */
  cashMovement: number
  reconciles: boolean
}

export function buildCashFlows(balances: AccountBalance[]): CashFlows {
  const classTotal = (cls: string) => -sum(balances.filter((b) => b.cashflowClass === cls), 'movement') // credit minus debit
  const expenseIn = (cls: string) => sum(balances.filter((b) => b.cashflowClass === cls && b.accountType === 'expense'), 'movement')

  const netSurplus = -sum(balances.filter(isPnl), 'movement')
  const depreciation = expenseIn('noncash_dep')
  const amortization = expenseIn('noncash_amort')
  const provision = expenseIn('noncash_provision')

  const rows: StatementRow[] = []
  rows.push({ key: 'op-h', label: 'Cash flows from operating activities', kind: 'header' })
  rows.push({ key: 'op-net', label: 'Net surplus', kind: 'line', amount: netSurplus })
  rows.push({ key: 'op-dep', label: 'Add: depreciation', kind: 'line', amount: depreciation })
  rows.push({ key: 'op-amort', label: 'Add: amortization', kind: 'line', amount: amortization })
  rows.push({ key: 'op-prov', label: 'Add: provision for probable losses on loans', kind: 'line', amount: provision })

  let operating = netSurplus + depreciation + amortization + provision
  for (const line of CASHFLOW_LAYOUT.operating) {
    let amount = classTotal(line.cls)
    if (line.cls === 'op_loans') amount -= provision
    operating += amount
    rows.push({ key: line.cls, label: line.label, kind: 'line', amount, noteKey: line.note })
  }
  rows.push({ key: 'op-total', label: 'Net cash from operating activities', kind: 'subtotal', amount: operating })

  rows.push({ key: 'inv-h', label: 'Cash flows from investing activities', kind: 'header' })
  let investing = 0
  for (const line of CASHFLOW_LAYOUT.investing) {
    let amount = classTotal(line.cls)
    if (line.cls === 'inv_ppe') amount -= depreciation
    if (line.cls === 'inv_intangible') amount -= amortization
    investing += amount
    rows.push({ key: line.cls, label: line.label, kind: 'line', amount, noteKey: line.note })
  }
  rows.push({ key: 'inv-total', label: 'Net cash from investing activities', kind: 'subtotal', amount: investing })

  rows.push({ key: 'fin-h', label: 'Cash flows from financing activities', kind: 'header' })
  let financing = 0
  for (const line of CASHFLOW_LAYOUT.financing) {
    const amount = classTotal(line.cls)
    financing += amount
    rows.push({ key: line.cls, label: line.label, kind: 'line', amount, noteKey: line.note })
  }
  rows.push({ key: 'fin-total', label: 'Net cash from financing activities', kind: 'subtotal', amount: financing })

  const netChange = operating + investing + financing
  const cash = balances.filter((b) => b.cashflowClass === 'cash')
  const cashBeginning = sum(cash, 'opening')
  const cashEnding = sum(cash, 'closing')
  const cashMovement = sum(cash, 'movement')

  rows.push({ key: 'net-change', label: 'NET INCREASE (DECREASE) IN CASH', kind: 'total', amount: netChange })
  rows.push({ key: 'cash-begin', label: 'Cash, beginning of period', kind: 'line', amount: cashBeginning })
  rows.push({ key: 'cash-end', label: 'CASH, END OF PERIOD', kind: 'total', amount: cashBeginning + netChange })

  return {
    rows,
    netSurplus,
    operating,
    investing,
    financing,
    netChange,
    cashBeginning,
    cashEnding,
    cashMovement,
    reconciles: netChange === cashMovement && cashBeginning + netChange === cashEnding,
  }
}

// ---------------------------------------------------------------------------
// Statement of Changes in Equity
// ---------------------------------------------------------------------------

export type EquityRow = {
  key: string
  label: string
  beginning: number
  provision: number
  other: number
  ending: number
}

export function buildChangesInEquity(balances: AccountBalance[]): { rows: EquityRow[]; total: EquityRow } {
  const equity = balances.filter((b) => b.accountType === 'equity' && b.fsLine !== null)
  const rows: EquityRow[] = equity
    .filter((b) => b.opening !== 0 || b.movement !== 0 || b.special !== 0 || b.closing !== 0)
    .map((b) => ({
      key: b.code,
      label: b.name,
      beginning: -b.opening,
      provision: -b.special,
      other: -b.movement,
      ending: -b.closing,
    }))

  // Undistributed surplus: P&L plus the closing account
  const surplusAccounts = balances.filter((b) => isPnl(b) || b.code === '3900')
  const surplus: EquityRow = {
    key: 'surplus',
    label: 'Undistributed net surplus',
    beginning: -sum(surplusAccounts, 'opening'),
    // net surplus earned in the period
    provision: -sum(surplusAccounts, 'movement'),
    // distributions out of surplus (closing entries net to zero; distribution entries debit 3900)
    other: -sum(surplusAccounts, 'special'),
    ending: -sum(surplusAccounts, 'closing'),
  }
  rows.push(surplus)

  const total: EquityRow = {
    key: 'total',
    label: 'Total members\u2019 equity',
    beginning: rows.reduce((a, r) => a + r.beginning, 0),
    provision: rows.reduce((a, r) => a + r.provision, 0),
    other: rows.reduce((a, r) => a + r.other, 0),
    ending: rows.reduce((a, r) => a + r.ending, 0),
  }
  return { rows, total }
}

// ---------------------------------------------------------------------------
// Notes
// ---------------------------------------------------------------------------

export type NoteAccountLine = {
  accountId: string
  code: string
  name: string
  current: number
  prior: number
  isContra: boolean
}

export type NoteSummary = {
  lines: NoteAccountLine[]
  current: number
  prior: number
}

/**
 * Accounts of a note with current and prior amounts.
 * Balance notes (assets/liabilities/equity) use closing balances; income/expense notes use period movement.
 */
export function buildNote(
  noteKey: string,
  kind: 'asset' | 'liability' | 'equity' | 'income' | 'expense',
  currentBalances: AccountBalance[],
  priorBalances: AccountBalance[],
): NoteSummary {
  const field: Field = kind === 'income' || kind === 'expense' ? 'movement' : 'closing'
  const priorByAccount = new Map(priorBalances.map((b) => [b.accountId, b]))
  const inNote = currentBalances.filter((b) => b.noteKey === noteKey)

  // Assets and expenses read debit minus credit (contra assets come out negative);
  // liabilities, equity and income read credit minus debit. Cost lines on an income note therefore
  // come out negative, so the note foots to the statement line.
  const sign = kind === 'asset' || kind === 'expense' ? 1 : -1
  const amountOf = (x: AccountBalance | undefined) => (x ? sign * x[field] : 0)
  const lines = inNote
    .map((b) => ({
      accountId: b.accountId,
      code: b.code,
      name: b.name,
      current: amountOf(b),
      prior: amountOf(priorByAccount.get(b.accountId)),
      isContra: b.isContra,
    }))
    .filter((l) => l.current !== 0 || l.prior !== 0)

  return {
    lines,
    current: lines.reduce((a, l) => a + l.current, 0),
    prior: lines.reduce((a, l) => a + l.prior, 0),
  }
}

// ---------------------------------------------------------------------------
// Cross-checks (docs/FINANCIAL_EXPERT.md section 7)
// ---------------------------------------------------------------------------

export type StatementChecks = {
  balanced: boolean
  cashReconciles: boolean
  surplusAgrees: boolean
  unmappedBalances: AccountBalance[]
}

export function runChecks(balances: AccountBalance[]): StatementChecks {
  const fc = buildFinancialCondition(balances)
  const ops = buildOperations(balances)
  const cf = buildCashFlows(balances)
  const unmapped = balances.filter((b) => {
    if (b.closing === 0 && b.movement === 0) return false
    if (b.code === '3900') return false
    if (b.fsLine === null) return true
    return b.statement === 'SFC' && b.accountType !== 'equity' && b.cashflowClass === null
  })
  return {
    balanced: fc.imbalance === 0,
    cashReconciles: cf.reconciles,
    surplusAgrees: cf.netSurplus === ops.netSurplus,
    unmappedBalances: unmapped,
  }
}

export const formatCents = (cents: number): string =>
  new Intl.NumberFormat('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(cents / 100)

export const formatStatementAmount = (cents: number | undefined): string => {
  if (cents === undefined) return ''
  if (cents < 0) return `(${formatCents(-cents)})`
  return formatCents(cents)
}
