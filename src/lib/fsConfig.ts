/**
 * Presentation config for the financial statements and notes.
 * Account metadata (fs_line / note_key / cashflow_class) lives in the database; this file only
 * holds labels and layout. Keep in sync with docs/FINANCIAL_EXPERT.md.
 */

export const FS_LINE_LABELS: Record<string, string> = {
  cash: 'Cash and cash equivalents',
  loans_receivables: 'Loans and receivables',
  inventories: 'Inventories',
  other_current_assets: 'Other current assets',
  other_financial_assets: 'Other financial assets',
  ppe: 'Property, plant and equipment',
  intangible: 'Intangible assets',
  other_noncurrent_assets: 'Other non-current assets',
  deposit_liabilities: 'Deposit liabilities',
  trade_payables: 'Trade and other payables',
  accrued_expenses: 'Accrued expenses',
  other_current_liabilities: 'Other current liabilities',
  loans_payable: 'Loans payable',
  retirement_payable: 'Retirement payable',
  other_noncurrent_liabilities: 'Other non-current liabilities',
  paid_up_share_capital: 'Paid-up share capital',
  subscription_deposit: 'Deposit for share capital subscription',
  statutory_funds: 'Statutory funds',
  credit_income: 'Gross income from credit operations',
  service_income: 'Gross income from service operations',
  consumer_income: 'Gross income from consumer operations',
  other_income: 'Other income',
  financing_cost: 'Financing cost',
  admin_cost: 'Administrative cost',
  other_items: 'Other items - gain (loss)',
}

export const SFC_LAYOUT = {
  currentAssets: ['cash', 'loans_receivables', 'inventories', 'other_current_assets'],
  nonCurrentAssets: ['other_financial_assets', 'ppe', 'intangible', 'other_noncurrent_assets'],
  currentLiabilities: ['deposit_liabilities', 'trade_payables', 'accrued_expenses', 'other_current_liabilities'],
  nonCurrentLiabilities: ['loans_payable', 'retirement_payable', 'other_noncurrent_liabilities'],
  equity: ['paid_up_share_capital', 'subscription_deposit', 'statutory_funds'],
} as const

export const OPERATING_SEGMENTS = ['credit', 'service', 'consumer', 'other'] as const

export const SEGMENT_FS_LINE: Record<(typeof OPERATING_SEGMENTS)[number], string> = {
  credit: 'credit_income',
  service: 'service_income',
  consumer: 'consumer_income',
  other: 'other_income',
}

export const CASHFLOW_LAYOUT = {
  operating: [
    { cls: 'op_loans', label: 'Decrease (increase) in loans and receivables', note: 'loans_receivables' },
    { cls: 'op_inventory', label: 'Decrease (increase) in inventories', note: 'inventories' },
    { cls: 'op_other_current_assets', label: 'Decrease (increase) in other current assets', note: 'other_current_assets' },
    { cls: 'op_trade_payables', label: 'Increase (decrease) in trade and other payables', note: 'trade_payables' },
    { cls: 'op_accrued', label: 'Increase (decrease) in accrued expenses', note: 'accrued_expenses' },
    { cls: 'op_other_current_liab', label: 'Increase (decrease) in other current liabilities', note: 'other_current_liabilities' },
  ],
  investing: [
    { cls: 'inv_ppe', label: 'Property, plant and equipment', note: 'ppe' },
    { cls: 'inv_financial', label: 'Other financial assets', note: 'other_financial_assets' },
    { cls: 'inv_intangible', label: 'Intangible assets', note: 'intangible' },
    { cls: 'inv_other_noncurrent', label: 'Other non-current assets', note: 'other_noncurrent_assets' },
  ],
  financing: [
    { cls: 'fin_deposits', label: 'Deposit liabilities', note: 'deposit_liabilities' },
    { cls: 'fin_interest_payable', label: 'Interest on share capital payable', note: 'other_current_liabilities' },
    { cls: 'fin_patronage_payable', label: 'Patronage refund payable', note: 'other_current_liabilities' },
    { cls: 'fin_share_capital', label: 'Paid-up share capital', note: 'paid_up_share_capital' },
    { cls: 'fin_subscription', label: 'Deposit for share capital subscription', note: 'subscription_deposit' },
    { cls: 'fin_statutory', label: 'Statutory funds', note: 'statutory_funds' },
    { cls: 'fin_noncurrent_liab', label: 'Non-current liabilities', note: 'loans_payable' },
  ],
} as const

export type NoteKind = 'asset' | 'liability' | 'equity' | 'income' | 'expense'

