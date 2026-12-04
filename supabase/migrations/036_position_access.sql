-- 036: Role-based module access per cooperative officer / position.
-- Lets administrators configure which Admin Portal modules each cooperative position can access,
-- seeded with CDA governance & Financial Expert segregation-of-duties defaults.
-- Requires 034 (coop_positions, member_positions). Safe to re-run.

do $$
begin
  if to_regclass('public.coop_positions') is null or to_regclass('public.member_positions') is null then
    raise exception 'Migration 034 (officers and positions) is not in this database. Run 033 alone, then 034, then run this file again.';
  end if;
end $$;

create table if not exists public.position_module_access (
  position_code text not null references public.coop_positions (code) on delete cascade,
  module_key text not null check (module_key in (
    'dashboard', 'membership', 'fleet', 'collections', 'loans', 'finance',
    'operations', 'payroll', 'inventory', 'documents', 'reports', 'admin_settings'
  )),
  can_access boolean not null default false,
  updated_by uuid references public.profiles (id),
  updated_at timestamptz not null default now(),
  primary key (position_code, module_key)
);

alter table public.position_module_access enable row level security;

drop policy if exists position_module_access_read on public.position_module_access;
create policy position_module_access_read on public.position_module_access
  for select using (auth.uid() is not null);

drop policy if exists staff_position_module_access on public.position_module_access;
create policy staff_position_module_access on public.position_module_access
  for all using (public.is_staff()) with check (public.is_staff());

