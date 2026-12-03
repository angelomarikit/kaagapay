-- 030: Posting engine and rewired money-moving RPCs.
-- Every ledger posting goes through post_ledger_entry. Accounts come from gl_account_map,
-- contribution_categories.gl_account_id or expense_category_map. See docs/FINANCIAL_EXPERT.md.
-- Requires 029. Safe to re-run.

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
create or replace function public.ph_today()
returns date language sql stable as $$ select (now() at time zone 'Asia/Manila')::date $$;

create table if not exists public.fiscal_periods (
  period text primary key,                       -- 'YYYY-MM'
  status text not null default 'open' check (status in ('open', 'closed')),
  closed_by uuid references public.profiles (id),
  closed_at timestamptz
);
alter table public.fiscal_periods enable row level security;
drop policy if exists staff_fiscal_periods_read on public.fiscal_periods;
create policy staff_fiscal_periods_read on public.fiscal_periods for select using (public.is_staff());

create or replace function public.assert_period_open(p_date date)
returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if exists (select 1 from public.fiscal_periods where period = to_char(p_date, 'YYYY-MM') and status = 'closed') then
    raise exception 'Period % is closed. Ask the approver to reopen it first.', to_char(p_date, 'YYYY-MM');
  end if;
end;
$$;

create or replace function public.gl_account(p_key text)
returns uuid
language plpgsql stable security definer set search_path = public as $$
declare v uuid;
begin
  select account_id into v from public.gl_account_map where event_key = p_key;
  if v is null then
    raise exception 'Account mapping missing for "%". Set it in Operations > Account map.', p_key;
  end if;
  return v;
end;
$$;

-- Cash leg: cash on hand for cash; otherwise a bank account by purpose
create or replace function public.cash_account_for(p_method text, p_purpose text default 'sales')
returns uuid
language plpgsql stable security definer set search_path = public as $$
begin
  if coalesce(p_method, 'cash') = 'cash' then
    return public.gl_account('cash_on_hand');
  end if;
  return public.gl_account(
    case p_purpose when 'butaw' then 'bank_butaw' when 'share' then 'bank_cshare' else 'bank_sales' end
  );
end;
$$;

-- The one and only writer of journal entries
create or replace function public.post_ledger_entry(
  p_reference text,
  p_description text,
  p_entry_date date,
  p_source_type text,
  p_source_id uuid,
  p_lines jsonb,
  p_needs_review boolean default false,
  p_review_reason text default null,
  p_force boolean default false
)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_entry uuid;
  v_existing uuid;
  v_debit numeric(18, 2) := 0;
  v_credit numeric(18, 2) := 0;
  v_date date := coalesce(p_entry_date, public.ph_today());
  l jsonb;
  d numeric(18, 2);
  c numeric(18, 2);
begin
  if p_source_type is not null and p_source_id is not null then
    select id into v_existing
    from public.journal_entries
    where source_type = p_source_type and source_id = p_source_id and status = 'posted'
    limit 1;
    if v_existing is not null then return v_existing; end if;
  end if;

  if not p_force then perform public.assert_period_open(v_date); end if;

  for l in select * from jsonb_array_elements(p_lines)
  loop
    d := round(coalesce(nullif(l->>'debit', '')::numeric, 0), 2);
    c := round(coalesce(nullif(l->>'credit', '')::numeric, 0), 2);
    if d < 0 or c < 0 or (d > 0 and c > 0) then raise exception 'Invalid journal line'; end if;
    if not exists (select 1 from public.chart_of_accounts a where a.id = (l->>'account_id')::uuid and a.is_active) then
      raise exception 'Account % is missing or inactive', l->>'account_id';
    end if;
    v_debit := v_debit + d;
    v_credit := v_credit + c;
  end loop;

  if v_debit <> v_credit or v_debit = 0 then
    raise exception 'Journal entry must balance and be non-zero (debit %, credit %)', v_debit, v_credit;
  end if;

  insert into public.journal_entries (
    reference, description, entry_date, status, source_type, source_id,
    posted_by, posted_at, needs_review, review_reason
  ) values (
    p_reference, p_description, v_date, 'posted', p_source_type, p_source_id,
    auth.uid(), now(), p_needs_review, p_review_reason
  ) returning id into v_entry;

  for l in select * from jsonb_array_elements(p_lines)
  loop
    d := round(coalesce(nullif(l->>'debit', '')::numeric, 0), 2);
    c := round(coalesce(nullif(l->>'credit', '')::numeric, 0), 2);
    if d = 0 and c = 0 then continue; end if;
    insert into public.journal_lines (journal_entry_id, account_id, description, debit, credit, member_id, loan_id)
    values (
      v_entry,
      (l->>'account_id')::uuid,
      l->>'description',
      d, c,
      nullif(l->>'member_id', '')::uuid,
      nullif(l->>'loan_id', '')::uuid
    );
  end loop;

  return v_entry;
end;
$$;

-- Manual journal (staff only). Lines may use account_id or account_code.
create or replace function public.post_journal_entry(payload jsonb)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_lines jsonb := '[]'::jsonb;
  l jsonb;
  v_acct uuid;
begin
  if not public.is_staff() then raise exception 'Unauthorized'; end if;

  for l in select * from jsonb_array_elements(payload->'lines')
  loop
    if nullif(l->>'account_id', '') is not null then
      v_acct := (l->>'account_id')::uuid;
    else
      select id into v_acct from public.chart_of_accounts where code = l->>'account_code';
      if v_acct is null then raise exception 'Unknown account code %', l->>'account_code'; end if;
    end if;
    v_lines := v_lines || jsonb_build_array(l || jsonb_build_object('account_id', v_acct));
  end loop;

  return public.post_ledger_entry(
    coalesce(payload->>'reference', 'JV-' || to_char(now(), 'YYYYMMDDHH24MISS')),
    payload->>'description',
    nullif(payload->>'entry_date', '')::date,
    coalesce(payload->>'source_type', 'manual'),
    nullif(payload->>'source_id', '')::uuid,
    v_lines
  );
