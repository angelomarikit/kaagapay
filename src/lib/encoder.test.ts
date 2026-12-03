import { describe, expect, it } from 'vitest'
import {
  buildBatchLines,
  buildMonthlyGrid,
  centsToAmountString,
  formatCents,
  groupCategories,
  parseAmountToCents,
  todayInManila,
  type CashFund,
  type EncoderCategory,
} from '@/lib/encoder'

const funds: CashFund[] = [
  { code: 'BUTAW', name: 'Butaw', sort_order: 1, is_active: true },
  { code: 'SALES', name: 'Sales', sort_order: 3, is_active: true },
]

const cat = (over: Partial<EncoderCategory> & Pick<EncoderCategory, 'id' | 'code'>): EncoderCategory => ({
  kind: 'receipt',
  name: over.code,
  section: 'Service income',
  fund_code: 'BUTAW',
  entry_mode: 'direct',
  module_hint: null,
  confirmed: true,
  sort_order: 0,
  is_active: true,
  account_id: 'acct',
  ...over,
})

describe('amount parsing', () => {
  it('reads what people type', () => {
    expect(parseAmountToCents('1,500')).toBe(150000)
    expect(parseAmountToCents('1500.5')).toBe(150050)
    expect(parseAmountToCents('₱ 0.07')).toBe(7)
    expect(parseAmountToCents('')).toBe(0)
  })
  it('rejects junk and over-precise amounts', () => {
    expect(parseAmountToCents('abc')).toBeNull()
    expect(parseAmountToCents('1.234')).toBeNull()
    expect(parseAmountToCents('-5')).toBeNull()
  })
  it('formats cents without float drift', () => {
    expect(centsToAmountString(150050)).toBe('1500.50')
    expect(formatCents(123456789)).toBe('1,234,567.89')
    expect(centsToAmountString(7)).toBe('0.07')
  })
})

describe('batch lines', () => {
  it('skips blank rows and totals exactly', () => {
    const r = buildBatchLines({
      a: { amount: '0.10' },
      b: { amount: '0.20', remarks: ' pump ' },
      c: { amount: '' },
    })
    expect(r.invalidCategoryId).toBeNull()
    expect(r.totalCents).toBe(30)
    expect(r.lines).toEqual([
      { category_id: 'a', amount: '0.10' },
      { category_id: 'b', amount: '0.20', remarks: 'pump' },
    ])
  })
  it('reports the first unusable row', () => {
    expect(buildBatchLines({ a: { amount: '5' }, b: { amount: 'x' } }).invalidCategoryId).toBe('b')
  })
})

describe('grouping and the monthly grid', () => {
  const categories = [
    cat({ id: '1', code: 'R-A', sort_order: 20, fund_code: 'SALES', section: 'Sales' }),
    cat({ id: '2', code: 'R-B', sort_order: 10 }),
    cat({ id: '3', code: 'R-C', sort_order: 30 }),
    cat({ id: '4', code: 'D-X', kind: 'disbursement', sort_order: 10 }),
  ]

  it('orders by fund then by workbook order', () => {
    const groups = groupCategories(categories.filter((c) => c.kind === 'receipt'), funds)
    expect(groups.map((g) => [g.fund_code, g.categories.map((c) => c.code)])).toEqual([
      ['BUTAW', ['R-B', 'R-C']],
      ['SALES', ['R-A']],
    ])
  })

  it('adds months and sections in cents', () => {
    const grid = buildMonthlyGrid('receipt', categories, funds, [
      { category_id: '2', month: 1, amount: '0.10' },
      { category_id: '2', month: 1, amount: 0.2 },
      { category_id: '3', month: 12, amount: '100.00' },
      { category_id: '1', month: 6, amount: '5.55' },
      { category_id: '4', month: 1, amount: '999' }, // disbursement row never leaks into receipts
    ])
    expect(grid.months[0]).toBe(30)
    expect(grid.months[11]).toBe(10000)
    expect(grid.totalCents).toBe(30 + 10000 + 555)
    expect(grid.sections[0].totalCents).toBe(10030)
  })
})

describe('dates', () => {
  it('uses the Manila calendar day', () => {
    expect(todayInManila(new Date('2026-12-03T17:00:00Z'))).toBe('2026-12-04')
    expect(todayInManila(new Date('2026-12-03T15:59:00Z'))).toBe('2026-12-03')
  })
})
