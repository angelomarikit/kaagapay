-- 034: Encoder role and the cooperative's daily books, member positions, permanent driver QR.
-- Requires 029-032 and 033 (run 033 alone first). Safe to re-run.
--
--  1. Encoder access helpers (is_encoder, can_encode)
--  2. Cash funds ("pockets": Butaw, C-Share, Sales, P5, Savings, K-Unit, FEA, Maybank)
--  3. Encoder categories seeded from DAILY-COLLECTION-REPORT.xlsx and CASH-DISBURSEMENT-EXPENSES.xlsx
--  4. Encoder batches: Daily Collection Report, Cash Disbursement, fund transfers (posted through post_ledger_entry)
--  5. Member withdrawals, loan release deductions (paid-up and savings)
--  6. Officers and positions of a cooperative, assigned to members
--  7. Permanent driver QR (printed on paper) and the dispatcher scan that resolves the driver's trip

-- ---------------------------------------------------------------------------
-- 1. Access helpers
-- ---------------------------------------------------------------------------
create or replace function public.is_encoder()
returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.user_type = 'encoder' and p.is_active = true
  );
$$;

create or replace function public.can_encode()
returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_staff() or public.is_encoder();
$$;

grant execute on function public.is_encoder() to authenticated;
grant execute on function public.can_encode() to authenticated;

insert into public.roles (code, name, description) values
  ('encoder', 'Encoder', 'Encodes daily collections, disbursements and member transactions; prints driver QR codes')
on conflict (code) do update set name = excluded.name, description = excluded.description;

-- Encoders may use the member-facing posting functions (they stay period-locked and ledger-checked).
-- record_contribution also becomes idempotent: the form sends client_request_id and a double click cannot post twice.
do $$
declare
  d text;
  r record;