end;
$$;

-- Payable helper (used by fuel, expense, maintenance, inventory, AP)
create or replace function public.create_payable(
  p_reference text, p_description text, p_amount numeric, p_due date, p_supplier uuid, p_journal uuid
)
returns uuid
language plpgsql security definer set search_path = public as $$
declare v uuid;
begin
  insert into public.accounts_payable (supplier_id, reference, description, amount, due_date, status, journal_entry_id)
  values (p_supplier, p_reference, p_description, p_amount, p_due, 'open', p_journal)
  returning id into v;
  return v;
end;
$$;

revoke all on function public.gl_account(text) from public, anon, authenticated;
revoke all on function public.cash_account_for(text, text) from public, anon, authenticated;
revoke all on function public.post_ledger_entry(text, text, date, text, uuid, jsonb, boolean, text, boolean) from public, anon, authenticated;
revoke all on function public.create_payable(text, text, numeric, date, uuid, uuid) from public, anon, authenticated;
revoke all on function public.assert_period_open(date) from public, anon, authenticated;
grant execute on function public.post_journal_entry(jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- Daily collections
-- ---------------------------------------------------------------------------
create or replace function public.post_collection_journal(p_collection_id uuid)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  c public.collection_transactions%rowtype;
  v_income uuid;
  v_cash uuid;
  v_j uuid;
begin
  select * into c from public.collection_transactions where id = p_collection_id;
  if not found then raise exception 'Collection not found'; end if;
  if c.total_amount <= 0 then return null; end if;

  -- Dispatch- or vehicle-linked collections are transport service income; others are store sales
  v_income := public.gl_account(
    case when c.dispatch_id is not null or c.vehicle_id is not null then 'pos_service_income' else 'pos_sales_income' end
  );
  v_cash := public.cash_account_for(c.payment_method, 'sales');

  v_j := public.post_ledger_entry(
    coalesce(c.receipt_number, 'OR-' || left(c.id::text, 8)),
    'Daily collection',
    (c.collected_at at time zone 'Asia/Manila')::date,
    'collection',
    c.id,
    jsonb_build_array(
      jsonb_build_object('account_id', v_cash, 'debit', c.total_amount, 'credit', 0),
      jsonb_build_object('account_id', v_income, 'debit', 0, 'credit', c.total_amount)
    )
  );
  update public.collection_transactions set journal_entry_id = v_j where id = c.id;
  return v_j;
end;
$$;
revoke all on function public.post_collection_journal(uuid) from public, anon, authenticated;

create or replace function public.confirm_collection(payload jsonb)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_existing uuid;
  v_coll uuid;
  v_receipt text;
  v_journal uuid;
  v_status text;
  item jsonb;
begin
  if not public.is_staff() then raise exception 'Unauthorized'; end if;

  select id into v_existing from public.collection_transactions
  where client_request_id = (payload->>'client_request_id')::uuid;
  if v_existing is not null then
    return jsonb_build_object('collection_id', v_existing, 'idempotent', true);
  end if;

  v_status := case when coalesce(payload->>'payment_method', 'cash') in ('gcash', 'maya', 'qrph', 'bank_transfer')
    then coalesce(payload->>'verification_status', 'pending') else 'confirmed' end;

  v_receipt := 'OR-' || to_char(now(), 'YYYY') || '-' ||
    lpad((select count(*) + 1 from public.collection_transactions)::text, 5, '0');

  insert into public.collection_transactions (
    receipt_number, dispatch_id, vehicle_id, driver_id,
    subtotal, discount_amount, total_amount, amount_tendered, change_amount,
    payment_method, payment_reference, verification_status, status,
    client_request_id, collected_by
  ) values (
    v_receipt,
    nullif(payload->>'dispatch_id', '')::uuid,
    nullif(payload->>'vehicle_id', '')::uuid,
    nullif(payload->>'driver_id', '')::uuid,
    (payload->>'subtotal')::numeric,
    coalesce((payload->>'discount_amount')::numeric, 0),
    (payload->>'total_amount')::numeric,
    nullif(payload->>'amount_tendered', '')::numeric,
    coalesce((payload->>'change_amount')::numeric, 0),
    coalesce(payload->>'payment_method', 'cash'),
    payload->>'payment_reference',
    v_status,
    'posted',
    (payload->>'client_request_id')::uuid,
    auth.uid()
  ) returning id into v_coll;

  for item in select * from jsonb_array_elements(coalesce(payload->'items', '[]'::jsonb))
  loop
    insert into public.collection_items (collection_id, item_type, description, unit_price, quantity)
    values (v_coll, item->>'item_type', item->>'description', (item->>'unit_price')::numeric, (item->>'quantity')::numeric);
  end loop;

  if v_status = 'confirmed' then
    v_journal := public.post_collection_journal(v_coll);
  end if;

  return jsonb_build_object(
    'collection_id', v_coll,
    'receipt_number', v_receipt,
    'journal_entry_id', v_journal,
    'verification_status', v_status
  );
end;
$$;

-- One click to verify (or reject) a pending digital payment; posting happens on confirm
create or replace function public.verify_collection(p_collection_id uuid, p_decision text default 'confirmed')
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  c public.collection_transactions%rowtype;
  v_journal uuid;
begin
  if not public.is_staff() then raise exception 'Unauthorized'; end if;
  if p_decision not in ('confirmed', 'rejected') then raise exception 'Decision must be confirmed or rejected'; end if;

  select * into c from public.collection_transactions where id = p_collection_id for update;
  if not found then raise exception 'Collection not found'; end if;
  if c.verification_status <> 'pending' then
    return jsonb_build_object('collection_id', c.id, 'verification_status', c.verification_status, 'idempotent', true);
  end if;

  update public.collection_transactions set verification_status = p_decision where id = c.id;
  if p_decision = 'confirmed' then
    v_journal := public.post_collection_journal(c.id);
  end if;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  values (auth.uid(), 'verify_collection', 'collection_transactions', c.id, jsonb_build_object('decision', p_decision));

  return jsonb_build_object('collection_id', c.id, 'verification_status', p_decision, 'journal_entry_id', v_journal);
end;
$$;

grant execute on function public.confirm_collection(jsonb) to authenticated;
grant execute on function public.verify_collection(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Member contributions (share capital, subscription, savings deposit, butaw, fees)
-- ---------------------------------------------------------------------------
create or replace function public.record_contribution(payload jsonb)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_journal uuid;
  v_amt numeric(18, 2);
  v_member uuid := (payload->>'member_id')::uuid;
  v_cat public.contribution_categories%rowtype;
  v_target uuid;
  v_cash uuid;
  v_method text := coalesce(payload->>'payment_method', 'cash');
  v_purpose text;
  v_at timestamptz := coalesce((payload->>'contributed_at')::timestamptz, now());
begin
  if not public.is_staff() then raise exception 'Unauthorized'; end if;

  v_amt := (payload->>'amount')::numeric;
  if v_amt is null or v_amt <= 0 then raise exception 'Amount must be positive'; end if;
  if not exists (select 1 from public.members where id = v_member) then raise exception 'Member not found'; end if;

  if nullif(payload->>'category_id', '') is not null then
    select * into v_cat from public.contribution_categories where id = (payload->>'category_id')::uuid;
  else
    select * into v_cat from public.contribution_categories where code = 'share_capital';
  end if;
  if v_cat.id is null then raise exception 'Contribution category not found'; end if;

  v_target := coalesce(v_cat.gl_account_id, public.gl_account('share_capital'));
  v_purpose := case when v_cat.code in ('share_capital', 'subscription') then 'share'
                    when v_cat.code = 'butaw' then 'butaw' else 'sales' end;
  v_cash := public.cash_account_for(v_method, v_purpose);

  insert into public.contributions (member_id, category_id, amount, contributed_at, receipt_reference, notes)
  values (v_member, v_cat.id, v_amt, v_at, payload->>'receipt_reference', payload->>'notes')
  returning id into v_id;

  v_journal := public.post_ledger_entry(
    coalesce(payload->>'receipt_reference', 'CONT-' || left(v_id::text, 8)),
    'Member contribution - ' || v_cat.name,
    (v_at at time zone 'Asia/Manila')::date,
    'contribution',
    v_id,
    jsonb_build_array(
      jsonb_build_object('account_id', v_cash, 'debit', v_amt, 'credit', 0, 'member_id', v_member),
      jsonb_build_object('account_id', v_target, 'debit', 0, 'credit', v_amt, 'member_id', v_member)
    )
  );
  update public.contributions set journal_entry_id = v_journal where id = v_id;

  return jsonb_build_object('contribution_id', v_id, 'journal_entry_id', v_journal);
end;
$$;
grant execute on function public.record_contribution(jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- Loans: approval + disbursement, repayment
-- ---------------------------------------------------------------------------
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
  v_journal uuid;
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

  -- Disbursement: Dr Loans Receivable, Cr Cash (net of service fee), Cr Service Fees
  v_journal := public.post_ledger_entry(
    v_loan_no,
    'Loan disbursement',
    v_disbursed,
    'loan_disbursement',
    v_loan,
    jsonb_build_array(
      jsonb_build_object('account_id', public.gl_account('loans_receivable_current'), 'debit', app.requested_principal, 'credit', 0,
                         'member_id', app.member_id, 'loan_id', v_loan),
      jsonb_build_object('account_id', public.gl_account('cash_on_hand'), 'debit', 0, 'credit', app.requested_principal - v_fee,
                         'member_id', app.member_id, 'loan_id', v_loan),
      jsonb_build_object('account_id', public.gl_account('loan_service_fee'), 'debit', 0, 'credit', v_fee,
                         'member_id', app.member_id, 'loan_id', v_loan)
    )
  );
  update public.loans set disbursement_journal_id = v_journal where id = v_loan;

  return jsonb_build_object('loan_id', v_loan, 'loan_number', v_loan_no, 'first_due_date', v_first_due, 'journal_entry_id', v_journal);
end;
$$;

create or replace function public.record_loan_repayment(payload jsonb)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_existing uuid;
  v_loan public.loans%rowtype;
  v_amt numeric(18, 2);
  v_remaining numeric(18, 2);
  v_rep uuid;
  s record;
  v_take numeric(18, 2);
  v_int_done numeric(18, 2);
  v_i numeric(18, 2);
  v_p numeric(18, 2);
  v_principal numeric(18, 2) := 0;
  v_interest numeric(18, 2) := 0;
  v_excess numeric(18, 2);
  v_new_outstanding numeric(18, 2);
  v_principal_acct uuid;
  v_cash uuid;
  v_method text := coalesce(payload->>'payment_method', 'cash');
  v_journal uuid;
  v_lines jsonb;
begin
  if not public.is_staff() then raise exception 'Unauthorized'; end if;

  select id into v_existing from public.loan_repayments
  where client_request_id = (payload->>'client_request_id')::uuid;
  if v_existing is not null then
    return jsonb_build_object('repayment_id', v_existing, 'idempotent', true);
  end if;

  v_amt := (payload->>'amount')::numeric;
  if v_amt is null or v_amt <= 0 then raise exception 'Amount must be positive'; end if;

  select * into v_loan from public.loans where id = (payload->>'loan_id')::uuid for update;
  if not found then raise exception 'Loan not found'; end if;
  if v_loan.status not in ('active', 'delinquent') then raise exception 'Loan is not active'; end if;

  v_remaining := v_amt;

  -- Apply to the schedule, interest first within each installment
  for s in
    select * from public.loan_schedules
    where loan_id = v_loan.id and status <> 'paid'
    order by payment_no
    for update
  loop
    exit when v_remaining <= 0;
    v_take := least(v_remaining, s.amount_due - s.amount_paid);
    continue when v_take <= 0;
    v_int_done := least(s.amount_paid, s.interest_portion);
    v_i := least(v_take, s.interest_portion - v_int_done);
    v_p := v_take - v_i;
    v_interest := v_interest + v_i;
    v_principal := v_principal + v_p;
    v_remaining := v_remaining - v_take;
    update public.loan_schedules
    set amount_paid = amount_paid + v_take,
        status = case when amount_paid + v_take >= amount_due then 'paid' else status end
    where id = s.id;
  end loop;

  -- Anything left is a principal prepayment, never more than the balance
  if v_remaining > 0 then
    v_p := least(v_remaining, greatest(v_loan.outstanding_principal - v_principal, 0));
    v_principal := v_principal + v_p;
    v_remaining := v_remaining - v_p;
    if v_remaining > 0 then raise exception 'Payment exceeds the loan balance by %', v_remaining; end if;
  end if;

  -- Rounding guard: principal can never exceed the outstanding balance
  v_excess := greatest(v_principal - v_loan.outstanding_principal, 0);
  if v_excess > 0 then
    v_principal := v_principal - v_excess;
    v_interest := v_interest + v_excess;
  end if;

  v_new_outstanding := v_loan.outstanding_principal - v_principal;

  insert into public.loan_repayments (
    loan_id, amount, principal_paid, interest_paid, client_request_id, receipt_reference
  ) values (
    v_loan.id, v_amt, v_principal, v_interest, (payload->>'client_request_id')::uuid, payload->>'receipt_reference'
  ) returning id into v_rep;

  update public.loans
  set outstanding_principal = v_new_outstanding,
      status = case when v_new_outstanding <= 0 then 'paid' else status end
  where id = v_loan.id;

  if v_new_outstanding <= 0 then
    update public.loan_schedules set status = 'paid' where loan_id = v_loan.id and status <> 'paid';
  elsif not exists (select 1 from public.loan_schedules where loan_id = v_loan.id and status = 'due') then
    update public.loan_schedules set status = 'due'
    where id = (select id from public.loan_schedules where loan_id = v_loan.id and status = 'upcoming' order by payment_no limit 1);
  end if;

  v_principal_acct := public.gl_account(
    case v_loan.classification
      when 'past_due' then 'loans_receivable_past_due'
      when 'restructured' then 'loans_receivable_restructured'
      else 'loans_receivable_current' end
  );
  v_cash := public.cash_account_for(v_method, 'sales');

  v_lines := jsonb_build_array(
    jsonb_build_object('account_id', v_cash, 'debit', v_amt, 'credit', 0, 'member_id', v_loan.member_id, 'loan_id', v_loan.id),
    jsonb_build_object('account_id', v_principal_acct, 'debit', 0, 'credit', v_principal, 'member_id', v_loan.member_id, 'loan_id', v_loan.id),
    jsonb_build_object('account_id', public.gl_account('loan_interest_income'), 'debit', 0, 'credit', v_interest,
                       'member_id', v_loan.member_id, 'loan_id', v_loan.id)
  );

  v_journal := public.post_ledger_entry(
    coalesce(payload->>'receipt_reference', 'REP-' || left(v_rep::text, 8)),
    'Loan repayment ' || v_loan.loan_number,
    public.ph_today(),
    'loan_repayment',
    v_rep,
    v_lines
  );
  update public.loan_repayments set journal_entry_id = v_journal where id = v_rep;

  return jsonb_build_object(
    'repayment_id', v_rep,
    'principal_paid', v_principal,
    'interest_paid', v_interest,
    'outstanding', v_new_outstanding,
    'journal_entry_id', v_journal
  );
end;
$$;

grant execute on function public.approve_loan_application(uuid) to authenticated;
grant execute on function public.record_loan_repayment(jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- Fuel, maintenance, operating expenses
-- ---------------------------------------------------------------------------
create or replace function public.record_fuel_purchase(payload jsonb)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_ref text := coalesce(nullif(payload->>'reference_number', ''), 'FUEL-' || upper(left(gen_random_uuid()::text, 8)));
  v_total numeric(18, 2);
  v_date date := coalesce(nullif(payload->>'transaction_date', '')::date, public.ph_today());
  v_pay text := coalesce(payload->>'payment', 'cash');
  v_credit uuid;
  v_journal uuid;
begin
  if not public.is_staff() then raise exception 'Unauthorized'; end if;

  insert into public.fuel_transactions (
    reference_number, vehicle_id, fuel_type, quantity_liters, unit_price, fuel_station, transaction_date, odometer_reading
  ) values (
    v_ref,
    (payload->>'vehicle_id')::uuid,
    coalesce(payload->>'fuel_type', 'Diesel'),
    (payload->>'quantity_liters')::numeric,
    (payload->>'unit_price')::numeric,
    nullif(payload->>'fuel_station', ''),
    v_date,
    nullif(payload->>'odometer_reading', '')::numeric
  ) returning id, total_cost into v_id, v_total;

  if v_total <= 0 then raise exception 'Fuel cost must be positive'; end if;

  v_credit := case when v_pay = 'payable' then public.gl_account('accounts_payable')
                   else public.cash_account_for(coalesce(payload->>'payment_method', 'cash'), 'sales') end;

  v_journal := public.post_ledger_entry(
    v_ref, 'Fuel purchase', v_date, 'fuel', v_id,
    jsonb_build_array(
      jsonb_build_object('account_id', public.gl_account('fuel_expense'), 'debit', v_total, 'credit', 0),
      jsonb_build_object('account_id', v_credit, 'debit', 0, 'credit', v_total)
    )
  );
  update public.fuel_transactions set journal_entry_id = v_journal where id = v_id;

  if v_pay = 'payable' then
    perform public.create_payable(v_ref, 'Fuel purchase', v_total, v_date + 30, null, v_journal);
  end if;

  return jsonb_build_object('fuel_id', v_id, 'journal_entry_id', v_journal, 'total_cost', v_total);
end;
$$;

create or replace function public.record_operating_expense(payload jsonb)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_ref text := coalesce(nullif(payload->>'reference_number', ''), 'EXP-' || upper(left(gen_random_uuid()::text, 8)));
  v_amt numeric(18, 2) := (payload->>'amount')::numeric;
  v_date date := coalesce(nullif(payload->>'expense_date', '')::date, public.ph_today());
  v_cat text := lower(coalesce(nullif(payload->>'expense_category', ''), 'other'));
  v_acct uuid;
  v_review boolean := false;
  v_pay text := coalesce(payload->>'payment', 'cash');
  v_credit uuid;
  v_journal uuid;
begin
  if not public.is_staff() then raise exception 'Unauthorized'; end if;
  if v_amt is null or v_amt <= 0 then raise exception 'Amount must be positive'; end if;

  select account_id into v_acct from public.expense_category_map where category = v_cat and is_active;
  if v_acct is null then
    v_acct := public.gl_account('misc_expense');
    v_review := true;
  end if;

  insert into public.operating_expenses (reference_number, vehicle_id, expense_category, description, amount, expense_date)
  values (v_ref, nullif(payload->>'vehicle_id', '')::uuid, v_cat, nullif(payload->>'description', ''), v_amt, v_date)
  returning id into v_id;

  v_credit := case when v_pay = 'payable' then public.gl_account('accounts_payable')
                   else public.cash_account_for(coalesce(payload->>'payment_method', 'cash'), 'sales') end;

  v_journal := public.post_ledger_entry(
    v_ref, coalesce(nullif(payload->>'description', ''), 'Operating expense'), v_date, 'operating_expense', v_id,
    jsonb_build_array(
      jsonb_build_object('account_id', v_acct, 'debit', v_amt, 'credit', 0),
      jsonb_build_object('account_id', v_credit, 'debit', 0, 'credit', v_amt)
    ),
    v_review,
    case when v_review then 'Expense category "' || v_cat || '" is not mapped to an account' end
  );
  update public.operating_expenses set journal_entry_id = v_journal where id = v_id;

  if v_pay = 'payable' then
    perform public.create_payable(v_ref, coalesce(nullif(payload->>'description', ''), 'Operating expense'), v_amt, v_date + 30, null, v_journal);
  end if;

  return jsonb_build_object('expense_id', v_id, 'journal_entry_id', v_journal, 'needs_review', v_review);
end;
$$;

create or replace function public.post_maintenance_journal(p_id uuid, p_payment text, p_method text)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  m public.maintenance_records%rowtype;
  v_credit uuid;
  v_journal uuid;
  v_ref text;
begin
  select * into m from public.maintenance_records where id = p_id;
  if not found then raise exception 'Maintenance record not found'; end if;
  if coalesce(m.total_cost, 0) <= 0 then return null; end if;

  v_ref := 'MNT-' || upper(left(m.id::text, 8));
  v_credit := case when p_payment = 'payable' then public.gl_account('accounts_payable')
                   else public.cash_account_for(coalesce(p_method, 'cash'), 'sales') end;

  v_journal := public.post_ledger_entry(
    v_ref, 'Vehicle maintenance (' || m.maintenance_type || ')',
    coalesce((m.completed_at at time zone 'Asia/Manila')::date, public.ph_today()),
    'maintenance', m.id,
    jsonb_build_array(
      jsonb_build_object('account_id', public.gl_account('maintenance_expense'), 'debit', m.total_cost, 'credit', 0),
      jsonb_build_object('account_id', v_credit, 'debit', 0, 'credit', m.total_cost)
    )
  );
  update public.maintenance_records set journal_entry_id = v_journal where id = m.id;

  if p_payment = 'payable' then
    perform public.create_payable(v_ref, 'Vehicle maintenance', m.total_cost, public.ph_today() + 30, null, v_journal);
  end if;
  return v_journal;
end;
$$;
revoke all on function public.post_maintenance_journal(uuid, text, text) from public, anon, authenticated;

create or replace function public.record_maintenance(payload jsonb)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_status text := coalesce(payload->>'status', 'scheduled');
  v_journal uuid;
begin
  if not public.is_staff() then raise exception 'Unauthorized'; end if;

  insert into public.maintenance_records (
    vehicle_id, maintenance_type, status, service_provider, labor_cost, parts_cost, notes, odometer_reading, completed_at
  ) values (
    (payload->>'vehicle_id')::uuid,
    coalesce(payload->>'maintenance_type', 'preventive'),
    v_status,
    nullif(payload->>'service_provider', ''),
    coalesce((payload->>'labor_cost')::numeric, 0),
    coalesce((payload->>'parts_cost')::numeric, 0),
    nullif(payload->>'notes', ''),
    nullif(payload->>'odometer_reading', '')::numeric,
    case when v_status = 'completed' then now() end
  ) returning id into v_id;

  if v_status = 'completed' then
    v_journal := public.post_maintenance_journal(v_id, coalesce(payload->>'payment', 'cash'), payload->>'payment_method');
  end if;

  return jsonb_build_object('maintenance_id', v_id, 'journal_entry_id', v_journal);
end;
$$;

create or replace function public.complete_maintenance(
  p_id uuid,
  p_labor numeric default null,
  p_parts numeric default null,
  p_payment text default 'cash',
  p_method text default 'cash'
)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_journal uuid;
begin
  if not public.is_staff() then raise exception 'Unauthorized'; end if;
  update public.maintenance_records
  set status = 'completed',
      completed_at = coalesce(completed_at, now()),
      labor_cost = coalesce(p_labor, labor_cost),
      parts_cost = coalesce(p_parts, parts_cost)
  where id = p_id;
  if not found then raise exception 'Maintenance record not found'; end if;
  v_journal := public.post_maintenance_journal(p_id, p_payment, p_method);
  return jsonb_build_object('maintenance_id', p_id, 'journal_entry_id', v_journal);
end;
$$;

grant execute on function public.record_fuel_purchase(jsonb) to authenticated;
grant execute on function public.record_operating_expense(jsonb) to authenticated;
grant execute on function public.record_maintenance(jsonb) to authenticated;
grant execute on function public.complete_maintenance(uuid, numeric, numeric, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Payroll
-- ---------------------------------------------------------------------------
create or replace function public.create_payroll_run(p_start date, p_end date)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_emp_rate numeric := 0;
  v_run uuid;
  v_gross numeric(18, 2) := 0;
  v_ded numeric(18, 2) := 0;
  e record;
  v_g numeric(18, 2);
  v_d numeric(18, 2);
begin
  if not public.is_staff() then raise exception 'Unauthorized'; end if;
  if p_start is null or p_end is null or p_end < p_start then raise exception 'Invalid payroll period'; end if;
  if exists (select 1 from public.payroll_runs where period_start = p_start and period_end = p_end and status <> 'cancelled') then
    raise exception 'A payroll run already exists for this period';
  end if;

  select coalesce((value->>'employee_rate_percent')::numeric, 0) into v_emp_rate
  from public.system_settings where key = 'payroll_statutory';
  v_emp_rate := coalesce(v_emp_rate, 0);

  if not exists (select 1 from public.employees where status = 'active') then
    raise exception 'Add at least one active employee';
  end if;

  insert into public.payroll_runs (period_start, period_end, status) values (p_start, p_end, 'draft')
  returning id into v_run;

  for e in select * from public.employees where status = 'active'
  loop
    v_g := round(coalesce(e.basic_salary, 0), 2);
    v_d := round(v_g * v_emp_rate / 100.0, 2);
    insert into public.payroll_items (payroll_run_id, employee_id, gross_pay, deductions, net_pay)
    values (v_run, e.id, v_g, v_d, v_g - v_d);
    v_gross := v_gross + v_g;
    v_ded := v_ded + v_d;
  end loop;

  update public.payroll_runs
  set total_gross = v_gross, total_deductions = v_ded, total_net = v_gross - v_ded
  where id = v_run;

  return jsonb_build_object('payroll_run_id', v_run, 'total_gross', v_gross, 'total_deductions', v_ded);
end;
$$;

create or replace function public.approve_payroll_run(p_run_id uuid, p_payment_method text default 'cash')
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  r public.payroll_runs%rowtype;
  v_er_rate numeric := 0;
  v_employer numeric(18, 2);
  v_journal uuid;
  v_lines jsonb;
begin
  if not public.is_staff() then raise exception 'Unauthorized'; end if;

  select * into r from public.payroll_runs where id = p_run_id for update;
  if not found then raise exception 'Payroll run not found'; end if;
  if r.status = 'approved' then
    return jsonb_build_object('payroll_run_id', r.id, 'journal_entry_id', r.journal_entry_id, 'idempotent', true);
  end if;
  if r.status <> 'draft' then raise exception 'Only draft payroll runs can be approved'; end if;
  if r.total_gross <= 0 then raise exception 'Payroll total is zero (set basic salaries first)'; end if;

  select coalesce((value->>'employer_rate_percent')::numeric, 0) into v_er_rate
  from public.system_settings where key = 'payroll_statutory';
  v_employer := round(r.total_gross * coalesce(v_er_rate, 0) / 100.0, 2);

  v_lines := jsonb_build_array(
    jsonb_build_object('account_id', public.gl_account('salaries_expense'), 'debit', r.total_gross, 'credit', 0),
    jsonb_build_object('account_id', public.gl_account('employer_contrib_expense'), 'debit', v_employer, 'credit', 0),
    jsonb_build_object('account_id', public.cash_account_for(p_payment_method, 'sales'), 'debit', 0, 'credit', r.total_net),
    jsonb_build_object('account_id', public.gl_account('contributions_payable'), 'debit', 0, 'credit', r.total_deductions + v_employer)
  );

  v_journal := public.post_ledger_entry(
    'PAY-' || to_char(r.period_end, 'YYYYMMDD'),
    'Payroll ' || r.period_start || ' to ' || r.period_end,
    r.period_end, 'payroll', r.id, v_lines
  );

  update public.payroll_runs
  set status = 'approved', approved_at = now(), journal_entry_id = v_journal
  where id = r.id;

  return jsonb_build_object('payroll_run_id', r.id, 'journal_entry_id', v_journal);
end;
$$;
grant execute on function public.create_payroll_run(date, date) to authenticated;
grant execute on function public.approve_payroll_run(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Inventory (replaces the 025 version; same first four parameters)
-- ---------------------------------------------------------------------------
drop function if exists public.post_inventory_movement(uuid, text, numeric, text);

create or replace function public.post_inventory_movement(
  p_item_id uuid,
  p_movement_type text,
  p_quantity numeric,
  p_reference text default null,
  p_purpose text default null,          -- issue: 'sale' | 'maintenance' | other (supplies)
  p_payment text default 'cash',        -- receive: 'cash' | 'payable'
  p_unit_cost numeric default null,
  p_payment_method text default 'cash'
)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  item public.inventory_items%rowtype;
  v_next numeric;
  v_cost numeric(18, 2);
  v_mv uuid;
  v_journal uuid;
  v_new_unit numeric(18, 2);
  v_other uuid;
begin
  if not public.is_staff() then raise exception 'Unauthorized'; end if;
  if p_movement_type not in ('receive', 'issue') then raise exception 'Invalid movement type'; end if;
  if p_quantity is null or p_quantity <= 0 then raise exception 'Quantity must be positive'; end if;

  select * into item from public.inventory_items where id = p_item_id for update;
  if not found then raise exception 'Item not found'; end if;

  if p_movement_type = 'receive' then
    v_new_unit := coalesce(p_unit_cost, item.unit_cost);
    v_cost := round(p_quantity * v_new_unit, 2);
    v_next := item.quantity_on_hand + p_quantity;
    if p_unit_cost is not null and v_next > 0 then
      v_new_unit := round((item.quantity_on_hand * item.unit_cost + p_quantity * p_unit_cost) / v_next, 2);
    else
      v_new_unit := item.unit_cost;
    end if;
  else
    v_next := item.quantity_on_hand - p_quantity;
    if v_next < 0 then raise exception 'Insufficient stock'; end if;
    v_cost := round(p_quantity * item.unit_cost, 2);
    v_new_unit := item.unit_cost;
  end if;

  insert into public.inventory_movements (item_id, movement_type, quantity, unit_cost, reference)
  values (p_item_id, p_movement_type, p_quantity, coalesce(p_unit_cost, item.unit_cost), coalesce(p_reference, p_movement_type))
  returning id into v_mv;

  update public.inventory_items set quantity_on_hand = v_next, unit_cost = v_new_unit where id = p_item_id;

  if v_cost > 0 then
    if p_movement_type = 'receive' then
      v_other := case when p_payment = 'payable' then public.gl_account('accounts_payable')
                      else public.cash_account_for(p_payment_method, 'sales') end;
      v_journal := public.post_ledger_entry(
        coalesce(p_reference, 'INV-' || upper(left(v_mv::text, 8))), 'Inventory received: ' || item.name,
        public.ph_today(), 'inventory_movement', v_mv,
        jsonb_build_array(
          jsonb_build_object('account_id', public.gl_account('inventory'), 'debit', v_cost, 'credit', 0),
          jsonb_build_object('account_id', v_other, 'debit', 0, 'credit', v_cost)
        )
      );
      if p_payment = 'payable' then
        perform public.create_payable(coalesce(p_reference, 'INV-' || upper(left(v_mv::text, 8))),
          'Inventory received: ' || item.name, v_cost, public.ph_today() + 30, null, v_journal);
      end if;
    else
      v_other := public.gl_account(case p_purpose when 'sale' then 'cost_of_sales'
                                                  when 'maintenance' then 'maintenance_expense'
                                                  else 'supplies_expense' end);
      v_journal := public.post_ledger_entry(
        coalesce(p_reference, 'INV-' || upper(left(v_mv::text, 8))), 'Inventory issued: ' || item.name,
        public.ph_today(), 'inventory_movement', v_mv,
        jsonb_build_array(
          jsonb_build_object('account_id', v_other, 'debit', v_cost, 'credit', 0),
          jsonb_build_object('account_id', public.gl_account('inventory'), 'debit', 0, 'credit', v_cost)
        )
      );
    end if;
  end if;

  return jsonb_build_object('item_id', p_item_id, 'quantity_on_hand', v_next, 'journal_entry_id', v_journal);
end;
$$;
grant execute on function public.post_inventory_movement(uuid, text, numeric, text, text, text, numeric, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Accounts payable
-- ---------------------------------------------------------------------------
create or replace function public.record_ap_invoice(payload jsonb)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_amt numeric(18, 2) := (payload->>'amount')::numeric;
  v_ref text := coalesce(nullif(payload->>'reference', ''), 'AP-' || upper(left(gen_random_uuid()::text, 8)));
  v_date date := coalesce(nullif(payload->>'invoice_date', '')::date, public.ph_today());
  v_cat text := lower(coalesce(nullif(payload->>'expense_category', ''), 'other'));
  v_supplier uuid := nullif(payload->>'supplier_id', '')::uuid;
  v_acct uuid;
  v_review boolean := false;
  v_journal uuid;
  v_ap uuid;
begin
  if not public.is_staff() then raise exception 'Unauthorized'; end if;
  if v_amt is null or v_amt <= 0 then raise exception 'Amount must be positive'; end if;

  if nullif(payload->>'supplier_name', '') is not null and v_supplier is null then
    insert into public.suppliers (name) values (payload->>'supplier_name') returning id into v_supplier;
  end if;

  if v_cat = 'inventory' then
    v_acct := public.gl_account('inventory');
  else
    select account_id into v_acct from public.expense_category_map where category = v_cat and is_active;
    if v_acct is null then v_acct := public.gl_account('misc_expense'); v_review := true; end if;
  end if;

  v_journal := public.post_ledger_entry(
    v_ref, coalesce(nullif(payload->>'description', ''), 'Supplier invoice'), v_date, 'ap_invoice', gen_random_uuid(),
    jsonb_build_array(
      jsonb_build_object('account_id', v_acct, 'debit', v_amt, 'credit', 0),
      jsonb_build_object('account_id', public.gl_account('accounts_payable'), 'debit', 0, 'credit', v_amt)
    ),
    v_review, case when v_review then 'Expense category "' || v_cat || '" is not mapped to an account' end
  );

  v_ap := public.create_payable(v_ref, nullif(payload->>'description', ''), v_amt,
    nullif(payload->>'due_date', '')::date, v_supplier, v_journal);

  return jsonb_build_object('payable_id', v_ap, 'journal_entry_id', v_journal);
end;
$$;

create or replace function public.pay_ap_invoice(
  p_id uuid, p_amount numeric, p_method text default 'cash', p_request_id uuid default null
)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  ap public.accounts_payable%rowtype;
  v_amt numeric(18, 2) := round(p_amount, 2);
  v_journal uuid;
begin
  if not public.is_staff() then raise exception 'Unauthorized'; end if;
  select * into ap from public.accounts_payable where id = p_id for update;
  if not found then raise exception 'Payable not found'; end if;
  if v_amt is null or v_amt <= 0 then raise exception 'Amount must be positive'; end if;
  if v_amt > ap.amount - ap.amount_paid then raise exception 'Payment exceeds the balance'; end if;

  v_journal := public.post_ledger_entry(
    'PAYAP-' || ap.reference, 'Payment of ' || ap.reference, public.ph_today(), 'ap_payment',
    coalesce(p_request_id, gen_random_uuid()),
    jsonb_build_array(
      jsonb_build_object('account_id', public.gl_account('accounts_payable'), 'debit', v_amt, 'credit', 0),
      jsonb_build_object('account_id', public.cash_account_for(p_method, 'sales'), 'debit', 0, 'credit', v_amt)
    )
  );

  update public.accounts_payable
  set amount_paid = amount_paid + v_amt,
      status = case when amount_paid + v_amt >= amount then 'paid' else 'partial' end
  where id = ap.id;

  return jsonb_build_object('payable_id', ap.id, 'journal_entry_id', v_journal);
end;
$$;
grant execute on function public.record_ap_invoice(jsonb) to authenticated;
grant execute on function public.pay_ap_invoice(uuid, numeric, text, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Generic cash movement against any account (other income, admin expenses,
-- borrowings, deposits placed, statutory fund utilization, etc.)
-- ---------------------------------------------------------------------------
create or replace function public.post_cash_movement(payload jsonb)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  a public.chart_of_accounts%rowtype;
  v_dir text := payload->>'direction';          -- 'in' = cash received, 'out' = cash paid
  v_amt numeric(18, 2) := round((payload->>'amount')::numeric, 2);
  v_cash uuid;
  v_member uuid := nullif(payload->>'member_id', '')::uuid;
  v_req uuid := coalesce(nullif(payload->>'client_request_id', '')::uuid, gen_random_uuid());
  v_journal uuid;
  v_lines jsonb;
begin
  if not public.is_staff() then raise exception 'Unauthorized'; end if;
  if v_dir not in ('in', 'out') then raise exception 'Direction must be in or out'; end if;
  if v_amt is null or v_amt <= 0 then raise exception 'Amount must be positive'; end if;

  select * into a from public.chart_of_accounts where id = (payload->>'account_id')::uuid;
  if not found then raise exception 'Account not found'; end if;
  if a.cashflow_class = 'cash' then raise exception 'Use a non-cash account for this entry'; end if;
  if a.code = '3900' then raise exception 'Account 3900 is only used by year-end close'; end if;

  v_cash := public.cash_account_for(coalesce(payload->>'payment_method', 'cash'), 'sales');

  if v_dir = 'in' then
    v_lines := jsonb_build_array(
      jsonb_build_object('account_id', v_cash, 'debit', v_amt, 'credit', 0, 'member_id', v_member),
      jsonb_build_object('account_id', a.id, 'debit', 0, 'credit', v_amt, 'member_id', v_member));
  else
    v_lines := jsonb_build_array(
      jsonb_build_object('account_id', a.id, 'debit', v_amt, 'credit', 0, 'member_id', v_member),
      jsonb_build_object('account_id', v_cash, 'debit', 0, 'credit', v_amt, 'member_id', v_member));
  end if;

  v_journal := public.post_ledger_entry(
    coalesce(nullif(payload->>'reference', ''), 'MV-' || upper(left(v_req::text, 8))),
    coalesce(nullif(payload->>'description', ''), a.name),
    nullif(payload->>'entry_date', '')::date,
    'cash_movement', v_req, v_lines
  );

  return jsonb_build_object('journal_entry_id', v_journal);
end;
$$;
grant execute on function public.post_cash_movement(jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- Opening balances (entered once from the signed statements)
-- ---------------------------------------------------------------------------
create or replace function public.post_opening_balances(payload jsonb)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_as_of date := (payload->>'as_of')::date;
  v_src uuid;
  v_journal uuid;
begin
  if not public.is_staff() then raise exception 'Unauthorized'; end if;
  if v_as_of is null then raise exception 'as_of date is required'; end if;
  v_src := md5('opening:' || v_as_of::text)::uuid;

  if exists (select 1 from public.journal_entries where source_type = 'opening' and source_id = v_src and status = 'posted') then
    raise exception 'Opening balances for % are already posted. Void them first to re-enter.', v_as_of;
  end if;

  v_journal := public.post_ledger_entry(
    'OPENING-' || to_char(v_as_of, 'YYYYMMDD'), 'Opening balances', v_as_of, 'opening', v_src,
    payload->'lines', false, null, true
  );

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  values (auth.uid(), 'post_opening_balances', 'journal_entries', v_journal, jsonb_build_object('as_of', v_as_of));

  return jsonb_build_object('journal_entry_id', v_journal);
end;
$$;

create or replace function public.void_opening_balances(p_as_of date)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_src uuid := md5('opening:' || p_as_of::text)::uuid;
  v_entry uuid;
begin
  if not public.is_staff() then raise exception 'Unauthorized'; end if;
  perform public.assert_period_open(p_as_of);
  select id into v_entry from public.journal_entries where source_type = 'opening' and source_id = v_src and status = 'posted';
  if v_entry is null then raise exception 'No opening balances posted for %', p_as_of; end if;
  delete from public.journal_entries where id = v_entry;      -- lines cascade
  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  values (auth.uid(), 'void_opening_balances', 'journal_entries', v_entry, jsonb_build_object('as_of', p_as_of));
  return jsonb_build_object('voided', v_entry);
end;
$$;
grant execute on function public.post_opening_balances(jsonb) to authenticated;
grant execute on function public.void_opening_balances(date) to authenticated;
