-- KAAGAPAY: clean trial/test data only.
-- Paste this whole file into the Supabase SQL Editor and run it once.
-- Nothing in this file touches the live app; it only removes rows entered during testing.
--
-- IMPORTANT: tables that do not exist yet in your database are simply skipped.
-- (For example, fixed_asset_depreciation and fiscal_periods only exist once migration
-- 032 has been run. If a table is missing, this script ignores it instead of failing.)
--
-- What it DELETES (test input):
--   ledger (journal_lines, journal_entries), encoder batches + lines, POS collections + items,
--   contributions, loan applications / loans / schedules / repayments, trip records, dispatches,
--   boarding scans + tokens, fuel, operating expenses, maintenance records, inventory movements,
--   accounts payable / receivable, budgets, payroll runs + items, depreciation schedule,
--   fiscal periods (month locks), membership applications + status history, document rows.
-- What it RESETS to 0 (cached balances that described the deleted test rows):
--   inventory_items.quantity_on_hand, cash_bank_accounts.current_balance,
--   fixed_assets.accumulated_depreciation.
-- What it KEEPS untouched:
--   accounts (auth.users, profiles, user_roles), members, drivers, vehicles, routes, employees,
--   suppliers, POS products, fare types, inventory items/categories, membership and loan types,
--   chart of accounts, account maps, cash funds, encoder categories, system_settings,
--   roles/permissions, officer positions, dispatch locations, fixed-asset register, audit_logs.
--
-- Safety: everything runs in ONE transaction. If anything fails, nothing is deleted.
-- After running, re-enter Opening Balances (Operations -> Opening Balances) and check the
-- Operations Inbox.
-- NOTE: files already uploaded to the member-docs storage bucket are not removed by SQL.
-- If any were uploaded during testing, also empty that bucket in Dashboard -> Storage.

begin;

-- 1. Remove all transactional rows that exist. CASCADE only follows foreign keys from the
--    listed tables (for example journal_lines, trip_records, boarding scans) - it never
--    reaches the kept tables (members, drivers, vehicles, profiles, ...).
do $$
declare
  v_tables text[] := array[
    'journal_lines',
    'journal_entries',
    'encoder_batch_lines',
    'encoder_batches',
    'collection_items',
    'collection_transactions',
    'contributions',
    'loan_repayments',
    'loan_schedules',
    'loans',
    'loan_applications',
    'trip_records',
    'dispatches',
    'dispatch_daily_trips',
    'dispatch_boarding_scans',
    'dispatch_boarding_tokens',
    'fuel_transactions',
    'operating_expenses',
    'maintenance_records',
    'inventory_movements',
    'accounts_payable',
    'accounts_receivable',
    'budgets',
    'payroll_items',
    'payroll_runs',
    'fixed_asset_depreciation',
    'fiscal_periods',
    'membership_applications',
    'membership_status_history',
    'documents'
  ];
  v_existing text[];
  v_t text;
begin
  foreach v_t in array v_tables loop
    if to_regclass('public.' || v_t) is not null then
      v_existing := array_append(v_existing, 'public.' || v_t);
    end if;
  end loop;
  if coalesce(array_length(v_existing, 1), 0) > 0 then
    execute 'truncate table ' || array_to_string(v_existing, ', ') || ' cascade';
  end if;
end
$$;

-- 2. Cached balances that described the now-deleted test rows (each only if the table exists).
do $$
begin
  if to_regclass('public.inventory_items') is not null then
    update public.inventory_items set quantity_on_hand = 0;
  end if;
  if to_regclass('public.cash_bank_accounts') is not null then
    update public.cash_bank_accounts set current_balance = 0;
  end if;
  if to_regclass('public.fixed_assets') is not null then
    update public.fixed_assets set accumulated_depreciation = 0;
  end if;
end
$$;

-- 3. Leave one audit entry so the cleanup itself stays on record.
do $$
begin
  if to_regclass('public.audit_logs') is not null then
    insert into public.audit_logs (actor_id, action, entity_type, metadata)
    values (null, 'trial_data_cleanup', 'system',
            jsonb_build_object('note', 'Trial/test transactional data removed; accounts and master data kept.'));
  end if;
end
$$;

commit;

-- Verification (core tables that always exist): every value should be 0.
select
  (select count(*) from public.journal_entries)          as journal_entries,
  (select count(*) from public.journal_lines)            as journal_lines,
  (select count(*) from public.collection_transactions)  as collection_transactions,
  (select count(*) from public.contributions)            as contributions,
  (select count(*) from public.loans)                    as loans,
  (select count(*) from public.dispatches)               as dispatches,
  (select count(*) from public.fuel_transactions)        as fuel_transactions,
  (select count(*) from public.payroll_runs)             as payroll_runs;

-- Optional features: encoder sheets and month locks only exist once 032/034 have been run.
do $$
declare n bigint;
begin
  if to_regclass('public.encoder_batches') is not null then
    select count(*) into n from public.encoder_batches;
    raise notice 'encoder_batches remaining: %', n;
  end if;
  if to_regclass('public.fiscal_periods') is not null then
    select count(*) into n from public.fiscal_periods;
    raise notice 'fiscal_periods remaining: %', n;
  end if;
end
$$;

-- What was kept (sanity check): these counts should be unchanged from before.
select
  (select count(*) from public.profiles)                 as accounts_kept,
  (select count(*) from public.members)                  as members_kept,
  (select count(*) from public.drivers)                  as drivers_kept,
  (select count(*) from public.vehicles)                 as vehicles_kept,
  (select count(*) from public.chart_of_accounts)        as chart_of_accounts_kept,
  (select count(*) from public.system_settings)          as settings_kept;