export type NoteAction = {
  id: string
  label: string
  /** 'in' = cash received, 'out' = cash paid. Uses post_cash_movement against one of the note's accounts. */
  direction: 'in' | 'out'
  hint: string
}

export type NoteSpec = {
  key: string
  title: string
  kind: NoteKind
  description: string
  actions?: NoteAction[]
  /** Link to the module that owns the posting for this note (nothing to enter on the note itself). */
  moduleLink?: { href: string; label: string }
}

const mv = (id: string, label: string, direction: 'in' | 'out', hint: string): NoteAction => ({ id, label, direction, hint })

export const NOTE_SPECS: NoteSpec[] = [
  {
    key: 'cash',
    title: 'Cash and cash equivalents',
    kind: 'asset',
    description:
      'Cash on hand, revolving and petty cash funds, and the cooperative bank accounts. Daily collections, contributions and repayments post here automatically.',
    moduleLink: { href: '/admin/finance/cash-bank', label: 'Cash & Bank' },
  },
  {
    key: 'loans_receivables',
    title: 'Loans and receivables',
    kind: 'asset',
    description:
      'Loan principal by classification (current, past due, restructured) less the allowance for probable losses. Loans, repayments and month-end reclassification post here automatically.',
    moduleLink: { href: '/admin/loans/active', label: 'Active loans' },
  },
  {
    key: 'inventories',
    title: 'Inventories',
    kind: 'asset',
    description: 'Merchandise inventory at weighted-average cost. Stock receipts and issues post here automatically.',
    moduleLink: { href: '/admin/inventory', label: 'Inventory' },
  },
  {
    key: 'other_current_assets',
    title: 'Other current assets',
    kind: 'asset',
    description: 'Prepaid expenses and other current assets.',
    actions: [
      mv('pay', 'Pay prepaid / other current asset', 'out', 'Cash paid out that will be used up within the year.'),
      mv('receive', 'Collect / refund', 'in', 'Cash received against this asset.'),
    ],
  },
  {
    key: 'other_financial_assets',
    title: 'Other financial assets',
    kind: 'asset',
    description: 'Time deposits and investment in federation share capital.',
    actions: [
      mv('place', 'Place deposit / investment', 'out', 'Cash placed into the selected account.'),
      mv('withdraw', 'Withdraw / mature', 'in', 'Cash received back from the selected account.'),
    ],
  },
  {
    key: 'ppe',
    title: 'Property, plant and equipment',
    kind: 'asset',
    description:
      'Cost and accumulated depreciation by class. Depreciation is posted monthly straight-line from the fixed assets register.',
    moduleLink: { href: '/admin/operations/fixed-assets', label: 'Fixed assets register' },
  },
  {
    key: 'intangible',
    title: 'Intangible assets',
    kind: 'asset',
    description: 'Franchise cost and other intangibles.',
    actions: [mv('acquire', 'Acquire intangible', 'out', 'Cash paid for the intangible asset.')],
  },
  {
    key: 'other_noncurrent_assets',
    title: 'Other non-current assets',
    kind: 'asset',
    description:
      'Schedule of other funds and deposits: PAMANA paid-up share capital, subscription deposit and savings, and BPI-RB savings accounts.',
    actions: [
      mv('place', 'Deposit into fund / account', 'out', 'Cash placed into the selected fund or deposit.'),
      mv('withdraw', 'Withdraw from fund / account', 'in', 'Cash received from the selected fund or deposit.'),
    ],
  },
  {
    key: 'deposit_liabilities',
    title: 'Deposit liabilities',
    kind: 'liability',
    description: 'Members\u2019 savings deposits. Member savings are recorded from Contributions with the Savings category.',
    moduleLink: { href: '/admin/membership/contributions', label: 'Contributions' },
  },
  {
    key: 'trade_payables',
    title: 'Trade and other payables',
    kind: 'liability',
    description: 'Open supplier invoices and expenses recorded on credit. Pay them from Accounts Payable.',
    moduleLink: { href: '/admin/finance/accounts-payable', label: 'Accounts payable' },
  },
  {
    key: 'accrued_expenses',
    title: 'Accrued expenses',
    kind: 'liability',
    description: 'Statutory contributions payable (SSS, PhilHealth, Pag-IBIG) and other accrued expenses. Payroll posts here.',
    actions: [mv('remit', 'Remit / settle accrued expense', 'out', 'Cash paid to settle the selected liability.')],
  },
  {
    key: 'other_current_liabilities',
    title: 'Other current liabilities',
    kind: 'liability',
    description:
      'Interest on share capital payable, patronage refund payable, and amounts due to the federation (CETF Apex). Created by the year-end distribution.',
    actions: [
      mv('pay', 'Pay out / remit', 'out', 'Cash paid against the selected liability.'),
      mv('receive', 'Cash received', 'in', 'Cash received that is owed onward.'),
    ],
  },
  {
    key: 'loans_payable',
    title: 'Loans payable',
    kind: 'liability',
    description: 'Borrowings such as PAMANA DCF loans, split into current and non-current as the schedule requires.',
    actions: [
      mv('proceeds', 'Loan proceeds received', 'in', 'Cash received from the lender.'),
      mv('repay', 'Loan principal repaid', 'out', 'Cash paid to the lender (interest goes to financing cost).'),
    ],
  },
  {
    key: 'retirement_payable',
    title: 'Retirement payable',
    kind: 'liability',
    description: 'Accrued retirement obligations.',
    actions: [mv('pay', 'Retirement paid out', 'out', 'Cash paid against the obligation.')],
  },
  {
    key: 'other_noncurrent_liabilities',
    title: 'Other non-current liabilities',
    kind: 'liability',
    description: 'Members\u2019 benefit and other funds payable.',
    actions: [
      mv('receive', 'Fund received', 'in', 'Cash received into the fund.'),
      mv('pay', 'Fund utilized', 'out', 'Cash paid out of the fund.'),
    ],
  },
  {
    key: 'paid_up_share_capital',
    title: 'Paid-up share capital',
    kind: 'equity',
    description:
      'Authorized share capital P20,000,000 in shares of P100 par. Member payments post here from Contributions with the Share Capital category.',
    moduleLink: { href: '/admin/membership/contributions', label: 'Contributions' },
  },
  {
    key: 'subscription_deposit',
    title: 'Deposit for share capital subscription',
    kind: 'equity',
    description: 'Member subscription payments received before shares are fully paid.',
    moduleLink: { href: '/admin/membership/contributions', label: 'Contributions' },
  },
  {
    key: 'statutory_funds',
    title: 'Statutory funds',
    kind: 'equity',
    description:
      'Reserve Fund (10%), Cooperative Education and Training Fund (5%), Community Development Fund (3%) and Optional Fund (7%). Provisions are posted by the year-end distribution; record utilization here.',
    actions: [mv('utilize', 'Utilize fund', 'out', 'Cash spent from the selected fund (reduces the fund).')],
  },
  {
    key: 'credit_income',
    title: 'Income from credit operations',
    kind: 'income',
    description: 'Loan interest and service fees, net of any segment costs. Posted automatically by loan disbursement and repayment.',
    moduleLink: { href: '/admin/loans/repayments', label: 'Repayments' },
  },
  {
    key: 'service_income',
    title: 'Income from service operations',
    kind: 'income',
    description:
      'Transport service income from daily collections less cost of service (fuel and maintenance). All posted automatically.',
    moduleLink: { href: '/admin/collections/pos', label: 'Daily collections' },
  },
  {
    key: 'consumer_income',
    title: 'Income from consumer operations',
    kind: 'income',
    description: 'Gross sales less cost of sales and consumer operating expenses.',
    moduleLink: { href: '/admin/collections/pos', label: 'Daily collections' },
  },
  {
    key: 'other_income',
    title: 'Other income',
    kind: 'income',
    description: 'Membership fees, interest from investments and deposits, and miscellaneous income.',
    actions: [mv('income', 'Record other income', 'in', 'Cash received as income in the selected account.')],
  },
  {
    key: 'other_items',
    title: 'Other items - gain (loss)',
    kind: 'income',
    description: 'Gains and losses outside normal operations. Shown below net surplus before other items.',
    actions: [mv('gain', 'Record gain', 'in', 'Cash received as a gain.'), mv('loss', 'Record loss', 'out', 'Cash lost or written off.')],
  },
  {
    key: 'financing_cost',
    title: 'Financing cost',
    kind: 'expense',
    description: 'Interest on borrowings and deposits, and other financing charges.',
    actions: [mv('pay', 'Pay financing cost', 'out', 'Cash paid for interest or charges.')],
  },
  {
    key: 'admin_cost',
    title: 'Administrative cost',
    kind: 'expense',
    description:
      'Administrative expenses by Note 28 category. Operating expenses, payroll and depreciation post here; unmapped categories land in Miscellaneous and appear in the Operations Inbox.',
    moduleLink: { href: '/admin/finance/budget', label: 'Budget & Expenses' },
  },
]

export const NOTE_BY_KEY: Record<string, NoteSpec> = Object.fromEntries(NOTE_SPECS.map((n) => [n.key, n]))
