-- 038: November 30, 2026 outstanding product-balance working copy.
-- Requires 037. Safe to re-run.
--
-- What this file does
--   Adds a later outstanding-balance working copy for encoder and admin.
--   The snapshot date is 30 November 2026. Opening aging stays 31 December 2025.
--   Imported rows keep the Excel interest written on the row (null stays null).
--   Penalty stays a memo. PERJODA TSC stays a separate receivable.
--   Documentation stays held until admin confirms it as a receivable.
--   Unmatched workbook names stay unmatched. This file never inserts members.
--
-- What this file does not do
--   It does not drop or rewrite public.loans, public.loan_schedules,
--   public.loan_repayments, public.loan_types, approve_loan_application,
--   record_loan_repayment, reclassify_loans, compute_loan_provision,
--   or post_ledger_entry.
--   It does not load the Excel rows. It does not post cash or journals.
--   Payment SQL is omitted on purpose. See the comments at the end of this file.
--
-- Requires: public.is_staff(), public.is_encoder(), public.can_encode(),
-- public.members, public.audit_logs.

-- ---------------------------------------------------------------------------
-- 0. Guard: later loan migrations must already be present
-- ---------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.loans') is null
     or to_regclass('public.loan_repayments') is null
     or to_regclass('public.members') is null
     or to_regprocedure('public.can_encode()') is null
     or to_regprocedure('public.is_staff()') is null then
    raise exception 'Run KAAGAPAY migrations 001-037 first. This file does not replace them.';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 1. Product catalog for the November working copy
--    Not loan_types. loan_types stay Regular Loan 12% and Product Loan 8%
--    for new KAAGAPAY originations through approve_loan_application.
-- ---------------------------------------------------------------------------
create table if not exists public.loan_balance_products (
  code text primary key,
  name text not null,
  is_workbook_product boolean not null default true,
  unused_on_nov_2026_snapshot boolean not null default false,
  has_date_column boolean not null default false,
  has_separate_interest boolean not null default false,
  interest_is_combined_penalty_memo boolean not null default false,
  held_until_confirmed boolean not null default false,
  sort_order int not null default 0,
  constraint loan_balance_products_code_chk check (
    code in (
      'rice', 'tire', 'oil', 'radio', 'regular', 'salary', 'emergency',
      'documentation', 'cab', 'product', 'restructured', 'calamity',
      'coffee', 'grocery'
    )
  )
);

comment on table public.loan_balance_products is
  'Product codes on the 30 November 2026 outstanding list. coffee and grocery stay on the export and unused unless a real amount appears. This is not loan_types.';

insert into public.loan_balance_products (
  code, name, is_workbook_product, unused_on_nov_2026_snapshot,
  has_date_column, has_separate_interest, interest_is_combined_penalty_memo,
  held_until_confirmed, sort_order
) values
  ('rice', 'Rice', true, false, true, true, false, false, 10),
  ('tire', 'Tire', true, false, true, true, false, false, 20),
  ('oil', 'Oil', true, false, false, false, false, false, 30),
  ('radio', 'Radio / battery', true, false, false, false, false, false, 40),
  ('regular', 'Regular', true, false, true, true, false, false, 50),
  ('salary', 'Salary', true, false, true, false, false, false, 60),
  ('emergency', 'Emergency', true, false, true, true, false, false, 70),
  ('documentation', 'Documentation', true, false, false, false, false, true, 80),
  ('cab', 'Cab', true, false, false, false, false, false, 90),
  ('product', 'Product', true, false, true, false, false, false, 100),
  ('restructured', 'Restructured', true, false, true, true, true, false, 110),
  ('calamity', 'Calamity', true, false, false, false, false, false, 120),
  ('coffee', 'Coffee', true, true, false, false, false, false, 130),
  ('grocery', 'Grocery', true, true, false, false, false, false, 140)
on conflict (code) do update set
  name = excluded.name,
  is_workbook_product = excluded.is_workbook_product,
  unused_on_nov_2026_snapshot = excluded.unused_on_nov_2026_snapshot,
  has_date_column = excluded.has_date_column,
  has_separate_interest = excluded.has_separate_interest,
  interest_is_combined_penalty_memo = excluded.interest_is_combined_penalty_memo,
  held_until_confirmed = excluded.held_until_confirmed,
  sort_order = excluded.sort_order;

-- ---------------------------------------------------------------------------
-- 2. Snapshot header. This is a later outstanding list, not opening aging.
-- ---------------------------------------------------------------------------
create table if not exists public.loan_balance_snapshots (
  id uuid primary key default gen_random_uuid(),
  as_of_date date not null,
  title text not null,
  source_file text,
  snapshot_kind text not null default 'later_outstanding',
  is_opening_aging boolean not null default false,
  opening_aging_as_of date not null default date '2025-12-31',
  printed_rice_tire_total numeric(18, 2),
  printed_restructured_total numeric(18, 2),
  printed_reg_loan_total numeric(18, 2),
  notes text,
  created_at timestamptz not null default now(),
  constraint loan_balance_snapshots_as_of_uidx unique (as_of_date),
  constraint loan_balance_snapshots_kind_chk check (snapshot_kind = 'later_outstanding'),
  constraint loan_balance_snapshots_not_opening_chk check (is_opening_aging = false),
  constraint loan_balance_snapshots_opening_date_chk check (opening_aging_as_of = date '2025-12-31')
);

comment on table public.loan_balance_snapshots is
  'Later outstanding-balance lists. The 30 November 2026 snapshot is not the 31 December 2025 opening aging book.';

insert into public.loan_balance_snapshots (
  as_of_date, title, source_file, snapshot_kind, is_opening_aging, opening_aging_as_of,
  printed_rice_tire_total, printed_restructured_total, printed_reg_loan_total, notes
) values (
  date '2026-11-30',
  'Outstanding balances of different types of loan',
  'LOANS-as-of-NOV.-30-2026.xlsx',
  'later_outstanding',
  false,
  date '2025-12-31',
  128817.14,
  790285.59,
  6238667.10,
  'Later outstanding-balance list as of 30 November 2026. Opening aging stays 31 December 2025. Printed totals are stored for comparison. Do not import a later workbook edit from the bottom totals; re-add the rows.'
)
on conflict (as_of_date) do nothing;

-- ---------------------------------------------------------------------------
-- 3. Workbook name rows. One row per name as written on one sheet.
--    member_id stays null until encoder or admin matches an existing member.
-- ---------------------------------------------------------------------------
create table if not exists public.loan_balance_name_rows (
  id uuid primary key default gen_random_uuid(),
  snapshot_id uuid not null references public.loan_balance_snapshots (id),
  sheet_name text not null,
  excel_row int,
  workbook_name text not null,
  name_tag text,
  member_id uuid references public.members (id),
  match_status text not null default 'unmatched',
  special_kind text,
  matched_by uuid references public.profiles (id),
  matched_at timestamptz,
  created_at timestamptz not null default now(),
  constraint loan_balance_name_rows_sheet_chk check (
    sheet_name in ('RICE TIRE', 'RESTRUCTURED', 'REG.LOAN')
  ),
  constraint loan_balance_name_rows_match_chk check (
    match_status in ('unmatched', 'matched', 'held_special')
  ),
  constraint loan_balance_name_rows_special_chk check (
    special_kind is null
    or special_kind in ('perjoda', 'identity_unconfirmed', 'name_tag', 'other_receivable')
  ),
  constraint loan_balance_name_rows_match_member_chk check (
    (match_status = 'matched' and member_id is not null)
    or (match_status <> 'matched' and member_id is null)
  ),
  constraint loan_balance_name_rows_perjoda_member_chk check (
    special_kind is distinct from 'perjoda' or member_id is null
  ),
  constraint loan_balance_name_rows_name_uidx unique (snapshot_id, sheet_name, workbook_name)
);

