-- 037: Standing dispatches (no scheduled departure needed) + daily trip tracking + manual edit + Admin delete.
-- Requires 035. Safe to re-run.

do $$
begin
  if to_regprocedure('public.can_manage_dispatch()') is null
     or to_regprocedure('public.current_driver_id()') is null
     or to_regclass('public.dispatch_locations') is null then
    raise exception 'Migration 035 is required before running 037_standing_dispatch_daily_trips.sql.';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 1. Daily trips table (one row per dispatch per calendar day in Asia/Manila)
-- ---------------------------------------------------------------------------
create table if not exists public.dispatch_daily_trips (
  id uuid primary key default gen_random_uuid(),
  dispatch_id uuid not null references public.dispatches (id) on delete cascade,
  trip_date date not null default public.ph_today(),
  trip_count int not null default 0 check (trip_count >= 0),
  notes text,
  updated_by uuid references public.profiles (id),
  updated_at timestamptz not null default now(),
  unique (dispatch_id, trip_date)
);

create index if not exists dispatch_daily_trips_date_idx
  on public.dispatch_daily_trips (trip_date, dispatch_id);

alter table public.dispatch_daily_trips enable row level security;

drop policy if exists staff_dispatcher_daily_trips on public.dispatch_daily_trips;
create policy staff_dispatcher_daily_trips on public.dispatch_daily_trips
  for all
  using (public.is_staff() or public.is_dispatcher())
  with check (public.is_staff() or public.is_dispatcher());

drop policy if exists driver_read_own_daily_trips on public.dispatch_daily_trips;
create policy driver_read_own_daily_trips on public.dispatch_daily_trips
  for select
  using (
    exists (
      select 1 from public.dispatches d
      where d.id = dispatch_daily_trips.dispatch_id
        and d.driver_id = public.current_driver_id()
    )
  );

-- ---------------------------------------------------------------------------
-- 2. Standing dispatch creation (scheduled_departure is now optional)
-- ---------------------------------------------------------------------------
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
  v_has_schedule boolean := nullif(btrim(payload->>'scheduled_departure'), '') is not null;
  p_start timestamptz;
  v_route uuid := nullif(payload->>'route_id', '')::uuid;
  v_vehicle uuid := (payload->>'vehicle_id')::uuid;
  v_driver uuid := (payload->>'driver_id')::uuid;
  v_origin text := nullif(btrim(payload->>'origin'), '');
  v_dest text := nullif(btrim(payload->>'destination'), '');
  r public.routes%rowtype;
  v_place text;
