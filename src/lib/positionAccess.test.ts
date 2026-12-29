import { describe, expect, it } from 'vitest'
import { ALL_MODULE_KEYS, firstAllowedAdminPath, moduleForAdminPath } from './positionAccess'

describe('position access mapping', () => {
  it('maps every admin section to its governing module key', () => {
    expect(moduleForAdminPath('/admin')).toBe('dashboard')
    expect(moduleForAdminPath('/admin/membership/members')).toBe('membership')
    expect(moduleForAdminPath('/admin/fleet/dispatch')).toBe('fleet')
    expect(moduleForAdminPath('/admin/collections/pos')).toBe('collections')
    expect(moduleForAdminPath('/admin/loans/applications')).toBe('loans')
    expect(moduleForAdminPath('/admin/loans/product-balances')).toBe('loans')
    expect(moduleForAdminPath('/admin/finance/general-ledger')).toBe('finance')
    expect(moduleForAdminPath('/admin/operations/period-close')).toBe('operations')
    expect(moduleForAdminPath('/admin/payroll')).toBe('payroll')
    expect(moduleForAdminPath('/admin/inventory')).toBe('inventory')
    expect(moduleForAdminPath('/admin/documents')).toBe('documents')
    expect(moduleForAdminPath('/admin/reports')).toBe('reports')
    expect(moduleForAdminPath('/admin/users')).toBe('admin_settings')
    expect(moduleForAdminPath('/admin/settings')).toBe('admin_settings')
    expect(moduleForAdminPath('/admin/position-access')).toBe('admin_settings')
    expect(moduleForAdminPath('/admin/user-guides')).toBeNull()
  })

  it('picks the first allowed admin landing path', () => {
    expect(firstAllowedAdminPath(new Set(['loans', 'reports']))).toBe('/admin/loans')
    expect(firstAllowedAdminPath(new Set(['fleet']))).toBe('/admin/fleet/dispatch')
    expect(firstAllowedAdminPath(new Set())).toBe('/admin/user-guides')
    expect(ALL_MODULE_KEYS).toHaveLength(12)
  })
})