comment on table public.loan_balance_name_rows is
  'Workbook names as written. Matching attaches an existing member. This table never creates a member. PERJODA TSC stays unmatched and off the member list.';

-- ---------------------------------------------------------------------------
-- 4. One outstanding product balance per name row and product.
--    outstanding_amount is the unpaid amount on the sheet, not a cash release.
--    excel_interest null means the sheet cell was blank. Do not store 0 for blank.
-- ---------------------------------------------------------------------------
create table if not exists public.loan_product_balances (
  id uuid primary key default gen_random_uuid(),
  snapshot_id uuid not null references public.loan_balance_snapshots (id),
  name_row_id uuid references public.loan_balance_name_rows (id),
  member_id uuid references public.members (id),
  product_code text not null references public.loan_balance_products (code),
  sheet_name text,
  outstanding_amount numeric(18, 2) not null,
  excel_interest numeric(18, 2),
  penalty_memo numeric(18, 2),
  date_as_written text,
  date_parsed date,
  origin text not null default 'imported',
  hold_code text,
  dated_after_snapshot boolean not null default false,
  after_snapshot_reviewed boolean not null default false,
  documentation_confirmed boolean not null default false,
  documentation_confirmed_by uuid references public.profiles (id),
  documentation_confirmed_at timestamptz,
  is_restructured_list boolean not null default false,
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint loan_product_balances_amount_chk check (outstanding_amount > 0),
  constraint loan_product_balances_interest_chk check (excel_interest is null or excel_interest >= 0),
  constraint loan_product_balances_penalty_chk check (penalty_memo is null or penalty_memo >= 0),
  constraint loan_product_balances_origin_chk check (origin in ('imported', 'encoder_added')),
  constraint loan_product_balances_hold_chk check (
    hold_code is null
    or hold_code in (
      'perjoda',
      'documentation_unconfirmed',
      'identity_unconfirmed',
      'dated_after_snapshot',
      'unused_product'
    )
  ),
  constraint loan_product_balances_sheet_chk check (
    sheet_name is null or sheet_name in ('RICE TIRE', 'RESTRUCTURED', 'REG.LOAN')
  ),
  constraint loan_product_balances_member_or_name_chk check (
    member_id is not null or name_row_id is not null
  ),
  constraint loan_product_balances_encoder_member_chk check (
    origin <> 'encoder_added' or member_id is not null
  ),
  constraint loan_product_balances_name_product_uidx unique (name_row_id, product_code)
);

comment on table public.loan_product_balances is
  'Outstanding product balances for the November working copy. These rows are not public.loans. Do not send them through approve_loan_application or record_loan_repayment. Penalty is a memo. Blank Excel interest stays null.';

comment on column public.loan_product_balances.excel_interest is
  'Interest peso amount from the sheet. Null means the cell was blank. Do not fill Regular 12% or Product 8%. On restructured rows this is the combined interest/penalty memo and is not split.';

comment on column public.loan_product_balances.penalty_memo is
  'Penalty memo. REG.LOAN penalty is currently zero. Do not post penalty income from this column.';

-- Encoder-added rows have no workbook name_row_id. One live product per matched member.
create unique index if not exists loan_product_balances_encoder_member_product_uidx
  on public.loan_product_balances (snapshot_id, member_id, product_code)
  where origin = 'encoder_added' and member_id is not null;

-- ---------------------------------------------------------------------------
-- 5. Encoding corrections. A correction is not a collection and does not post.
-- ---------------------------------------------------------------------------
create table if not exists public.loan_product_balance_corrections (
  id uuid primary key default gen_random_uuid(),
  balance_id uuid not null references public.loan_product_balances (id),
  old_outstanding_amount numeric(18, 2) not null,
  new_outstanding_amount numeric(18, 2) not null,
  old_excel_interest numeric(18, 2),
  new_excel_interest numeric(18, 2),
  old_date_as_written text,
  new_date_as_written text,
  old_date_parsed date,
  new_date_parsed date,
  reason text not null,
  changed_by uuid references public.profiles (id),
  changed_at timestamptz not null default now(),
  constraint loan_product_balance_corrections_reason_chk check (length(trim(reason)) > 0),
  constraint loan_product_balance_corrections_new_amount_chk check (new_outstanding_amount > 0)
);

comment on table public.loan_product_balance_corrections is
  'Encoding fixes: old amount, new amount, who changed it, and why. Not a payment. Not a journal.';

-- ---------------------------------------------------------------------------
-- 6. Spelling pairs. Keep both names until someone confirms they are one person.
-- ---------------------------------------------------------------------------
create table if not exists public.loan_balance_spelling_pairs (
  id uuid primary key default gen_random_uuid(),
  snapshot_id uuid not null references public.loan_balance_snapshots (id),
  name_a text not null,
  name_b text not null,
  pair_kind text not null,
  status text not null default 'unconfirmed',
  confirmed_member_id uuid references public.members (id),
  confirmed_by uuid references public.profiles (id),
  confirmed_at timestamptz,
  notes text,
  constraint loan_balance_spelling_pairs_kind_chk check (pair_kind in ('punctuation', 'likely_same')),
  constraint loan_balance_spelling_pairs_status_chk check (
    status in ('unconfirmed', 'confirmed_same', 'confirmed_different')
  ),
  constraint loan_balance_spelling_pairs_names_chk check (name_a <> name_b),
  constraint loan_balance_spelling_pairs_uidx unique (snapshot_id, name_a, name_b)
);

comment on table public.loan_balance_spelling_pairs is
  'Same-person spelling candidates. Do not merge on spelling alone. Borrower count stays at names as written until a pair is confirmed.';

insert into public.loan_balance_spelling_pairs (snapshot_id, name_a, name_b, pair_kind, notes)
select s.id, v.name_a, v.name_b, v.pair_kind, v.notes
from public.loan_balance_snapshots s
cross join (values
  ('Cortes Jan-Jan', 'Cortes, Jan-jan', 'punctuation', 'Punctuation or capitalization only'),
  ('Julian Joselito', 'Julian, Joselito', 'punctuation', 'Punctuation or capitalization only'),
  ('Sabroso Fernando', 'Sabroso, Fernando', 'punctuation', 'Punctuation or capitalization only'),
  ('Supresencia Chona', 'Supresencia, Chona', 'punctuation', 'Punctuation or capitalization only'),
  ('Abalos Ver', 'Abalos Vergillo', 'likely_same', 'Likely the same person; the sheet does not prove it'),
  ('Batallon MJ', 'Batallon Mark John', 'likely_same', 'Likely the same person; the sheet does not prove it'),
  ('Bual Mila', 'Bual Milagros', 'likely_same', 'Likely the same person; the sheet does not prove it'),
  ('Laurena Christian', 'Laurena Christina May', 'likely_same', 'Likely the same person; the sheet does not prove it'),
  ('Gagarino Victor', 'Gagarino Victor Jr.', 'likely_same', 'Likely the same person; the sheet does not prove it'),
  ('Virador Alfredo', 'Virador Alex', 'likely_same', 'Likely the same person; the sheet does not prove it')
) as v(name_a, name_b, pair_kind, notes)
where s.as_of_date = date '2026-11-30'
on conflict (snapshot_id, name_a, name_b) do nothing;

