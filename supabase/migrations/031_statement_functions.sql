-- 031: Statement data functions. One data function feeds all four statements and every note;
-- the statement formulas themselves live in src/lib/statements.ts (unit tested).
-- Requires 029/030. Safe to re-run. See docs/FINANCIAL_EXPERT.md sections 5 and 7.

-- Per-account balances for a period. Sign convention: debit minus credit.
--   opening  : balance before p_from, plus any 'opening' balance entries (so they never look like cash flows)
--   movement : activity p_from..p_to, excluding year-end closing, distribution and opening entries
--   special  : closing/distribution entries in the period
--   closing  : balance through p_to (includes everything)
create or replace function public.fs_account_balances(p_from date, p_to date)
returns table (
  account_id uuid,
  code text,
  name text,
  account_type text,
  normal_balance text,
  statement text,
  fs_line text,
  note_key text,
  segment text,
  segment_role text,
  cashflow_class text,
  is_contra boolean,
  opening numeric,
  movement numeric,
  special numeric,
  closing numeric
)
language sql
stable
set search_path = public
as $$
  select
    a.id, a.code, a.name, a.account_type, a.normal_balance, a.statement, a.fs_line, a.note_key,
    a.segment, a.segment_role, a.cashflow_class, a.is_contra,
    coalesce(sum(case when e.entry_date < p_from or (e.source_type = 'opening' and e.entry_date <= p_to)
                      then jl.debit - jl.credit end), 0)::numeric,
    coalesce(sum(case when e.entry_date between p_from and p_to
                       and coalesce(e.source_type, '') not in ('closing', 'distribution', 'opening')
                      then jl.debit - jl.credit end), 0)::numeric,
    coalesce(sum(case when e.entry_date between p_from and p_to
                       and e.source_type in ('closing', 'distribution')
                      then jl.debit - jl.credit end), 0)::numeric,
    coalesce(sum(case when e.entry_date <= p_to then jl.debit - jl.credit end), 0)::numeric
  from public.chart_of_accounts a
  left join public.journal_lines jl on jl.account_id = a.id
  left join public.journal_entries e on e.id = jl.journal_entry_id and e.status = 'posted'
  group by a.id
  order by a.code;
$$;

create or replace function public.trial_balance(p_as_of date)
returns table (code text, name text, debit numeric, credit numeric)
language sql
stable
set search_path = public
as $$
  select b.code, b.name, greatest(b.closing, 0), greatest(-b.closing, 0)
  from public.fs_account_balances(p_as_of, p_as_of) b
  where b.closing <> 0
  order by b.code;
$$;

-- Drill-down: ledger lines behind a note (and optionally one account)
create or replace function public.note_ledger(
  p_note_key text, p_from date, p_to date, p_account_id uuid default null
)
returns table (
  entry_date date, reference text, description text, source_type text,
  account_code text, account_name text, debit numeric, credit numeric, member_name text
)
language sql
stable
set search_path = public
as $$
  select e.entry_date, e.reference, coalesce(jl.description, e.description), e.source_type,
         a.code, a.name, jl.debit, jl.credit, m.full_name
  from public.journal_lines jl
  join public.journal_entries e on e.id = jl.journal_entry_id and e.status = 'posted'
  join public.chart_of_accounts a on a.id = jl.account_id
  left join public.members m on m.id = jl.member_id
  where a.note_key = p_note_key
    and e.entry_date between p_from and p_to
    and (p_account_id is null or a.id = p_account_id)
  order by e.entry_date desc, e.created_at desc
  limit 500;
$$;

-- Member subledger (non-cash lines tagged with the member). Members see only their own.
create or replace function public.member_ledger(p_member_id uuid)
returns table (
  entry_date date, reference text, description text,
  account_code text, account_name text, note_key text, debit numeric, credit numeric
)
language sql
stable
security definer
set search_path = public
as $$
  select e.entry_date, e.reference, coalesce(jl.description, e.description),
         a.code, a.name, a.note_key, jl.debit, jl.credit
  from public.journal_lines jl
  join public.journal_entries e on e.id = jl.journal_entry_id and e.status = 'posted'
  join public.chart_of_accounts a on a.id = jl.account_id
  where jl.member_id = p_member_id
    and a.cashflow_class is distinct from 'cash'
    and (public.is_staff() or p_member_id = public.current_member_id())
  order by e.entry_date desc, e.created_at desc;
$$;

-- Member balances by note (normal-balance sign)
create or replace function public.member_balances(p_member_id uuid)
returns table (note_key text, balance numeric)
language sql
stable
security definer
set search_path = public
as $$
  select a.note_key,
         sum(case when a.normal_balance = 'credit' then jl.credit - jl.debit else jl.debit - jl.credit end)::numeric
  from public.journal_lines jl
  join public.journal_entries e on e.id = jl.journal_entry_id and e.status = 'posted'
  join public.chart_of_accounts a on a.id = jl.account_id
  where jl.member_id = p_member_id
    and a.cashflow_class is distinct from 'cash'
    and a.note_key is not null
    and (public.is_staff() or p_member_id = public.current_member_id())
  group by a.note_key;
$$;

grant execute on function public.fs_account_balances(date, date) to authenticated;
grant execute on function public.trial_balance(date) to authenticated;
grant execute on function public.note_ledger(text, date, date, uuid) to authenticated;
grant execute on function public.member_ledger(uuid) to authenticated;
grant execute on function public.member_balances(uuid) to authenticated;