-- Financial Expert + CDA Governance default access matrix (segregation of duties).
-- ON CONFLICT DO NOTHING preserves any custom changes the administrator makes later.
with defaults (position_code, module_key) as (
  values
    -- Board of Directors: strategic oversight, membership, statements & reports (segregated from daily cashiering/posting)
    ('BOD_CHAIR', 'dashboard'), ('BOD_CHAIR', 'membership'), ('BOD_CHAIR', 'operations'), ('BOD_CHAIR', 'documents'), ('BOD_CHAIR', 'reports'),
    ('BOD_VICE', 'dashboard'), ('BOD_VICE', 'membership'), ('BOD_VICE', 'operations'), ('BOD_VICE', 'documents'), ('BOD_VICE', 'reports'),
    ('BOD_DIRECTOR', 'dashboard'), ('BOD_DIRECTOR', 'membership'), ('BOD_DIRECTOR', 'operations'), ('BOD_DIRECTOR', 'documents'), ('BOD_DIRECTOR', 'reports'),

    -- Board Secretary: membership records, minutes, official documents & reports
    ('BOD_SECRETARY', 'dashboard'), ('BOD_SECRETARY', 'membership'), ('BOD_SECRETARY', 'documents'), ('BOD_SECRETARY', 'reports'),

    -- Treasurer: funds custodianship, collections, loans, finance, statements & reports
    ('BOD_TREASURER', 'dashboard'), ('BOD_TREASURER', 'collections'), ('BOD_TREASURER', 'loans'),
    ('BOD_TREASURER', 'finance'), ('BOD_TREASURER', 'operations'), ('BOD_TREASURER', 'documents'), ('BOD_TREASURER', 'reports'),

    -- Audit Committee: independent review across membership, loans, finance, statements, documents & reports (never admin settings)
    ('AUD_CHAIR', 'dashboard'), ('AUD_CHAIR', 'membership'), ('AUD_CHAIR', 'loans'),
    ('AUD_CHAIR', 'finance'), ('AUD_CHAIR', 'operations'), ('AUD_CHAIR', 'documents'), ('AUD_CHAIR', 'reports'),
    ('AUD_MEMBER', 'dashboard'), ('AUD_MEMBER', 'membership'), ('AUD_MEMBER', 'loans'),
    ('AUD_MEMBER', 'finance'), ('AUD_MEMBER', 'operations'), ('AUD_MEMBER', 'documents'), ('AUD_MEMBER', 'reports'),

    -- Election, Ethics, Mediation Committees: member directory & governance documents
    ('ELEC_CHAIR', 'dashboard'), ('ELEC_CHAIR', 'membership'), ('ELEC_CHAIR', 'documents'),
    ('ELEC_MEMBER', 'dashboard'), ('ELEC_MEMBER', 'membership'), ('ELEC_MEMBER', 'documents'),
    ('ETH_CHAIR', 'dashboard'), ('ETH_CHAIR', 'membership'), ('ETH_CHAIR', 'documents'),
    ('ETH_MEMBER', 'dashboard'), ('ETH_MEMBER', 'membership'), ('ETH_MEMBER', 'documents'),
    ('MED_CHAIR', 'dashboard'), ('MED_CHAIR', 'membership'), ('MED_CHAIR', 'documents'),
    ('MED_MEMBER', 'dashboard'), ('MED_MEMBER', 'membership'), ('MED_MEMBER', 'documents'),

    -- Credit Committee: loan evaluation, member standing, reports & documents
    ('CRED_CHAIR', 'dashboard'), ('CRED_CHAIR', 'membership'), ('CRED_CHAIR', 'loans'), ('CRED_CHAIR', 'documents'), ('CRED_CHAIR', 'reports'),
    ('CRED_MEMBER', 'dashboard'), ('CRED_MEMBER', 'membership'), ('CRED_MEMBER', 'loans'), ('CRED_MEMBER', 'documents'), ('CRED_MEMBER', 'reports'),

    -- Education & Training (CETF) and GAD Committees: members, documents & reports
    ('EDU_CHAIR', 'dashboard'), ('EDU_CHAIR', 'membership'), ('EDU_CHAIR', 'documents'), ('EDU_CHAIR', 'reports'),
    ('EDU_MEMBER', 'dashboard'), ('EDU_MEMBER', 'membership'), ('EDU_MEMBER', 'documents'), ('EDU_MEMBER', 'reports'),
    ('GAD_CHAIR', 'dashboard'), ('GAD_CHAIR', 'membership'), ('GAD_CHAIR', 'documents'), ('GAD_CHAIR', 'reports'),
    ('GAD_MEMBER', 'dashboard'), ('GAD_MEMBER', 'membership'), ('GAD_MEMBER', 'documents'), ('GAD_MEMBER', 'reports'),

    -- General Manager: all operational modules (Admin can also grant admin_settings if desired)
    ('MGR_GENERAL', 'dashboard'), ('MGR_GENERAL', 'membership'), ('MGR_GENERAL', 'fleet'),
    ('MGR_GENERAL', 'collections'), ('MGR_GENERAL', 'loans'), ('MGR_GENERAL', 'finance'),
    ('MGR_GENERAL', 'operations'), ('MGR_GENERAL', 'payroll'), ('MGR_GENERAL', 'inventory'),
    ('MGR_GENERAL', 'documents'), ('MGR_GENERAL', 'reports'),

    -- Bookkeeper: general ledger, statements, payables, payroll, inventory & reports (segregated from cashiering & loan approval)
    ('MGR_BOOKKEEPER', 'dashboard'), ('MGR_BOOKKEEPER', 'finance'), ('MGR_BOOKKEEPER', 'operations'),
    ('MGR_BOOKKEEPER', 'payroll'), ('MGR_BOOKKEEPER', 'inventory'), ('MGR_BOOKKEEPER', 'documents'), ('MGR_BOOKKEEPER', 'reports'),

    -- Cashier / Collection Officer: POS collections, member contributions, loan repayments & cash/bank
    ('MGR_CASHIER', 'dashboard'), ('MGR_CASHIER', 'membership'), ('MGR_CASHIER', 'collections'),
    ('MGR_CASHIER', 'loans'), ('MGR_CASHIER', 'finance'),

    -- Loan Officer: loan applications, active loans, repayments, member lookup & loan reports
    ('MGR_LOAN', 'dashboard'), ('MGR_LOAN', 'membership'), ('MGR_LOAN', 'loans'), ('MGR_LOAN', 'reports'),

    -- Membership Officer: members, applications, status, contributions & member documents
    ('MGR_MEMBERSHIP', 'dashboard'), ('MGR_MEMBERSHIP', 'membership'), ('MGR_MEMBERSHIP', 'documents'),

    -- Encoder & Dispatcher (normally use their dedicated Encoder Desk / Dispatcher Scanner portals)
    ('MGR_ENCODER', 'dashboard'), ('MGR_ENCODER', 'collections'), ('MGR_ENCODER', 'documents'),
    ('MGR_DISPATCHER', 'dashboard'), ('MGR_DISPATCHER', 'fleet')
),
all_pairs as (
  select p.code as position_code, m.module_key
  from public.coop_positions p
  cross join (values
    ('dashboard'), ('membership'), ('fleet'), ('collections'), ('loans'), ('finance'),
    ('operations'), ('payroll'), ('inventory'), ('documents'), ('reports'), ('admin_settings')
  ) as m(module_key)
)
insert into public.position_module_access (position_code, module_key, can_access)
select a.position_code, a.module_key, (d.position_code is not null)
from all_pairs a
left join defaults d
  on d.position_code = a.position_code and d.module_key = a.module_key
