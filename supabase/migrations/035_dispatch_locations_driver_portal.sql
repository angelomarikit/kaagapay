-- 035: dispatch locations (Cavite list plus anything typed by hand) and the driver-as-member portal.
-- Requires 028 and 034. Safe to re-run.

-- Stop early with a clear message instead of failing half way
do $$
begin
  if to_regprocedure('public.is_dispatcher()') is null
     or to_regprocedure('public.is_driver()') is null
     or to_regclass('public.dispatch_boarding_scans') is null then
    raise exception 'Migration 028 (driver and dispatcher) is not in this database. Run 028_driver_dispatcher_user_types.sql ALONE first, then 028_driver_dispatcher_qr.sql, then 034 if it is missing, then run this file again.';
  end if;
  if to_regprocedure('public.is_encoder()') is null or to_regprocedure('public.can_encode()') is null then
    raise exception 'Migration 033/034 (encoder) is not in this database. Run 033 alone, then 034, then run this file again.';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 1. Locations a dispatch can work on
-- ---------------------------------------------------------------------------
create table if not exists public.dispatch_locations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  kind text not null default 'custom' check (kind in ('city', 'municipality', 'custom')),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);
create unique index if not exists dispatch_locations_name_unique on public.dispatch_locations (lower(name));

alter table public.dispatch_locations enable row level security;
drop policy if exists staff_dispatch_locations on public.dispatch_locations;
create policy staff_dispatch_locations on public.dispatch_locations for all
  using (public.is_staff()) with check (public.is_staff());
drop policy if exists field_read_dispatch_locations on public.dispatch_locations;
create policy field_read_dispatch_locations on public.dispatch_locations for select
  using (public.is_dispatcher() or public.is_driver() or public.is_encoder());

-- Cavite: 7 cities and 16 municipalities
insert into public.dispatch_locations (name, kind) values
  ('Bacoor', 'city'), ('Cavite City', 'city'), ('Dasmariñas', 'city'), ('General Trias', 'city'),
  ('Imus', 'city'), ('Tagaytay', 'city'), ('Trece Martires', 'city'),
  ('Alfonso', 'municipality'), ('Amadeo', 'municipality'), ('Carmona', 'municipality'),
  ('General Emilio Aguinaldo', 'municipality'), ('General Mariano Alvarez', 'municipality'),
  ('Indang', 'municipality'), ('Kawit', 'municipality'), ('Magallanes', 'municipality'),
  ('Maragondon', 'municipality'), ('Mendez', 'municipality'), ('Naic', 'municipality'),
  ('Noveleta', 'municipality'), ('Rosario', 'municipality'), ('Silang', 'municipality'),
  ('Tanza', 'municipality'), ('Ternate', 'municipality')
on conflict do nothing;

alter table public.dispatches add column if not exists origin text;
alter table public.dispatches add column if not exists destination text;

-- Same as before, plus origin and destination (typed or picked). A new place typed by hand is remembered.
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
  v_route uuid := nullif(payload->>'route_id', '')::uuid;
  v_origin text := nullif(btrim(payload->>'origin'), '');
  v_dest text := nullif(btrim(payload->>'destination'), '');
  r public.routes%rowtype;
  v_place text;
begin
  if not public.can_manage_dispatch() then raise exception 'Unauthorized'; end if;

  select status into v_status from public.vehicles where id = (payload->>'vehicle_id')::uuid;
  if v_status in ('inactive', 'maintenance') then
    raise exception 'Vehicle is not available';
  end if;

  if v_route is not null then
    select * into r from public.routes where id = v_route;
    v_origin := coalesce(v_origin, r.origin);
    v_dest := coalesce(v_dest, r.destination);
  end if;
  if length(coalesce(v_origin, '')) > 120 or length(coalesce(v_dest, '')) > 120 then
    raise exception 'Location names must be 120 characters or fewer';
  end if;

  p_start := (payload->>'scheduled_departure')::timestamptz;
  p_end := coalesce(nullif(payload->>'estimated_arrival', '')::timestamptz, p_start + interval '8 hours');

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
    dispatch_number, vehicle_id, driver_id, route_id, origin, destination,
    scheduled_departure, estimated_arrival, status, passenger_count, notes, created_by
  ) values (
    disp_no,
    (payload->>'vehicle_id')::uuid,
    (payload->>'driver_id')::uuid,
    v_route,
    v_origin,
    v_dest,
    p_start,
    nullif(payload->>'estimated_arrival', '')::timestamptz,
    'scheduled',
    coalesce(nullif(payload->>'passenger_count', '')::int, 0),
    payload->>'notes',
    auth.uid()
  ) returning id into new_id;

  for v_place in select unnest(array[v_origin, v_dest])
  loop
    if v_place is not null and public.is_staff() then
      insert into public.dispatch_locations (name, kind) values (v_place, 'custom') on conflict do nothing;
    end if;
  end loop;

  return jsonb_build_object('dispatch_id', new_id, 'dispatch_number', disp_no);
