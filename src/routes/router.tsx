import type { ReactNode } from 'react'
import { createBrowserRouter, Navigate } from 'react-router-dom'
import { AuthLayout } from '@/layouts/AuthLayout'
import { AdminLayout } from '@/layouts/AdminLayout'
import { MemberLayout } from '@/layouts/MemberLayout'
import { ForgotPasswordPage } from '@/features/auth/ForgotPasswordPage'
import { LoginPage } from '@/features/auth/LoginPage'
import { RegisterPage } from '@/features/auth/RegisterPage'
import { PendingApprovalPage } from '@/features/auth/PendingApprovalPage'
import {
  RequireAuth,
  RequireDispatcherRole,
  RequireDriverRole,
  RequireEncoderRole,
  RequireMemberRole,
  RequireStaffRole,
} from '@/features/auth/ProtectedRoute'
import { AdminDashboard } from '@/features/dashboard/AdminDashboard'
import { ApplicationsPage } from '@/features/membership/ApplicationsPage'
import { ContributionsPage } from '@/features/membership/ContributionsPage'
import { MembersPage } from '@/features/membership/MembersPage'
import { MembershipStatusPage } from '@/features/membership/MembershipStatusPage'
import { VehiclesPage } from '@/features/fleet/VehiclesPage'
import { MaintenancePage } from '@/features/fleet/MaintenancePage'
import { FuelExpensePage } from '@/features/fleet/FuelExpensePage'
import { DispatchDashboardPage } from '@/features/dispatch/DispatchDashboardPage'
import { CollectionsPosPage } from '@/features/collections/CollectionsPosPage'
import { LoansDashboardPage } from '@/features/loans/LoansDashboardPage'
import { LoanSubPage } from '@/features/loans/LoanSubPage'
import { AdminProductBalancesPage } from '@/features/loans/AdminProductBalancesPage'
import { FinanceDashboardPage } from '@/features/finance/FinanceDashboardPage'
import { FinanceSubPage } from '@/features/finance/FinanceSubPage'
import { ReportsPage } from '@/features/reports/ReportsPage'
import { SettingsPage } from '@/features/settings/SettingsPage'
import { SettingsSectionPage } from '@/features/settings/SettingsSectionPage'
import { DocumentsPage } from '@/features/documents/DocumentsPage'
import { InventoryPage } from '@/features/inventory/InventoryPage'
import { PayrollPage } from '@/features/payroll/PayrollPage'
import { UsersPage } from '@/features/users/UsersPage'
import { PositionAccessPage } from '@/features/users/PositionAccessPage'
import { MemberDashboard } from '@/features/member/MemberDashboard'
import { MemberSubPage } from '@/features/member/MemberSubPage'
import { ResetPasswordPage } from '@/features/auth/ResetPasswordPage'
import { OperationsLayout } from '@/layouts/OperationsLayout'
import { DriverQrPage } from '@/features/operations/DriverQrPage'
import { DriverHomePage } from '@/features/driver/DriverHomePage'
import { DriverTripsPage } from '@/features/driver/DriverTripsPage'
import { DriverVehiclePage } from '@/features/driver/DriverVehiclePage'
import { DispatcherScannerPage } from '@/features/operations/DispatcherScannerPage'
import { DriversPage } from '@/features/fleet/DriversPage'
import { OperationsInboxPage } from '@/features/operations/OperationsInboxPage'
import {
  CashFlowsPage,
  ChangesInEquityPage,
  FinancialConditionPage,
  OperationsStatementPage,
} from '@/features/operations/StatementPages'
import { NotePage, NotesIndexPage } from '@/features/operations/NotePages'
import { FixedAssetsPage } from '@/features/operations/FixedAssetsPage'
import { PeriodClosePage } from '@/features/operations/PeriodClosePage'
import { SurplusDistributionPage } from '@/features/operations/SurplusDistributionPage'
import { OpeningBalancesPage } from '@/features/operations/OpeningBalancesPage'
import { AccountMapPage } from '@/features/operations/AccountMapPage'
import { EncoderLayout } from '@/layouts/EncoderLayout'
import { EncoderHomePage } from '@/features/encoder/EncoderHomePage'
import { EncodingSheetPage } from '@/features/encoder/EncodingSheetPage'
import { MemberTransactionsPage } from '@/features/encoder/MemberTransactionsPage'
import { ProductBalancesPage } from '@/features/encoder/ProductBalancesPage'
import { FundTransferPage } from '@/features/encoder/FundTransferPage'
import { DriverQrPrintPage } from '@/features/encoder/DriverQrPrintPage'
import { CollectionsReportPage } from '@/features/encoder/CollectionsReportPage'
import { EntriesPage } from '@/features/encoder/EntriesPage'
import { PositionsPage } from '@/features/membership/PositionsPage'
import { UserGuidesPage } from '@/features/guides/UserGuidesPage'

