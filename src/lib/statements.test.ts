import { describe, expect, it } from 'vitest'
import {
  allocateSurplus,
  buildCashFlows,
  buildChangesInEquity,
  buildFinancialCondition,
  buildNote,
  buildOperations,
  distributionRows,
  normalizeBalances,
  runChecks,
  type AccountBalance,
  type AccountBalanceRaw,
} from './statements'
import { budgetAccountIds, budgetActual } from './budgetActuals'

type Def = Omit<AccountBalanceRaw, 'opening' | 'movement' | 'special' | 'closing' | 'account_id'>

const def = (d: Partial<Def> & Pick<Def, 'code' | 'name' | 'account_type' | 'normal_balance'>): Def => ({
  statement: null,
  fs_line: null,
  note_key: null,
  segment: null,
  segment_role: null,
  cashflow_class: null,
  is_contra: false,
  ...d,
})

const ACCOUNTS: Def[] = [
  def({ code: '1010', name: 'Cash on hand', account_type: 'asset', normal_balance: 'debit', statement: 'SFC', fs_line: 'cash', note_key: 'cash', cashflow_class: 'cash' }),
  def({ code: '1100', name: 'Loans receivable', account_type: 'asset', normal_balance: 'debit', statement: 'SFC', fs_line: 'loans_receivables', note_key: 'loans_receivables', cashflow_class: 'op_loans' }),
  def({ code: '1190', name: 'Allowance for losses', account_type: 'asset', normal_balance: 'credit', is_contra: true, statement: 'SFC', fs_line: 'loans_receivables', note_key: 'loans_receivables', cashflow_class: 'op_loans' }),
  def({ code: '1200', name: 'Inventories', account_type: 'asset', normal_balance: 'debit', statement: 'SFC', fs_line: 'inventories', note_key: 'inventories', cashflow_class: 'op_inventory' }),
  def({ code: '1500', name: 'Building', account_type: 'asset', normal_balance: 'debit', statement: 'SFC', fs_line: 'ppe', note_key: 'ppe', cashflow_class: 'inv_ppe' }),
  def({ code: '1590', name: 'Accumulated depreciation', account_type: 'asset', normal_balance: 'credit', is_contra: true, statement: 'SFC', fs_line: 'ppe', note_key: 'ppe', cashflow_class: 'inv_ppe' }),
  def({ code: '2010', name: 'Savings deposits', account_type: 'liability', normal_balance: 'credit', statement: 'SFC', fs_line: 'deposit_liabilities', note_key: 'deposit_liabilities', cashflow_class: 'fin_deposits' }),
  def({ code: '2100', name: 'Accounts payable', account_type: 'liability', normal_balance: 'credit', statement: 'SFC', fs_line: 'trade_payables', note_key: 'trade_payables', cashflow_class: 'op_trade_payables' }),
  def({ code: '3010', name: 'Share capital', account_type: 'equity', normal_balance: 'credit', statement: 'SFC', fs_line: 'paid_up_share_capital', note_key: 'paid_up_share_capital', cashflow_class: 'fin_share_capital' }),
  def({ code: '3900', name: 'Net surplus (closing)', account_type: 'equity', normal_balance: 'credit' }),
  def({ code: '4010', name: 'Interest income', account_type: 'income', normal_balance: 'credit', statement: 'SOO', fs_line: 'credit_income', note_key: 'credit_income', segment: 'credit', segment_role: 'revenue' }),
  def({ code: '5010', name: 'Interest on deposits', account_type: 'expense', normal_balance: 'debit', statement: 'SOO', fs_line: 'financing_cost', note_key: 'financing_cost' }),
  def({ code: '6010', name: 'Administrative expense', account_type: 'expense', normal_balance: 'debit', statement: 'SOO', fs_line: 'admin_cost', note_key: 'admin_cost' }),
  def({ code: '6020', name: 'Provision for losses', account_type: 'expense', normal_balance: 'debit', statement: 'SOO', fs_line: 'admin_cost', note_key: 'admin_cost', cashflow_class: 'noncash_provision' }),
  def({ code: '6030', name: 'Depreciation', account_type: 'expense', normal_balance: 'debit', statement: 'SOO', fs_line: 'admin_cost', note_key: 'admin_cost', cashflow_class: 'noncash_dep' }),
]

