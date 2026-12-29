import { describe, expect, it } from 'vitest'
import {
  formatOptionalPeso,
  riceTireExportValues,
  restructuredExportValues,
  regLoanExportValues,
  type SheetExportRow,
} from './loanProductBalances'

describe('loan product balance helpers', () => {
  it('keeps a blank Excel interest cell blank', () => {
    expect(formatOptionalPeso(null)).toBe('—')
    expect(formatOptionalPeso('')).toBe('—')
    expect(formatOptionalPeso(16.8)).toContain('16.80')
  })

  it('exports rice and tire with coffee kept unused', () => {
    const row: SheetExportRow = {
      workbook_name: 'Patricio, Ereberto',
      match_status: 'unmatched',
      member_id: null,
      products: {
        rice: { date_as_written: '3 May 2024', outstanding_amount: 1811.5, excel_interest: 16.8, penalty_memo: null },
        tire: { date_as_written: null, outstanding_amount: null, excel_interest: null, penalty_memo: null },
      },
    }
    const values = riceTireExportValues(row)
    expect(values[0]).toBe('Patricio, Ereberto')
    expect(values[2]).toBe(1811.5)
    expect(values[3]).toBe(16.8)
    expect(values[4]).toBe(1828.3)
    expect(values[11]).toBe('')
    expect(values[12]).toBe(1828.3)
  })

  it('exports restructured interest/penalty as one memo and leaves grocery out of the row total', () => {
    const row: SheetExportRow = {
      workbook_name: 'Ramos, Lorenzo Jr.',
      match_status: 'unmatched',
      member_id: null,
      products: {
        restructured: { date_as_written: '18 November 2018', outstanding_amount: 100, excel_interest: 5, penalty_memo: null },
        cab: { date_as_written: null, outstanding_amount: 35150, excel_interest: null, penalty_memo: null },
        grocery: { date_as_written: null, outstanding_amount: 10, excel_interest: null, penalty_memo: null },
      },
    }
    const values = restructuredExportValues(row)
    expect(values[3]).toBe(5)
    expect(values[9]).toBe(10)
    expect(values[13]).toBe(35255)
  })

  it('exports REG.LOAN documentation and keeps PERJODA on the name row', () => {
    const row: SheetExportRow = {
      workbook_name: 'PERJODA TSC',
      match_status: 'held_special',
      member_id: null,
      products: {
        regular: { date_as_written: '9 September 2024', outstanding_amount: 3155728.55, excel_interest: null, penalty_memo: null },
      },
    }
    const values = regLoanExportValues(row)
    expect(values[0]).toBe('PERJODA TSC')
    expect(values[2]).toBe(3155728.55)
    expect(values[3]).toBe('')
    expect(values[14]).toBe(3155728.55)
  })
})