end;
$$;
grant execute on function public.create_dispatch(jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. A driver is also a member: find the driver record by login OR by the linked member
-- ---------------------------------------------------------------------------
create or replace function public.current_driver_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select d.id
  from public.drivers d
  where d.user_id = auth.uid()
     or (d.member_id is not null and d.member_id = (select p.member_id from public.profiles p where p.id = auth.uid()))
  order by (d.user_id = auth.uid()) desc nulls last
  limit 1;
$$;

drop policy if exists driver_read_self on public.drivers;
create policy driver_read_self on public.drivers
  for select using (id = public.current_driver_id() or public.is_staff());

-- the driver also sees the vehicle assigned to them and its maintenance
drop policy if exists driver_read_assigned_vehicle on public.vehicles;
create policy driver_read_assigned_vehicle on public.vehicles
  for select using (assigned_driver_id is not null and assigned_driver_id = public.current_driver_id());

drop policy if exists driver_read_vehicle_maintenance on public.maintenance_records;
create policy driver_read_vehicle_maintenance on public.maintenance_records
  for select using (
    exists (
      select 1 from public.vehicles v
      where v.id = maintenance_records.vehicle_id
        and (
          v.assigned_driver_id = public.current_driver_id()
          or exists (select 1 from public.dispatches d where d.vehicle_id = v.id and d.driver_id = public.current_driver_id())
        )
    )
  );

create or replace function public.get_driver_qr(p_driver_id uuid default null)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare d public.drivers%rowtype;
begin
  if p_driver_id is null then
    select * into d from public.drivers where id = public.current_driver_id();
  elsif public.can_encode() then
    select * into d from public.drivers where id = p_driver_id;
  else
    select * into d from public.drivers where id = p_driver_id and id = public.current_driver_id();
  end if;
  if not found then raise exception 'Driver not found'; end if;
  return jsonb_build_object('driver_id', d.id, 'full_name', d.full_name, 'license_number', d.license_number,
                            'contact_number', d.contact_number, 'status', d.status, 'qr_code', d.qr_code,
                            'member_id', d.member_id);
end;
$$;
grant execute on function public.get_driver_qr(uuid) to authenticated;

-- The dispatcher's scan shows where the trip is going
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
  select coalesce(
           case when d.origin is not null or d.destination is not null
                then coalesce(d.origin, '?') || ' to ' || coalesce(d.destination, '?') end,
           (select r.name from public.routes r where r.id = d.route_id))
  into v_route;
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
grant execute on function public.scan_driver_qr(text) to authenticated;

-- Staff: create the driver profile for a login that was set to "driver" but has none yet
create or replace function public.create_driver_for_login(p_user_id uuid, p_license text default null, p_contact text default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  p public.profiles%rowtype;
  v_id uuid;
  v_name text;
begin
  if not public.is_staff() then raise exception 'Unauthorized'; end if;
  select * into p from public.profiles where id = p_user_id;
  if not found then raise exception 'Login not found'; end if;
  select id into v_id from public.drivers where user_id = p_user_id;
  if v_id is not null then return jsonb_build_object('driver_id', v_id, 'idempotent', true); end if;

  v_name := coalesce(
    nullif(btrim(p.full_name), ''),
    (select m.full_name from public.members m where m.id = p.member_id),
    split_part(p.email, '@', 1));

  insert into public.drivers (full_name, license_number, contact_number, status, user_id, member_id)
  values (v_name, nullif(btrim(p_license), ''), nullif(btrim(p_contact), ''), 'available', p_user_id, p.member_id)
  returning id into v_id;

  update public.profiles set user_type = 'driver', is_active = true where id = p_user_id;
  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  values (auth.uid(), 'create_driver_for_login', 'drivers', v_id, jsonb_build_object('user_id', p_user_id));
  return jsonb_build_object('driver_id', v_id);
end;
$$;
grant execute on function public.create_driver_for_login(uuid, text, text) to authenticated;

notify pgrst, 'reload schema';
