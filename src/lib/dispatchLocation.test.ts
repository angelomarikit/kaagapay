import { describe, expect, it } from 'vitest'
import { CAVITE_LOCATIONS, formatDispatchRoute, mergeLocations } from './dispatchLocation'

describe('dispatch locations', () => {
  it('lists the 23 cities and municipalities of Cavite', () => {
    expect(new Set(CAVITE_LOCATIONS).size).toBe(23)
  })

  it('formats origin and destination, falling back to the saved route', () => {
    expect(formatDispatchRoute({ origin: 'Imus', destination: 'Tagaytay' })).toBe('Imus → Tagaytay')
    expect(formatDispatchRoute({ origin: 'Imus' })).toBe('From Imus')
    expect(formatDispatchRoute({ destination: 'Naic' })).toBe('To Naic')
    expect(formatDispatchRoute({ routes: { name: 'Imus–Bacoor' } })).toBe('Imus–Bacoor')
    expect(formatDispatchRoute({})).toBe('—')
  })

  it('merges database and built-in locations without duplicates', () => {
    const merged = mergeLocations(['imus', 'Purok 5, Silang', '  '])
    expect(merged.filter((x) => x.toLowerCase() === 'imus')).toHaveLength(1)
    expect(merged).toContain('Purok 5, Silang')
    expect(merged.length).toBe(24)
  })
})