type Entry = Record<string, number> // account code -> signed pesos (debit +, credit -)

function assertBalanced(entries: Entry[]) {
  for (const e of entries) {
    const total = Object.values(e).reduce((a, b) => a + Math.round(b * 100), 0)
    expect(total).toBe(0)
  }
}

/** Builds per-account balances: `before` entries are opening, `during` entries are the period's movements. */
function balancesFor(before: Entry[], during: Entry[]): AccountBalance[] {
  assertBalanced([...before, ...during])
  const raw: AccountBalanceRaw[] = ACCOUNTS.map((a, i) => {
    const sumOf = (list: Entry[]) => list.reduce((acc, e) => acc + (e[a.code] ?? 0), 0)
    const opening = sumOf(before)
    const movement = sumOf(during)
    return { ...a, account_id: `acc-${i}`, opening, movement, special: 0, closing: opening + movement }
  })
  return normalizeBalances(raw)
}

const PERIOD: Entry[] = [
  { '1010': 100000, '3010': -100000 }, // share capital received
  { '1010': 20000, '2010': -20000 }, // deposits
  { '1100': 50000, '1010': -50000 }, // loan disbursed
  { '1010': 10000, '4010': -10000 }, // interest income
  { '6020': 1000, '1190': -1000 }, // provision (non-cash)
  { '1500': 30000, '1010': -30000 }, // buy building
  { '6030': 3000, '1590': -3000 }, // depreciation (non-cash)
  { '6010': 2000, '1010': -2000 }, // admin expense
  { '1200': 4000, '2100': -4000 }, // inventory on credit
  { '5010': 500, '1010': -500 }, // interest on deposits
]

describe('statements: period activity with zero opening', () => {
  const balances = balancesFor([], PERIOD)

  it('balances the statement of financial condition', () => {
    const fc = buildFinancialCondition(balances)
    expect(fc.imbalance).toBe(0)
    expect(fc.undistributedSurplus).toBe(350000) // 10,000 - 1,000 - 3,000 - 2,000 - 500
    expect(fc.totalAssets).toBe(fc.totalLiabilities + fc.totalEquity)
  })

  it('computes net surplus by segment and in total', () => {
    const ops = buildOperations(balances)
    expect(ops.segmentNet.credit).toBe(1000000)
    expect(ops.totalExpenses).toBe(650000)
    expect(ops.netSurplus).toBe(350000)
  })

  it('reconciles the indirect cash flow to the cash accounts', () => {
    const cf = buildCashFlows(balances)
    expect(cf.operating).toBe(-4250000)
    expect(cf.investing).toBe(-3000000)
    expect(cf.financing).toBe(12000000)
    expect(cf.netChange).toBe(4750000)
    expect(cf.cashMovement).toBe(4750000)
    expect(cf.reconciles).toBe(true)
  })

  it('passes all cross-checks', () => {
    const checks = runChecks(balances)
    expect(checks.balanced).toBe(true)
    expect(checks.cashReconciles).toBe(true)
    expect(checks.surplusAgrees).toBe(true)
    expect(checks.unmappedBalances).toEqual([])
  })

  it('shows the equity movement and agrees with the financial condition', () => {
    const eq = buildChangesInEquity(balances)
    const share = eq.rows.find((r) => r.key === '3010')
    expect(share?.other).toBe(10000000)
    const surplus = eq.rows.find((r) => r.key === 'surplus')
    expect(surplus?.provision).toBe(350000)
    expect(eq.total.ending).toBe(buildFinancialCondition(balances).totalEquity)
  })

  it('reads contra accounts as negatives so the note foots to the statement line', () => {
    const note = buildNote('ppe', 'asset', balances, [])
    const accum = note.lines.find((l) => l.code === '1590')
    expect(accum?.current).toBe(-300000)
    expect(note.current).toBe(2700000)
    const loans = buildNote('loans_receivables', 'asset', balances, [])
    expect(loans.current).toBe(4900000)
  })

  it('shows prior-year amounts next to current ones', () => {
    const prior = balancesFor([], PERIOD.slice(0, 2))
    const note = buildNote('paid_up_share_capital', 'equity', balances, prior)
    expect(note.current).toBe(10000000)
    expect(note.prior).toBe(10000000)
  })
})

