/**
 * Role-based module access for cooperative officers and positions.
 * Mirrors the 12 module keys in migration 036 (`position_module_access`).
 */

export const ACCESS_MODULES = [
  { key: 'dashboard', label: 'Dashboard', shortLabel: 'Dashboard', description: 'Executive KPI overview' },
  { key: 'membership', label: 'Membership', shortLabel: 'Members', description: 'Members, applications, contributions, officers' },
  { key: 'fleet', label: 'Transport & Fleet', shortLabel: 'Fleet', description: 'Vehicles, drivers, QR codes, dispatch, fuel, maintenance' },
  { key: 'collections', label: 'Daily Collections', shortLabel: 'POS', description: 'Point-of-sale fare & sales collections' },
  { key: 'loans', label: 'Loans & Financing', shortLabel: 'Loans', description: 'Loan applications, approvals, repayments & terms' },
  { key: 'finance', label: 'Accounting & Finance', shortLabel: 'Finance', description: 'General ledger, AP, AR, cash & bank, budget' },
  { key: 'operations', label: 'Operations & Statements', shortLabel: 'Operations', description: 'Inbox, 4 financial statements, notes, period close, surplus' },
  { key: 'payroll', label: 'Payroll & Benefits', shortLabel: 'Payroll', description: 'Employees, payroll drafts & approvals' },
  { key: 'inventory', label: 'Inventory', shortLabel: 'Inventory', description: 'Stock items, receiving & issuing' },
  { key: 'documents', label: 'Documents', shortLabel: 'Docs', description: 'Cooperative documents & files' },
  { key: 'reports', label: 'Reports & Analytics', shortLabel: 'Reports', description: 'Ledger-backed summary reports' },
  { key: 'admin_settings', label: 'Users & Settings', shortLabel: 'Admin', description: 'User accounts, position access & system settings' },
] as const

export type AccessModuleKey = (typeof ACCESS_MODULES)[number]['key']

export const ALL_MODULE_KEYS: AccessModuleKey[] = ACCESS_MODULES.map((m) => m.key)

/** Financial Expert rationale shown to admins so they understand why each role has its recommended defaults. */
export const FINANCIAL_EXPERT_NOTES: Record<string, string> = {
  BOD_CHAIR: 'Strategic oversight, statements & reports; segregated from daily cash handling.',
  BOD_VICE: 'Acts for Chairperson; same oversight access without daily posting.',
  BOD_DIRECTOR: 'Board oversight of membership, statements & reports.',
  BOD_SECRETARY: 'Keeps Board minutes, membership records & official documents.',
  BOD_TREASURER: 'Funds custodianship: collections, loans, finance, statements & reports.',
  AUD_CHAIR: 'Independent audit review across books, loans & statements; no admin/settings control.',
  AUD_MEMBER: 'Independent audit review; segregated from operational & system settings.',
  ELEC_CHAIR: 'Member roster & election documents only.',
  ELEC_MEMBER: 'Member roster & election documents only.',
  ETH_CHAIR: 'Member standing & ethics documents only.',
  ETH_MEMBER: 'Member standing & ethics documents only.',
  MED_CHAIR: 'Member records & mediation case documents.',
  MED_MEMBER: 'Member records & mediation case documents.',
  CRED_CHAIR: 'Evaluates loan applications, member standing & loan reports.',
  CRED_MEMBER: 'Reviews loan applications & credit reports.',
  EDU_CHAIR: 'Member education planning, CETF reports & training documents.',
  EDU_MEMBER: 'Member education & training documents.',
  GAD_CHAIR: 'Gender & development programs, member roster & reports.',
  GAD_MEMBER: 'Gender & development documents & reports.',
  MGR_GENERAL: 'Runs all daily operations; Admin Settings stays with System Admin unless granted.',
  MGR_BOOKKEEPER: 'Books, statements, payroll & inventory; segregated from cashiering & loan approval.',
  MGR_CASHIER: 'POS collections, contributions, loan repayments & cash/bank; segregated from ledger close.',
  MGR_LOAN: 'Loan applications, active loans, repayments & member lookup.',
  MGR_MEMBERSHIP: 'Members, applications, status & member documents.',
  MGR_ENCODER: 'Uses the dedicated Encoder Desk; optional POS/docs visibility if also staff.',
  MGR_DISPATCHER: 'Uses the dedicated Dispatcher Scanner; optional Fleet visibility if also staff.',
}

/** Map an admin route path to the module key that governs it. Returns null for routes open to all admin users (e.g. User Guides). */
export function moduleForAdminPath(pathname: string): AccessModuleKey | null {
  if (pathname === '/admin' || pathname === '/admin/') return 'dashboard'
  if (pathname.startsWith('/admin/user-guides')) return null
  if (pathname.startsWith('/admin/membership')) return 'membership'
  if (pathname.startsWith('/admin/fleet') || pathname.startsWith('/admin/dispatch') || pathname.startsWith('/admin/trips')) return 'fleet'
  if (pathname.startsWith('/admin/collections')) return 'collections'
  if (pathname.startsWith('/admin/loans')) return 'loans'
  if (pathname.startsWith('/admin/finance')) return 'finance'
  if (pathname.startsWith('/admin/operations')) return 'operations'
  if (pathname.startsWith('/admin/payroll')) return 'payroll'
  if (pathname.startsWith('/admin/inventory')) return 'inventory'
  if (pathname.startsWith('/admin/documents')) return 'documents'
  if (pathname.startsWith('/admin/reports')) return 'reports'
  if (pathname.startsWith('/admin/users') || pathname.startsWith('/admin/settings') || pathname.startsWith('/admin/position-access')) {
    return 'admin_settings'
  }
  return 'dashboard'
}

/** First admin path the user is allowed to open (used when redirecting away from a restricted module). */
export function firstAllowedAdminPath(allowed: Set<AccessModuleKey>): string {
  const order: [AccessModuleKey, string][] = [
    ['dashboard', '/admin'],
    ['membership', '/admin/membership/members'],
    ['fleet', '/admin/fleet/dispatch'],
    ['collections', '/admin/collections/pos'],
    ['loans', '/admin/loans'],
    ['finance', '/admin/finance'],
    ['operations', '/admin/operations'],
    ['payroll', '/admin/payroll'],
    ['inventory', '/admin/inventory'],
    ['documents', '/admin/documents'],
    ['reports', '/admin/reports'],
    ['admin_settings', '/admin/users'],
  ]
  for (const [key, path] of order) {
    if (allowed.has(key)) return path
  }
  return '/admin/user-guides'
}
