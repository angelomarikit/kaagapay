import { describe, expect, it } from 'vitest'
import { bodyLabel, isCurrentTerm, seatsLeft } from '@/lib/positions'

describe('positions', () => {
  it('a term is current until ended or past its planned end', () => {
    expect(isCurrentTerm({ ended_on: null, term_end: null }, '2026-12-03')).toBe(true)
    expect(isCurrentTerm({ ended_on: null, term_end: '2026-12-03' }, '2026-12-03')).toBe(true)
    expect(isCurrentTerm({ ended_on: null, term_end: '2026-12-02' }, '2026-12-03')).toBe(false)
    expect(isCurrentTerm({ ended_on: '2026-01-01', term_end: null }, '2026-12-03')).toBe(false)
  })
  it('counts seats', () => {
    expect(seatsLeft({ max_holders: 1 }, 1)).toBe(0)
    expect(seatsLeft({ max_holders: 1 }, 0)).toBe(1)
    expect(seatsLeft({ max_holders: null }, 9)).toBeNull()
  })
  it('names committees', () => {
    expect(bodyLabel('audit')).toBe('Audit Committee')
    expect(bodyLabel('other')).toBe('other')
  })
})
