-- 032: Period close, fixed assets and depreciation, loan reclassification and provision,
-- year-end close with surplus distribution, and the Operations Inbox (exceptions).
-- Requires 029-031. Safe to re-run. See docs/FINANCIAL_EXPERT.md sections 6-8.

-- ---------------------------------------------------------------------------
-- Extra account map keys for the PPE register
-- ---------------------------------------------------------------------------
insert into public.gl_account_map (event_key, account_id, description)
select m.event_key, c.id, m.description
from (values
  ('ppe_building', '1510', 'Building and improvements'),
  ('ppe_building_accum', '1511', 'Accumulated depreciation - building'),
  ('ppe_leased_building', '1520', 'Building on leased/usufruct land'),
  ('ppe_leased_building_accum', '1521', 'Accumulated depreciation - leased building'),
  ('ppe_furniture', '1530', 'Furniture, fixtures and equipment'),
  ('ppe_furniture_accum', '1531', 'Accumulated depreciation - furniture'),
  ('ppe_transport', '1540', 'Transportation equipment'),
  ('ppe_transport_accum', '1541', 'Accumulated depreciation - transportation')
) as m(event_key, code, description)
join public.chart_of_accounts c on c.code = m.code
on conflict (event_key) do nothing;

-- ---------------------------------------------------------------------------
-- Fixed assets register
-- ---------------------------------------------------------------------------
create table if not exists public.fixed_assets (
  id uuid primary key default gen_random_uuid(),
  asset_code text unique,
  name text not null,
  asset_class text not null check (asset_class in ('building', 'leased_building', 'furniture', 'transport')),
  cost numeric(18, 2) not null check (cost >= 0),
  salvage_value numeric(18, 2) not null default 0,
  useful_life_months int not null check (useful_life_months > 0),
  acquired_on date,
  depreciation_start date not null,
  accumulated_depreciation numeric(18, 2) not null default 0,
  asset_account_id uuid references public.chart_of_accounts (id),
  accum_account_id uuid references public.chart_of_accounts (id),
  vehicle_id uuid references public.vehicles (id),
  status text not null default 'active',
  created_at timestamptz not null default now()
);

create table if not exists public.fixed_asset_depreciation (
  id uuid primary key default gen_random_uuid(),
  asset_id uuid not null references public.fixed_assets (id) on delete cascade,
  period text not null,
  amount numeric(18, 2) not null,
  journal_entry_id uuid,
  unique (asset_id, period)
);

alter table public.fixed_assets enable row level security;
alter table public.fixed_asset_depreciation enable row level security;
drop policy if exists staff_fixed_assets on public.fixed_assets;
create policy staff_fixed_assets on public.fixed_assets for all using (public.is_staff()) with check (public.is_staff());
drop policy if exists staff_fixed_asset_depreciation on public.fixed_asset_depreciation;
create policy staff_fixed_asset_depreciation on public.fixed_asset_depreciation
  for select using (public.is_staff());

-- Seed from the cooperative's Note on PPE (as of Dec 31, 2025). Cost and accumulated depreciation come from the
-- printed note; life is derived (368,497/24,566 = 15 years; 154,833/15,483 = 10 years). Only seeded when empty.
-- The opening balance entry (Operations > Opening Balances) must carry the same cost and accumulated depreciation.
insert into public.fixed_assets
  (asset_code, name, asset_class, cost, salvage_value, useful_life_months, depreciation_start, accumulated_depreciation, asset_account_id, accum_account_id)
select 'FA-BLDG-001', 'Building and Improvements', 'building', 368497.00, 0, 180, date '2026-01-01', 98266.00,
       public.gl_account('ppe_building'), public.gl_account('ppe_building_accum')
where not exists (select 1 from public.fixed_assets);

insert into public.fixed_assets
  (asset_code, name, asset_class, cost, salvage_value, useful_life_months, depreciation_start, accumulated_depreciation, asset_account_id, accum_account_id)
select 'FA-LAND-001', 'Building on Leased/Usufruct Land', 'leased_building', 154833.00, 0, 120, date '2026-01-01', 77417.00,
       public.gl_account('ppe_leased_building'), public.gl_account('ppe_leased_building_accum')
where not exists (select 1 from public.fixed_assets where asset_code = 'FA-LAND-001')
  and exists (select 1 from public.fixed_assets where asset_code = 'FA-BLDG-001');

