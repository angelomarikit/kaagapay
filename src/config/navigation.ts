import type { LucideIcon } from 'lucide-react'
import {
  BarChart3,
  BookOpen,
  Bus,
  Calculator,
  ClipboardCheck,
  Coins,
  FileText,
  Fuel,
  Gauge,
  HandCoins,
  LayoutDashboard,
  Package,
  QrCode,
  Route,
  Settings,
  Shield,
  ShieldCheck,
  Truck,
  Users,
  Wallet,
  Wrench,
} from 'lucide-react'
import { NOTE_SPECS } from '@/lib/fsConfig'

export type NavItem = {
  title: string
  href?: string
  icon?: LucideIcon
  children?: NavItem[]
}

export const adminNavigation: NavItem[] = [
  { title: 'Dashboard', href: '/admin', icon: LayoutDashboard },
  {
    title: 'Membership',
    icon: Users,
    children: [
      { title: 'Members', href: '/admin/membership/members' },
      { title: 'Membership Applications', href: '/admin/membership/applications' },
      { title: 'Contributions', href: '/admin/membership/contributions' },
      { title: 'Membership Status', href: '/admin/membership/status' },
      { title: 'Officers & Positions', href: '/admin/membership/positions' },
    ],
  },
  {
    title: 'Transport & Fleet',
    icon: Bus,
    children: [
      { title: 'Fleet Management', href: '/admin/fleet/vehicles' },
      { title: 'Drivers', href: '/admin/fleet/drivers' },
      { title: 'Driver QR Codes', href: '/admin/fleet/driver-qr' },
      { title: 'Dispatch & Trips', href: '/admin/fleet/dispatch' },
      { title: 'Maintenance', href: '/admin/fleet/maintenance' },
      { title: 'Fuel & Expense', href: '/admin/fleet/fuel-expense' },
    ],
  },
  { title: 'Daily Collections', href: '/admin/collections/pos', icon: HandCoins },
  {
    title: 'Loans & Financing',
    icon: Wallet,
    children: [
      { title: 'Loan Dashboard', href: '/admin/loans' },
      { title: 'Product Balances', href: '/admin/loans/product-balances' },
      { title: 'Loan Applications', href: '/admin/loans/applications' },
      { title: 'Active Loans', href: '/admin/loans/active' },
      { title: 'Repayments', href: '/admin/loans/repayments' },
      { title: 'Loan Types & Terms', href: '/admin/loans/types' },
      { title: 'Reports', href: '/admin/loans/reports' },
    ],
  },
  {
    title: 'Accounting & Finance',
    icon: Calculator,
    children: [
      { title: 'Finance Dashboard', href: '/admin/finance' },
      { title: 'General Ledger', href: '/admin/finance/general-ledger' },
      { title: 'Accounts Payable', href: '/admin/finance/accounts-payable' },
      { title: 'Accounts Receivable', href: '/admin/finance/accounts-receivable' },
      { title: 'Cash & Bank', href: '/admin/finance/cash-bank' },
      { title: 'Financial Reports', href: '/admin/finance/reports' },
      { title: 'Budget & Expenses', href: '/admin/finance/budget' },
    ],
  },
  {
    title: 'Operations',
    icon: ClipboardCheck,
    children: [
      { title: 'Operations Inbox', href: '/admin/operations' },
      { title: 'Encoder Entries', href: '/admin/operations/encoder-entries' },
      { title: 'Collections & Disbursements', href: '/admin/operations/collections-report' },
      {
        title: 'Financial Statements',
        children: [
          { title: 'Financial Condition', href: '/admin/operations/statements/financial-condition' },
          { title: 'Operations', href: '/admin/operations/statements/operations' },
          { title: 'Cash Flows', href: '/admin/operations/statements/cash-flows' },
          { title: 'Changes in Equity', href: '/admin/operations/statements/changes-in-equity' },
        ],
      },
      {
        title: 'Notes to Statements',
        children: [
          { title: 'All notes', href: '/admin/operations/notes' },
          ...NOTE_SPECS.map((n) => ({ title: n.title, href: `/admin/operations/notes/${n.key}` })),
        ],
      },
      { title: 'Fixed Assets', href: '/admin/operations/fixed-assets' },
      { title: 'Period Close', href: '/admin/operations/period-close' },
      { title: 'Surplus Distribution', href: '/admin/operations/surplus-distribution' },
      { title: 'Opening Balances', href: '/admin/operations/opening-balances' },
      { title: 'Account Map', href: '/admin/operations/account-map' },
    ],
  },
  { title: 'Payroll & Benefits', href: '/admin/payroll', icon: Coins },
  { title: 'Inventory Management', href: '/admin/inventory', icon: Package },
  { title: 'Document Management', href: '/admin/documents', icon: FileText },
  { title: 'Reports & Analytics', href: '/admin/reports', icon: BarChart3 },
  { title: 'User & Access Management', href: '/admin/users', icon: Shield },
  { title: 'Officer & Position Access', href: '/admin/position-access', icon: ShieldCheck },
  { title: 'User Guides', href: '/admin/user-guides', icon: BookOpen },
  { title: 'Settings', href: '/admin/settings', icon: Settings },
]

export const memberNavigation: NavItem[] = [
  { title: 'Dashboard', href: '/member', icon: LayoutDashboard },
  { title: 'My Account', href: '/member/account', icon: Users },
  { title: 'Loans', href: '/member/loans', icon: Wallet },
  { title: 'Savings', href: '/member/savings', icon: Coins },
  { title: 'Transactions', href: '/member/transactions', icon: HandCoins },
  { title: 'Statements', href: '/member/statements', icon: FileText },
  { title: 'Services', href: '/member/services', icon: Bus },
  { title: 'Settings', href: '/member/settings', icon: Settings },
]

/** Extra pages for drivers, shown above the normal member pages */
export const driverNavigation: NavItem[] = [
  { title: 'Driver Home', href: '/driver', icon: Gauge },
  { title: 'My Trip QR', href: '/driver/qr', icon: QrCode },
  { title: 'My Trips', href: '/driver/trips', icon: Route },
  { title: 'My Vehicle', href: '/driver/vehicle', icon: Truck },
]

export const fleetIcons = { maintenance: Wrench, fuel: Fuel }