-- ---------------------------------------------------------------------------
-- 7. Indexes. Foreign keys are not indexed automatically.
-- ---------------------------------------------------------------------------
create index if not exists loan_balance_name_rows_snapshot_idx
  on public.loan_balance_name_rows (snapshot_id);
create index if not exists loan_balance_name_rows_member_idx
  on public.loan_balance_name_rows (member_id)
  where member_id is not null;
create index if not exists loan_balance_name_rows_unmatched_idx
  on public.loan_balance_name_rows (snapshot_id, match_status)
  where match_status <> 'matched';
create index if not exists loan_balance_name_rows_workbook_name_idx
  on public.loan_balance_name_rows (snapshot_id, workbook_name);

create index if not exists loan_product_balances_snapshot_idx
  on public.loan_product_balances (snapshot_id);
create index if not exists loan_product_balances_member_idx
  on public.loan_product_balances (member_id)
  where member_id is not null;
create index if not exists loan_product_balances_name_row_idx
  on public.loan_product_balances (name_row_id)
  where name_row_id is not null;
create index if not exists loan_product_balances_product_idx
  on public.loan_product_balances (snapshot_id, product_code);
create index if not exists loan_product_balances_hold_idx
  on public.loan_product_balances (snapshot_id, hold_code)
  where hold_code is not null;
create index if not exists loan_product_balances_restructured_idx
  on public.loan_product_balances (snapshot_id)
  where is_restructured_list;

create index if not exists loan_product_balance_corrections_balance_idx
  on public.loan_product_balance_corrections (balance_id, changed_at desc);
create index if not exists loan_product_balance_corrections_changed_by_idx
  on public.loan_product_balance_corrections (changed_by)
  where changed_by is not null;

create index if not exists loan_balance_spelling_pairs_snapshot_idx
  on public.loan_balance_spelling_pairs (snapshot_id, status);
create index if not exists loan_balance_spelling_pairs_member_idx
  on public.loan_balance_spelling_pairs (confirmed_member_id)
  where confirmed_member_id is not null;

create index if not exists loan_balance_snapshots_created_idx
  on public.loan_balance_snapshots (created_at);

-- Search helpers on the existing member file. Additive indexes only.
create index if not exists members_full_name_lower_idx
  on public.members (lower(full_name));
create index if not exists members_member_code_lower_idx
  on public.members (lower(member_code));

-- ---------------------------------------------------------------------------
-- 8. Row level security. Encoder and staff can read. Writes go through RPCs.
-- ---------------------------------------------------------------------------
alter table public.loan_balance_products enable row level security;
alter table public.loan_balance_snapshots enable row level security;
alter table public.loan_balance_name_rows enable row level security;
alter table public.loan_product_balances enable row level security;
alter table public.loan_product_balance_corrections enable row level security;
alter table public.loan_balance_spelling_pairs enable row level security;

drop policy if exists encode_read_loan_balance_products on public.loan_balance_products;
create policy encode_read_loan_balance_products on public.loan_balance_products
  for select using ((select public.can_encode()));

drop policy if exists encode_read_loan_balance_snapshots on public.loan_balance_snapshots;
create policy encode_read_loan_balance_snapshots on public.loan_balance_snapshots
  for select using ((select public.can_encode()));

drop policy if exists encode_read_loan_balance_name_rows on public.loan_balance_name_rows;
create policy encode_read_loan_balance_name_rows on public.loan_balance_name_rows
  for select using ((select public.can_encode()));

drop policy if exists encode_read_loan_product_balances on public.loan_product_balances;
create policy encode_read_loan_product_balances on public.loan_product_balances
  for select using ((select public.can_encode()));

drop policy if exists encode_read_loan_product_balance_corrections on public.loan_product_balance_corrections;
create policy encode_read_loan_product_balance_corrections on public.loan_product_balance_corrections
  for select using ((select public.can_encode()));

drop policy if exists encode_read_loan_balance_spelling_pairs on public.loan_balance_spelling_pairs;
create policy encode_read_loan_balance_spelling_pairs on public.loan_balance_spelling_pairs
  for select using ((select public.can_encode()));

-- No insert/update/delete policies. Direct table writes stay closed.
-- security definer functions below do the writes after can_encode() / is_staff().

-- ---------------------------------------------------------------------------
-- 9. Helpers
-- ---------------------------------------------------------------------------
create or replace function public.loan_balance_require_encoder()
returns void
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.can_encode() then
    raise exception 'Unauthorized';
  end if;
end;
$$;

create or replace function public.loan_balance_require_staff()
returns void
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_staff() then
    raise exception 'Unauthorized';
  end if;
end;
$$;

create or replace function public.loan_balance_require_existing_member(p_member_id uuid)
returns public.members
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  m public.members%rowtype;
begin
  if p_member_id is null then
    raise exception 'Member is required. Unmatched names stay unmatched. This function does not create members.';
  end if;
  select * into m from public.members where id = p_member_id;
  if not found then
    raise exception 'Member not found. Match an existing member. Do not auto-create members from a workbook name.';
  end if;
  return m;
end;
$$;

