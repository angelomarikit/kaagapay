-- KAAGAPAY: which of migrations 028-035 are really in this database?
-- Paste this whole file into the Supabase SQL Editor and run it. It only reads; it changes nothing.
-- Every row with present = false belongs to a migration that has NOT been applied (or failed part-way).
-- Run the lowest-numbered migration that shows false first, then the ones after it, in order.
-- 033 must be run alone, before 034.

with checks (migration, object, present) as (
  values
    ('028a', 'user_type value driver',         exists (select 1 from pg_enum e join pg_type t on t.oid = e.enumtypid where t.typname = 'user_type' and e.enumlabel = 'driver')),
    ('028a', 'user_type value dispatcher',     exists (select 1 from pg_enum e join pg_type t on t.oid = e.enumtypid where t.typname = 'user_type' and e.enumlabel = 'dispatcher')),
    ('028b', 'column drivers.user_id',         exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'drivers' and column_name = 'user_id')),
    ('028b', 'function is_dispatcher',         to_regprocedure('public.is_dispatcher()') is not null),
    ('028b', 'function is_driver',             to_regprocedure('public.is_driver()') is not null),
    ('028b', 'table dispatch_boarding_scans',  to_regclass('public.dispatch_boarding_scans') is not null),
    ('029', 'table gl_account_map',            to_regclass('public.gl_account_map') is not null),
    ('029', 'table expense_category_map',      to_regclass('public.expense_category_map') is not null),
    ('029', 'function gl_account',             exists (select 1 from pg_proc where proname = 'gl_account' and pronamespace = 'public'::regnamespace)),
    ('030', 'function post_ledger_entry',      exists (select 1 from pg_proc where proname = 'post_ledger_entry' and pronamespace = 'public'::regnamespace)),
    ('030', 'function record_contribution',    exists (select 1 from pg_proc where proname = 'record_contribution' and pronamespace = 'public'::regnamespace)),
    ('031', 'function fs_account_balances',    exists (select 1 from pg_proc where proname = 'fs_account_balances' and pronamespace = 'public'::regnamespace)),
    ('031', 'function trial_balance',          exists (select 1 from pg_proc where proname = 'trial_balance' and pronamespace = 'public'::regnamespace)),
    ('032', 'table fiscal_periods',            to_regclass('public.fiscal_periods') is not null),
    ('032', 'function operations_exceptions',  to_regprocedure('public.operations_exceptions()') is not null),
    ('033', 'user_type value encoder',         exists (select 1 from pg_enum e join pg_type t on t.oid = e.enumtypid where t.typname = 'user_type' and e.enumlabel = 'encoder')),
    ('034', 'table encoder_batches',           to_regclass('public.encoder_batches') is not null),
    ('034', 'function post_encoder_batch',     exists (select 1 from pg_proc where proname = 'post_encoder_batch' and pronamespace = 'public'::regnamespace)),
    ('034', 'function scan_driver_qr',         exists (select 1 from pg_proc where proname = 'scan_driver_qr' and pronamespace = 'public'::regnamespace)),
    ('034', 'table member_positions',          to_regclass('public.member_positions') is not null),
    ('035', 'table dispatch_locations',        to_regclass('public.dispatch_locations') is not null),
    ('035', 'function create_driver_for_login', to_regprocedure('public.create_driver_for_login(uuid,text,text)') is not null),
    ('036', 'table position_module_access',     to_regclass('public.position_module_access') is not null),
    ('036', 'function my_position_access',      to_regprocedure('public.my_position_access()') is not null),
    ('037', 'table dispatch_daily_trips',       to_regclass('public.dispatch_daily_trips') is not null),
    ('037', 'function dispatch_trip_summary',   to_regprocedure('public.dispatch_trip_summary(date,date)') is not null),
    ('037', 'function set_dispatch_daily_trips',to_regprocedure('public.set_dispatch_daily_trips(uuid,date,integer,text)') is not null),
    ('037', 'function delete_dispatch',         to_regprocedure('public.delete_dispatch(uuid)') is not null)
)
select migration, object, present
from checks
order by migration, object;

-- If everything above is true but the app still says "Could not find the function ... in the schema cache",
-- the API only needs to refresh its list of functions:
notify pgrst, 'reload schema';
