# KAAGAPAY Supabase migrations

Execute SQL files in `migrations/` **in numeric order** using the Supabase SQL Editor.

## Order

1. `001_extensions_profiles.sql`
2. `002_rbac.sql`
3. `003_membership.sql`
4. `004_transport.sql`
5. `005_dispatch.sql`
6. `006_collections.sql`
7. `007_accounting.sql`
8. `008_loans.sql`
9. `009_admin_modules.sql`
10. `010_settings_audit.sql`
11. `011_rls.sql`
12. `012_rpc.sql`
13. `013_storage.sql`
14. `014_seed_dev.sql` (development only)
15. `015_rls_transport_fuel.sql` (fleet RLS + restrict `bootstrap_admin` RPC from app clients)
16. `016_rls_staff_grants.sql` (**required** — staff RLS policies + RPC grants)
17. `017_collection_verified_gl.sql` (GL post only when digital payment verified; dev driver seed)
18. `018_membership_loan_rpcs.sql` (`record_contribution`, `approve_loan_application`, `record_loan_repayment`)
19. `019_rls_loan_repayments_members.sql` (loan schedule/repayment RLS, member profile update)
20. `020_settings_rls.sql` (system_settings, audit_logs, fare/membership types, RBAC read)
21. `021_admin_modules_rls.sql` (payroll, inventory, documents staff policies)
22. `022_registration_application_rpc.sql` (public registration + `submit_membership_application` RPC)
23. `023_member_loan_application_rpc.sql` (`submit_loan_application` RPC + loan type read RLS)
24. `024_loan_application_rate_from_type.sql` (member applications use admin loan-type rate only)
25. `025_operations_finance_enhancements.sql` (POS products table, loan due dates, payroll/docs columns, inventory RPC)
26. `026_clear_pos_product_seed.sql` (optional — remove demo POS products if 025 was run with older seed)
27. `027_loan_types_staff_rls.sql` (staff create/update loan types)
28. `028_driver_dispatcher_user_types.sql` (**run alone first** — adds `driver` / `dispatcher` enum values)
29. `028_driver_dispatcher_qr.sql` (run as a **second, separate query** — driver & dispatcher logins, boarding QR, scan counting)
30. `029_coop_chart_of_accounts.sql` (cooperative chart of accounts with statement/note/cash-flow metadata, `gl_account_map`, expense and contribution category mapping, financial settings defaults)
31. `030_posting_engine.sql` (single ledger writer `post_ledger_entry`, fiscal-period locks, and posting RPCs for collections, contributions, loans, fuel, expenses, maintenance, payroll, inventory, payables, cash movements, opening balances)
32. `031_statement_functions.sql` (`fs_account_balances`, `trial_balance`, `note_ledger`, member subledger functions)
33. `032_period_close_automation.sql` (fixed assets and depreciation, loan reclassification and provisioning, month-end and year-end close, surplus distribution, `operations_exceptions` inbox)

34. `033_encoder_user_type.sql` (**run alone first** — adds the `encoder` enum value)
35. `034_encoder_positions_qr.sql` (run as a **second, separate query** — encoder role and daily books, cash funds, encoder categories, member withdrawals, loan release deductions, officers and positions, permanent driver QR, and a security fix that stops users from editing their own account type)

36. `035_dispatch_locations_driver_portal.sql` (run as its own query after 034 — Cavite locations list plus typed origin/destination on dispatches, drivers found through their linked member, driver read access to their vehicle and its service history, and "Create driver profile" for a login set to driver)
37. `036_position_access.sql` (run as its own query after 035 — per-position Admin Portal module access matrix with CDA/Financial Expert segregation-of-duties defaults, audited toggle RPC, and `my_position_access()`)
38. `037_standing_dispatch_daily_trips.sql` (run as its own query after 035/036 — standing dispatches without scheduled departure, `dispatch_daily_trips` daily counter per QR scan, date-range summary, manual trip count editing for Admin/Dispatcher, and Admin-only dispatch deletion)
39. `038_loan_product_balances.sql` (run as its own query after 037 — 30 November 2026 outstanding product-balance tables, match/add/correct functions, and admin totals. Does not load Excel rows, does not post payments, and does not change `approve_loan_application` or `record_loan_repayment`)

Run 028 (both parts) first, then 029 → 032 in order, then 033, 034, 035, 036, 037 and 038, each as its own query. After 032: set up staff/dispatcher/driver accounts, enter opening balances under **Operations → Opening Balances** (tag member lines so member balances start correctly), and set provision and payroll rates under **Settings**. See `docs/FINANCIAL_EXPERT.md` for the accounting rules behind these files.

### Not sure what is already in your database?

Run `diagnose_029_034.sql` in the SQL Editor. It only reads, and lists which of 029-034 are present. Typical reasons the Operations Inbox shows “Could not find the function public.operations_exceptions”:

- 032 was never run, or stopped part-way (a failed query rolls back everything in it, so the function is simply absent). Run 029 → 032 in order and read each result for an error.
- All of them ran but the API still has the old list of functions. Run `notify pgrst, 'reload schema';`.

## Cleaning trial / test data

`cleanup_trial_data.sql` (next to this README) removes only the rows entered during testing: journal entries and lines, encoder batches, POS collections, contributions, loans and repayments, dispatches and trip records, boarding scans, fuel, expenses, maintenance, inventory movements, payables, budgets, payroll, depreciation schedules, month locks, membership applications and document rows. Cached balances that described those rows (inventory quantities, cash balances, accumulated depreciation) are reset to 0.

It keeps everything that is not trial input: login accounts, members, drivers, vehicles, employees, chart of accounts, account maps, settings, officer positions, dispatch locations, and the audit log. It runs in a single transaction and leaves one `trial_data_cleanup` audit entry. After running it, re-enter Opening Balances, set the provision / payroll rates in Settings, and check the Operations Inbox. Uploaded files in the `member-docs` storage bucket are not deleted by SQL — empty that bucket in Dashboard → Storage if any were uploaded during testing.

## Local SQL checks

`npx vitest run supabase/tests` applies every migration to a throw-away in-memory Postgres and tests the money, access and QR rules, including `cleanup_trial_data.sql`. It does not touch your Supabase project.

## If a migration says “relation already exists”

That migration (or part of it) already ran. Options:

1. **Re-run the updated file** — `006_collections.sql` now uses `CREATE TABLE IF NOT EXISTS` and can be run again safely.
2. **Skip that file** and continue with the next number (`007`, `008`, …).
3. In SQL Editor, check what exists:

```sql
select tablename from pg_tables
where schemaname = 'public'
  and tablename in ('collection_transactions', 'collection_items', 'fare_types')
order by 1;
```

If all three exist, skip `006` and run `007` onward.

## Bootstrap super admin

After a staff user signs up or is invited in Supabase Auth:

```sql
select public.bootstrap_admin('YOUR_AUTH_USER_UUID');
```

Assign additional roles in `user_roles` as needed.

## Environment

Copy `.env.example` to `.env` and set:

- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_ANON_KEY`

Never expose the service role key in the frontend.