function AdminShell({ children }: { children: ReactNode }) {
  return <AdminLayout>{children}</AdminLayout>
}

export const router = createBrowserRouter([
  { path: '/', element: <Navigate to="/login" replace /> },
  {
    element: <AuthLayout />,
    children: [
      { path: '/login', element: <LoginPage /> },
      { path: '/register', element: <RegisterPage /> },
      { path: '/forgot-password', element: <ForgotPasswordPage /> },
      { path: '/reset-password', element: <ResetPasswordPage /> },
    ],
  },
  {
    element: <RequireAuth />,
    children: [
      { path: '/pending-approval', element: <PendingApprovalPage /> },
      {
        element: <RequireDriverRole />,
        children: [
          {
            // a driver is also a member: same shell as members, with an extra Driver group
            element: <MemberLayout />,
            children: [
              { path: '/driver', element: <DriverHomePage /> },
              { path: '/driver/qr', element: <DriverQrPage /> },
              { path: '/driver/trips', element: <DriverTripsPage /> },
              { path: '/driver/vehicle', element: <DriverVehiclePage /> },
            ],
          },
        ],
      },
      {
        element: <RequireEncoderRole />,
        children: [
          {
            element: <EncoderLayout />,
            children: [
              { path: '/encoder', element: <EncoderHomePage /> },
              { path: '/encoder/collection', element: <EncodingSheetPage kind="receipt" /> },
              { path: '/encoder/disbursement', element: <EncodingSheetPage kind="disbursement" /> },
              { path: '/encoder/members', element: <MemberTransactionsPage /> },
              { path: '/encoder/product-balances', element: <ProductBalancesPage /> },
              { path: '/encoder/transfer', element: <FundTransferPage /> },
              { path: '/encoder/driver-qr', element: <DriverQrPrintPage /> },
              { path: '/encoder/report', element: <CollectionsReportPage /> },
              { path: '/encoder/entries', element: <EntriesPage /> },
              { path: '/encoder/user-guides', element: <UserGuidesPage /> },
            ],
          },
        ],
      },
      {
        element: <RequireDispatcherRole />,
        children: [
          {
            element: <OperationsLayout title="Dispatcher scanner" homeHref="/dispatcher" />,
            children: [{ path: '/dispatcher', element: <DispatcherScannerPage /> }],
          },
        ],
      },
      {
        element: <RequireStaffRole />,
        children: [
          { path: '/admin', element: <AdminShell><AdminDashboard /></AdminShell> },
          { path: '/admin/membership/members', element: <AdminShell><MembersPage /></AdminShell> },
          { path: '/admin/membership/applications', element: <AdminShell><ApplicationsPage /></AdminShell> },
          { path: '/admin/membership/contributions', element: <AdminShell><ContributionsPage /></AdminShell> },
          { path: '/admin/membership/status', element: <AdminShell><MembershipStatusPage /></AdminShell> },
          { path: '/admin/fleet/vehicles', element: <AdminShell><VehiclesPage /></AdminShell> },
          { path: '/admin/fleet/drivers', element: <AdminShell><DriversPage /></AdminShell> },
          { path: '/admin/fleet/maintenance', element: <AdminShell><MaintenancePage /></AdminShell> },
          { path: '/admin/fleet/fuel-expense', element: <AdminShell><FuelExpensePage /></AdminShell> },
          { path: '/admin/fleet/dispatch', element: <AdminShell><DispatchDashboardPage /></AdminShell> },
          { path: '/admin/dispatch', element: <Navigate to="/admin/fleet/dispatch" replace /> },
          { path: '/admin/trips/schedule', element: <Navigate to="/admin/fleet/dispatch" replace /> },
          { path: '/admin/trips/records', element: <Navigate to="/admin/fleet/dispatch" replace /> },
          { path: '/admin/collections/pos', element: <AdminShell><CollectionsPosPage /></AdminShell> },
          { path: '/admin/loans', element: <AdminShell><LoansDashboardPage /></AdminShell> },
          { path: '/admin/loans/product-balances', element: <AdminShell><AdminProductBalancesPage /></AdminShell> },
          { path: '/admin/loans/:section', element: <AdminShell><LoanSubPage /></AdminShell> },
          { path: '/admin/finance', element: <AdminShell><FinanceDashboardPage /></AdminShell> },
          { path: '/admin/finance/:section', element: <AdminShell><FinanceSubPage /></AdminShell> },
          { path: '/admin/reports', element: <AdminShell><ReportsPage /></AdminShell> },
          { path: '/admin/settings', element: <AdminShell><SettingsPage /></AdminShell> },
          { path: '/admin/settings/:slug', element: <AdminShell><SettingsSectionPage /></AdminShell> },
          { path: '/admin/operations', element: <AdminShell><OperationsInboxPage /></AdminShell> },
          { path: '/admin/operations/statements/financial-condition', element: <AdminShell><FinancialConditionPage /></AdminShell> },
          { path: '/admin/operations/statements/operations', element: <AdminShell><OperationsStatementPage /></AdminShell> },
          { path: '/admin/operations/statements/cash-flows', element: <AdminShell><CashFlowsPage /></AdminShell> },
          { path: '/admin/operations/statements/changes-in-equity', element: <AdminShell><ChangesInEquityPage /></AdminShell> },
          { path: '/admin/operations/notes', element: <AdminShell><NotesIndexPage /></AdminShell> },
          { path: '/admin/operations/notes/:noteKey', element: <AdminShell><NotePage /></AdminShell> },
          { path: '/admin/operations/fixed-assets', element: <AdminShell><FixedAssetsPage /></AdminShell> },
          { path: '/admin/operations/period-close', element: <AdminShell><PeriodClosePage /></AdminShell> },
          { path: '/admin/operations/surplus-distribution', element: <AdminShell><SurplusDistributionPage /></AdminShell> },
          { path: '/admin/operations/opening-balances', element: <AdminShell><OpeningBalancesPage /></AdminShell> },
          { path: '/admin/operations/account-map', element: <AdminShell><AccountMapPage /></AdminShell> },
          { path: '/admin/operations/encoder-entries', element: <AdminShell><EntriesPage adminMode /></AdminShell> },
          { path: '/admin/operations/collections-report', element: <AdminShell><CollectionsReportPage /></AdminShell> },
          { path: '/admin/membership/positions', element: <AdminShell><PositionsPage /></AdminShell> },
          { path: '/admin/fleet/driver-qr', element: <AdminShell><DriverQrPrintPage /></AdminShell> },
          { path: '/admin/payroll', element: <AdminShell><PayrollPage /></AdminShell> },
          { path: '/admin/inventory', element: <AdminShell><InventoryPage /></AdminShell> },
          { path: '/admin/documents', element: <AdminShell><DocumentsPage /></AdminShell> },
          { path: '/admin/users', element: <AdminShell><UsersPage /></AdminShell> },
          { path: '/admin/position-access', element: <AdminShell><PositionAccessPage /></AdminShell> },
          { path: '/admin/user-guides', element: <AdminShell><UserGuidesPage /></AdminShell> },
        ],
      },
      {
        element: <RequireMemberRole />,
        children: [
          {
            element: <MemberLayout />,
            children: [
              { path: '/member', element: <MemberDashboard /> },
              { path: '/member/:section', element: <MemberSubPage /> },
            ],
          },
        ],
      },
    ],
  },
  { path: '*', element: <Navigate to="/login" replace /> },
])