on conflict (position_code, module_key) do nothing;

-- Admin updates one checkbox cell in the Position Access matrix (audited).
create or replace function public.set_position_module_access(
  p_position_code text,
  p_module_key text,
  p_can_access boolean
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_staff() then raise exception 'Unauthorized'; end if;
  -- Only unrestricted Super Admins (no active position) or officers with admin_settings access may edit the matrix.
  if not (
    coalesce((public.my_position_access()->>'unrestricted')::boolean, false)
    or exists (
      select 1
      from jsonb_array_elements_text(coalesce(public.my_position_access()->'modules', '[]'::jsonb)) m(val)
      where m.val = 'admin_settings'
    )
  ) then
    raise exception 'Unauthorized: admin access required to modify position permissions';
  end if;
  if not exists (select 1 from public.coop_positions where code = p_position_code) then
    raise exception 'Position not found';
  end if;

  insert into public.position_module_access (position_code, module_key, can_access, updated_by, updated_at)
  values (p_position_code, p_module_key, p_can_access, auth.uid(), now())
  on conflict (position_code, module_key) do update
    set can_access = excluded.can_access,
        updated_by = auth.uid(),
        updated_at = now();

  insert into public.audit_logs (actor_id, action, entity_type, metadata)
  values (
    auth.uid(),
    'set_position_module_access',
    'position_module_access',
    jsonb_build_object('position_code', p_position_code, 'module_key', p_module_key, 'can_access', p_can_access)
  );

  return jsonb_build_object('position_code', p_position_code, 'module_key', p_module_key, 'can_access', p_can_access);
end;
$$;

-- Returns the signed-in user's active cooperative positions and the union of their allowed modules.
-- If a staff user holds NO active position (e.g. bootstrap Super Admin), unrestricted = true so they never lock themselves out.
create or replace function public.my_position_access()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_member uuid;
  v_positions text[];
  v_modules text[];
  v_is_staff boolean := public.is_staff();
begin
  select coalesce(
    (select member_id from public.profiles where id = auth.uid()),
    (select id from public.members where user_id = auth.uid() limit 1)
  ) into v_member;

  if v_member is not null then
    select coalesce(array_agg(distinct mp.position_code), '{}'::text[])
    into v_positions
    from public.member_positions mp
    where mp.member_id = v_member
      and mp.ended_on is null
      and (mp.term_end is null or mp.term_end >= public.ph_today());
  else
    v_positions := '{}'::text[];
  end if;

  if v_is_staff and coalesce(array_length(v_positions, 1), 0) = 0 then
    return jsonb_build_object(
      'unrestricted', true,
      'positions', '[]'::jsonb,
      'modules', to_jsonb(array[
        'dashboard', 'membership', 'fleet', 'collections', 'loans', 'finance',
        'operations', 'payroll', 'inventory', 'documents', 'reports', 'admin_settings'
      ])
    );
  end if;

  select coalesce(array_agg(distinct pma.module_key), '{}'::text[])
  into v_modules
  from public.position_module_access pma
  where pma.position_code = any(v_positions)
    and pma.can_access = true;

  return jsonb_build_object(
    'unrestricted', false,
    'positions', to_jsonb(v_positions),
    'modules', to_jsonb(v_modules)
  );
end;
$$;

grant execute on function public.set_position_module_access(text, text, boolean) to authenticated;
grant execute on function public.my_position_access() to authenticated;

notify pgrst, 'reload schema';