create or replace function public.add_fixed_asset(payload jsonb)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_class text := payload->>'asset_class';
  v_cost numeric(18, 2) := (payload->>'cost')::numeric;
  v_asset uuid;
  v_accum uuid;
  v_id uuid;
  v_journal uuid;
  v_acq date := coalesce(nullif(payload->>'acquired_on', '')::date, public.ph_today());
  v_post boolean := coalesce((payload->>'post_acquisition')::boolean, true);
  v_credit uuid;
begin
  if not public.is_staff() then raise exception 'Unauthorized'; end if;
  if v_cost is null or v_cost <= 0 then raise exception 'Cost must be positive'; end if;

  v_asset := public.gl_account(case v_class when 'building' then 'ppe_building' when 'leased_building' then 'ppe_leased_building'
                                            when 'furniture' then 'ppe_furniture' when 'transport' then 'ppe_transport'
                                            else null end);
  v_accum := public.gl_account(case v_class when 'building' then 'ppe_building_accum' when 'leased_building' then 'ppe_leased_building_accum'
                                            when 'furniture' then 'ppe_furniture_accum' when 'transport' then 'ppe_transport_accum'
                                            else null end);

  insert into public.fixed_assets (
    asset_code, name, asset_class, cost, salvage_value, useful_life_months, acquired_on, depreciation_start,
    accumulated_depreciation, asset_account_id, accum_account_id, vehicle_id
  ) values (
    coalesce(nullif(payload->>'asset_code', ''), 'FA-' || upper(left(gen_random_uuid()::text, 8))),
    payload->>'name', v_class, v_cost,
    coalesce((payload->>'salvage_value')::numeric, 0),
    (payload->>'useful_life_months')::int,
    v_acq,
    coalesce(nullif(payload->>'depreciation_start', '')::date, date_trunc('month', v_acq + interval '1 month')::date),
    coalesce((payload->>'accumulated_depreciation')::numeric, 0),
    v_asset, v_accum, nullif(payload->>'vehicle_id', '')::uuid
  ) returning id into v_id;

  if v_post then
    v_credit := case when coalesce(payload->>'payment', 'cash') = 'payable' then public.gl_account('accounts_payable')
                     else public.cash_account_for(coalesce(payload->>'payment_method', 'cash'), 'sales') end;
    v_journal := public.post_ledger_entry(
      'FA-' || upper(left(v_id::text, 8)), 'Acquisition: ' || (payload->>'name'), v_acq, 'fixed_asset', v_id,
      jsonb_build_array(
        jsonb_build_object('account_id', v_asset, 'debit', v_cost, 'credit', 0),
        jsonb_build_object('account_id', v_credit, 'debit', 0, 'credit', v_cost)
      )
    );
    if coalesce(payload->>'payment', 'cash') = 'payable' then
      perform public.create_payable('FA-' || upper(left(v_id::text, 8)), 'Acquisition: ' || (payload->>'name'), v_cost, v_acq + 30, null, v_journal);
    end if;
  end if;

  return jsonb_build_object('asset_id', v_id, 'journal_entry_id', v_journal);
end;
$$;

-- Monthly straight-line depreciation; per-asset idempotent
create or replace function public.run_depreciation(p_month date)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_period text := to_char(p_month, 'YYYY-MM');
  v_end date := (date_trunc('month', p_month) + interval '1 month - 1 day')::date;
  a record;
  v_amt numeric(18, 2);
  v_total numeric(18, 2) := 0;
  v_lines jsonb := '[]'::jsonb;
  v_journal uuid;
  v_items jsonb := '[]'::jsonb;
  r record;
