-- 028b: Driver & dispatcher roles, boarding QR tokens, scan-based passenger counting
-- Requires 028_driver_dispatcher_user_types.sql to have been run first (separate query).

alter table public.drivers
  add column if not exists user_id uuid references public.profiles (id) on delete set null;

create unique index if not exists drivers_user_id_unique on public.drivers (user_id) where user_id is not null;

insert into public.roles (code, name, description) values
  ('driver', 'Driver', 'Shows boarding QR for assigned dispatches'),
  ('dispatcher', 'Dispatcher', 'Scans driver QR and records passenger boarding counts')
on conflict (code) do update set name = excluded.name, description = excluded.description;

insert into public.permissions (code, name, action) values
  ('dispatch.scan', 'Scan dispatch boarding QR', 'post'),
  ('dispatch.qr', 'Issue driver boarding QR', 'post')
on conflict (code) do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
cross join public.permissions p
where r.code = 'driver' and p.code = 'dispatch.qr'
on conflict do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
cross join public.permissions p
where r.code = 'dispatcher' and p.code in ('dispatch.scan', 'dispatch.manage')
on conflict do nothing;

create table if not exists public.dispatch_boarding_tokens (
  id uuid primary key default gen_random_uuid(),
  dispatch_id uuid not null references public.dispatches (id) on delete cascade,
  driver_id uuid not null references public.drivers (id),
  token text not null unique,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index if not exists dispatch_boarding_tokens_dispatch_idx
  on public.dispatch_boarding_tokens (dispatch_id, expires_at desc);

create table if not exists public.dispatch_boarding_scans (
  id uuid primary key default gen_random_uuid(),
  dispatch_id uuid not null references public.dispatches (id) on delete cascade,
  token_id uuid references public.dispatch_boarding_tokens (id) on delete set null,
  scanned_by uuid not null references public.profiles (id),
  passenger_count_after int not null,
  scanned_at timestamptz not null default now()
);

create index if not exists dispatch_boarding_scans_dispatch_idx
  on public.dispatch_boarding_scans (dispatch_id, scanned_at desc);

create index if not exists dispatch_boarding_scans_scanned_at_idx
  on public.dispatch_boarding_scans (scanned_at);

alter table public.dispatch_boarding_tokens enable row level security;
alter table public.dispatch_boarding_scans enable row level security;

create or replace function public.is_driver()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.user_type = 'driver' and p.is_active = true
  );
$$;

create or replace function public.is_dispatcher()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.user_type = 'dispatcher' and p.is_active = true
  ) or public.is_staff();
$$;

create or replace function public.can_manage_dispatch()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_staff() or public.is_dispatcher();
$$;

create or replace function public.current_driver_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select d.id from public.drivers d where d.user_id = auth.uid() limit 1;
$$;

drop policy if exists staff_dispatches on public.dispatches;
create policy staff_dispatches on public.dispatches
  for all using (public.is_staff()) with check (public.is_staff());

drop policy if exists dispatcher_read_dispatches on public.dispatches;
create policy dispatcher_read_dispatches on public.dispatches
  for select using (public.is_dispatcher());

drop policy if exists driver_read_own_dispatches on public.dispatches;
create policy driver_read_own_dispatches on public.dispatches
  for select using (driver_id = public.current_driver_id());

drop policy if exists staff_boarding_scans on public.dispatch_boarding_scans;
create policy staff_boarding_scans on public.dispatch_boarding_scans
  for select using (public.is_staff());

drop policy if exists dispatcher_boarding_scans on public.dispatch_boarding_scans;
create policy dispatcher_boarding_scans on public.dispatch_boarding_scans
  for select using (public.is_dispatcher());

drop policy if exists staff_boarding_tokens on public.dispatch_boarding_tokens;
create policy staff_boarding_tokens on public.dispatch_boarding_tokens
  for select using (public.is_staff());