describe('statements: carried-forward opening balances', () => {
  const opening: Entry[] = PERIOD
  const during: Entry[] = [
    { '1010': 1000, '4010': -1000 },
    { '6010': 400, '1010': -400 },
  ]
  const balances = balancesFor(opening, during)

  it('starts cash flows from the opening cash and still reconciles', () => {
    const cf = buildCashFlows(balances)
    expect(cf.cashBeginning).toBe(4750000)
    expect(cf.netChange).toBe(60000)
    expect(cf.cashEnding).toBe(4810000)
    expect(cf.reconciles).toBe(true)
    expect(cf.netSurplus).toBe(buildOperations(balances).netSurplus)
  })

  it('reports period surplus only from the period movement', () => {
    expect(buildOperations(balances).netSurplus).toBe(60000)
  })
})

describe('allocateSurplus', () => {
  it('splits a round surplus by the settings percentages', () => {
    const a = allocateSurplus(1000000, undefined, 40)
    expect(a.reserve).toBe(100000)
    expect(a.cetfLocal).toBe(50000)
    expect(a.cetfApex).toBe(50000)
    expect(a.optional).toBe(70000)
    expect(a.community).toBe(30000)
    expect(a.remainder).toBe(700000)
    expect(a.interestOnShareCapital).toBe(280000)
    expect(a.patronageRefund).toBe(420000)
  })

  it('always allocates exactly the surplus (rounding goes to the remainder)', () => {
    for (const cents of [1, 99, 100001, 123457, 987654321]) {
      const a = allocateSurplus(cents, undefined, 33)
      const total =
        a.reserve + a.cetfLocal + a.cetfApex + a.optional + a.community + a.interestOnShareCapital + a.patronageRefund
      expect(total).toBe(cents)
    }
  })

  it('allocates nothing on a deficit', () => {
    const a = allocateSurplus(-5000)
    expect(a.reserve + a.remainder).toBe(0)
  })

  it('leaves the remainder as one pending line until the Board splits it', () => {
    const a = allocateSurplus(1000000)
    const pending = distributionRows(a, undefined, false)
    expect(pending.some((r) => r.key === 'dist-remainder')).toBe(true)
    const decided = distributionRows(allocateSurplus(1000000, undefined, 40), undefined, true)
    expect(decided.some((r) => r.key === 'dist-interest')).toBe(true)
  })
})

describe('budget actuals from the ledger', () => {
  const categoryMap = [
    { category: 'Office', account_id: 'a1' },
    { category: 'fuel', account_id: 'a2' },
  ]
  const eventMap = [{ event_key: 'fuel_expense', account_id: 'a3' }]
  const rows = [
    { account_id: 'a1', account_type: 'expense', movement: '120.50' },
    { account_id: 'a2', account_type: 'expense', movement: 10 },
    { account_id: 'a3', account_type: 'expense', movement: 40 },
    { account_id: 'a4', account_type: 'expense', movement: 5 },
    { account_id: 'a5', account_type: 'income', movement: -999 },
  ]

  it('sums only the accounts of the category', () => {
    expect(budgetActual(rows, budgetAccountIds('office', categoryMap, eventMap))).toBe(120.5)
  })

  it('adds the fleet cost accounts to fuel', () => {
    expect(budgetActual(rows, budgetAccountIds('Fuel', categoryMap, eventMap))).toBe(50)
  })

  it('measures all expense accounts when the line has no category', () => {
    expect(budgetAccountIds(null, categoryMap, eventMap)).toBeNull()
    expect(budgetActual(rows, null)).toBe(175.5)
  })
})