begin
  if not public.is_staff() then raise exception 'Unauthorized'; end if;
  if date_trunc('month', p_month) > date_trunc('month', public.ph_today()) then
    raise exception 'Cannot depreciate a future month';
  end if;

  for a in
    select * from public.fixed_assets
    where status = 'active' and depreciation_start <= v_end
      and not exists (select 1 from public.fixed_asset_depreciation d where d.asset_id = fixed_assets.id and d.period = v_period)
    order by asset_code
    for update
  loop
    v_amt := least(
      round((a.cost - a.salvage_value) / a.useful_life_months, 2),
      greatest(a.cost - a.salvage_value - a.accumulated_depreciation, 0)
    );
    continue when v_amt <= 0;
    v_total := v_total + v_amt;
    v_lines := v_lines || jsonb_build_array(
      jsonb_build_object('account_id', a.accum_account_id, 'debit', 0, 'credit', v_amt, 'description', 'Depreciation ' || a.name));
    v_items := v_items || jsonb_build_array(jsonb_build_object('asset_id', a.id, 'amount', v_amt));
  end loop;

  if v_total <= 0 then
    return jsonb_build_object('period', v_period, 'posted', false, 'message', 'Nothing to depreciate');
  end if;

  v_lines := jsonb_build_array(
    jsonb_build_object('account_id', public.gl_account('depreciation_expense'), 'debit', v_total, 'credit', 0,
                       'description', 'Depreciation ' || v_period)
  ) || v_lines;

  v_journal := public.post_ledger_entry(
    'DEP-' || replace(v_period, '-', ''), 'Monthly depreciation ' || v_period, v_end, 'depreciation', gen_random_uuid(), v_lines
  );

  for r in select * from jsonb_to_recordset(v_items) as x(asset_id uuid, amount numeric)
  loop
    insert into public.fixed_asset_depreciation (asset_id, period, amount, journal_entry_id)
    values (r.asset_id, v_period, r.amount, v_journal);
    update public.fixed_assets set accumulated_depreciation = accumulated_depreciation + r.amount where id = r.asset_id;
  end loop;

  return jsonb_build_object('period', v_period, 'posted', true, 'total', v_total, 'journal_entry_id', v_journal);
end;
$$;