begin
  for r in
    select p.oid, p.proname
    from pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and p.proname in ('record_contribution', 'record_loan_repayment')
  loop
    d := pg_get_functiondef(r.oid);
    d := regexp_replace(d, 'if not public\.is_staff\(\) then raise exception ''Unauthorized''; end if;',
                           'if not public.can_encode() then raise exception ''Unauthorized''; end if;');
    if r.proname = 'record_contribution' and position('client_request_id' in d) = 0 then
      d := regexp_replace(d, 'insert into public\.contributions \(member_id,', 'insert into public.contributions (id, member_id,');
      d := regexp_replace(d, 'values \(v_member,',
                             'values (coalesce(nullif(payload->>''client_request_id'', '''')::uuid, gen_random_uuid()), v_member,');
      d := regexp_replace(d, 'v_amt := \(payload->>''amount''\)::numeric;',
        'if nullif(payload->>''client_request_id'', '''') is not null then
    select c.id, c.journal_entry_id into v_id, v_journal from public.contributions c
    where c.id = (payload->>''client_request_id'')::uuid;
    if v_id is not null then
      return jsonb_build_object(''contribution_id'', v_id, ''journal_entry_id'', v_journal, ''idempotent'', true);
    end if;
  end if;
  v_amt := (payload->>''amount'')::numeric;');
      if position('client_request_id' in d) = 0 or position('(id, member_id' in d) = 0 then
        raise exception 'record_contribution could not be patched; stop and review migration 030';
      end if;
    end if;
    if position('can_encode' in d) = 0 then
      raise exception '% could not be patched for encoders; stop and review migration 030', r.proname;
    end if;
    execute d;
  end loop;
end $$;
-- Security fix: the old policy "profiles_update_own" let any signed-in user edit their own row, including
-- user_type and is_active, so anyone could make themselves staff from the browser. Role, active flag and
-- the member link can now only be changed by staff (or by the database's own functions).
create or replace function public.protect_profile_privileges()
returns trigger
language plpgsql set search_path = public as $$
begin
  -- Runs as the caller (no security definer): API requests are the 'authenticated'/'anon' roles, while the
  -- database's own security definer functions and the SQL editor run as their owner and are not affected.
  if current_user in ('authenticated', 'anon') and not public.is_staff() then
    if tg_op = 'INSERT' then
      new.user_type := 'pending';
      new.is_active := false;
      new.member_id := null;
    else
      if new.user_type is distinct from old.user_type
         or new.is_active is distinct from old.is_active
         or new.member_id is distinct from old.member_id then
        raise exception 'Only an administrator can change an account type, active status or member link';
      end if;
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.protect_profile_privileges() from public, anon, authenticated;

drop trigger if exists trg_protect_profile_privileges on public.profiles;
create trigger trg_protect_profile_privileges
  before insert or update on public.profiles
  for each row execute function public.protect_profile_privileges();

-- ---------------------------------------------------------------------------
-- 2. Cash funds (the pockets in the cooperative's workbooks)
-- ---------------------------------------------------------------------------
insert into public.chart_of_accounts
  (code, name, account_type, normal_balance, statement, fs_line, note_key, segment, segment_role, cashflow_class, is_contra, is_system, is_active)
values
  ('1024', 'P5 Fund Account', 'asset', 'debit', 'SFC', 'cash', 'cash', null, null, 'cash', false, false, true),
  ('1025', 'Savings Fund Account', 'asset', 'debit', 'SFC', 'cash', 'cash', null, null, 'cash', false, false, true),
  ('1026', 'K-Unit Fund Account', 'asset', 'debit', 'SFC', 'cash', 'cash', null, null, 'cash', false, false, true),
  ('1027', 'FEA Fund Account', 'asset', 'debit', 'SFC', 'cash', 'cash', null, null, 'cash', false, false, true),
  ('1028', 'Maybank Account', 'asset', 'debit', 'SFC', 'cash', 'cash', null, null, 'cash', false, false, true),
  -- Service operations income that the cooperative collects (from the Daily Collection Report)
  ('4219', 'Butaw (Dues) Income', 'income', 'credit', 'SO', 'service_income', 'service_income', 'service', 'revenue', null, false, false, true),
  ('4220', 'Dispatching Fees', 'income', 'credit', 'SO', 'service_income', 'service_income', 'service', 'revenue', null, false, false, true),
  ('4221', 'Night Shift Fees', 'income', 'credit', 'SO', 'service_income', 'service_income', 'service', 'revenue', null, false, false, true),
  ('4222', 'Terminal Fees', 'income', 'credit', 'SO', 'service_income', 'service_income', 'service', 'revenue', null, false, false, true),
  ('4223', 'Registration Fees', 'income', 'credit', 'SO', 'service_income', 'service_income', 'service', 'revenue', null, false, false, true),
  ('4224', 'Management and Supervision Fees', 'income', 'credit', 'SO', 'service_income', 'service_income', 'service', 'revenue', null, false, false, true),
  ('4225', 'Documentation, MOA and Certification Fees', 'income', 'credit', 'SO', 'service_income', 'service_income', 'service', 'revenue', null, false, false, true),
  ('4226', 'Boundary Income', 'income', 'credit', 'SO', 'service_income', 'service_income', 'service', 'revenue', null, false, false, true),
  -- Other income
  ('4430', 'Rental Income', 'income', 'credit', 'SO', 'other_income', 'other_income', 'other', 'revenue', null, false, false, true),
  ('4431', 'Utilities Reimbursement Income', 'income', 'credit', 'SO', 'other_income', 'other_income', 'other', 'revenue', null, false, false, true),
  ('4432', 'Parking Fees', 'income', 'credit', 'SO', 'other_income', 'other_income', 'other', 'revenue', null, false, false, true),
  ('4435', 'Sticker Fees', 'income', 'credit', 'SO', 'other_income', 'other_income', 'other', 'revenue', null, false, false, true),
  ('4436', 'Commission Income', 'income', 'credit', 'SO', 'other_income', 'other_income', 'other', 'revenue', null, false, false, true),
  ('4437', 'P5 Collections', 'income', 'credit', 'SO', 'other_income', 'other_income', 'other', 'revenue', null, false, false, true)
on conflict (code) do nothing;

-- Butaw is listed under service income in the cooperative's Daily Collection Report, not under membership fees.
update public.contribution_categories
set gl_account_id = (select id from public.chart_of_accounts where code = '4219')
where code = 'butaw'
  and gl_account_id = (select id from public.chart_of_accounts where code = '4420');

create table if not exists public.cash_funds (
  code text primary key,
  name text not null,
  cash_account_id uuid not null references public.chart_of_accounts (id),
  sort_order int not null default 0,
  is_active boolean not null default true
);
alter table public.cash_funds enable row level security;
drop policy if exists staff_cash_funds on public.cash_funds;
create policy staff_cash_funds on public.cash_funds for all using (public.is_staff()) with check (public.is_staff());
drop policy if exists encoder_read_cash_funds on public.cash_funds;
create policy encoder_read_cash_funds on public.cash_funds for select using (public.is_encoder());

insert into public.cash_funds (code, name, cash_account_id, sort_order)
select v.code, v.name, c.id, v.sort
from (values
  ('BUTAW', 'Butaw', '1021', 1),
  ('C-SHARE', 'C-Share (capital share and loans)', '1022', 2),
  ('SALES', 'Sales', '1023', 3),
  ('P5', 'P5', '1024', 4),
  ('SAVINGS', 'Savings', '1025', 5),
  ('K-UNIT', 'K-Unit', '1026', 6),
  ('FEA', 'FEA (Free Emergency Assistance)', '1027', 7),
  ('MAYBANK', 'Maybank', '1028', 8)
) as v(code, name, acct, sort)
join public.chart_of_accounts c on c.code = v.acct
on conflict (code) do nothing;

-- Cash leg: 'fund:CODE' routes to that fund's account (used by the encoder forms)
create or replace function public.cash_account_for(p_method text, p_purpose text default 'sales')
returns uuid
language plpgsql stable security definer set search_path = public as $$
declare v uuid;
begin
  if coalesce(p_method, 'cash') like 'fund:%' then
    select cash_account_id into v from public.cash_funds
    where code = substring(p_method from 6) and is_active;
    if v is null then raise exception 'Unknown cash fund %', substring(p_method from 6); end if;
    return v;
  end if;
  if coalesce(p_method, 'cash') = 'cash' then
    return public.gl_account('cash_on_hand');
  end if;
  return public.gl_account(
    case p_purpose when 'butaw' then 'bank_butaw' when 'share' then 'bank_cshare' else 'bank_sales' end
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. Encoder categories
-- ---------------------------------------------------------------------------
create table if not exists public.encoder_categories (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('receipt', 'disbursement')),
  code text not null unique,
  name text not null,
  section text not null,
  fund_code text not null references public.cash_funds (code),
  account_id uuid references public.chart_of_accounts (id),
  entry_mode text not null default 'direct' check (entry_mode in ('direct', 'module')),
  module_hint text,
  system_account_codes text[],
  system_source_types text[],
  system_side text check (system_side in ('debit', 'credit')),
  confirmed boolean not null default false,
  note text,
  sort_order int not null default 0,
  is_active boolean not null default true,
  check (entry_mode = 'module' or account_id is not null)
);
alter table public.encoder_categories enable row level security;
drop policy if exists staff_encoder_categories on public.encoder_categories;
create policy staff_encoder_categories on public.encoder_categories for all using (public.is_staff()) with check (public.is_staff());
drop policy if exists encoder_read_categories on public.encoder_categories;
create policy encoder_read_categories on public.encoder_categories for select using (public.is_encoder());

-- Direct entry categories (lump sums encoded by the encoder). confirmed = false means the account is
-- my best reading of the workbook and the administrator should confirm it once (Operations > Account Map).
insert into public.encoder_categories (kind, code, name, section, fund_code, account_id, entry_mode, module_hint, confirmed, sort_order)
select v.kind, v.code, v.name, v.section, v.fund, a.id, 'direct', v.hint, v.confirmed, v.sort
from (values
  -- RECEIPTS: BUTAW fund, service income
  ('receipt', 'R-BUTAW', 'Butaw', 'Service income', 'BUTAW', '4219', true, null, 10),
  ('receipt', 'R-DISPATCH', 'Dispatching fee', 'Service income', 'BUTAW', '4220', true, null, 20),
  ('receipt', 'R-NIGHT', 'Night shift', 'Service income', 'BUTAW', '4221', true, null, 30),
  ('receipt', 'R-TERMINAL', 'Terminal fee', 'Service income', 'BUTAW', '4222', true, null, 40),
  ('receipt', 'R-REGISTRATION', 'Registration', 'Service income', 'BUTAW', '4223', true, null, 50),
  ('receipt', 'R-MGMT', 'Management fee', 'Service income', 'BUTAW', '4224', true, null, 60),
  ('receipt', 'R-DOC', 'Documentation', 'Service income', 'BUTAW', '4225', true, null, 70),
  ('receipt', 'R-MOA', 'MOA', 'Service income', 'BUTAW', '4225', true, null, 80),
  ('receipt', 'R-CERT', 'Certification', 'Service income', 'BUTAW', '4225', true, null, 90),
  -- RECEIPTS: BUTAW fund, other income
  ('receipt', 'R-RENTAL', 'Rental fee', 'Other income', 'BUTAW', '4430', false, null, 100),
  ('receipt', 'R-ELEC', 'Electricity', 'Other income', 'BUTAW', '4431', false, null, 110),
  ('receipt', 'R-PARKING', 'Parking fee', 'Other income', 'BUTAW', '4432', false, null, 120),
  ('receipt', 'R-RETURN-BUTAW', 'Return to butaw', 'Other income', 'BUTAW', '4490', false, null, 130),
  ('receipt', 'R-REG-INCOME', 'Registration income', 'Other income', 'BUTAW', '4223', false, null, 140),
  ('receipt', 'R-STICKER', 'SM sticker', 'Other income', 'BUTAW', '4435', false, null, 150),
  ('receipt', 'R-BUTAW-OTHER', 'Butaw other income', 'Other income', 'BUTAW', '4490', true, null, 160),
  ('receipt', 'R-MEMBERSHIP', 'Membership', 'Other income', 'BUTAW', '4420', true, 'contributions', 170),
  ('receipt', 'R-CASHADV-REPAID', 'Cash advance repaid', 'Other income', 'BUTAW', '1140', true, null, 180),
  -- RECEIPTS: C-SHARE fund
  ('receipt', 'R-BOUNDARY', 'Boundary', 'Capital share and loans fund', 'C-SHARE', '4226', false, null, 200),
  -- RECEIPTS: SALES fund (consumer operations)
  ('receipt', 'R-TIRE', 'Tire', 'Sales', 'SALES', '4310', true, null, 300),
  ('receipt', 'R-OIL', 'Oil', 'Sales', 'SALES', '4310', true, null, 310),
  ('receipt', 'R-INTERIOR', 'Interior', 'Sales', 'SALES', '4310', true, null, 320),
  ('receipt', 'R-AUTOSUPPLY', 'Auto-supply', 'Sales', 'SALES', '4310', true, null, 330),
  ('receipt', 'R-RICE', 'Rice', 'Sales', 'SALES', '4310', true, null, 340),
  ('receipt', 'R-LAMINATION', 'Lamination', 'Sales', 'SALES', '4310', true, null, 360),
  ('receipt', 'R-COFFEE', 'Coffee', 'Sales', 'SALES', '4310', true, null, 370),
  ('receipt', 'R-XEROX', 'Photocopy / xerox', 'Sales', 'SALES', '4310', true, null, 400),
  ('receipt', 'R-DISHWASH', 'Dishwashing', 'Sales', 'SALES', '4310', true, null, 410),
  ('receipt', 'R-BOOKLET', 'Booklet', 'Sales', 'SALES', '4310', true, null, 420),
  ('receipt', 'R-CARWASH', 'Car wash', 'Sales', 'SALES', '4310', true, null, 430),
  ('receipt', 'R-WATERVENDO', 'Water vendo', 'Sales', 'SALES', '4310', true, null, 440),
  ('receipt', 'R-WATERSTATION', 'Water station', 'Sales', 'SALES', '4310', true, null, 450),
  ('receipt', 'R-RADIO', 'Radio', 'Sales', 'SALES', '4310', true, null, 470),
  ('receipt', 'R-PISOWIFI', 'Piso wifi', 'Sales', 'SALES', '4310', true, null, 480),
  ('receipt', 'R-SALES-OTHER', 'Sales other income', 'Sales', 'SALES', '4490', false, null, 490),
  ('receipt', 'R-GCASH', 'G-Cash commission', 'Sales', 'SALES', '4436', true, null, 380),
  ('receipt', 'R-SUPERVISION', 'Supervision', 'Sales', 'SALES', '4224', true, null, 390),
  ('receipt', 'R-PRODUCT-LOAN', 'Product loan collections', 'Sales', 'SALES', '1110', false, null, 350),
  ('receipt', 'R-AP', 'Accounts payable (funds received)', 'Sales', 'SALES', '2210', false, null, 460),
  -- RECEIPTS: other pockets
  ('receipt', 'R-KBOUNDARY', 'K-Boundary', 'K-Unit', 'K-UNIT', '4226', false, null, 600),
  ('receipt', 'R-P5', 'P5 account', 'P5', 'P5', '4437', false, null, 700),
  ('receipt', 'R-FEA', 'F.E.A.', 'FEA', 'FEA', '2710', false, null, 800),
  -- DISBURSEMENTS: BUTAW fund, administrative
  ('disbursement', 'D-SALARIES', 'Salaries & wages', 'Administrative', 'BUTAW', '6220', true, 'payroll', 10),
  ('disbursement', 'D-EMP-BENEFITS', 'Employee''s benefits', 'Administrative', 'BUTAW', '6205', true, null, 20),
  ('disbursement', 'D-OFFICE-SUPPLIES', 'Office supplies', 'Administrative', 'BUTAW', '6211', true, null, 30),
  ('disbursement', 'D-STATUTORY', 'Pag-IBIG, SSS & PhilHealth remitted', 'Administrative', 'BUTAW', '2310', true, 'payroll', 40),
  ('disbursement', 'D-CASH-ADVANCE', 'Cash advance', 'Administrative', 'BUTAW', '1140', true, null, 50),
  ('disbursement', 'D-HONORARIUM', 'Officer''s honorarium & allowances', 'Administrative', 'BUTAW', '6212', true, null, 60),
  ('disbursement', 'D-POWER', 'Power, light & water', 'Administrative', 'BUTAW', '6213', true, null, 70),
  ('disbursement', 'D-RENTAL', 'Rental', 'Administrative', 'BUTAW', '6218', true, null, 80),
  ('disbursement', 'D-MISC', 'Miscellaneous', 'Administrative', 'BUTAW', '6210', true, null, 90),
  ('disbursement', 'D-COMM', 'Communication', 'Administrative', 'BUTAW', '6203', true, null, 100),
  ('disbursement', 'D-DONATION', 'Donation', 'Administrative', 'BUTAW', '6221', true, null, 110),
  ('disbursement', 'D-FURNITURE', 'Furnitures & fixtures', 'Administrative', 'BUTAW', '1530', false, 'fixed_assets', 130),
  ('disbursement', 'D-COMMUNITY', 'Community expense', 'Administrative', 'BUTAW', '6221', true, null, 140),
  ('disbursement', 'D-TRAVEL', 'Travel & transportation', 'Administrative', 'BUTAW', '6225', true, null, 150),
  ('disbursement', 'D-LTFRB', 'LTFRB expense', 'Administrative', 'BUTAW', '6223', true, null, 160),
  ('disbursement', 'D-BURIAL', 'Burial assistance', 'Administrative', 'BUTAW', '6209', true, null, 170),
  ('disbursement', 'D-PROF', 'Professional fee', 'Administrative', 'BUTAW', '6215', true, null, 180),
  ('disbursement', 'D-REPRESENTATION', 'Representation', 'Administrative', 'BUTAW', '6217', true, null, 190),
  ('disbursement', 'D-GRANT', 'Grant', 'Administrative', 'BUTAW', '6221', false, null, 210),
  ('disbursement', 'D-SURETY', 'Surety bond', 'Administrative', 'BUTAW', '6210', false, null, 240),
  ('disbursement', 'D-LTFRB-SCP', 'LTFRB exp. (SCP)', 'Administrative', 'BUTAW', '6223', true, null, 250),
  -- DISBURSEMENTS: BUTAW fund, funds and distributions
  ('disbursement', 'D-RESERVE', 'Reserve fund', 'Funds and distributions', 'BUTAW', '3110', false, null, 300),
  ('disbursement', 'D-CDF', 'CDF (community development)', 'Funds and distributions', 'BUTAW', '3130', false, null, 310),
  ('disbursement', 'D-CETF', 'CETF (remitted to Apex)', 'Funds and distributions', 'BUTAW', '2430', false, null, 320),
  ('disbursement', 'D-CETF-LOCAL', 'CETF local', 'Funds and distributions', 'BUTAW', '3120', false, null, 330),
  ('disbursement', 'D-DIVIDEND', 'Dividend (interest on share capital)', 'Funds and distributions', 'BUTAW', '2410', false, null, 340),
  ('disbursement', 'D-PATRONAGE', 'Patronage refund paid', 'Funds and distributions', 'SALES', '2420', false, null, 350),
  ('disbursement', 'D-PETTY', 'Petty cash fund', 'Funds and distributions', 'BUTAW', '1040', true, null, 360),
  -- DISBURSEMENTS: C-SHARE fund
  ('disbursement', 'D-LOANPAY-PRINCIPAL', 'Loan payable - principal', 'Capital share and loans fund', 'C-SHARE', '2510', false, null, 400),
  ('disbursement', 'D-LOANPAY-INTEREST', 'Loan payable - interest', 'Capital share and loans fund', 'C-SHARE', '6110', false, null, 410),
  ('disbursement', 'D-SLOT', 'Slot 200K', 'Capital share and loans fund', 'C-SHARE', '1390', false, null, 420),
  -- DISBURSEMENTS: SALES fund
  ('disbursement', 'D-RICE', 'Rice purchases', 'Sales', 'SALES', '1210', false, 'inventory', 500),
  ('disbursement', 'D-TIRE', 'Tire purchases', 'Sales', 'SALES', '1210', false, 'inventory', 510),
  ('disbursement', 'D-GAS', 'Gas, oil & lubricants', 'Sales', 'SALES', '5110', false, 'fuel', 520),
  ('disbursement', 'D-AR', 'Accounts receivable', 'Sales', 'SALES', '1110', false, null, 530),
  ('disbursement', 'D-AP', 'Accounts payable paid', 'Sales', 'SALES', '2210', false, 'accounts_payable', 540),
  ('disbursement', 'D-WATERVENDO', 'Water vendo', 'Sales', 'SALES', '1210', false, null, 550),
  ('disbursement', 'D-SUPERVISION', 'Supervision fee', 'Sales', 'SALES', '6208', false, null, 560),
  -- DISBURSEMENTS: P5 fund
  ('disbursement', 'D-P5-RECREATION', 'Recreational used', 'P5', 'P5', '6221', false, null, 600),
  ('disbursement', 'D-P5-COMMUNITY', 'Community expense', 'P5', 'P5', '6221', false, null, 610),
  ('disbursement', 'D-P5-LEGAL', 'Legal expense', 'P5', 'P5', '6215', false, null, 620),
  ('disbursement', 'D-P5-REPRESENTATION', 'Representation', 'P5', 'P5', '6217', false, null, 630),
  ('disbursement', 'D-P5-NONCURRENT', 'Non-current liabilities', 'P5', 'P5', '2530', false, null, 640),
  ('disbursement', 'D-P5-MISC', 'Miscellaneous', 'P5', 'P5', '6210', false, null, 650),
  ('disbursement', 'D-P5-EQUIPMENT', 'Office equipments', 'P5', 'P5', '1530', false, 'fixed_assets', 660),
  -- DISBURSEMENTS: SAVINGS fund
  ('disbursement', 'D-SAVINGS-FUND', 'Savings fund', 'Savings', 'SAVINGS', '1730', false, null, 700),
  -- DISBURSEMENTS: K-UNIT fund
  ('disbursement', 'D-K-REPAIR', 'Repair & maintenance', 'K-Unit', 'K-UNIT', '6216', true, null, 800),
  ('disbursement', 'D-K-MGMT', 'Management fee', 'K-Unit', 'K-UNIT', '6208', false, null, 810),
  ('disbursement', 'D-K-REGISTRATION', 'Registration', 'K-Unit', 'K-UNIT', '6223', false, null, 820),
  ('disbursement', 'D-K-FUNDS', 'K-Unit funds', 'K-Unit', 'K-UNIT', '1390', false, null, 830),
  ('disbursement', 'D-K-WITHDRAWN', 'Withdrawn', 'K-Unit', 'K-UNIT', '1390', false, null, 840),
  -- DISBURSEMENTS: FEA fund
  ('disbursement', 'D-FEA', 'Free emergency assistance', 'FEA', 'FEA', '2710', false, null, 900)
) as v(kind, code, name, section, fund, acct, confirmed, hint, sort)
join public.chart_of_accounts a on a.code = v.acct
on conflict (code) do nothing;

-- Module categories: recorded member by member through their own forms. The Daily Collection Report only
-- shows what the system already holds, so the member subledger always agrees with the control accounts.
insert into public.encoder_categories
  (kind, code, name, section, fund_code, account_id, entry_mode, module_hint,
   system_account_codes, system_source_types, system_side, confirmed, sort_order)
select v.kind, v.code, v.name, v.section, v.fund, a.id, 'module', v.hint, v.codes, v.sources, v.side, true, v.sort
from (values
  ('receipt', 'R-SAVINGS', 'Savings deposits', 'Member funds', 'SAVINGS', '2110', 'member_transactions',
     array['2110']::text[], array['contribution']::text[], 'credit', 1000),
  ('receipt', 'R-CSHARE', 'Capital share', 'Member funds', 'C-SHARE', '3010', 'member_transactions',
     array['3010']::text[], array['contribution']::text[], 'credit', 1010),
  ('receipt', 'R-SUBSCRIPTION', 'Share capital subscription', 'Member funds', 'C-SHARE', '3020', 'member_transactions',
     array['3020']::text[], array['contribution']::text[], 'credit', 1020),
  ('receipt', 'R-LOAN-PRINCIPAL', 'Loan collections - principal (old, new, Perjoda, P-loan)', 'Loans', 'C-SHARE', '1120', 'member_transactions',
     array['1120', '1121', '1122']::text[], array['loan_repayment']::text[], 'credit', 1030),
  ('receipt', 'R-LOAN-INTEREST', 'Loan collections - interest (old and new)', 'Loans', 'C-SHARE', '4110', 'member_transactions',
     array['4110']::text[], array['loan_repayment']::text[], 'credit', 1040),
  ('disbursement', 'D-LOANS-RELEASED', 'Loans released', 'Loans', 'C-SHARE', '1120', 'loans',
     array['1120']::text[], array['loan_disbursement']::text[], 'debit', 1100),
  ('disbursement', 'D-CSHARE-WITHDRAW', 'C-share withdrawals', 'Member funds', 'C-SHARE', '3010', 'member_transactions',
     array['3010']::text[], array['member_withdrawal']::text[], 'debit', 1110),
  ('disbursement', 'D-SAVINGS-WITHDRAW', 'Savings withdrawals', 'Member funds', 'SAVINGS', '2110', 'member_transactions',
     array['2110']::text[], array['member_withdrawal']::text[], 'debit', 1120)
) as v(kind, code, name, section, fund, acct, hint, codes, sources, side, sort)
join public.chart_of_accounts a on a.code = v.acct
on conflict (code) do nothing;

-- ---------------------------------------------------------------------------
-- 4. Batches
-- ---------------------------------------------------------------------------
create table if not exists public.encoder_batches (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('receipt', 'disbursement', 'transfer')),
  batch_date date not null,
  reference text not null,
  client_request_id uuid not null unique,
  status text not null default 'posted' check (status in ('posted', 'void')),
  total_amount numeric(18, 2) not null default 0,
  note text,
  journal_entry_id uuid references public.journal_entries (id),
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  verified_by uuid references public.profiles (id),
  verified_at timestamptz,
  voided_by uuid references public.profiles (id),
  voided_at timestamptz,
  void_reason text
);
create index if not exists encoder_batches_date_idx on public.encoder_batches (batch_date, kind);

create table if not exists public.encoder_batch_lines (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null references public.encoder_batches (id) on delete cascade,
  category_id uuid references public.encoder_categories (id),
  fund_code text references public.cash_funds (code),
  counter_fund_code text references public.cash_funds (code),
  amount numeric(18, 2) not null check (amount > 0),
  remarks text
);
create index if not exists encoder_batch_lines_batch_idx on public.encoder_batch_lines (batch_id);
create index if not exists encoder_batch_lines_category_idx on public.encoder_batch_lines (category_id);

alter table public.encoder_batches enable row level security;
alter table public.encoder_batch_lines enable row level security;
drop policy if exists encoder_batches_read on public.encoder_batches;
create policy encoder_batches_read on public.encoder_batches for select
  using (public.is_staff() or created_by = auth.uid());
drop policy if exists encoder_batch_lines_read on public.encoder_batch_lines;
create policy encoder_batch_lines_read on public.encoder_batch_lines for select
  using (exists (
    select 1 from public.encoder_batches b
    where b.id = batch_id and (public.is_staff() or b.created_by = auth.uid())
  ));

create or replace function public.post_encoder_batch(payload jsonb)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_kind text := payload->>'kind';
  v_date date := nullif(payload->>'batch_date', '')::date;
  v_req uuid := nullif(payload->>'client_request_id', '')::uuid;
  v_existing public.encoder_batches%rowtype;
  v_batch uuid;
  v_ref text;
  v_n int;
  l jsonb;
  cat public.encoder_categories%rowtype;
  v_fund public.cash_funds%rowtype;
  v_amt numeric(18, 2);
  v_lines jsonb := '[]'::jsonb;
  v_total numeric(18, 2) := 0;
  v_count int := 0;
  v_journal uuid;
  v_desc text;
begin
  if not public.can_encode() then raise exception 'Unauthorized'; end if;
  if v_kind not in ('receipt', 'disbursement') then raise exception 'Invalid batch kind'; end if;
  if v_date is null then raise exception 'Date is required'; end if;
  if v_date > public.ph_today() then raise exception 'You cannot encode a future date'; end if;
  if v_req is null then raise exception 'client_request_id is required'; end if;

  select * into v_existing from public.encoder_batches where client_request_id = v_req;
  if found then
    return jsonb_build_object('batch_id', v_existing.id, 'reference', v_existing.reference, 'idempotent', true);
  end if;

  if jsonb_typeof(payload->'lines') is distinct from 'array' or jsonb_array_length(payload->'lines') = 0 then
    raise exception 'Enter at least one amount';
  end if;

  select count(*) + 1 into v_n from public.encoder_batches where kind = v_kind and batch_date = v_date;
  v_ref := (case v_kind when 'receipt' then 'DCR-' else 'CDV-' end) || to_char(v_date, 'YYYYMMDD') || '-' || lpad(v_n::text, 2, '0');

  insert into public.encoder_batches (kind, batch_date, reference, client_request_id, created_by, note)
  values (v_kind, v_date, v_ref, v_req, auth.uid(), nullif(payload->>'note', ''))
  returning id into v_batch;

  for l in select * from jsonb_array_elements(payload->'lines')
  loop
    v_amt := round(coalesce(nullif(l->>'amount', '')::numeric, 0), 2);
    if v_amt = 0 then continue; end if;
    if v_amt < 0 then raise exception 'Amounts must be positive. Record a refund or return as its own line.'; end if;

    select * into cat from public.encoder_categories where id = (l->>'category_id')::uuid and is_active;
    if not found then raise exception 'Category not found'; end if;
    if cat.kind <> v_kind then raise exception '% is not a % category', cat.name, v_kind; end if;
    if cat.entry_mode <> 'direct' then
      raise exception '% is recorded member by member in its own screen (%), not here', cat.name, coalesce(cat.module_hint, 'module');
    end if;
    select * into v_fund from public.cash_funds where code = cat.fund_code and is_active;
    if not found then raise exception 'Cash fund % is not available', cat.fund_code; end if;

    insert into public.encoder_batch_lines (batch_id, category_id, fund_code, amount, remarks)
    values (v_batch, cat.id, cat.fund_code, v_amt, nullif(l->>'remarks', ''));

    v_desc := cat.name || coalesce(' - ' || nullif(l->>'remarks', ''), '');
    v_lines := v_lines || jsonb_build_array(
      jsonb_build_object('account_id', v_fund.cash_account_id,
        'debit', case when v_kind = 'receipt' then v_amt else 0 end,
        'credit', case when v_kind = 'receipt' then 0 else v_amt end,
        'description', v_desc),
      jsonb_build_object('account_id', cat.account_id,
        'debit', case when v_kind = 'receipt' then 0 else v_amt end,
        'credit', case when v_kind = 'receipt' then v_amt else 0 end,
        'description', v_desc)
    );
    v_total := v_total + v_amt;
    v_count := v_count + 1;
  end loop;

  if v_count = 0 then raise exception 'Enter at least one amount'; end if;

  v_journal := public.post_ledger_entry(
    v_ref,
    (case v_kind when 'receipt' then 'Daily collection report ' else 'Cash disbursement ' end) || to_char(v_date, 'YYYY-MM-DD'),
    v_date, 'encoder_batch', v_batch, v_lines
  );
  update public.encoder_batches set journal_entry_id = v_journal, total_amount = v_total where id = v_batch;

  return jsonb_build_object('batch_id', v_batch, 'reference', v_ref, 'total', v_total, 'lines', v_count, 'journal_entry_id', v_journal);
end;
$$;

-- Move cash between funds (the workbook's "return to butaw", "cash in bank", petty cash top-ups)
create or replace function public.post_fund_transfer(payload jsonb)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_from public.cash_funds%rowtype;
  v_to public.cash_funds%rowtype;
  v_date date := nullif(payload->>'transfer_date', '')::date;
  v_req uuid := nullif(payload->>'client_request_id', '')::uuid;
  v_amt numeric(18, 2) := round(coalesce(nullif(payload->>'amount', '')::numeric, 0), 2);
  v_existing public.encoder_batches%rowtype;
  v_batch uuid;
  v_ref text;
  v_n int;
  v_journal uuid;
begin
  if not public.can_encode() then raise exception 'Unauthorized'; end if;
  if v_date is null then v_date := public.ph_today(); end if;
  if v_date > public.ph_today() then raise exception 'You cannot encode a future date'; end if;
  if v_req is null then raise exception 'client_request_id is required'; end if;
  if v_amt <= 0 then raise exception 'Amount must be positive'; end if;

  select * into v_existing from public.encoder_batches where client_request_id = v_req;
  if found then
    return jsonb_build_object('batch_id', v_existing.id, 'reference', v_existing.reference, 'idempotent', true);
  end if;

  select * into v_from from public.cash_funds where code = payload->>'from_fund' and is_active;
  if not found then raise exception 'From fund not found'; end if;
  select * into v_to from public.cash_funds where code = payload->>'to_fund' and is_active;
  if not found then raise exception 'To fund not found'; end if;
  if v_from.code = v_to.code then raise exception 'Choose two different funds'; end if;

  select count(*) + 1 into v_n from public.encoder_batches where kind = 'transfer' and batch_date = v_date;
  v_ref := 'FTR-' || to_char(v_date, 'YYYYMMDD') || '-' || lpad(v_n::text, 2, '0');

  insert into public.encoder_batches (kind, batch_date, reference, client_request_id, created_by, note, total_amount)
  values ('transfer', v_date, v_ref, v_req, auth.uid(), nullif(payload->>'remarks', ''), v_amt)
  returning id into v_batch;
  insert into public.encoder_batch_lines (batch_id, fund_code, counter_fund_code, amount, remarks)
  values (v_batch, v_from.code, v_to.code, v_amt, nullif(payload->>'remarks', ''));

  v_journal := public.post_ledger_entry(
    v_ref, 'Fund transfer ' || v_from.name || ' to ' || v_to.name, v_date, 'encoder_batch', v_batch,
    jsonb_build_array(
      jsonb_build_object('account_id', v_to.cash_account_id, 'debit', v_amt, 'credit', 0, 'description', 'Transfer in from ' || v_from.name),
      jsonb_build_object('account_id', v_from.cash_account_id, 'debit', 0, 'credit', v_amt, 'description', 'Transfer out to ' || v_to.name)
    )
  );
  update public.encoder_batches set journal_entry_id = v_journal where id = v_batch;
  return jsonb_build_object('batch_id', v_batch, 'reference', v_ref, 'total', v_amt, 'journal_entry_id', v_journal);
end;
$$;

-- Void: posts a reversing entry (the books are append-only). Administrators any time; the encoder only her own
-- entry that has not been verified yet.
create or replace function public.void_encoder_batch(p_batch_id uuid, p_reason text default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  b public.encoder_batches%rowtype;
  v_lines jsonb;
  v_date date;
  v_rev uuid;
begin
  if not public.can_encode() then raise exception 'Unauthorized'; end if;
  select * into b from public.encoder_batches where id = p_batch_id for update;
  if not found then raise exception 'Entry not found'; end if;
  if b.status = 'void' then return jsonb_build_object('batch_id', b.id, 'idempotent', true); end if;

  if not public.is_staff() then
    if b.created_by is distinct from auth.uid() then raise exception 'You can only void your own entries'; end if;
    if b.verified_at is not null then raise exception 'This entry is already verified. Ask the administrator to void it.'; end if;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'account_id', jl.account_id, 'debit', jl.credit, 'credit', jl.debit,
           'description', 'Void: ' || coalesce(jl.description, ''), 'member_id', jl.member_id, 'loan_id', jl.loan_id)), '[]'::jsonb)
  into v_lines
  from public.journal_lines jl where jl.journal_entry_id = b.journal_entry_id;

  -- reverse on the original date unless that month is already closed
  v_date := case when exists (select 1 from public.fiscal_periods fp where fp.period = to_char(b.batch_date, 'YYYY-MM') and fp.status = 'closed')
                 then public.ph_today() else b.batch_date end;

  v_rev := public.post_ledger_entry('VOID-' || b.reference, 'Void of ' || b.reference || coalesce(': ' || p_reason, ''),
                                    v_date, 'encoder_batch_void', b.id, v_lines);

  update public.encoder_batches
  set status = 'void', voided_by = auth.uid(), voided_at = now(), void_reason = p_reason
  where id = b.id;
  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  values (auth.uid(), 'void_encoder_batch', 'encoder_batches', b.id, jsonb_build_object('reference', b.reference, 'reason', p_reason));
  return jsonb_build_object('batch_id', b.id, 'reversal_entry_id', v_rev);
end;
$$;

-- One-click verification by the administrator (does not change the books; it records that a person looked)
create or replace function public.verify_encoder_batches(p_ids uuid[])
returns int
language plpgsql security definer set search_path = public as $$
declare v_n int;
begin
  if not public.is_staff() then raise exception 'Unauthorized'; end if;
  update public.encoder_batches
  set verified_by = auth.uid(), verified_at = now()
  where id = any(p_ids) and status = 'posted' and verified_at is null;
  get diagnostics v_n = row_count;
  insert into public.audit_logs (actor_id, action, entity_type, metadata)
  values (auth.uid(), 'verify_encoder_batches', 'encoder_batches', jsonb_build_object('count', v_n));
  return v_n;
end;
$$;

-- What the system already holds for the module categories on a day, plus POS (information only)
create or replace function public.encoder_day_summary(p_date date)
returns table (category_id uuid, amount numeric, source text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.can_encode() then raise exception 'Unauthorized'; end if;
  return query
  select c.id,
         coalesce(sum(case c.system_side when 'credit' then jl.credit - jl.debit else jl.debit - jl.credit end), 0)::numeric,
         'ledger'::text
  from public.encoder_categories c
  left join public.chart_of_accounts a on a.code = any(c.system_account_codes)
  left join public.journal_lines jl on jl.account_id = a.id
  left join public.journal_entries e on e.id = jl.journal_entry_id and e.status = 'posted'
       and e.source_type = any(c.system_source_types) and e.entry_date = p_date
  where c.entry_mode = 'module' and c.is_active
  group by c.id;

  return query
  select null::uuid,
         coalesce(sum(ct.total_amount), 0)::numeric,
         'pos'::text
  from public.collection_transactions ct
  where ct.verification_status = 'confirmed'
    and (ct.collected_at at time zone 'Asia/Manila')::date = p_date;
end;
$$;

-- Monthly totals per category (the workbook layout: one row per category, one column per month)
create or replace function public.encoder_monthly_report(p_year int)
returns table (category_id uuid, month int, amount numeric)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.can_encode() then raise exception 'Unauthorized'; end if;
  return query
  select l.category_id, extract(month from b.batch_date)::int, sum(l.amount)::numeric
  from public.encoder_batch_lines l
  join public.encoder_batches b on b.id = l.batch_id
  where b.status = 'posted' and l.category_id is not null and extract(year from b.batch_date) = p_year
  group by l.category_id, extract(month from b.batch_date)::int;

  return query
  select c.id, extract(month from e.entry_date)::int,
         sum(case c.system_side when 'credit' then jl.credit - jl.debit else jl.debit - jl.credit end)::numeric
  from public.encoder_categories c
  join public.chart_of_accounts a on a.code = any(c.system_account_codes)
  join public.journal_lines jl on jl.account_id = a.id
  join public.journal_entries e on e.id = jl.journal_entry_id and e.status = 'posted'
       and e.source_type = any(c.system_source_types)
  where c.entry_mode = 'module' and extract(year from e.entry_date) = p_year
  group by c.id, extract(month from e.entry_date)::int;
end;
$$;

-- Items for the Operations Inbox
create or replace function public.encoder_exceptions()
returns table (
  kind text, severity text, title text, detail text, amount numeric, ref_id uuid, occurred_on date, action text
)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_staff() then raise exception 'Unauthorized'; end if;

  return query
  select 'encoder_batch_unverified'::text,
         (case when b.batch_date < public.ph_today() - 3 then 'warning' else 'info' end)::text,
         'Encoder entry awaiting verification'::text,
         (b.reference || ' by ' || coalesce(p.full_name, p.email, 'encoder') || ' (' ||
            (select count(*) from public.encoder_batch_lines l where l.batch_id = b.id) || ' lines)' ||
            case when exists (select 1 from public.encoder_batch_lines l
                              join public.encoder_categories c on c.id = l.category_id
                              where l.batch_id = b.id and not c.confirmed)
                 then ' - uses an account that is not confirmed yet' else '' end)::text,
         b.total_amount::numeric, b.id, b.batch_date, 'verify_encoder_batch'::text
  from public.encoder_batches b
  left join public.profiles p on p.id = b.created_by
  where b.status = 'posted' and b.verified_at is null;

  return query
  select 'encoder_category_unconfirmed'::text, 'warning'::text,
         'Confirm the account for an encoder category'::text,
         (c.name || ' (' || c.kind || ') posts to ' || a.code || ' ' || a.name)::text,
         null::numeric, c.id, null::date, 'encoder_categories'::text
  from public.encoder_categories c
  join public.chart_of_accounts a on a.id = c.account_id
  where c.is_active and not c.confirmed
    and exists (
      select 1 from public.encoder_batch_lines l
      join public.encoder_batches b on b.id = l.batch_id
      where l.category_id = c.id and b.status = 'posted');
end;
$$;

grant execute on function public.post_encoder_batch(jsonb) to authenticated;
grant execute on function public.post_fund_transfer(jsonb) to authenticated;
grant execute on function public.void_encoder_batch(uuid, text) to authenticated;
grant execute on function public.verify_encoder_batches(uuid[]) to authenticated;
grant execute on function public.encoder_day_summary(date) to authenticated;
grant execute on function public.encoder_monthly_report(int) to authenticated;
grant execute on function public.encoder_exceptions() to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Member withdrawals and loan release deductions
-- ---------------------------------------------------------------------------
create or replace function public.record_member_withdrawal(payload jsonb)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_member uuid := (payload->>'member_id')::uuid;
  v_kind text := coalesce(payload->>'kind', 'savings');
  v_req uuid := nullif(payload->>'client_request_id', '')::uuid;
  v_amt numeric(18, 2) := round(coalesce(nullif(payload->>'amount', '')::numeric, 0), 2);
  v_method text;
  v_acct uuid;
  v_cash uuid;
  v_bal numeric(18, 2);
  v_date date := coalesce(nullif(payload->>'withdrawn_on', '')::date, public.ph_today());
  v_existing uuid;
  v_journal uuid;
begin
  if not public.can_encode() then raise exception 'Unauthorized'; end if;
  if v_req is null then raise exception 'client_request_id is required'; end if;
  if v_kind not in ('share', 'savings') then raise exception 'Withdrawal kind must be share or savings'; end if;
  if v_amt <= 0 then raise exception 'Amount must be positive'; end if;
  if not exists (select 1 from public.members where id = v_member) then raise exception 'Member not found'; end if;

  select id into v_existing from public.journal_entries
  where source_type = 'member_withdrawal' and source_id = v_req and status = 'posted' limit 1;
  if v_existing is not null then return jsonb_build_object('journal_entry_id', v_existing, 'idempotent', true); end if;

  v_acct := public.gl_account(case v_kind when 'share' then 'share_capital' else 'savings_deposit' end);
  select coalesce(sum(jl.credit - jl.debit), 0) into v_bal
  from public.journal_lines jl
  join public.journal_entries e on e.id = jl.journal_entry_id and e.status = 'posted'
  where jl.account_id = v_acct and jl.member_id = v_member;
  if v_amt > v_bal then
    raise exception 'Withdrawal % is more than the member''s balance %. Check that opening balances were entered per member.', v_amt, v_bal;
  end if;

  v_method := coalesce(nullif(payload->>'payment_method', ''), case v_kind when 'share' then 'fund:C-SHARE' else 'fund:SAVINGS' end);
  v_cash := public.cash_account_for(v_method, 'sales');

  v_journal := public.post_ledger_entry(
    coalesce(nullif(payload->>'receipt_reference', ''), 'WDR-' || left(v_req::text, 8)),
    case v_kind when 'share' then 'Share capital withdrawal' else 'Savings withdrawal' end,
    v_date, 'member_withdrawal', v_req,
    jsonb_build_array(
      jsonb_build_object('account_id', v_acct, 'debit', v_amt, 'credit', 0, 'member_id', v_member),
      jsonb_build_object('account_id', v_cash, 'debit', 0, 'credit', v_amt, 'member_id', v_member)
    )
  );
  return jsonb_build_object('journal_entry_id', v_journal, 'balance_after', v_bal - v_amt);
end;
$$;
grant execute on function public.record_member_withdrawal(jsonb) to authenticated;

insert into public.system_settings (key, value)
values ('loan_deductions', '{"paid_up_percent": 0, "savings_percent": 0}'::jsonb)
on conflict (key) do nothing;

create or replace function public.log_system_setting_change()
returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.key in ('surplus_distribution', 'loan_provision_rates', 'payroll_statutory', 'loan_service_fee', 'loan_deductions') then
    insert into public.audit_logs (actor_id, action, entity_type, metadata)
    values (auth.uid(), 'setting_changed', 'system_settings',
            jsonb_build_object('key', new.key, 'old', case when tg_op = 'UPDATE' then old.value end, 'new', new.value));
  end if;
  return new;
end;
$$;

-- Loan approval: same as before, plus the cooperative's release deductions (service fee, paid-up capital, savings)
-- and the cash comes out of the C-Share fund when that fund exists.
create or replace function public.approve_loan_application(application_id uuid)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  app public.loan_applications%rowtype;
  v_loan uuid;
  v_loan_no text;
  v_disbursed date := public.ph_today();
  v_monthly_principal numeric(18, 2);
  v_remaining numeric(18, 2);
  v_interest numeric(18, 2);
  v_monthly_rate numeric;
  v_first_due date;
  v_fee_pct numeric := 0;
  v_fee numeric(18, 2) := 0;
  v_paid_up_pct numeric := 0;
  v_savings_pct numeric := 0;
  v_paid_up numeric(18, 2) := 0;
  v_savings numeric(18, 2) := 0;
  v_net numeric(18, 2);
  v_cash uuid;
  v_journal uuid;
  v_lines jsonb;
  i int;
begin
  if not public.is_staff() then raise exception 'Unauthorized'; end if;

  select * into app from public.loan_applications where id = approve_loan_application.application_id for update;
  if not found then raise exception 'Application not found'; end if;

  if app.status = 'approved' then
    select l.id, l.loan_number into v_loan, v_loan_no
    from public.loans l where l.application_id = approve_loan_application.application_id limit 1;
    return jsonb_build_object('loan_id', v_loan, 'loan_number', v_loan_no, 'idempotent', true);
  end if;
  if app.status not in ('submitted', 'pending', 'under_review') then
    raise exception 'Application cannot be approved from status %', app.status;
  end if;

  select coalesce((value->>'percent')::numeric, 0) into v_fee_pct
  from public.system_settings where key = 'loan_service_fee';
  v_fee_pct := coalesce(v_fee_pct, 0);
  v_fee := round(app.requested_principal * v_fee_pct / 100.0, 2);

  select coalesce((value->>'paid_up_percent')::numeric, 0), coalesce((value->>'savings_percent')::numeric, 0)
  into v_paid_up_pct, v_savings_pct
  from public.system_settings where key = 'loan_deductions';
  v_paid_up := round(app.requested_principal * coalesce(v_paid_up_pct, 0) / 100.0, 2);
  v_savings := round(app.requested_principal * coalesce(v_savings_pct, 0) / 100.0, 2);

  v_net := app.requested_principal - v_fee - v_paid_up - v_savings;
  if v_net < 0 then raise exception 'Loan deductions are more than the loan amount'; end if;

  v_loan_no := 'LN-' || to_char(now(), 'YYYY') || '-' || lpad((select count(*) + 1 from public.loans)::text, 4, '0');
  v_monthly_principal := round(app.requested_principal / app.term_months, 2);
  v_remaining := app.requested_principal;
  v_monthly_rate := app.interest_rate / 100.0 / 12.0;
  v_first_due := (v_disbursed + interval '1 month')::date;

  insert into public.loans (
    loan_number, application_id, member_id, principal, interest_rate, term_months,
    outstanding_principal, status, disbursed_at, first_due_date, classification
  ) values (
    v_loan_no, app.id, app.member_id, app.requested_principal, app.interest_rate, app.term_months,
    app.requested_principal, 'active', now(), v_first_due, 'current'
  ) returning id into v_loan;

  for i in 1..app.term_months loop
    v_interest := round(v_remaining * v_monthly_rate, 2);
    insert into public.loan_schedules (
      loan_id, payment_no, due_date, amount_due, principal_portion, interest_portion, status
    ) values (
      v_loan, i, (v_disbursed + (i || ' months')::interval)::date,
      v_monthly_principal + v_interest, v_monthly_principal, v_interest,
      case when i = 1 then 'due' else 'upcoming' end
    );
    v_remaining := greatest(v_remaining - v_monthly_principal, 0);
  end loop;

  update public.loan_applications set status = 'approved' where id = approve_loan_application.application_id;

  if exists (select 1 from public.cash_funds where code = 'C-SHARE' and is_active) then
    v_cash := public.cash_account_for('fund:C-SHARE', 'sales');
  else
    v_cash := public.gl_account('cash_on_hand');
  end if;

  v_lines := jsonb_build_array(
    jsonb_build_object('account_id', public.gl_account('loans_receivable_current'), 'debit', app.requested_principal, 'credit', 0,
                       'member_id', app.member_id, 'loan_id', v_loan),
    jsonb_build_object('account_id', v_cash, 'debit', 0, 'credit', v_net,
                       'member_id', app.member_id, 'loan_id', v_loan),
    jsonb_build_object('account_id', public.gl_account('loan_service_fee'), 'debit', 0, 'credit', v_fee,
                       'member_id', app.member_id, 'loan_id', v_loan)
  );
  if v_paid_up > 0 then
    v_lines := v_lines || jsonb_build_array(
      jsonb_build_object('account_id', public.gl_account('share_capital'), 'debit', 0, 'credit', v_paid_up,
                         'member_id', app.member_id, 'loan_id', v_loan, 'description', 'Paid-up share capital deducted from loan'));
  end if;
  if v_savings > 0 then
    v_lines := v_lines || jsonb_build_array(
      jsonb_build_object('account_id', public.gl_account('savings_deposit'), 'debit', 0, 'credit', v_savings,
                         'member_id', app.member_id, 'loan_id', v_loan, 'description', 'Savings deducted from loan'));
  end if;

  v_journal := public.post_ledger_entry(v_loan_no, 'Loan disbursement', v_disbursed, 'loan_disbursement', v_loan, v_lines);
  update public.loans set disbursement_journal_id = v_journal where id = v_loan;

  return jsonb_build_object('loan_id', v_loan, 'loan_number', v_loan_no, 'first_due_date', v_first_due,
                            'journal_entry_id', v_journal, 'net_proceeds', v_net,
                            'service_fee', v_fee, 'paid_up', v_paid_up, 'savings', v_savings);
end;
$$;
grant execute on function public.approve_loan_application(uuid) to authenticated;

-- Encoders read members and loans so they can post member transactions
drop policy if exists encoder_read_members on public.members;
create policy encoder_read_members on public.members for select using (public.is_encoder());
drop policy if exists encoder_read_contributions on public.contributions;
create policy encoder_read_contributions on public.contributions for select using (public.is_encoder());
drop policy if exists encoder_read_contribution_categories on public.contribution_categories;
create policy encoder_read_contribution_categories on public.contribution_categories for select using (public.is_encoder());
drop policy if exists encoder_read_loans on public.loans;
create policy encoder_read_loans on public.loans for select using (public.is_encoder());
drop policy if exists encoder_read_loan_repayments on public.loan_repayments;
create policy encoder_read_loan_repayments on public.loan_repayments for select using (public.is_encoder());

-- ---------------------------------------------------------------------------
-- 6. Officers and positions
-- ---------------------------------------------------------------------------
create table if not exists public.coop_positions (
  code text primary key,
  name text not null,
  body text not null check (body in ('board', 'audit', 'election', 'ethics', 'mediation', 'credit', 'education', 'gad', 'management')),
  is_elected boolean not null default true,
  max_holders int,
  description text,
  sort_order int not null default 0,
  is_active boolean not null default true
);

create table if not exists public.member_positions (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.members (id) on delete cascade,
  position_code text not null references public.coop_positions (code),
  term_start date not null default (now() at time zone 'Asia/Manila')::date,
  term_end date,
  ended_on date,
  notes text,
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now()
);
create unique index if not exists member_positions_one_open
  on public.member_positions (member_id, position_code) where ended_on is null;
create index if not exists member_positions_position_idx on public.member_positions (position_code) where ended_on is null;

alter table public.coop_positions enable row level security;
alter table public.member_positions enable row level security;
drop policy if exists coop_positions_read on public.coop_positions;
create policy coop_positions_read on public.coop_positions for select using (auth.uid() is not null);
drop policy if exists staff_coop_positions on public.coop_positions;
create policy staff_coop_positions on public.coop_positions for all using (public.is_staff()) with check (public.is_staff());
drop policy if exists staff_member_positions on public.member_positions;
create policy staff_member_positions on public.member_positions for all using (public.is_staff()) with check (public.is_staff());
drop policy if exists member_read_own_positions on public.member_positions;
create policy member_read_own_positions on public.member_positions for select using (member_id = public.current_member_id());

insert into public.coop_positions (code, name, body, is_elected, max_holders, description, sort_order) values
  ('BOD_CHAIR', 'Chairperson', 'board', true, 1, 'Presides over the Board and the General Assembly', 10),
  ('BOD_VICE', 'Vice-Chairperson', 'board', true, 1, 'Acts for the Chairperson in the Chairperson''s absence', 20),
  ('BOD_SECRETARY', 'Board Secretary', 'board', true, 1, 'Keeps the minutes and records of the Board', 30),
  ('BOD_TREASURER', 'Treasurer', 'board', true, 1, 'Responsible for cooperative funds with the manager and bookkeeper', 40),
  ('BOD_DIRECTOR', 'Board Director', 'board', true, null, 'Elected member of the Board of Directors', 50),
  ('AUD_CHAIR', 'Audit Committee Chairperson', 'audit', true, 1, 'Leads the independent review of the books', 100),
  ('AUD_MEMBER', 'Audit Committee Member', 'audit', true, null, null, 110),
  ('ELEC_CHAIR', 'Election Committee Chairperson', 'election', true, 1, 'Runs the election of directors and committees', 200),
  ('ELEC_MEMBER', 'Election Committee Member', 'election', true, null, null, 210),
  ('ETH_CHAIR', 'Ethics Committee Chairperson', 'ethics', true, 1, 'Handles discipline and the code of ethics', 300),
  ('ETH_MEMBER', 'Ethics Committee Member', 'ethics', true, null, null, 310),
  ('MED_CHAIR', 'Mediation and Conciliation Committee Chairperson', 'mediation', true, 1, 'Settles disputes between members and the cooperative', 400),
  ('MED_MEMBER', 'Mediation and Conciliation Committee Member', 'mediation', true, null, null, 410),
  ('CRED_CHAIR', 'Credit Committee Chairperson', 'credit', false, 1, 'Reviews loan applications and collections', 500),
  ('CRED_MEMBER', 'Credit Committee Member', 'credit', false, null, null, 510),
  ('EDU_CHAIR', 'Education and Training Committee Chairperson', 'education', false, 1, 'Plans member education using the CETF', 600),
  ('EDU_MEMBER', 'Education and Training Committee Member', 'education', false, null, null, 610),
  ('GAD_CHAIR', 'Gender and Development Committee Chairperson', 'gad', false, 1, null, 700),
  ('GAD_MEMBER', 'Gender and Development Committee Member', 'gad', false, null, null, 710),
  ('MGR_GENERAL', 'General Manager', 'management', false, 1, 'Appointed by the Board to run daily operations', 800),
  ('MGR_BOOKKEEPER', 'Bookkeeper', 'management', false, null, 'Keeps the books and statements', 810),
  ('MGR_CASHIER', 'Cashier / Collection Officer', 'management', false, null, null, 820),
  ('MGR_LOAN', 'Loan Officer', 'management', false, null, null, 830),
  ('MGR_MEMBERSHIP', 'Membership Officer', 'management', false, null, null, 840),
  ('MGR_ENCODER', 'Encoder', 'management', false, null, 'Encodes daily collections and disbursements', 850),
  ('MGR_DISPATCHER', 'Dispatcher', 'management', false, null, 'Scans driver QR codes at the terminal', 860)
on conflict (code) do nothing;

create or replace function public.assign_member_position(payload jsonb)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_member uuid := (payload->>'member_id')::uuid;
  v_code text := payload->>'position_code';
  pos public.coop_positions%rowtype;
  v_holders int;
  v_id uuid;
begin
  if not public.is_staff() then raise exception 'Unauthorized'; end if;
  select * into pos from public.coop_positions where code = v_code and is_active;
  if not found then raise exception 'Position not found'; end if;
  if not exists (select 1 from public.members where id = v_member and status = 'active') then
    raise exception 'Only active members can hold a position';
  end if;
  -- terms whose planned end date has passed are closed first, so seats free up on their own
  update public.member_positions set ended_on = term_end
  where position_code = v_code and ended_on is null and term_end is not null and term_end < public.ph_today();
  if exists (select 1 from public.member_positions where member_id = v_member and position_code = v_code and ended_on is null) then
    raise exception 'This member already holds that position';
  end if;
  select count(*) into v_holders from public.member_positions where position_code = v_code and ended_on is null;
  if pos.max_holders is not null and v_holders >= pos.max_holders then
    raise exception '% already has % holder(s). End the current term first.', pos.name, v_holders;
  end if;
  insert into public.member_positions (member_id, position_code, term_start, term_end, notes, created_by)
  values (v_member, v_code, coalesce(nullif(payload->>'term_start', '')::date, public.ph_today()),
          nullif(payload->>'term_end', '')::date, nullif(payload->>'notes', ''), auth.uid())
  returning id into v_id;
  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  values (auth.uid(), 'assign_member_position', 'member_positions', v_id, jsonb_build_object('member_id', v_member, 'position', v_code));
  return jsonb_build_object('id', v_id);
end;
$$;

create or replace function public.end_member_position(p_id uuid, p_ended_on date default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_staff() then raise exception 'Unauthorized'; end if;
  update public.member_positions
  set ended_on = coalesce(p_ended_on, public.ph_today())
  where id = p_id and ended_on is null;
  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  values (auth.uid(), 'end_member_position', 'member_positions', p_id, '{}'::jsonb);
  return jsonb_build_object('id', p_id);
end;
$$;
grant execute on function public.assign_member_position(jsonb) to authenticated;
grant execute on function public.end_member_position(uuid, date) to authenticated;

-- ---------------------------------------------------------------------------
-- 7. Permanent driver QR
-- ---------------------------------------------------------------------------
alter table public.drivers add column if not exists qr_code text;
update public.drivers
set qr_code = replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')
where qr_code is null;
alter table public.drivers
  alter column qr_code set default (replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''));
alter table public.drivers alter column qr_code set not null;
create unique index if not exists drivers_qr_code_unique on public.drivers (qr_code);

-- A driver sees only their own code; staff and the encoder can fetch any
create or replace function public.get_driver_qr(p_driver_id uuid default null)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare d public.drivers%rowtype;
begin
  if p_driver_id is null then
    select * into d from public.drivers where user_id = auth.uid() limit 1;
  elsif public.can_encode() then
    select * into d from public.drivers where id = p_driver_id;
  else
    select * into d from public.drivers where id = p_driver_id and user_id = auth.uid();
  end if;
  if not found then raise exception 'Driver not found'; end if;
  return jsonb_build_object('driver_id', d.id, 'full_name', d.full_name, 'license_number', d.license_number,
                            'status', d.status, 'qr_code', d.qr_code);
end;
$$;

create or replace function public.list_driver_qr(p_include_inactive boolean default false)
returns table (driver_id uuid, full_name text, license_number text, status text, qr_code text, has_login boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.can_encode() then raise exception 'Unauthorized'; end if;
  return query
  select d.id, d.full_name, d.license_number, d.status, d.qr_code, d.user_id is not null
  from public.drivers d
  where p_include_inactive or d.status <> 'inactive'
  order by d.full_name;
end;
$$;

-- Lost or leaked printout: issue a new code; the old paper stops working
create or replace function public.regenerate_driver_qr(p_driver_id uuid)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare v text;
begin
  if not public.is_staff() then raise exception 'Unauthorized'; end if;
  v := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  update public.drivers set qr_code = v where id = p_driver_id;
  if not found then raise exception 'Driver not found'; end if;
  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  values (auth.uid(), 'regenerate_driver_qr', 'drivers', p_driver_id, '{}'::jsonb);
  return jsonb_build_object('driver_id', p_driver_id, 'qr_code', v);
end;
$$;

-- Dispatcher scans the printed driver QR: resolves the driver's current trip and counts the scan on it
create or replace function public.scan_driver_qr(p_code text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  drv public.drivers%rowtype;
  d public.dispatches%rowtype;
  next_count int;
  scan_id uuid;
  v_plate text;
  v_route text;
  v_trips int;
begin
  if not public.is_dispatcher() then raise exception 'Unauthorized'; end if;

  select * into drv from public.drivers where qr_code = trim(p_code);
  if not found then raise exception 'Invalid or unknown driver QR'; end if;
  if drv.status = 'inactive' then raise exception 'Driver % is not active', drv.full_name; end if;

  select * into d
  from public.dispatches
  where driver_id = drv.id
    and (status = 'ongoing' or (status = 'scheduled' and scheduled_departure <= now() + interval '12 hours'))
  order by (status = 'ongoing') desc, scheduled_departure asc
  limit 1
  for update;
  if not found then raise exception 'No scheduled or ongoing trip for %', drv.full_name; end if;

  next_count := coalesce(d.passenger_count, 0) + 1;
  update public.dispatches
  set passenger_count = next_count,
      status = case when status = 'scheduled' then 'ongoing' else status end,
      actual_departure = case when actual_departure is null then now() else actual_departure end
  where id = d.id;

  insert into public.dispatch_boarding_scans (dispatch_id, token_id, scanned_by, passenger_count_after)
  values (d.id, null, auth.uid(), next_count)
  returning id into scan_id;

  select v.plate_number into v_plate from public.vehicles v where v.id = d.vehicle_id;
  select r.name into v_route from public.routes r where r.id = d.route_id;
  select count(*)::int into v_trips from public.dispatches x
  where x.driver_id = drv.id and x.status in ('ongoing', 'completed')
    and (x.scheduled_departure at time zone 'Asia/Manila')::date = public.ph_today();

  return jsonb_build_object(
    'scan_id', scan_id,
    'dispatch_id', d.id,
    'dispatch_number', d.dispatch_number,
    'passenger_count', next_count,
    'driver_id', drv.id,
    'driver_name', drv.full_name,
    'vehicle_plate', v_plate,
    'route_name', v_route,
    'trips_today', v_trips,
    'scanned_at', now()
  );
end;
$$;

grant execute on function public.get_driver_qr(uuid) to authenticated;
grant execute on function public.list_driver_qr(boolean) to authenticated;
grant execute on function public.regenerate_driver_qr(uuid) to authenticated;
grant execute on function public.scan_driver_qr(text) to authenticated;

-- Make the new functions visible to the API immediately
notify pgrst, 'reload schema';