create or replace function public.create_dispatch(payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_status text;
  new_id uuid;
  disp_no text;
  p_start timestamptz;
  p_end timestamptz;
begin
  if not public.can_manage_dispatch() then raise exception 'Unauthorized'; end if;

  select status into v_status from public.vehicles where id = (payload->>'vehicle_id')::uuid;
  if v_status in ('inactive', 'maintenance') then
    raise exception 'Vehicle is not available';
  end if;

  p_start := (payload->>'scheduled_departure')::timestamptz;
  p_end := coalesce((payload->>'estimated_arrival')::timestamptz, p_start + interval '8 hours');

  if public.dispatch_time_overlaps(
    (payload->>'vehicle_id')::uuid,
    (payload->>'driver_id')::uuid,
    p_start,
    p_end
  ) then
    raise exception 'Schedule conflict for vehicle or driver';
  end if;

  disp_no := 'DSP-' || to_char(now(), 'YYYY') || '-' || lpad((select count(*) + 1 from public.dispatches)::text, 4, '0');

  insert into public.dispatches (
    dispatch_number, vehicle_id, driver_id, route_id,
    scheduled_departure, estimated_arrival, status, passenger_count, notes, created_by
  ) values (
    disp_no,
    (payload->>'vehicle_id')::uuid,
    (payload->>'driver_id')::uuid,
    nullif(payload->>'route_id', '')::uuid,
    p_start,
    nullif(payload->>'estimated_arrival', '')::timestamptz,
    'scheduled',
    coalesce(nullif(payload->>'passenger_count', '')::int, 0),
    payload->>'notes',
    auth.uid()
  ) returning id into new_id;

  return jsonb_build_object('dispatch_id', new_id, 'dispatch_number', disp_no);
end;
$$;

create or replace function public.issue_dispatch_boarding_token(p_dispatch_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  d public.dispatches%rowtype;
  driver_rec uuid;
  new_token text;
  tok_id uuid;
  exp_at timestamptz;
begin
  select * into d from public.dispatches where id = p_dispatch_id;
  if not found then raise exception 'Dispatch not found'; end if;
  if d.status not in ('scheduled', 'ongoing') then
    raise exception 'QR is only available for scheduled or ongoing dispatches';
  end if;

  if public.is_staff() then
    null;
  elsif public.is_driver() then
    driver_rec := public.current_driver_id();
    if driver_rec is null or driver_rec <> d.driver_id then
      raise exception 'You are not assigned to this dispatch';
    end if;
  else
    raise exception 'Unauthorized';
  end if;

  delete from public.dispatch_boarding_tokens
  where dispatch_id = p_dispatch_id;

  new_token := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  exp_at := now() + interval '15 minutes';

  insert into public.dispatch_boarding_tokens (dispatch_id, driver_id, token, expires_at)
  values (p_dispatch_id, d.driver_id, new_token, exp_at)
  returning id into tok_id;

  return jsonb_build_object(
    'token_id', tok_id,
    'token', new_token,
    'expires_at', exp_at,
    'dispatch_id', d.id,
    'dispatch_number', d.dispatch_number,
    'passenger_count', coalesce(d.passenger_count, 0)
  );
end;
$$;

create or replace function public.scan_dispatch_boarding(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  tok public.dispatch_boarding_tokens%rowtype;
  d public.dispatches%rowtype;
  next_count int;
  scan_id uuid;
begin
  if not public.is_dispatcher() then raise exception 'Unauthorized'; end if;

  select * into tok
  from public.dispatch_boarding_tokens
  where token = trim(p_token)
  for update;

  if not found then raise exception 'Invalid or unknown QR code'; end if;
  if tok.expires_at < now() then raise exception 'QR code expired — ask driver to refresh'; end if;

  select * into d from public.dispatches where id = tok.dispatch_id for update;
  if not found then raise exception 'Dispatch not found'; end if;
  if d.status not in ('scheduled', 'ongoing') then
    raise exception 'Dispatch is not accepting boarding scans (status: %)', d.status;
  end if;

  next_count := coalesce(d.passenger_count, 0) + 1;

  update public.dispatches
  set passenger_count = next_count,
      status = case when status = 'scheduled' then 'ongoing' else status end,
      actual_departure = case when actual_departure is null then now() else actual_departure end
  where id = d.id;

  insert into public.dispatch_boarding_scans (dispatch_id, token_id, scanned_by, passenger_count_after)
  values (d.id, tok.id, auth.uid(), next_count)
  returning id into scan_id;

  return jsonb_build_object(
    'scan_id', scan_id,
    'dispatch_id', d.id,
    'dispatch_number', d.dispatch_number,
    'passenger_count', next_count,
    'driver_id', d.driver_id,
    'scanned_at', now()
  );
end;
$$;

create or replace function public.dispatch_boarding_stats(p_day date default current_date)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  day_start timestamptz := p_day::timestamptz;
  day_end timestamptz := (p_day + 1)::timestamptz;
  scan_total int;
  pax_total int;
  active_dispatches int;
begin
  if not public.is_dispatcher() and not public.is_staff() then
    raise exception 'Unauthorized';
  end if;

  select count(*)::int into scan_total
  from public.dispatch_boarding_scans
  where scanned_at >= day_start and scanned_at < day_end;

  pax_total := scan_total;

  select count(*)::int into active_dispatches
  from public.dispatches
  where status in ('scheduled', 'ongoing')
    and scheduled_departure >= day_start and scheduled_departure < day_end;

  return jsonb_build_object(
    'day', p_day,
    'scans_today', scan_total,
    'passengers_boarded_today', pax_total,
    'dispatches_today', active_dispatches
  );
end;
$$;

grant execute on function public.issue_dispatch_boarding_token(uuid) to authenticated;
grant execute on function public.scan_dispatch_boarding(text) to authenticated;
grant execute on function public.dispatch_boarding_stats(date) to authenticated;

drop policy if exists driver_read_assigned_vehicles on public.vehicles;
create policy driver_read_assigned_vehicles on public.vehicles
  for select using (
    exists (
      select 1 from public.dispatches d
      where d.vehicle_id = vehicles.id and d.driver_id = public.current_driver_id()
    )
  );

drop policy if exists driver_read_assigned_routes on public.routes;
create policy driver_read_assigned_routes on public.routes
  for select using (
    exists (
      select 1 from public.dispatches d
      where d.route_id = routes.id and d.driver_id = public.current_driver_id()
    )
  );

drop policy if exists driver_read_self on public.drivers;
create policy driver_read_self on public.drivers
  for select using (user_id = auth.uid() or public.is_staff());

drop policy if exists dispatcher_read_drivers on public.drivers;
create policy dispatcher_read_drivers on public.drivers
  for select using (public.is_dispatcher());