-- ---------------------------------------------------------------------------
-- Loan reclassification (current <-> past due) and provision for probable losses
-- ---------------------------------------------------------------------------
create or replace function public.reclassify_loans(p_as_of date default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_asof date := coalesce(p_as_of, public.ph_today());
  l record;
  v_target text;
  v_lines jsonb := '[]'::jsonb;
  v_moved int := 0;
  v_from uuid;
  v_to uuid;
  v_journal uuid;
begin
  if not public.is_staff() then raise exception 'Unauthorized'; end if;

  for l in
    select ln.*,
      exists (select 1 from public.loan_schedules s
              where s.loan_id = ln.id and s.status <> 'paid' and s.due_date < v_asof) as overdue
    from public.loans ln
    where ln.status in ('active', 'delinquent') and ln.outstanding_principal > 0 and ln.classification <> 'restructured'
    for update
  loop
    v_target := case when l.overdue then 'past_due' else 'current' end;
    if v_target = l.classification then continue; end if;

    v_from := public.gl_account(case l.classification when 'past_due' then 'loans_receivable_past_due' else 'loans_receivable_current' end);
    v_to := public.gl_account(case v_target when 'past_due' then 'loans_receivable_past_due' else 'loans_receivable_current' end);
    v_lines := v_lines || jsonb_build_array(
      jsonb_build_object('account_id', v_to, 'debit', l.outstanding_principal, 'credit', 0, 'member_id', l.member_id, 'loan_id', l.id),
      jsonb_build_object('account_id', v_from, 'debit', 0, 'credit', l.outstanding_principal, 'member_id', l.member_id, 'loan_id', l.id));

    update public.loans
    set classification = v_target,
        status = case when v_target = 'past_due' then 'delinquent' else 'active' end
    where id = l.id;
    v_moved := v_moved + 1;
  end loop;

  if v_moved = 0 then
    return jsonb_build_object('moved', 0, 'posted', false);
  end if;

  v_journal := public.post_ledger_entry(
    'RECLASS-' || to_char(v_asof, 'YYYYMMDD'), 'Loan reclassification', v_asof, 'loan_reclass', gen_random_uuid(), v_lines
  );
  return jsonb_build_object('moved', v_moved, 'posted', true, 'journal_entry_id', v_journal);
end;
$$;

create or replace function public.compute_loan_provision(p_as_of date default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_asof date := coalesce(p_as_of, public.ph_today());
  v_rates jsonb;
  l record;
  v_days int;
  v_rate numeric;
  v_required numeric(18, 2) := 0;
  v_existing numeric(18, 2);
  v_delta numeric(18, 2);
  v_journal uuid;
  v_allow uuid;
  v_exp uuid;
begin
  if not public.is_staff() then raise exception 'Unauthorized'; end if;

  select value into v_rates from public.system_settings where key = 'loan_provision_rates';
  v_rates := coalesce(v_rates, '{}'::jsonb);

  for l in
    select ln.id, ln.outstanding_principal,
      (select min(s.due_date) from public.loan_schedules s
        where s.loan_id = ln.id and s.status <> 'paid' and s.due_date < v_asof) as oldest_due
    from public.loans ln
    where ln.status in ('active', 'delinquent') and ln.outstanding_principal > 0
  loop
    v_days := case when l.oldest_due is null then 0 else v_asof - l.oldest_due end;
    v_rate := coalesce((v_rates ->> case
      when v_days <= 0 then 'current'
      when v_days <= 30 then 'd1_30'
      when v_days <= 90 then 'd31_90'
      when v_days <= 180 then 'd91_180'
      when v_days <= 360 then 'd181_360'
      else 'd361_plus' end)::numeric, 0);
    v_required := v_required + round(l.outstanding_principal * v_rate / 100.0, 2);
  end loop;

  v_allow := public.gl_account('loan_allowance');
  v_exp := public.gl_account('loan_provision_expense');

  select coalesce(sum(jl.credit - jl.debit), 0) into v_existing
  from public.journal_lines jl
  join public.journal_entries e on e.id = jl.journal_entry_id and e.status = 'posted'
  where jl.account_id = v_allow and e.entry_date <= v_asof;

  v_delta := v_required - v_existing;
  if v_delta = 0 then
    return jsonb_build_object('required', v_required, 'existing', v_existing, 'posted', false);
  end if;

  v_journal := public.post_ledger_entry(
    'PROV-' || to_char(v_asof, 'YYYYMM'), 'Provision for probable losses on loans', v_asof, 'loan_provision', gen_random_uuid(),
    case when v_delta > 0 then
      jsonb_build_array(
        jsonb_build_object('account_id', v_exp, 'debit', v_delta, 'credit', 0),
        jsonb_build_object('account_id', v_allow, 'debit', 0, 'credit', v_delta))
    else
      jsonb_build_array(
        jsonb_build_object('account_id', v_allow, 'debit', -v_delta, 'credit', 0),
        jsonb_build_object('account_id', v_exp, 'debit', 0, 'credit', -v_delta))
    end
  );
  return jsonb_build_object('required', v_required, 'existing', v_existing, 'adjustment', v_delta, 'posted', true, 'journal_entry_id', v_journal);
end;
$$;

-- ---------------------------------------------------------------------------
-- Month-end automation + month close
-- ---------------------------------------------------------------------------
create or replace function public.run_month_end(p_month date)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_end date := (date_trunc('month', p_month) + interval '1 month - 1 day')::date;
  v_asof date := least(v_end, public.ph_today());
begin
  if not public.is_staff() then raise exception 'Unauthorized'; end if;
  return jsonb_build_object(
    'depreciation', public.run_depreciation(p_month),
    'reclassification', public.reclassify_loans(v_asof),
    'provision', public.compute_loan_provision(v_asof)
  );
end;
$$;

create or replace function public.close_fiscal_period(p_period text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_start date := (p_period || '-01')::date;
  v_end date := (date_trunc('month', (p_period || '-01')::date) + interval '1 month - 1 day')::date;
  v_diff numeric;
  v_pending int;
begin
  if not public.is_staff() then raise exception 'Unauthorized'; end if;

  select coalesce(sum(jl.debit - jl.credit), 0) into v_diff
  from public.journal_lines jl
  join public.journal_entries e on e.id = jl.journal_entry_id and e.status = 'posted'
  where e.entry_date <= v_end;
  if v_diff <> 0 then raise exception 'Trial balance is out of balance by %. Fix before closing.', v_diff; end if;

  select count(*) into v_pending from public.collection_transactions
  where verification_status = 'pending' and (collected_at at time zone 'Asia/Manila')::date between v_start and v_end;
  if v_pending > 0 then
    raise exception '% digital payment(s) in % are still unverified. Verify or reject them first.', v_pending, p_period;
  end if;

  insert into public.fiscal_periods (period, status, closed_by, closed_at)
  values (p_period, 'closed', auth.uid(), now())
  on conflict (period) do update set status = 'closed', closed_by = auth.uid(), closed_at = now();

  insert into public.audit_logs (actor_id, action, entity_type, metadata)
  values (auth.uid(), 'close_fiscal_period', 'fiscal_periods', jsonb_build_object('period', p_period));

  return jsonb_build_object('period', p_period, 'status', 'closed');
end;
$$;

create or replace function public.reopen_fiscal_period(p_period text, p_reason text)
returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_staff() then raise exception 'Unauthorized'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'A reason is required to reopen a period'; end if;
  update public.fiscal_periods set status = 'open', closed_by = null, closed_at = null where period = p_period;
  insert into public.audit_logs (actor_id, action, entity_type, metadata)
  values (auth.uid(), 'reopen_fiscal_period', 'fiscal_periods', jsonb_build_object('period', p_period, 'reason', p_reason));
  return jsonb_build_object('period', p_period, 'status', 'open');
end;
$$;

-- ---------------------------------------------------------------------------
-- Surplus preview and year-end close with distribution
-- ---------------------------------------------------------------------------
create or replace function public.year_net_surplus(p_year int)
returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce(sum(jl.credit - jl.debit), 0)::numeric
  from public.journal_lines jl
  join public.journal_entries e on e.id = jl.journal_entry_id and e.status = 'posted'
  join public.chart_of_accounts a on a.id = jl.account_id
  where a.account_type in ('income', 'expense')
    and e.entry_date between make_date(p_year, 1, 1) and make_date(p_year, 12, 31)
    and coalesce(e.source_type, '') not in ('closing', 'distribution')
    and public.is_staff();
$$;

create or replace function public.get_surplus_preview(p_year int)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_s jsonb;
  v_surplus numeric(18, 2);
  v_reserve numeric(18, 2); v_cl numeric(18, 2); v_ca numeric(18, 2); v_opt numeric(18, 2); v_com numeric(18, 2);
  v_rem numeric(18, 2);
begin
  if not public.is_staff() then raise exception 'Unauthorized'; end if;
  select value into v_s from public.system_settings where key = 'surplus_distribution';
  v_s := coalesce(v_s, '{"reserve":10,"cetf_local":5,"cetf_apex":5,"optional":7,"community":3}'::jsonb);
  v_surplus := public.year_net_surplus(p_year);

  if v_surplus > 0 then
    v_reserve := round(v_surplus * coalesce((v_s->>'reserve')::numeric, 10) / 100, 2);
    v_cl := round(v_surplus * coalesce((v_s->>'cetf_local')::numeric, 5) / 100, 2);
    v_ca := round(v_surplus * coalesce((v_s->>'cetf_apex')::numeric, 5) / 100, 2);
    v_opt := round(v_surplus * coalesce((v_s->>'optional')::numeric, 7) / 100, 2);
    v_com := round(v_surplus * coalesce((v_s->>'community')::numeric, 3) / 100, 2);
    v_rem := v_surplus - v_reserve - v_cl - v_ca - v_opt - v_com;
  else
    v_reserve := 0; v_cl := 0; v_ca := 0; v_opt := 0; v_com := 0; v_rem := 0;
  end if;

  return jsonb_build_object(
    'year', p_year,
    'net_surplus', v_surplus,
    'reserve', v_reserve, 'cetf_local', v_cl, 'cetf_apex', v_ca, 'optional', v_opt, 'community', v_com,
    'remainder', v_rem,
    'percentages', v_s,
    'already_closed', exists (
      select 1 from public.journal_entries
      where source_type = 'closing' and source_id = md5('close:' || p_year::text)::uuid and status = 'posted')
  );
end;
$$;

create or replace function public.close_fiscal_year(p_year int, p_interest_pct numeric default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_start date := make_date(p_year, 1, 1);
  v_end date := make_date(p_year, 12, 31);
  v_close_src uuid := md5('close:' || p_year::text)::uuid;
  v_dist_src uuid := md5('distribute:' || p_year::text)::uuid;
  v_prev jsonb;
  v_surplus numeric(18, 2);
  v_pending int;
  v_lines jsonb := '[]'::jsonb;
  r record;
  v_close_entry uuid;
  v_dist_entry uuid;
  v_dist_lines jsonb;
  v_interest numeric(18, 2);
  v_patronage numeric(18, 2);
  m int;
begin
  if not public.is_staff() then raise exception 'Unauthorized'; end if;

  if exists (select 1 from public.journal_entries where source_type = 'closing' and source_id = v_close_src and status = 'posted') then
    raise exception 'Fiscal year % is already closed', p_year;
  end if;

  select count(*) into v_pending from public.collection_transactions
  where verification_status = 'pending' and (collected_at at time zone 'Asia/Manila')::date between v_start and v_end;
  if v_pending > 0 then raise exception '% digital payment(s) in % are still unverified', v_pending, p_year; end if;

  v_prev := public.get_surplus_preview(p_year);
  v_surplus := (v_prev->>'net_surplus')::numeric;

  if v_surplus > 0 and (v_prev->>'remainder')::numeric > 0 and p_interest_pct is null then
    raise exception 'The Board must decide the split of the remainder (interest on share capital vs patronage refund)';
  end if;
  if p_interest_pct is not null and (p_interest_pct < 0 or p_interest_pct > 100) then
    raise exception 'Interest percentage must be between 0 and 100';
  end if;

  -- Closing entry: zero every income/expense account for the year, net to 3900
  for r in
    select a.id, sum(jl.credit - jl.debit) as net
    from public.journal_lines jl
    join public.journal_entries e on e.id = jl.journal_entry_id and e.status = 'posted'
    join public.chart_of_accounts a on a.id = jl.account_id
    where a.account_type in ('income', 'expense')
      and e.entry_date between v_start and v_end
      and coalesce(e.source_type, '') not in ('closing', 'distribution')
    group by a.id
    having sum(jl.credit - jl.debit) <> 0
  loop
    if r.net > 0 then
      v_lines := v_lines || jsonb_build_array(jsonb_build_object('account_id', r.id, 'debit', r.net, 'credit', 0));
    else
      v_lines := v_lines || jsonb_build_array(jsonb_build_object('account_id', r.id, 'debit', 0, 'credit', -r.net));
    end if;
  end loop;

  if jsonb_array_length(v_lines) > 0 then
    v_lines := v_lines || jsonb_build_array(
      case when v_surplus >= 0
        then jsonb_build_object('account_id', public.gl_account('net_surplus'), 'debit', 0, 'credit', v_surplus)
        else jsonb_build_object('account_id', public.gl_account('net_surplus'), 'debit', -v_surplus, 'credit', 0) end);
    v_close_entry := public.post_ledger_entry(
      'CLOSE-' || p_year, 'Year-end closing ' || p_year, v_end, 'closing', v_close_src, v_lines, false, null, true);
  end if;

  -- Distribution of positive net surplus
  if v_surplus > 0 then
    v_interest := round(((v_prev->>'remainder')::numeric) * coalesce(p_interest_pct, 0) / 100, 2);
    v_patronage := (v_prev->>'remainder')::numeric - v_interest;
    v_dist_lines := jsonb_build_array(
      jsonb_build_object('account_id', public.gl_account('net_surplus'), 'debit', v_surplus, 'credit', 0),
      jsonb_build_object('account_id', public.gl_account('reserve_fund'), 'debit', 0, 'credit', (v_prev->>'reserve')::numeric),
      jsonb_build_object('account_id', public.gl_account('cetf_local'), 'debit', 0, 'credit', (v_prev->>'cetf_local')::numeric),
      jsonb_build_object('account_id', public.gl_account('cetf_apex'), 'debit', 0, 'credit', (v_prev->>'cetf_apex')::numeric),
      jsonb_build_object('account_id', public.gl_account('optional_fund'), 'debit', 0, 'credit', (v_prev->>'optional')::numeric),
      jsonb_build_object('account_id', public.gl_account('community_fund'), 'debit', 0, 'credit', (v_prev->>'community')::numeric),
      jsonb_build_object('account_id', public.gl_account('interest_share_capital_payable'), 'debit', 0, 'credit', v_interest),
      jsonb_build_object('account_id', public.gl_account('patronage_refund_payable'), 'debit', 0, 'credit', v_patronage)
    );
    v_dist_entry := public.post_ledger_entry(
      'DIST-' || p_year, 'Distribution of net surplus ' || p_year, v_end, 'distribution', v_dist_src, v_dist_lines, false, null, true);
  end if;

  for m in 1..12 loop
    insert into public.fiscal_periods (period, status, closed_by, closed_at)
    values (to_char(make_date(p_year, m, 1), 'YYYY-MM'), 'closed', auth.uid(), now())
    on conflict (period) do update set status = 'closed', closed_by = auth.uid(), closed_at = now();
  end loop;

  insert into public.audit_logs (actor_id, action, entity_type, metadata)
  values (auth.uid(), 'close_fiscal_year', 'fiscal_periods',
          jsonb_build_object('year', p_year, 'net_surplus', v_surplus, 'interest_pct', p_interest_pct));

  return jsonb_build_object(
    'year', p_year, 'net_surplus', v_surplus,
    'closing_entry', v_close_entry, 'distribution_entry', v_dist_entry,
    'interest_on_share_capital', v_interest, 'patronage_refund', v_patronage
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Operations Inbox: everything that needs a human (nothing else does)
-- ---------------------------------------------------------------------------
create or replace function public.operations_exceptions()
returns table (
  kind text, severity text, title text, detail text, amount numeric, ref_id uuid, occurred_on date, action text
)
language plpgsql stable security definer set search_path = public as $$
declare
  v_prev_start date := (date_trunc('month', public.ph_today()) - interval '1 month')::date;
  v_prev_end date := (date_trunc('month', public.ph_today()) - interval '1 day')::date;
  v_prev_period text := to_char((date_trunc('month', public.ph_today()) - interval '1 month')::date, 'YYYY-MM');
  v_rates jsonb;
  v_loans_ctrl numeric;
  v_loans_sub numeric;
begin
  if not public.is_staff() then raise exception 'Unauthorized'; end if;

  -- 1. Digital payments awaiting verification
  return query
  select 'unverified_payment', 'warning', 'Digital payment awaiting verification',
         coalesce(c.receipt_number, '') || ' via ' || c.payment_method || coalesce(' ref ' || c.payment_reference, ''),
         c.total_amount, c.id, (c.collected_at at time zone 'Asia/Manila')::date, 'verify_collection'
  from public.collection_transactions c
  where c.verification_status = 'pending';

  -- 2. Unbalanced posted entries (should never happen)
  return query
  select 'unbalanced_entry', 'error', 'Journal entry does not balance',
         e.reference || ' (' || coalesce(e.description, '') || ')',
         sum(jl.debit) - sum(jl.credit), e.id, e.entry_date, 'review_entry'
  from public.journal_entries e join public.journal_lines jl on jl.journal_entry_id = e.id
  where e.status = 'posted'
  group by e.id, e.reference, e.description, e.entry_date
  having sum(jl.debit) <> sum(jl.credit);

  -- 3. Entries the system posted but wants a person to look at
  return query
  select 'review_entry', 'warning', 'Posted entry needs review',
         e.reference || ': ' || coalesce(e.review_reason, ''),
         (select coalesce(sum(jl.debit), 0) from public.journal_lines jl where jl.journal_entry_id = e.id),
         e.id, e.entry_date, 'review_entry'
  from public.journal_entries e
  where e.status = 'posted' and e.needs_review;

  -- 4. Accounts used without statement mapping
  return query
  select 'unmapped_account', 'error', 'Account is missing statement mapping',
         a.code || ' ' || a.name, null::numeric, a.id, null::date, 'account_map'
  from public.chart_of_accounts a
  where a.code <> '3900'
    and (a.fs_line is null or (a.statement = 'SFC' and a.cashflow_class is null))
    and exists (select 1 from public.journal_lines jl where jl.account_id = a.id);

  -- 5. Previous month not closed after day 10
  if public.ph_today() > v_prev_end + 10
     and exists (select 1 from public.journal_entries where entry_date between v_prev_start and v_prev_end)
     and not exists (select 1 from public.fiscal_periods where period = v_prev_period and status = 'closed') then
    return query select 'period_close_due', 'warning', 'Month is ready to close',
      'Run month-end and close ' || v_prev_period, null::numeric, null::uuid, v_prev_end, 'close_period';
  end if;

  -- 6. Depreciation not run for the previous month
  if exists (select 1 from public.fixed_assets fa
             where fa.status = 'active' and fa.depreciation_start <= v_prev_end
               and fa.cost - fa.salvage_value - fa.accumulated_depreciation > 0
               and not exists (select 1 from public.fixed_asset_depreciation d where d.asset_id = fa.id and d.period = v_prev_period)) then
    return query select 'depreciation_due', 'info', 'Depreciation not yet posted',
      'Run month-end for ' || v_prev_period, null::numeric, null::uuid, v_prev_end, 'close_period';
  end if;

  -- 7. Provision rates not configured while loans exist
  select value into v_rates from public.system_settings where key = 'loan_provision_rates';
  if exists (select 1 from public.loans where status in ('active', 'delinquent') and outstanding_principal > 0)
     and not exists (select 1 from jsonb_each_text(coalesce(v_rates, '{}'::jsonb)) j where coalesce(j.value::numeric, 0) > 0) then
    return query select 'provision_rates', 'warning', 'Loan provision rates are not set',
      'All aging buckets are 0%. The Board and auditor should set rates in Settings.', null::numeric, null::uuid, null::date, 'settings';
  end if;

  -- 8. Loan control accounts vs loan subledger
  select coalesce(sum(jl.debit - jl.credit), 0) into v_loans_ctrl
  from public.journal_lines jl
  join public.chart_of_accounts a on a.id = jl.account_id
  join public.journal_entries e on e.id = jl.journal_entry_id and e.status = 'posted'
  where a.code in ('1120', '1121', '1122');
  select coalesce(sum(outstanding_principal), 0) into v_loans_sub
  from public.loans where status in ('active', 'delinquent');
  if abs(v_loans_ctrl - v_loans_sub) > 0.01 then
    return query select 'loan_subledger_mismatch', 'error', 'Loans receivable does not match loan subledger',
      'Ledger ' || v_loans_ctrl || ' vs loans ' || v_loans_sub || ' (enter opening loan balances per loan if this is the first year)',
      v_loans_ctrl - v_loans_sub, null::uuid, null::date, 'review_ledger';
  end if;

  -- 9. Member-tagged balances vs control accounts (share capital, subscription, savings deposit)
  return query
  select 'member_subledger_mismatch', 'warning', 'Member balances do not add up to the ledger',
         a.code || ' ' || a.name || ': ledger ' || ctrl.bal || ' vs members ' || coalesce(sub.bal, 0),
         ctrl.bal - coalesce(sub.bal, 0), a.id, null::date, 'review_ledger'
  from public.chart_of_accounts a
  join lateral (
    select coalesce(sum(jl.credit - jl.debit), 0) as bal
    from public.journal_lines jl join public.journal_entries e on e.id = jl.journal_entry_id and e.status = 'posted'
    where jl.account_id = a.id) ctrl on true
  left join lateral (
    select coalesce(sum(jl.credit - jl.debit), 0) as bal
    from public.journal_lines jl join public.journal_entries e on e.id = jl.journal_entry_id and e.status = 'posted'
    where jl.account_id = a.id and jl.member_id is not null) sub on true
  where a.code in ('3010', '3020', '2110') and abs(ctrl.bal - coalesce(sub.bal, 0)) > 0.01;
end;
$$;

-- Audit trail for changes to the settings that drive money (percentages and rates)
create or replace function public.log_system_setting_change()
returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.key in ('surplus_distribution', 'loan_provision_rates', 'payroll_statutory', 'loan_service_fee') then
    insert into public.audit_logs (actor_id, action, entity_type, metadata)
    values (auth.uid(), 'setting_changed', 'system_settings',
            jsonb_build_object('key', new.key, 'old', case when tg_op = 'UPDATE' then old.value end, 'new', new.value));
  end if;
  return new;
end;
$$;
revoke all on function public.log_system_setting_change() from public, anon, authenticated;

drop trigger if exists trg_log_system_setting on public.system_settings;
create trigger trg_log_system_setting
  after insert or update on public.system_settings
  for each row execute function public.log_system_setting_change();

-- Clear a review flag after a person has looked at the entry
create or replace function public.resolve_entry_review(p_entry_id uuid, p_note text default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_staff() then raise exception 'Unauthorized'; end if;
  update public.journal_entries set needs_review = false where id = p_entry_id and needs_review;
  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  values (auth.uid(), 'resolve_entry_review', 'journal_entries', p_entry_id, jsonb_build_object('note', p_note));
  return jsonb_build_object('entry_id', p_entry_id, 'needs_review', false);
end;
$$;

grant execute on function public.resolve_entry_review(uuid, text) to authenticated;
grant execute on function public.add_fixed_asset(jsonb) to authenticated;
grant execute on function public.run_depreciation(date) to authenticated;
grant execute on function public.reclassify_loans(date) to authenticated;
grant execute on function public.compute_loan_provision(date) to authenticated;
grant execute on function public.run_month_end(date) to authenticated;
grant execute on function public.close_fiscal_period(text) to authenticated;
grant execute on function public.reopen_fiscal_period(text, text) to authenticated;
grant execute on function public.year_net_surplus(int) to authenticated;
grant execute on function public.get_surplus_preview(int) to authenticated;
grant execute on function public.close_fiscal_year(int, numeric) to authenticated;
grant execute on function public.operations_exceptions() to authenticated;