create or replace function public.loan_product_balance_display_status(p_balance_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  b public.loan_product_balances%rowtype;
  n public.loan_balance_name_rows%rowtype;
  v_pair boolean := false;
begin
  select * into b from public.loan_product_balances where id = p_balance_id;
  if not found then
    return null;
  end if;

  if b.name_row_id is not null then
    select * into n from public.loan_balance_name_rows where id = b.name_row_id;
  end if;

  if b.hold_code in ('perjoda', 'documentation_unconfirmed', 'identity_unconfirmed') then
    return 'held';
  end if;
  if b.dated_after_snapshot and not b.after_snapshot_reviewed then
    return 'dated_after_snapshot';
  end if;
  if n.id is not null and n.match_status <> 'matched' then
    return 'unmatched';
  end if;
  if n.workbook_name is not null then
    select exists (
      select 1
      from public.loan_balance_spelling_pairs p
      where p.snapshot_id = b.snapshot_id
        and p.status = 'unconfirmed'
        and (p.name_a = n.workbook_name or p.name_b = n.workbook_name)
    ) into v_pair;
    if v_pair then
      return 'needs_spelling_check';
    end if;
  end if;
  if b.is_restructured_list or b.product_code = 'restructured' then
    return 'restructured';
  end if;
  return 'ready';
end;
$$;

create or replace function public.loan_product_balance_in_member_totals(p_balance public.loan_product_balances)
returns boolean
language sql
stable
as $$
  select
    p_balance.member_id is not null
    and p_balance.hold_code is distinct from 'perjoda'
    and p_balance.hold_code is distinct from 'identity_unconfirmed'
    and p_balance.hold_code is distinct from 'unused_product'
    and not (p_balance.product_code = 'documentation' and not p_balance.documentation_confirmed)
    and not (p_balance.dated_after_snapshot and not p_balance.after_snapshot_reviewed);
$$;

-- ---------------------------------------------------------------------------
-- 10. Search existing members. Never creates a member.
-- ---------------------------------------------------------------------------
create or replace function public.search_members_for_loan_balance(p_query text)
returns table (
  member_id uuid,
  member_code text,
  full_name text,
  status text
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  q text := trim(coalesce(p_query, ''));
begin
  perform public.loan_balance_require_encoder();
  if length(q) < 1 then
    return;
  end if;

  return query
  select m.id, m.member_code, m.full_name, m.status
  from public.members m
  where m.full_name ilike '%' || q || '%'
     or m.member_code ilike '%' || q || '%'
  order by m.full_name
  limit 25;
end;
$$;

-- ---------------------------------------------------------------------------
-- 11. Draft load of one unmatched workbook product row.
--     Leaves the name unmatched. Does not create a member.
--     Does not insert into public.loans. Does not call approve_loan_application.
-- ---------------------------------------------------------------------------
create or replace function public.load_draft_loan_product_balance(payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_snapshot public.loan_balance_snapshots%rowtype;
  v_sheet text := payload->>'sheet_name';
  v_name text := trim(payload->>'workbook_name');
  v_product text := payload->>'product_code';
  v_amount numeric(18, 2);
  v_interest numeric(18, 2);
  v_penalty numeric(18, 2);
  v_date_written text := nullif(trim(payload->>'date_as_written'), '');
  v_date_parsed date := nullif(payload->>'date_parsed', '')::date;
  v_excel_row int := nullif(payload->>'excel_row', '')::int;
  v_name_tag text := nullif(trim(payload->>'name_tag'), '');
  v_special text := nullif(payload->>'special_kind', '');
  v_name_row public.loan_balance_name_rows%rowtype;
  v_balance_id uuid;
  v_hold text;
  v_after boolean := false;
  v_restructured boolean := false;
  v_prod public.loan_balance_products%rowtype;
begin
  perform public.loan_balance_require_staff();

  select * into v_snapshot
  from public.loan_balance_snapshots
  where id = coalesce(
    nullif(payload->>'snapshot_id', '')::uuid,
    (select id from public.loan_balance_snapshots where as_of_date = date '2026-11-30')
  );
  if not found then
    raise exception 'Snapshot not found';
  end if;
  if v_snapshot.is_opening_aging then
    raise exception 'This snapshot is a later outstanding list, not opening aging';
  end if;

  if v_sheet is null or v_sheet not in ('RICE TIRE', 'RESTRUCTURED', 'REG.LOAN') then
    raise exception 'sheet_name must be RICE TIRE, RESTRUCTURED, or REG.LOAN';
  end if;
  if v_name is null or length(v_name) = 0 then
    raise exception 'workbook_name is required';
  end if;

  select * into v_prod from public.loan_balance_products where code = v_product;
  if not found then
    raise exception 'Unknown product_code';
  end if;

  v_amount := (payload->>'outstanding_amount')::numeric;
  if v_amount is null or v_amount <= 0 then
    raise exception 'outstanding_amount must be greater than zero';
  end if;

  if payload ? 'excel_interest' and nullif(payload->>'excel_interest', '') is not null then
    v_interest := (payload->>'excel_interest')::numeric;
  else
    v_interest := null;
  end if;

  if payload ? 'penalty_memo' and nullif(payload->>'penalty_memo', '') is not null then
    v_penalty := (payload->>'penalty_memo')::numeric;
  else
    v_penalty := null;
  end if;

  if v_name ilike 'PERJODA TSC' or v_special = 'perjoda' then
    v_special := 'perjoda';
  elsif v_name ilike 'J4 FRADEZ%ZALDE%' or v_special = 'identity_unconfirmed' then
    v_special := 'identity_unconfirmed';
  elsif v_name_tag is not null or v_name ilike '%(Pascam)%' then
    v_special := coalesce(v_special, 'name_tag');
    v_name_tag := coalesce(v_name_tag, 'Pascam');
  end if;

  if v_date_parsed is not null and v_date_parsed > v_snapshot.as_of_date then
    v_after := true;
  end if;

  v_restructured := (v_sheet = 'RESTRUCTURED');

  if v_special = 'perjoda' then
    v_hold := 'perjoda';
  elsif v_special = 'identity_unconfirmed' then
    v_hold := 'identity_unconfirmed';
  elsif v_product = 'documentation' then
    v_hold := 'documentation_unconfirmed';
  elsif v_prod.unused_on_nov_2026_snapshot then
    v_hold := 'unused_product';
  elsif v_after then
    v_hold := 'dated_after_snapshot';
  else
    v_hold := null;
  end if;

  insert into public.loan_balance_name_rows (
    snapshot_id, sheet_name, excel_row, workbook_name, name_tag,
    member_id, match_status, special_kind
  ) values (
    v_snapshot.id, v_sheet, v_excel_row, v_name, v_name_tag,
    null,
    case when v_special in ('perjoda', 'identity_unconfirmed', 'other_receivable')
      then 'held_special' else 'unmatched' end,
    v_special
  )
  on conflict (snapshot_id, sheet_name, workbook_name) do update
    set excel_row = coalesce(excluded.excel_row, public.loan_balance_name_rows.excel_row),
        name_tag = coalesce(excluded.name_tag, public.loan_balance_name_rows.name_tag),
        special_kind = coalesce(public.loan_balance_name_rows.special_kind, excluded.special_kind)
  returning * into v_name_row;

  insert into public.loan_product_balances (
    snapshot_id, name_row_id, member_id, product_code, sheet_name,
    outstanding_amount, excel_interest, penalty_memo,
    date_as_written, date_parsed, origin, hold_code,
    dated_after_snapshot, is_restructured_list, created_by
  ) values (
    v_snapshot.id, v_name_row.id, v_name_row.member_id, v_product, v_sheet,
    v_amount, v_interest, v_penalty,
    v_date_written, v_date_parsed, 'imported', v_hold,
    v_after, v_restructured, auth.uid()
  )
  on conflict (name_row_id, product_code) do nothing
  returning id into v_balance_id;

  if v_balance_id is null then
    select id into v_balance_id
    from public.loan_product_balances
    where name_row_id = v_name_row.id and product_code = v_product;
    return jsonb_build_object(
      'balance_id', v_balance_id,
      'name_row_id', v_name_row.id,
      'match_status', v_name_row.match_status,
      'idempotent', true
    );
  end if;

  return jsonb_build_object(
    'balance_id', v_balance_id,
    'name_row_id', v_name_row.id,
    'match_status', v_name_row.match_status,
    'hold_code', v_hold,
    'member_id', v_name_row.member_id
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 12. Match a workbook name to an existing member. No auto-create.
-- ---------------------------------------------------------------------------
create or replace function public.match_loan_balance_name(payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name_row public.loan_balance_name_rows%rowtype;
  v_member public.members%rowtype;
  v_member_id uuid := (payload->>'member_id')::uuid;
begin
  perform public.loan_balance_require_encoder();
  v_member := public.loan_balance_require_existing_member(v_member_id);

  select * into v_name_row
  from public.loan_balance_name_rows
  where id = (payload->>'name_row_id')::uuid
  for update;
  if not found then
    raise exception 'Name row not found';
  end if;

  if v_name_row.special_kind = 'perjoda' then
    raise exception 'PERJODA TSC stays a separate receivable. Do not attach it to a member.';
  end if;
  if v_name_row.special_kind = 'identity_unconfirmed' then
    raise exception 'This name stays unmatched until admin confirms whether it is a member, a group, or another receivable.';
  end if;
  if v_name_row.special_kind = 'other_receivable' then
    raise exception 'This row is held as another receivable. Do not attach it to a member.';
  end if;

  update public.loan_balance_name_rows
  set member_id = v_member.id,
      match_status = 'matched',
      matched_by = auth.uid(),
      matched_at = now()
  where id = v_name_row.id;

  update public.loan_product_balances
  set member_id = v_member.id,
      updated_at = now()
  where name_row_id = v_name_row.id
    and hold_code is distinct from 'perjoda';

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  values (
    auth.uid(),
    'match_loan_balance_name',
    'loan_balance_name_rows',
    v_name_row.id,
    jsonb_build_object(
      'workbook_name', v_name_row.workbook_name,
      'sheet_name', v_name_row.sheet_name,
      'member_id', v_member.id,
      'member_code', v_member.member_code
    )
  );

  return jsonb_build_object(
    'name_row_id', v_name_row.id,
    'member_id', v_member.id,
    'match_status', 'matched'
  );
end;
$$;

create or replace function public.unmatch_loan_balance_name(p_name_row_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name_row public.loan_balance_name_rows%rowtype;
begin
  perform public.loan_balance_require_encoder();

  select * into v_name_row
  from public.loan_balance_name_rows
  where id = p_name_row_id
  for update;
  if not found then
    raise exception 'Name row not found';
  end if;
  if v_name_row.special_kind = 'perjoda' then
    raise exception 'PERJODA TSC is already off the member list';
  end if;

  update public.loan_balance_name_rows
  set member_id = null,
      match_status = case
        when special_kind in ('identity_unconfirmed', 'other_receivable') then 'held_special'
        else 'unmatched'
      end,
      matched_by = null,
      matched_at = null
  where id = v_name_row.id;

  update public.loan_product_balances
  set member_id = null,
      updated_at = now()
  where name_row_id = v_name_row.id
    and origin = 'imported';

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  values (
    auth.uid(),
    'unmatch_loan_balance_name',
    'loan_balance_name_rows',
    v_name_row.id,
    jsonb_build_object('workbook_name', v_name_row.workbook_name)
  );

  return jsonb_build_object('name_row_id', v_name_row.id, 'match_status', 'unmatched');
end;
$$;

-- ---------------------------------------------------------------------------
-- 13. Add or correct a product row. Correction is not a payment.
-- ---------------------------------------------------------------------------
create or replace function public.add_loan_product_balance(payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_member public.members%rowtype;
  v_snapshot public.loan_balance_snapshots%rowtype;
  v_product text := payload->>'product_code';
  v_amount numeric(18, 2);
  v_interest numeric(18, 2);
  v_date_written text := nullif(trim(payload->>'date_as_written'), '');
  v_date_parsed date := nullif(payload->>'date_parsed', '')::date;
  v_prod public.loan_balance_products%rowtype;
  v_id uuid;
  v_hold text;
  v_after boolean := false;
begin
  perform public.loan_balance_require_encoder();
  v_member := public.loan_balance_require_existing_member((payload->>'member_id')::uuid);

  select * into v_snapshot
  from public.loan_balance_snapshots
  where id = coalesce(
    nullif(payload->>'snapshot_id', '')::uuid,
    (select id from public.loan_balance_snapshots where as_of_date = date '2026-11-30')
  );
  if not found then
    raise exception 'Snapshot not found';
  end if;

  select * into v_prod from public.loan_balance_products where code = v_product and is_workbook_product;
  if not found then
    raise exception 'Product must be one of rice, tire, oil, radio, regular, salary, emergency, documentation, cab, product, restructured, calamity';
  end if;
  if v_prod.unused_on_nov_2026_snapshot then
    raise exception 'Coffee and grocery stay unused unless a real amount appears later';
  end if;

  v_amount := (payload->>'outstanding_amount')::numeric;
  if v_amount is null or v_amount <= 0 then
    raise exception 'Outstanding amount must be greater than zero';
  end if;

  if payload ? 'excel_interest' and nullif(payload->>'excel_interest', '') is not null then
    v_interest := (payload->>'excel_interest')::numeric;
  else
    v_interest := null;
  end if;

  if v_date_parsed is not null and v_date_parsed > v_snapshot.as_of_date then
    v_after := true;
  end if;

  if v_product = 'documentation' then
    v_hold := 'documentation_unconfirmed';
  elsif v_after then
    v_hold := 'dated_after_snapshot';
  else
    v_hold := null;
  end if;

  if exists (
    select 1 from public.loan_product_balances
    where snapshot_id = v_snapshot.id
      and member_id = v_member.id
      and product_code = v_product
  ) then
    raise exception 'This member already has a % balance. Correct that row. Do not merge products.', v_product;
  end if;

  insert into public.loan_product_balances (
    snapshot_id, name_row_id, member_id, product_code, sheet_name,
    outstanding_amount, excel_interest, penalty_memo,
    date_as_written, date_parsed, origin, hold_code,
    dated_after_snapshot, is_restructured_list, created_by
  ) values (
    v_snapshot.id, null, v_member.id, v_product, null,
    v_amount, v_interest, null,
    v_date_written, v_date_parsed, 'encoder_added', v_hold,
    v_after, v_product = 'restructured', auth.uid()
  ) returning id into v_id;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  values (
    auth.uid(),
    'add_loan_product_balance',
    'loan_product_balances',
    v_id,
    jsonb_build_object(
      'member_id', v_member.id,
      'product_code', v_product,
      'outstanding_amount', v_amount,
      'excel_interest', v_interest
    )
  );

  return jsonb_build_object(
    'balance_id', v_id,
    'member_id', v_member.id,
    'product_code', v_product,
    'hold_code', v_hold,
    'display_status', public.loan_product_balance_display_status(v_id)
  );
end;
$$;

create or replace function public.correct_loan_product_balance(payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.loan_product_balances%rowtype;
  v_amount numeric(18, 2);
  v_interest numeric(18, 2);
  v_date_written text;
  v_date_parsed date;
  v_reason text := trim(coalesce(payload->>'reason', ''));
  v_corr uuid;
  v_after boolean;
  v_snapshot public.loan_balance_snapshots%rowtype;
begin
  perform public.loan_balance_require_encoder();

  if length(v_reason) = 0 then
    raise exception 'A correction needs a reason. A correction is an encoding fix, not a collection.';
  end if;

  select * into v_row
  from public.loan_product_balances
  where id = (payload->>'balance_id')::uuid
  for update;
  if not found then
    raise exception 'Product balance not found';
  end if;
  if v_row.hold_code = 'perjoda' and not public.is_staff() then
    raise exception 'Only admin can correct the PERJODA TSC receivable';
  end if;

  v_amount := coalesce((payload->>'outstanding_amount')::numeric, v_row.outstanding_amount);
  if v_amount <= 0 then
    raise exception 'Outstanding amount must be greater than zero';
  end if;

  if payload ? 'excel_interest' then
    if nullif(payload->>'excel_interest', '') is null then
      v_interest := null;
    else
      v_interest := (payload->>'excel_interest')::numeric;
    end if;
  else
    v_interest := v_row.excel_interest;
  end if;

  if payload ? 'date_as_written' then
    v_date_written := nullif(trim(payload->>'date_as_written'), '');
  else
    v_date_written := v_row.date_as_written;
  end if;

  if payload ? 'date_parsed' then
    v_date_parsed := nullif(payload->>'date_parsed', '')::date;
  else
    v_date_parsed := v_row.date_parsed;
  end if;

  select * into v_snapshot from public.loan_balance_snapshots where id = v_row.snapshot_id;
  v_after := v_date_parsed is not null and v_date_parsed > v_snapshot.as_of_date;

  insert into public.loan_product_balance_corrections (
    balance_id,
    old_outstanding_amount, new_outstanding_amount,
    old_excel_interest, new_excel_interest,
    old_date_as_written, new_date_as_written,
    old_date_parsed, new_date_parsed,
    reason, changed_by
  ) values (
    v_row.id,
    v_row.outstanding_amount, v_amount,
    v_row.excel_interest, v_interest,
    v_row.date_as_written, v_date_written,
    v_row.date_parsed, v_date_parsed,
    v_reason, auth.uid()
  ) returning id into v_corr;

  update public.loan_product_balances
  set outstanding_amount = v_amount,
      excel_interest = v_interest,
      date_as_written = v_date_written,
      date_parsed = v_date_parsed,
      dated_after_snapshot = v_after,
      after_snapshot_reviewed = case when v_after then false else after_snapshot_reviewed end,
      hold_code = case
        when hold_code in ('perjoda', 'documentation_unconfirmed', 'identity_unconfirmed', 'unused_product') then hold_code
        when v_after then 'dated_after_snapshot'
        when hold_code = 'dated_after_snapshot' and not v_after then null
        else hold_code
      end,
      updated_at = now()
  where id = v_row.id;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  values (
    auth.uid(),
    'correct_loan_product_balance',
    'loan_product_balances',
    v_row.id,
    jsonb_build_object('correction_id', v_corr, 'reason', v_reason)
  );

  return jsonb_build_object(
    'balance_id', v_row.id,
    'correction_id', v_corr,
    'outstanding_amount', v_amount,
    'excel_interest', v_interest
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 14. Reads for encoder and admin screens
-- ---------------------------------------------------------------------------
create or replace function public.list_unmatched_loan_balance_names(p_snapshot_id uuid default null)
returns table (
  name_row_id uuid,
  sheet_name text,
  workbook_name text,
  name_tag text,
  match_status text,
  special_kind text,
  excel_row int,
  product_count bigint,
  outstanding_total numeric
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_snapshot uuid := coalesce(
    p_snapshot_id,
    (select id from public.loan_balance_snapshots where as_of_date = date '2026-11-30')
  );
begin
  perform public.loan_balance_require_encoder();

  return query
  select
    n.id,
    n.sheet_name,
    n.workbook_name,
    n.name_tag,
    n.match_status,
    n.special_kind,
    n.excel_row,
    count(b.id),
    coalesce(sum(b.outstanding_amount), 0)
  from public.loan_balance_name_rows n
  left join public.loan_product_balances b on b.name_row_id = n.id
  where n.snapshot_id = v_snapshot
    and n.match_status <> 'matched'
  group by n.id
  order by n.sheet_name, n.workbook_name;
end;
$$;

create or replace function public.list_member_loan_product_balances(p_member_id uuid, p_snapshot_id uuid default null)
returns table (
  balance_id uuid,
  product_code text,
  product_name text,
  sheet_name text,
  date_as_written text,
  date_parsed date,
  outstanding_amount numeric,
  excel_interest numeric,
  penalty_memo numeric,
  hold_code text,
  display_status text,
  origin text,
  is_restructured_list boolean
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_snapshot uuid := coalesce(
    p_snapshot_id,
    (select id from public.loan_balance_snapshots where as_of_date = date '2026-11-30')
  );
begin
  perform public.loan_balance_require_encoder();
  perform public.loan_balance_require_existing_member(p_member_id);

  return query
  select
    b.id,
    b.product_code,
    p.name,
    b.sheet_name,
    b.date_as_written,
    b.date_parsed,
    b.outstanding_amount,
    b.excel_interest,
    b.penalty_memo,
    b.hold_code,
    public.loan_product_balance_display_status(b.id),
    b.origin,
    b.is_restructured_list
  from public.loan_product_balances b
  join public.loan_balance_products p on p.code = b.product_code
  where b.snapshot_id = v_snapshot
    and b.member_id = p_member_id
  order by p.sort_order, b.sheet_name;
end;
$$;

create or replace function public.list_loan_balance_spelling_pairs(p_snapshot_id uuid default null)
returns setof public.loan_balance_spelling_pairs
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_snapshot uuid := coalesce(
    p_snapshot_id,
    (select id from public.loan_balance_snapshots where as_of_date = date '2026-11-30')
  );
begin
  perform public.loan_balance_require_encoder();
  return query
  select *
  from public.loan_balance_spelling_pairs
  where snapshot_id = v_snapshot
  order by pair_kind, name_a;
end;
$$;

create or replace function public.confirm_loan_balance_spelling_pair(payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pair public.loan_balance_spelling_pairs%rowtype;
  v_status text := payload->>'status';
  v_member uuid := nullif(payload->>'member_id', '')::uuid;
begin
  perform public.loan_balance_require_encoder();

  if v_status not in ('confirmed_same', 'confirmed_different') then
    raise exception 'status must be confirmed_same or confirmed_different';
  end if;

  select * into v_pair
  from public.loan_balance_spelling_pairs
  where id = (payload->>'pair_id')::uuid
  for update;
  if not found then
    raise exception 'Spelling pair not found';
  end if;

  if v_status = 'confirmed_same' then
    perform public.loan_balance_require_existing_member(v_member);
  else
    v_member := null;
  end if;

  update public.loan_balance_spelling_pairs
  set status = v_status,
      confirmed_member_id = v_member,
      confirmed_by = auth.uid(),
      confirmed_at = now(),
      notes = coalesce(payload->>'notes', notes)
  where id = v_pair.id;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  values (
    auth.uid(),
    'confirm_loan_balance_spelling_pair',
    'loan_balance_spelling_pairs',
    v_pair.id,
    jsonb_build_object('status', v_status, 'member_id', v_member, 'name_a', v_pair.name_a, 'name_b', v_pair.name_b)
  );

  return jsonb_build_object('pair_id', v_pair.id, 'status', v_status, 'member_id', v_member);
end;
$$;

-- ---------------------------------------------------------------------------
-- 15. Admin holds, totals, restructured list, sheet export
-- ---------------------------------------------------------------------------
create or replace function public.confirm_loan_balance_documentation(p_balance_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.loan_product_balances%rowtype;
begin
  perform public.loan_balance_require_staff();

  select * into v_row from public.loan_product_balances where id = p_balance_id for update;
  if not found then
    raise exception 'Product balance not found';
  end if;
  if v_row.product_code <> 'documentation' then
    raise exception 'Only a documentation row can be confirmed as a receivable';
  end if;
  if v_row.hold_code = 'identity_unconfirmed' then
    raise exception 'Confirm the J4 FRADEZ, ZALDE identity before treating documentation as a receivable';
  end if;

  update public.loan_product_balances
  set documentation_confirmed = true,
      documentation_confirmed_by = auth.uid(),
      documentation_confirmed_at = now(),
      hold_code = case when hold_code = 'documentation_unconfirmed' then null else hold_code end,
      updated_at = now()
  where id = v_row.id;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  values (auth.uid(), 'confirm_loan_balance_documentation', 'loan_product_balances', v_row.id, '{}'::jsonb);

  return jsonb_build_object('balance_id', v_row.id, 'documentation_confirmed', true);
end;
$$;

create or replace function public.confirm_loan_balance_identity(payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name_row public.loan_balance_name_rows%rowtype;
  v_decision text := payload->>'decision';
begin
  perform public.loan_balance_require_staff();

  if v_decision not in ('member', 'other_receivable') then
    raise exception 'decision must be member or other_receivable';
  end if;

  select * into v_name_row
  from public.loan_balance_name_rows
  where id = (payload->>'name_row_id')::uuid
  for update;
  if not found then
    raise exception 'Name row not found';
  end if;
  if v_name_row.special_kind is distinct from 'identity_unconfirmed' then
    raise exception 'This confirm is only for an identity-unconfirmed row such as J4 FRADEZ, ZALDE';
  end if;

  if v_decision = 'member' then
    update public.loan_balance_name_rows
    set special_kind = null,
        match_status = 'unmatched'
    where id = v_name_row.id;
    update public.loan_product_balances
    set hold_code = case
          when product_code = 'documentation' then 'documentation_unconfirmed'
          else hold_code
        end,
        updated_at = now()
    where name_row_id = v_name_row.id;
  else
    update public.loan_balance_name_rows
    set special_kind = 'other_receivable',
        match_status = 'held_special',
        member_id = null
    where id = v_name_row.id;
    update public.loan_product_balances
    set hold_code = 'identity_unconfirmed',
        member_id = null,
        updated_at = now()
    where name_row_id = v_name_row.id;
  end if;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  values (
    auth.uid(),
    'confirm_loan_balance_identity',
    'loan_balance_name_rows',
    v_name_row.id,
    jsonb_build_object('decision', v_decision, 'workbook_name', v_name_row.workbook_name)
  );

  return jsonb_build_object('name_row_id', v_name_row.id, 'decision', v_decision);
end;
$$;

create or replace function public.review_loan_balance_after_snapshot_date(p_balance_id uuid, p_include_in_member_totals boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.loan_product_balances%rowtype;
begin
  perform public.loan_balance_require_staff();

  select * into v_row from public.loan_product_balances where id = p_balance_id for update;
  if not found then
    raise exception 'Product balance not found';
  end if;
  if not v_row.dated_after_snapshot then
    raise exception 'This row is not dated after 30 November 2026';
  end if;

  update public.loan_product_balances
  set after_snapshot_reviewed = true,
      hold_code = case
        when hold_code in ('perjoda', 'documentation_unconfirmed', 'identity_unconfirmed') then hold_code
        when p_include_in_member_totals then null
        else 'dated_after_snapshot'
      end,
      updated_at = now()
  where id = v_row.id;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  values (
    auth.uid(),
    'review_loan_balance_after_snapshot_date',
    'loan_product_balances',
    v_row.id,
    jsonb_build_object('include_in_member_totals', p_include_in_member_totals)
  );

  return jsonb_build_object(
    'balance_id', v_row.id,
    'after_snapshot_reviewed', true,
    'include_in_member_totals', p_include_in_member_totals
  );
end;
$$;

create or replace function public.admin_loan_balance_totals(p_snapshot_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_snapshot public.loan_balance_snapshots%rowtype;
  v_sheet jsonb;
  v_product jsonb;
  v_printed numeric(18, 2);
  v_row_sum numeric(18, 2);
  v_perjoda numeric(18, 2);
  v_docs numeric(18, 2);
  v_member numeric(18, 2);
  v_three numeric(18, 2);
begin
  perform public.loan_balance_require_staff();

  select * into v_snapshot
  from public.loan_balance_snapshots
  where id = coalesce(
    p_snapshot_id,
    (select id from public.loan_balance_snapshots where as_of_date = date '2026-11-30')
  );
  if not found then
    raise exception 'Snapshot not found';
  end if;

  select coalesce(jsonb_object_agg(sheet_name, sheet_total), '{}'::jsonb)
  into v_sheet
  from (
    select sheet_name,
           coalesce(sum(outstanding_amount + coalesce(excel_interest, 0)), 0) as sheet_total
    from public.loan_product_balances
    where snapshot_id = v_snapshot.id
      and origin = 'imported'
    group by sheet_name
  ) s;

  select coalesce(jsonb_object_agg(product_code, product_total), '{}'::jsonb)
  into v_product
  from (
    select product_code,
           coalesce(sum(outstanding_amount + coalesce(excel_interest, 0)), 0) as product_total
    from public.loan_product_balances
    where snapshot_id = v_snapshot.id
    group by product_code
  ) p;

  select coalesce(sum(outstanding_amount + coalesce(excel_interest, 0)), 0)
  into v_row_sum
  from public.loan_product_balances
  where snapshot_id = v_snapshot.id
    and origin = 'imported';

  select coalesce(sum(outstanding_amount + coalesce(excel_interest, 0)), 0)
  into v_perjoda
  from public.loan_product_balances
  where snapshot_id = v_snapshot.id
    and hold_code = 'perjoda';

  select coalesce(sum(outstanding_amount), 0)
  into v_docs
  from public.loan_product_balances
  where snapshot_id = v_snapshot.id
    and product_code = 'documentation'
    and not documentation_confirmed;

  select coalesce(sum(outstanding_amount + coalesce(excel_interest, 0)), 0)
  into v_member
  from public.loan_product_balances b
  where b.snapshot_id = v_snapshot.id
    and public.loan_product_balance_in_member_totals(b);

  v_printed := coalesce(v_snapshot.printed_rice_tire_total, 0)
    + coalesce(v_snapshot.printed_restructured_total, 0)
    + coalesce(v_snapshot.printed_reg_loan_total, 0);
  v_three := v_row_sum;

  return jsonb_build_object(
    'snapshot_id', v_snapshot.id,
    'as_of_date', v_snapshot.as_of_date,
    'is_opening_aging', v_snapshot.is_opening_aging,
    'opening_aging_as_of', v_snapshot.opening_aging_as_of,
    'printed_sheet_totals', jsonb_build_object(
      'RICE TIRE', v_snapshot.printed_rice_tire_total,
      'RESTRUCTURED', v_snapshot.printed_restructured_total,
      'REG.LOAN', v_snapshot.printed_reg_loan_total,
      'three_sheets', v_printed
    ),
    'row_sheet_totals', v_sheet,
    'product_totals', v_product,
    'imported_row_sum', v_three,
    'perjoda_held_out', v_perjoda,
    'documentation_held_out', v_docs,
    'member_outstanding_excluding_perjoda_and_unconfirmed_documentation', v_member,
    'note', 'Re-add the rows. Do not import a later workbook edit from the bottom totals. Opening aging stays 31 December 2025.'
  );
end;
$$;

create or replace function public.list_restructured_loan_balances(p_snapshot_id uuid default null)
returns table (
  name_row_id uuid,
  workbook_name text,
  member_id uuid,
  match_status text,
  product_code text,
  date_as_written text,
  outstanding_amount numeric,
  excel_interest numeric,
  display_status text
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_snapshot uuid := coalesce(
    p_snapshot_id,
    (select id from public.loan_balance_snapshots where as_of_date = date '2026-11-30')
  );
begin
  perform public.loan_balance_require_staff();

  return query
  select
    n.id,
    n.workbook_name,
    n.member_id,
    n.match_status,
    b.product_code,
    b.date_as_written,
    b.outstanding_amount,
    b.excel_interest,
    public.loan_product_balance_display_status(b.id)
  from public.loan_balance_name_rows n
  join public.loan_product_balances b on b.name_row_id = n.id
  where n.snapshot_id = v_snapshot
    and n.sheet_name = 'RESTRUCTURED'
  order by n.workbook_name, b.product_code;
end;
$$;

create or replace function public.export_loan_balance_sheet(p_sheet_name text, p_snapshot_id uuid default null)
returns table (
  workbook_name text,
  match_status text,
  member_id uuid,
  products jsonb
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_snapshot uuid := coalesce(
    p_snapshot_id,
    (select id from public.loan_balance_snapshots where as_of_date = date '2026-11-30')
  );
begin
  perform public.loan_balance_require_staff();
  if p_sheet_name not in ('RICE TIRE', 'RESTRUCTURED', 'REG.LOAN') then
    raise exception 'sheet_name must be RICE TIRE, RESTRUCTURED, or REG.LOAN';
  end if;

  return query
  select
    n.workbook_name,
    n.match_status,
    n.member_id,
    coalesce(
      jsonb_object_agg(
        b.product_code,
        jsonb_build_object(
          'date_as_written', b.date_as_written,
          'outstanding_amount', b.outstanding_amount,
          'excel_interest', b.excel_interest,
          'penalty_memo', b.penalty_memo
        )
      ) filter (where b.id is not null),
      '{}'::jsonb
    )
  from public.loan_balance_name_rows n
  left join public.loan_product_balances b on b.name_row_id = n.id
  where n.snapshot_id = v_snapshot
    and n.sheet_name = p_sheet_name
  group by n.id
  order by n.workbook_name;
end;
$$;

create or replace function public.list_loan_balance_corrections(p_balance_id uuid default null)
returns setof public.loan_product_balance_corrections
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  perform public.loan_balance_require_encoder();
  return query
  select *
  from public.loan_product_balance_corrections
  where p_balance_id is null or balance_id = p_balance_id
  order by changed_at desc;
end;
$$;

-- ---------------------------------------------------------------------------
-- 16. Grants. Helpers stay internal. Screen functions go to authenticated.
-- ---------------------------------------------------------------------------
revoke all on function public.loan_balance_require_encoder() from public, anon, authenticated;
revoke all on function public.loan_balance_require_staff() from public, anon, authenticated;
revoke all on function public.loan_balance_require_existing_member(uuid) from public, anon, authenticated;
revoke all on function public.loan_product_balance_in_member_totals(public.loan_product_balances) from public, anon, authenticated;

grant execute on function public.loan_product_balance_display_status(uuid) to authenticated;
grant execute on function public.search_members_for_loan_balance(text) to authenticated;
grant execute on function public.load_draft_loan_product_balance(jsonb) to authenticated;
grant execute on function public.match_loan_balance_name(jsonb) to authenticated;
grant execute on function public.unmatch_loan_balance_name(uuid) to authenticated;
grant execute on function public.add_loan_product_balance(jsonb) to authenticated;
grant execute on function public.correct_loan_product_balance(jsonb) to authenticated;
grant execute on function public.list_unmatched_loan_balance_names(uuid) to authenticated;
grant execute on function public.list_member_loan_product_balances(uuid, uuid) to authenticated;
grant execute on function public.list_loan_balance_spelling_pairs(uuid) to authenticated;
grant execute on function public.confirm_loan_balance_spelling_pair(jsonb) to authenticated;
grant execute on function public.confirm_loan_balance_documentation(uuid) to authenticated;
grant execute on function public.confirm_loan_balance_identity(jsonb) to authenticated;
grant execute on function public.review_loan_balance_after_snapshot_date(uuid, boolean) to authenticated;
grant execute on function public.admin_loan_balance_totals(uuid) to authenticated;
grant execute on function public.list_restructured_loan_balances(uuid) to authenticated;
grant execute on function public.export_loan_balance_sheet(text, uuid) to authenticated;
grant execute on function public.list_loan_balance_corrections(uuid) to authenticated;

grant select on public.loan_balance_products to authenticated;
grant select on public.loan_balance_snapshots to authenticated;
grant select on public.loan_balance_name_rows to authenticated;
grant select on public.loan_product_balances to authenticated;
grant select on public.loan_product_balance_corrections to authenticated;
grant select on public.loan_balance_spelling_pairs to authenticated;

-- ---------------------------------------------------------------------------
-- 17. Payment SQL is intentionally omitted
-- ---------------------------------------------------------------------------
-- A product-row payment cannot be posted safely against the current ledger
-- without changing current schedule repayment, or without breaking ledger
-- invariants. This file therefore creates no payment table and no payment
-- function.
--
-- Why record_loan_repayment cannot take these rows:
--   It applies cash to unpaid loan_schedules, interest first, then principal.
--   November product rows have no term and no schedule. Feeding them in would
--   treat cash as a principal prepayment and would ignore Excel interest.
--   The function also requires a public.loans row. Those rows require member_id,
--   principal, interest_rate, and term_months. PERJODA has no member.
--
-- Why a new posting function is still unsafe today:
--   1. Opening aging stays 31 December 2025. This November list is later.
--      Crediting 1120 / 1121 / 1122 now would move loans receivable before the
--      opening book is loaded.
--   2. Invariant: 1120 + 1121 + 1122 equal outstanding principal of active
--      public.loans. Product balances are not those loans. A posted repayment
--      would make operations_exceptions report loan_subledger_mismatch.
--   3. journal_lines.loan_id references public.loans. Tagging a product-row
--      payment needs a loans row, which this setup must not create.
--   4. Daily Collection loan lines pick up source_type loan_repayment only.
--   5. Outstanding amounts on this list are not labeled remaining principal.
--      A blank interest cell may mean zero unpaid interest, or interest already
--      inside the amount. The sheet does not say which.
--   6. Restructured interest/penalty is one unsplit memo. Penalty stays a memo.
--   7. PERJODA GL account is unconfirmed. Documentation is unconfirmed as a
--      receivable. Neither may post as a member loan collection.
--   8. November rows have no aging class, so the principal account
--      (current / past due / restructured) cannot be chosen from this list.
--
-- What is still missing before a payment function can be written:
--   - Opening aging book loaded, or a Board decision that November collections
--     post to a subledger that is reconciled to the ledger
--   - Confirmed split of blank interest cells
--   - Confirmed PERJODA receivable account
--   - Admin confirmation of documentation as a receivable, and the account
--   - A Daily Collection mapping that does not rewrite record_loan_repayment
--   - App screens that call the payment function
--
-- Do not invent a monthly schedule so the current repayment function will
-- accept these rows. Do not send imported balances through
-- approve_loan_application.