begin
  if not public.can_manage_dispatch() then raise exception 'Unauthorized'; end if;

  select status into v_status from public.vehicles where id = v_vehicle;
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

  -- For standing dispatches (no scheduled_departure), keep one active dispatch per driver and vehicle
  if not v_has_schedule then
    if exists (
      select 1 from public.dispatches
      where driver_id = v_driver and status in ('scheduled', 'ongoing')
    ) then
      raise exception 'This driver already has an active dispatch. Delete the existing dispatch first if you want to reassign them.';
    end if;
    if exists (
      select 1 from public.dispatches
      where vehicle_id = v_vehicle and status in ('scheduled', 'ongoing')
    ) then
      raise exception 'This vehicle already has an active dispatch. Delete the existing dispatch first if you want to reassign it.';
    end if;
  end if;

  p_start := coalesce(nullif(btrim(payload->>'scheduled_departure'), '')::timestamptz, now());
  disp_no := 'DSP-' || to_char(now(), 'YYYY') || '-' || lpad((select count(*) + 1 from public.dispatches)::text, 4, '0');

  insert into public.dispatches (
    dispatch_number, vehicle_id, driver_id, route_id, origin, destination,
    scheduled_departure, estimated_arrival, actual_departure, status, passenger_count, notes, created_by
  ) values (
    disp_no,
    v_vehicle,
    v_driver,
    v_route,
    v_origin,
    v_dest,
    p_start,
    nullif(payload->>'estimated_arrival', '')::timestamptz,
    case when v_has_schedule then null else now() end,
    case when v_has_schedule then 'scheduled' else 'ongoing' end,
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
-- 3. Dispatcher QR scan: each scan = +1 trip today on the driver's standing dispatch
-- ---------------------------------------------------------------------------
create or replace function public.scan_driver_qr(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  drv public.drivers%rowtype;
  d public.dispatches%rowtype;
  v_today date := public.ph_today();
  v_trips_today int;
  scan_id uuid;
  v_plate text;
  v_route text;
begin
  if not public.is_dispatcher() then raise exception 'Unauthorized'; end if;

  select * into drv from public.drivers where qr_code = trim(p_code);
  if not found then raise exception 'Invalid or unknown driver QR'; end if;
  if drv.status = 'inactive' then raise exception 'Driver % is not active', drv.full_name; end if;

  -- Find the driver's standing / active dispatch (no 12-hour scheduled departure window)
  select * into d
  from public.dispatches
  where driver_id = drv.id
    and status in ('ongoing', 'scheduled')
  order by (status = 'ongoing') desc, created_at desc
  limit 1
  for update;

  if not found then
    raise exception 'No active dispatch for %. Create a dispatch for this driver first.', drv.full_name;
  end if;

  insert into public.dispatch_daily_trips (dispatch_id, trip_date, trip_count, updated_by, updated_at)
  values (d.id, v_today, 1, auth.uid(), now())
  on conflict (dispatch_id, trip_date) do update
    set trip_count = public.dispatch_daily_trips.trip_count + 1,
        updated_by = auth.uid(),
        updated_at = now()
  returning trip_count into v_trips_today;

  update public.dispatches
  set passenger_count = v_trips_today,
      status = case when status = 'scheduled' then 'ongoing' else status end,
      actual_departure = coalesce(actual_departure, now())
  where id = d.id;

  insert into public.dispatch_boarding_scans (dispatch_id, token_id, scanned_by, passenger_count_after)
  values (d.id, null, auth.uid(), v_trips_today)
  returning id into scan_id;

  select v.plate_number into v_plate from public.vehicles v where v.id = d.vehicle_id;
  select coalesce(
           case when d.origin is not null or d.destination is not null
                then coalesce(d.origin, '?') || ' to ' || coalesce(d.destination, '?') end,
           (select r.name from public.routes r where r.id = d.route_id))
  into v_route;

  return jsonb_build_object(
    'scan_id', scan_id,
    'dispatch_id', d.id,
    'dispatch_number', d.dispatch_number,
    'passenger_count', v_trips_today,
    'trips_today', v_trips_today,
    'driver_id', drv.id,
    'driver_name', drv.full_name,
    'vehicle_plate', v_plate,
    'route_name', v_route,
    'scanned_at', now()
  );
end;
$$;
grant execute on function public.scan_driver_qr(text) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Manual trip count edit (Admin/Staff AND Dispatcher) with audit log
-- ---------------------------------------------------------------------------
create or replace function public.set_dispatch_daily_trips(
  p_dispatch_id uuid,
  p_trip_date date,
  p_trip_count int,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_prev int := 0;
  v_disp public.dispatches%rowtype;
  v_reason text := nullif(btrim(p_reason), '');
begin
  if not (public.is_staff() or public.is_dispatcher()) then
    raise exception 'Unauthorized';
  end if;
  if p_trip_count is null or p_trip_count < 0 or p_trip_count > 500 then
    raise exception 'Trip count must be between 0 and 500';
  end if;

  select * into v_disp from public.dispatches where id = p_dispatch_id;
  if not found then raise exception 'Dispatch not found'; end if;

  select coalesce(trip_count, 0) into v_prev
  from public.dispatch_daily_trips
  where dispatch_id = p_dispatch_id and trip_date = p_trip_date;

  insert into public.dispatch_daily_trips (dispatch_id, trip_date, trip_count, notes, updated_by, updated_at)
  values (p_dispatch_id, p_trip_date, p_trip_count, v_reason, auth.uid(), now())
  on conflict (dispatch_id, trip_date) do update
    set trip_count = excluded.trip_count,
        notes = coalesce(excluded.notes, public.dispatch_daily_trips.notes),
        updated_by = auth.uid(),
        updated_at = now();

  if p_trip_date = public.ph_today() then
    update public.dispatches set passenger_count = p_trip_count where id = p_dispatch_id;
  end if;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  values (
    auth.uid(),
    'adjust_daily_trips',
    'dispatch_daily_trips',
    p_dispatch_id,
    jsonb_build_object(
      'dispatch_number', v_disp.dispatch_number,
      'trip_date', p_trip_date,
      'previous_count', coalesce(v_prev, 0),
      'new_count', p_trip_count,
      'reason', v_reason
    )
  );

  return jsonb_build_object(
    'dispatch_id', p_dispatch_id,
    'trip_date', p_trip_date,
    'trip_count', p_trip_count,
    'previous_count', coalesce(v_prev, 0)
  );
end;
$$;
grant execute on function public.set_dispatch_daily_trips(uuid, date, int, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Delete dispatch (Admin/Staff ONLY) with audit log
-- ---------------------------------------------------------------------------
create or replace function public.delete_dispatch(p_dispatch_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_disp public.dispatches%rowtype;
  v_driver_name text;
  v_plate text;
begin
  if not public.is_staff() then
    raise exception 'Unauthorized: only Admin/Staff can delete a dispatch';
  end if;

  select * into v_disp from public.dispatches where id = p_dispatch_id;
  if not found then raise exception 'Dispatch not found'; end if;

  select full_name into v_driver_name from public.drivers where id = v_disp.driver_id;
  select plate_number into v_plate from public.vehicles where id = v_disp.vehicle_id;

  delete from public.dispatches where id = p_dispatch_id;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  values (
    auth.uid(),
    'delete_dispatch',
    'dispatches',
    p_dispatch_id,
    jsonb_build_object(
      'dispatch_number', v_disp.dispatch_number,
      'driver_id', v_disp.driver_id,
      'driver_name', v_driver_name,
      'vehicle_id', v_disp.vehicle_id,
      'vehicle_plate', v_plate,
      'origin', v_disp.origin,
      'destination', v_disp.destination
    )
  );

  return jsonb_build_object('deleted', true, 'dispatch_number', v_disp.dispatch_number);
end;
$$;
grant execute on function public.delete_dispatch(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. Date-range trip summary RPC for Dispatch & Trips dashboard
-- ---------------------------------------------------------------------------
create or replace function public.dispatch_trip_summary(
  p_from date default public.ph_today(),
  p_to date default public.ph_today()
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_today date := public.ph_today();
  v_from date := least(coalesce(p_from, v_today), coalesce(p_to, v_today));
  v_to date := greatest(coalesce(p_from, v_today), coalesce(p_to, v_today));
  v_rows jsonb;
  v_trips_in_range int;
  v_trips_today int;
  v_active_count int;
  v_scans_today int;
begin
  if not (public.is_staff() or public.is_dispatcher()) then
    raise exception 'Unauthorized';
  end if;

  select coalesce(jsonb_agg(row_to_json(t) order by t.driver_name, t.dispatch_number), '[]'::jsonb)
  into v_rows
  from (
    select
      d.id,
      d.dispatch_number,
      d.vehicle_id,
      v.plate_number as vehicle_plate,
      v.model as vehicle_model,
      d.driver_id,
      drv.full_name as driver_name,
      d.route_id,
      r.name as route_name,
      d.origin,
      d.destination,
      d.status,
      d.created_at,
      coalesce((
        select sum(dt.trip_count)::int
        from public.dispatch_daily_trips dt
        where dt.dispatch_id = d.id
          and dt.trip_date between v_from and v_to
      ), 0) as trips_in_range,
      coalesce((
        select dt.trip_count::int
        from public.dispatch_daily_trips dt
        where dt.dispatch_id = d.id
          and dt.trip_date = v_today
      ), 0) as trips_today,
      (
        select max(dt.updated_at)
        from public.dispatch_daily_trips dt
        where dt.dispatch_id = d.id
          and dt.trip_date between v_from and v_to
      ) as last_trip_at
    from public.dispatches d
    left join public.vehicles v on v.id = d.vehicle_id
    left join public.drivers drv on drv.id = d.driver_id
    left join public.routes r on r.id = d.route_id
    where d.status in ('ongoing', 'scheduled')
  ) t;

  select coalesce(sum(dt.trip_count)::int, 0) into v_trips_in_range
  from public.dispatch_daily_trips dt
  join public.dispatches d on d.id = dt.dispatch_id
  where d.status in ('ongoing', 'scheduled')
    and dt.trip_date between v_from and v_to;

  select coalesce(sum(dt.trip_count)::int, 0) into v_trips_today
  from public.dispatch_daily_trips dt
  join public.dispatches d on d.id = dt.dispatch_id
  where d.status in ('ongoing', 'scheduled')
    and dt.trip_date = v_today;

  select count(*)::int into v_active_count
  from public.dispatches
  where status in ('ongoing', 'scheduled');

  select count(*)::int into v_scans_today
  from public.dispatch_boarding_scans
  where (scanned_at at time zone 'Asia/Manila')::date = v_today;

  return jsonb_build_object(
    'from', v_from,
    'to', v_to,
    'today', v_today,
    'trips_in_range', v_trips_in_range,
    'trips_today', v_trips_today,
    'active_dispatches', v_active_count,
    'scans_today', v_scans_today,
    'dispatches', v_rows
  );
end;
$$;
grant execute on function public.dispatch_trip_summary(date, date) to authenticated;

notify pgrst, 'reload schema';
