// @vitest-environment node
/**
 * Applies every migration to a throw-away in-memory Postgres (PGlite) and exercises the money and
 * access rules end to end. This proves the SQL runs on a fresh database; it does not touch Supabase.
 */
import fs from 'node:fs'
import path from 'node:path'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const MIGRATIONS = path.resolve(__dirname, '../migrations')

// 028a/028b were historically one file; keep the order the README documents
const sortKey = (f: string) => f.replace('028_driver_dispatcher_user_types', '028a_').replace('028_driver_dispatcher_qr', '028b_')

let db: PGlite

async function boot() {
  const d = new PGlite()
  await d.exec(`
    create role anon nologin; create role authenticated nologin; create role service_role nologin;
    create schema auth;
    create table auth.users (id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb default '{}'::jsonb, encrypted_password text, created_at timestamptz default now());
    create or replace function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    create or replace function auth.role() returns text language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), 'anon') $$;
    create schema storage;
    create table storage.buckets (id text primary key, name text, public boolean default false);
    create table storage.objects (id uuid default gen_random_uuid(), bucket_id text, name text, owner uuid);
    alter table storage.objects enable row level security;
    grant usage on schema public, auth to anon, authenticated, service_role;
  `)
  const files = fs
    .readdirSync(MIGRATIONS)
    .filter((f) => f.endsWith('.sql'))
    .sort((a, b) => sortKey(a).localeCompare(sortKey(b)))
  for (const f of files) {
    const sql = fs.readFileSync(path.join(MIGRATIONS, f), 'utf8').replace(/create extension if not exists [^;]+;/gi, '')
    try {
      await d.exec(sql)
    } catch (e) {
      throw new Error(`Migration ${f} failed: ${(e as Error).message}`)
    }
  }
  // Supabase grants table access to the API roles by default; row level security then decides who sees what
  await d.exec(`grant all on all tables in schema public to anon, authenticated, service_role; grant all on all sequences in schema public to anon, authenticated, service_role;`)
  return d
}

async function makeUser(email: string, type: string) {
  const id = (await db.query<{ id: string }>(`insert into auth.users (email) values ($1) returning id`, [email])).rows[0].id
  await db.query(`update public.profiles set user_type = $2::user_type, is_active = true, full_name = $1 where id = $3`, [email, type, id])
  return id
}

async function asOwner() {
  await db.query(`reset role`)
}

async function as(userId: string) {
  await db.query(`reset role`)
  await db.query(`select set_config('request.jwt.claim.sub', $1, false), set_config('request.jwt.claim.role', 'authenticated', false)`, [userId])
  await db.query(`set role authenticated`)
}

const uuid = () => crypto.randomUUID()
const json = (v: unknown) => JSON.stringify(v)

async function rpc<T = Record<string, unknown>>(sql: string, params: unknown[] = []) {
  return (await db.query<T>(sql, params)).rows
}

async function denied(sql: string, params: unknown[] = []) {
  await expect(db.query(sql, params)).rejects.toThrow()
}

describe('migrations 001-035 on a fresh database', () => {
  let admin: string
  let encoder: string
  let dispatcher: string
  let driverUser: string
  let memberId: string
  let cats: { id: string; code: string }[]
  const cat = (code: string) => cats.find((c) => c.code === code)!.id

  beforeAll(async () => {
    db = await boot()
    admin = await makeUser('admin@test', 'staff')
    encoder = await makeUser('encoder@test', 'encoder')
    dispatcher = await makeUser('dispatcher@test', 'dispatcher')
    driverUser = await makeUser('driver@test', 'driver')
    await asOwner()
    memberId = (await rpc<{ id: string }>(`insert into public.members (member_code, full_name, status) values ('M-001', 'Test Member', 'active') returning id`))[0].id
    cats = await rpc<{ id: string; code: string }>(`select id, code from public.encoder_categories`)
  }, 120_000)

  afterAll(async () => {
    await db?.close()
  })

  it('033 and 034 can be run again without errors or duplicate data', async () => {
    await asOwner()
    const before = (await rpc<{ n: string }>(`select count(*)::text n from public.encoder_categories`))[0].n
    await db.exec(fs.readFileSync(path.join(MIGRATIONS, '033_encoder_user_type.sql'), 'utf8'))
    await db.exec(fs.readFileSync(path.join(MIGRATIONS, '034_encoder_positions_qr.sql'), 'utf8'))
    const after = (await rpc<{ n: string }>(`select count(*)::text n from public.encoder_categories`))[0].n
    expect(after).toBe(before)
  })

  it('seeds every direct encoder category with a ledger account', async () => {
    const missing = await rpc(`select code from public.encoder_categories where entry_mode = 'direct' and account_id is null`)
    expect(missing).toHaveLength(0)
    const counts = await rpc<{ kind: string; c: string }>(`select kind, count(*)::text c from public.encoder_categories group by kind`)
    expect(counts.length).toBe(2)
  })

  it('the Operations Inbox function exists and runs for staff', async () => {
    await as(admin)
    await expect(rpc(`select * from public.operations_exceptions()`)).resolves.toBeDefined()
    await expect(rpc(`select * from public.encoder_exceptions()`)).resolves.toBeDefined()
  })

  it('encoder posts a daily collection report once, even if submitted twice', async () => {
    await as(encoder)
    const req = uuid()
    const payload = { kind: 'receipt', batch_date: '2026-01-05', client_request_id: req, lines: [
      { category_id: cat('R-BUTAW'), amount: '1500.00' },
      { category_id: cat('R-TIRE'), amount: '800.50' },
      { category_id: cat('R-DISPATCH'), amount: '0' },
    ] }
    const first = (await rpc<{ r: { total: number; lines: number; reference: string } }>(`select public.post_encoder_batch($1::jsonb) r`, [json(payload)]))[0].r
    expect(first.total).toBe(2300.5)
    expect(first.lines).toBe(2)
    const again = (await rpc<{ r: { idempotent?: boolean; reference: string } }>(`select public.post_encoder_batch($1::jsonb) r`, [json(payload)]))[0].r
    expect(again.idempotent).toBe(true)
    expect(again.reference).toBe(first.reference)
    const n = (await rpc<{ n: string }>(`select count(*)::text n from public.encoder_batches where kind = 'receipt'`))[0].n
    expect(n).toBe('1')
  })

  it('refuses module categories, wrong kind and future dates', async () => {
    await as(encoder)
    const base = { batch_date: '2026-01-05' }
    await denied(`select public.post_encoder_batch($1::jsonb)`, [json({ ...base, kind: 'receipt', client_request_id: uuid(), lines: [{ category_id: cat('R-SAVINGS'), amount: '10' }] })])
    await denied(`select public.post_encoder_batch($1::jsonb)`, [json({ ...base, kind: 'disbursement', client_request_id: uuid(), lines: [{ category_id: cat('R-BUTAW'), amount: '10' }] })])
    await denied(`select public.post_encoder_batch($1::jsonb)`, [json({ kind: 'receipt', batch_date: '2999-01-01', client_request_id: uuid(), lines: [{ category_id: cat('R-BUTAW'), amount: '10' }] })])
    await denied(`select public.post_encoder_batch($1::jsonb)`, [json({ ...base, kind: 'receipt', client_request_id: uuid(), lines: [{ category_id: cat('R-BUTAW'), amount: '-5' }] })])
  })

  it('posts disbursements and fund transfers, and the books stay balanced', async () => {
    await as(encoder)
    await rpc(`select public.post_encoder_batch($1::jsonb)`, [json({ kind: 'disbursement', batch_date: '2026-01-05', client_request_id: uuid(), lines: [
      { category_id: cat('D-SALARIES'), amount: '500', remarks: 'Jan 1-15' },
      { category_id: cat('D-RICE'), amount: '200' },
    ] })])
    await rpc(`select public.post_fund_transfer($1::jsonb)`, [json({ transfer_date: '2026-01-05', client_request_id: uuid(), from_fund: 'SALES', to_fund: 'BUTAW', amount: '100' })])
    await denied(`select public.post_fund_transfer($1::jsonb)`, [json({ client_request_id: uuid(), from_fund: 'SALES', to_fund: 'SALES', amount: '100' })])
    const [t] = await rpc<{ d: string; c: string }>(`select sum(debit)::text d, sum(credit)::text c from public.journal_lines`)
    expect(t.d).toBe(t.c)
  })

  it('monthly report totals match what was encoded and ignore voided batches', async () => {
    await as(encoder)
    const rows = await rpc<{ code: string; month: number; amount: string }>(
      `select c.code, m.month, m.amount from public.encoder_monthly_report(2026) m join public.encoder_categories c on c.id = m.category_id`,
    )
    const get = (code: string) => rows.find((r) => r.code === code)?.amount
    expect(get('R-BUTAW')).toBe('1500.00')
    expect(get('R-TIRE')).toBe('800.50')
    expect(get('D-SALARIES')).toBe('500.00')

    const batchId = (await rpc<{ id: string }>(`select id from public.encoder_batches where reference like 'DCR-%'`))[0].id
    await rpc(`select public.void_encoder_batch($1, 'typo')`, [batchId])
    const again = (await rpc<{ r: { idempotent?: boolean } }>(`select public.void_encoder_batch($1, 'typo') r`, [batchId]))[0].r
    expect(again.idempotent).toBe(true)
    const after = await rpc<{ code: string }>(
      `select c.code from public.encoder_monthly_report(2026) m join public.encoder_categories c on c.id = m.category_id`,
    )
    expect(after.map((r) => r.code)).not.toContain('R-BUTAW')
    const [t] = await rpc<{ d: string; c: string }>(`select sum(debit)::text d, sum(credit)::text c from public.journal_lines`)
    expect(t.d).toBe(t.c)
  })

  it('encoders cannot reach admin-only functions or read the ledger', async () => {
    await as(encoder)
    await denied(`select * from public.encoder_exceptions()`)
    await denied(`select public.verify_encoder_batches(array[$1::uuid])`, [uuid()])
    await denied(`select public.assign_member_position($1::jsonb)`, [json({ member_id: memberId, position_code: 'BOD_CHAIR' })])
    await denied(`select public.regenerate_driver_qr($1)`, [uuid()])
    const lines = await rpc(`select 1 from public.journal_lines limit 1`)
    expect(lines).toHaveLength(0)
  })

  it('member transactions: contribution is idempotent, withdrawals respect the member balance', async () => {
    await as(encoder)
    const savings = (await rpc<{ id: string }>(`select id from public.contribution_categories where code = 'savings'`))[0].id
    const req = uuid()
    const payload = { member_id: memberId, category_id: savings, amount: '2000', payment_method: 'fund:SAVINGS', client_request_id: req }
    await rpc(`select public.record_contribution($1::jsonb)`, [json(payload)])
    const dup = (await rpc<{ r: { idempotent?: boolean } }>(`select public.record_contribution($1::jsonb) r`, [json(payload)]))[0].r
    expect(dup.idempotent).toBe(true)
    const [c] = await rpc<{ n: string }>(`select count(*)::text n from public.contributions where member_id = $1`, [memberId])
    expect(c.n).toBe('1')

    await denied(`select public.record_member_withdrawal($1::jsonb)`, [json({ member_id: memberId, kind: 'savings', amount: '999999', client_request_id: uuid() })])
    const wreq = uuid()
    const w = { member_id: memberId, kind: 'savings', amount: '500', client_request_id: wreq }
    await rpc(`select public.record_member_withdrawal($1::jsonb)`, [json(w)])
    await rpc(`select public.record_member_withdrawal($1::jsonb)`, [json(w)])
    // encoders cannot read the ledger, so check the member's savings balance as the administrator
    await as(admin)
    const [real] = await rpc<{ bal: string }>(
      `select coalesce(sum(jl.credit - jl.debit), 0)::text bal from public.journal_lines jl join public.chart_of_accounts a on a.id = jl.account_id where a.code = '2110' and jl.member_id = $1`,
      [memberId],
    )
    expect(real.bal).toBe('1500.00')
  })

  it('row level security: encoder reads members, others see no encoder books', async () => {
    await as(encoder)
    const members = await rpc(`select id from public.members`)
    expect(members.length).toBeGreaterThan(0)
    const batches = await rpc(`select id from public.encoder_batches`)
    expect(batches.length).toBeGreaterThan(0)
    await as(dispatcher)
    expect(await rpc(`select id from public.encoder_batches`)).toHaveLength(0)
    expect(await rpc(`select id from public.members`)).toHaveLength(0)
    await as(driverUser)
    expect(await rpc(`select id from public.encoder_categories`)).toHaveLength(0)
  })

  it('nobody can promote themselves by editing their own profile', async () => {
    for (const who of [encoder, dispatcher, driverUser]) {
      await as(who)
      await denied(`update public.profiles set user_type = 'staff' where id = $1`, [who])
      await denied(`update public.profiles set is_active = false where id = $1`, [who])
      // ordinary profile edits still work
      await rpc(`update public.profiles set full_name = 'Renamed' where id = $1`, [who])
    }
    await as(admin)
    await rpc(`update public.profiles set user_type = 'encoder' where id = $1`, [encoder])
  })

  it('administrator verifies encoder entries and sees them in the inbox first', async () => {
    await as(admin)
    const pending = await rpc<{ kind: string }>(`select kind from public.encoder_exceptions()`)
    expect(pending.some((r) => r.kind === 'encoder_batch_unverified')).toBe(true)
    const [v] = await rpc<{ n: number }>(`select public.verify_encoder_batches(array(select id from public.encoder_batches where status = 'posted')) n`)
    expect(v.n).toBeGreaterThan(0)
    const left = await rpc<{ kind: string }>(`select kind from public.encoder_exceptions() where kind = 'encoder_batch_unverified'`)
    expect(left).toHaveLength(0)
  })

  it('positions: one chairperson at a time, members only', async () => {
    await as(admin)
    await rpc(`select public.assign_member_position($1::jsonb)`, [json({ member_id: memberId, position_code: 'BOD_CHAIR' })])
    await denied(`select public.assign_member_position($1::jsonb)`, [json({ member_id: memberId, position_code: 'BOD_CHAIR' })])
    const other = (await rpc<{ id: string }>(`insert into public.members (member_code, full_name, status) values ('M-002', 'Second', 'active') returning id`))[0].id
    await denied(`select public.assign_member_position($1::jsonb)`, [json({ member_id: other, position_code: 'BOD_CHAIR' })])
    const posId = (await rpc<{ id: string }>(`select id from public.member_positions where ended_on is null`))[0].id
    await rpc(`select public.end_member_position($1)`, [posId])
    await rpc(`select public.assign_member_position($1::jsonb)`, [json({ member_id: other, position_code: 'BOD_CHAIR' })])
    // a term past its planned end date frees the seat on its own
    await rpc(`select public.assign_member_position($1::jsonb)`, [json({ member_id: memberId, position_code: 'BOD_TREASURER', term_start: '2019-01-01', term_end: '2020-01-01' })])
    await rpc(`select public.assign_member_position($1::jsonb)`, [json({ member_id: other, position_code: 'BOD_TREASURER' })])
  })

  it('driver QR: permanent code, dispatcher scan resolves the trip, regeneration kills the old paper', async () => {
    await asOwner()
    const driverId = (await rpc<{ id: string }>(`insert into public.drivers (full_name, license_number, user_id) values ('Juan Driver', 'N01-23', $1) returning id`, [driverUser]))[0].id
    const vehicleId = (await rpc<{ id: string }>(`insert into public.vehicles (plate_number) values ('ABC123') returning id`))[0].id
    await rpc(`insert into public.dispatches (dispatch_number, vehicle_id, driver_id, scheduled_departure) values ('D-1', $1, $2, now())`, [vehicleId, driverId])

    await as(encoder)
    const list = await rpc<{ qr_code: string }>(`select qr_code from public.list_driver_qr()`)
    expect(list.every((r) => r.qr_code.length === 64)).toBe(true)

    await as(driverUser)
    const mine = (await rpc<{ r: { qr_code: string } }>(`select public.get_driver_qr() r`))[0].r
    await denied(`select * from public.list_driver_qr()`)

    await as(encoder)
    await denied(`select public.scan_driver_qr($1)`, [mine.qr_code])

    await as(dispatcher)
    const scan = (await rpc<{ r: { driver_name: string; vehicle_plate: string; passenger_count: number } }>(`select public.scan_driver_qr($1) r`, [mine.qr_code]))[0].r
    expect(scan.driver_name).toBe('Juan Driver')
    expect(scan.vehicle_plate).toBe('ABC123')
    expect(scan.passenger_count).toBe(1)
    await denied(`select public.scan_driver_qr('not-a-real-code')`)

    await as(admin)
    await rpc(`select public.regenerate_driver_qr($1)`, [driverId])
    await as(dispatcher)
    await denied(`select public.scan_driver_qr($1)`, [mine.qr_code])
  })

  it('035: Cavite locations are seeded and the migration can be run again', async () => {
    await asOwner()
    await db.exec(fs.readFileSync(path.join(MIGRATIONS, '035_dispatch_locations_driver_portal.sql'), 'utf8'))
    const n = (await rpc<{ n: string }>(`select count(*)::text n from public.dispatch_locations where kind in ('city','municipality')`))[0].n
    expect(n).toBe('23')
  })

  it('create dispatch with a Cavite location and a typed one; the typed place is remembered once', async () => {
    await asOwner()
    const drv = (await rpc<{ id: string }>(`insert into public.drivers (full_name) values ('Pedro Loc') returning id`))[0].id
    const veh = (await rpc<{ id: string }>(`insert into public.vehicles (plate_number) values ('LOC111') returning id`))[0].id
    await as(admin)
    const mk = (start: string) =>
      rpc<{ r: { dispatch_id: string } }>(`select public.create_dispatch($1::jsonb) r`, [
        json({ vehicle_id: veh, driver_id: drv, origin: ' Imus ', destination: 'Purok 5, Bgy. Sapa, Silang', scheduled_departure: start }),
      ])
    await mk('2030-01-01T01:00:00Z')
    await mk('2030-02-01T01:00:00Z')
    const row = (await rpc<{ origin: string; destination: string }>(`select origin, destination from public.dispatches where vehicle_id = $1 limit 1`, [veh]))[0]
    expect(row.origin).toBe('Imus')
    expect(row.destination).toBe('Purok 5, Bgy. Sapa, Silang')
    const saved = await rpc(`select 1 from public.dispatch_locations where lower(name) = lower('Purok 5, Bgy. Sapa, Silang')`)
    expect(saved).toHaveLength(1)
    const total = (await rpc<{ n: string }>(`select count(*)::text n from public.dispatch_locations where lower(name) = 'imus'`))[0].n
    expect(total).toBe('1')
    await denied(`select public.create_dispatch($1::jsonb)`, [json({ vehicle_id: veh, driver_id: drv, origin: 'x'.repeat(130), scheduled_departure: '2030-03-01T01:00:00Z' })])
  })

  it('a saved route fills in the origin and destination, and the dispatcher scan shows the location', async () => {
    await asOwner()
    const route = (await rpc<{ id: string }>(`insert into public.routes (name, origin, destination) values ('Imus-Naic', 'Imus', 'Naic') returning id`))[0].id
    const drv = (await rpc<{ id: string }>(`insert into public.drivers (full_name) values ('Route Driver') returning id`))[0].id
    const veh = (await rpc<{ id: string }>(`insert into public.vehicles (plate_number) values ('RT2222') returning id`))[0].id
    await as(dispatcher)
    await rpc(`select public.create_dispatch($1::jsonb)`, [json({ vehicle_id: veh, driver_id: drv, route_id: route, scheduled_departure: new Date(Date.now() + 3600_000).toISOString() })])
    await asOwner()
    const r = (await rpc<{ origin: string; destination: string }>(`select origin, destination from public.dispatches where driver_id = $1`, [drv]))[0]
    expect([r.origin, r.destination]).toEqual(['Imus', 'Naic'])
    const qr = (await rpc<{ qr_code: string }>(`select qr_code from public.drivers where id = $1`, [drv]))[0].qr_code
    await as(dispatcher)
    const scan = (await rpc<{ r: { route_name: string } }>(`select public.scan_driver_qr($1) r`, [qr]))[0].r
    expect(scan.route_name).toBe('Imus to Naic')
  })

  it('a driver is also a member: found by the linked member, sees only their own trips and vehicle', async () => {
    await asOwner()
    const login = await makeUser('driver-member@test', 'driver')
    await asOwner()
    const mid = (await rpc<{ id: string }>(`insert into public.members (member_code, full_name, status) values ('M-DRV', 'Driver Member', 'active') returning id`))[0].id
    await db.query(`update public.profiles set member_id = $1 where id = $2`, [mid, login])
    // the driver record is linked by member only, not by login
    const drv = (await rpc<{ id: string }>(`insert into public.drivers (full_name, member_id) values ('Driver Member', $1) returning id`, [mid]))[0].id
    const other = (await rpc<{ id: string }>(`insert into public.drivers (full_name) values ('Someone Else') returning id`))[0].id
    const veh = (await rpc<{ id: string }>(`insert into public.vehicles (plate_number, assigned_driver_id) values ('MEM333', $1) returning id`, [drv]))[0].id
    const veh2 = (await rpc<{ id: string }>(`insert into public.vehicles (plate_number) values ('OTH444') returning id`))[0].id
    await rpc(`insert into public.dispatches (dispatch_number, vehicle_id, driver_id, scheduled_departure, origin, destination) values ('MY-1', $1, $2, now(), 'Bacoor', 'Kawit')`, [veh, drv])
    await rpc(`insert into public.dispatches (dispatch_number, vehicle_id, driver_id, scheduled_departure) values ('OTHER-1', $1, $2, now())`, [veh2, other])

    await as(login)
    const mine = (await rpc<{ r: { driver_id: string; member_id: string } }>(`select public.get_driver_qr() r`))[0].r
    expect(mine.driver_id).toBe(drv)
    expect(mine.member_id).toBe(mid)
    const trips = await rpc<{ dispatch_number: string }>(`select dispatch_number from public.dispatches`)
    expect(trips.map((t) => t.dispatch_number)).toEqual(['MY-1'])
    const vehicles = await rpc<{ plate_number: string }>(`select plate_number from public.vehicles`)
    expect(vehicles.map((v) => v.plate_number)).toEqual(['MEM333'])
    // and the member side still works for the same login
    expect((await rpc<{ id: string }>(`select id from public.members`)).map((m) => m.id)).toEqual([mid])
    await denied(`select public.get_driver_qr($1)`, [other])
  })

  it('staff create the driver profile for a login that was set to driver, once', async () => {
    await asOwner()
    const login = await makeUser('lonely-driver@test', 'driver')
    await as(encoder)
    await denied(`select public.create_driver_for_login($1)`, [login])
    await as(admin)
    const first = (await rpc<{ r: { driver_id: string } }>(`select public.create_driver_for_login($1) r`, [login]))[0].r
    const again = (await rpc<{ r: { driver_id: string } }>(`select public.create_driver_for_login($1) r`, [login]))[0].r
    expect(again.driver_id).toBe(first.driver_id)
    await as(login)
    expect((await rpc<{ r: { driver_id: string } }>(`select public.get_driver_qr() r`))[0].r.driver_id).toBe(first.driver_id)
  })

  it('only dispatch staff can read the locations list', async () => {
    await as(dispatcher)
    expect((await rpc(`select 1 from public.dispatch_locations`)).length).toBeGreaterThan(20)
    await asOwner()
    const memberLogin = await makeUser('plain-member@test', 'member')
    await as(memberLogin)
    expect(await rpc(`select 1 from public.dispatch_locations`)).toHaveLength(0)
  })

  it('036_position_access seeds CDA/Financial Expert defaults, scopes officers, and keeps super admin unrestricted', async () => {
    await asOwner()
    const seeded = await rpc<{ position_code: string; module_key: string; can_access: boolean }>(
      `select position_code, module_key, can_access from public.position_module_access`,
    )
    const allowedFor = (code: string) =>
      seeded.filter((r) => r.position_code === code && r.can_access).map((r) => r.module_key).sort()

    // Financial Expert segregation of duties checks
    expect(allowedFor('MGR_BOOKKEEPER')).toEqual(
      ['dashboard', 'documents', 'finance', 'inventory', 'operations', 'payroll', 'reports'],
    )
    expect(allowedFor('MGR_CASHIER')).toEqual(['collections', 'dashboard', 'finance', 'loans', 'membership'])
    expect(allowedFor('BOD_TREASURER')).toEqual([
      'collections',
      'dashboard',
      'documents',
      'finance',
      'loans',
      'operations',
      'reports',
    ])
    expect(allowedFor('AUD_CHAIR')).toEqual([
      'dashboard',
      'documents',
      'finance',
      'loans',
      'membership',
      'operations',
      'reports',
    ])
    // No position gets admin_settings by default (only Super Admin with no position)
    expect(seeded.filter((r) => r.module_key === 'admin_settings' && r.can_access)).toHaveLength(0)

    // Admin with no active position stays unrestricted
    const superAdmin = await makeUser('super-admin-pos@test', 'staff')
    await as(superAdmin)
    const adminAccess = (
      await rpc<{ j: { unrestricted: boolean; modules: string[] } }>(`select public.my_position_access() as j`)
    )[0].j
    expect(adminAccess.unrestricted).toBe(true)
    expect(adminAccess.modules).toContain('admin_settings')

    // Staff user linked to a member holding MGR_BOOKKEEPER gets scoped modules
    await asOwner()
    const bkUser = await makeUser('bookkeeper-pos@test', 'staff')
    const bkMemberId = uuid()
    await rpc(
      `insert into public.members (id, user_id, member_code, full_name, status)
       values ($1, $2, 'MEM-BK-01', 'Bela Bookkeeper', 'active')`,
      [bkMemberId, bkUser],
    )
    await rpc(
      `insert into public.member_positions (member_id, position_code)
       values ($1, 'MGR_BOOKKEEPER')`,
      [bkMemberId],
    )

    await as(bkUser)
    const bkAccess = (
      await rpc<{ j: { unrestricted: boolean; positions: string[]; modules: string[] } }>(
        `select public.my_position_access() as j`,
      )
    )[0].j
    expect(bkAccess.unrestricted).toBe(false)
    expect(bkAccess.positions).toEqual(['MGR_BOOKKEEPER'])
    expect([...bkAccess.modules].sort()).toEqual([
      'dashboard',
      'documents',
      'finance',
      'inventory',
      'operations',
      'payroll',
      'reports',
    ])

    // Bookkeeper cannot escalate their own privileges via RPC
    await expect(
      rpc(`select public.set_position_module_access('MGR_BOOKKEEPER', 'admin_settings', true)`),
    ).rejects.toThrow(/unauthorized/i)

    // Admin grants fleet access to MGR_BOOKKEEPER via audited RPC
    await as(superAdmin)
    await rpc(`select public.set_position_module_access('MGR_BOOKKEEPER', 'fleet', true)`)
    const auditHit = await rpc<{ action: string }>(
      `select action from public.audit_logs where action = 'set_position_module_access' and metadata->>'position_code' = 'MGR_BOOKKEEPER'`,
    )
    expect(auditHit).toHaveLength(1)

    await as(bkUser)
    const bkUpdated = (
      await rpc<{ j: { modules: string[] } }>(`select public.my_position_access() as j`)
    )[0].j
    expect(bkUpdated.modules).toContain('fleet')

    // Non-staff member cannot modify position access
    await asOwner()
    const plainMember = await makeUser('nonstaff-pos@test', 'member')
    await as(plainMember)
    await expect(
      rpc(`select public.set_position_module_access('MGR_BOOKKEEPER', 'admin_settings', true)`),
    ).rejects.toThrow(/unauthorized/i)
  })

  it('037_standing_dispatch_daily_trips supports standing dispatches, daily QR counts, range summary, manual edits, and admin delete', async () => {
    await asOwner()
    // also proves 037 is idempotent (and restores 037 after the 035 re-run test above)
    await db.exec(fs.readFileSync(path.join(MIGRATIONS, '037_standing_dispatch_daily_trips.sql'), 'utf8'))
    const drv = (await rpc<{ id: string }>(`insert into public.drivers (full_name) values ('Standing Driver') returning id`))[0].id
    const qr = (await rpc<{ qr_code: string }>(`select qr_code from public.drivers where id = $1`, [drv]))[0].qr_code
    const veh = (await rpc<{ id: string }>(`insert into public.vehicles (plate_number, model) values ('STD-037', 'Modern Jeep') returning id`))[0].id

    // Create standing dispatch WITHOUT scheduled_departure
    await as(admin)
    const created = (
      await rpc<{ r: { dispatch_id: string; dispatch_number: string } }>(`select public.create_dispatch($1::jsonb) r`, [
        json({ vehicle_id: veh, driver_id: drv, origin: 'Imus', destination: 'Bacoor' }),
      ])
    )[0].r
    expect(created.dispatch_id).toBeTruthy()

    // Duplicate standing dispatch for same driver is rejected until deleted
    await expect(
      rpc(`select public.create_dispatch($1::jsonb)`, [
        json({ vehicle_id: veh, driver_id: drv, origin: 'Imus', destination: 'Kawit' }),
      ]),
    ).rejects.toThrow(/already has an active dispatch/i)

    // Dispatcher scans QR twice -> 2 trips today
    await as(dispatcher)
    const scan1 = (await rpc<{ r: { trips_today: number } }>(`select public.scan_driver_qr($1) r`, [qr]))[0].r
    const scan2 = (await rpc<{ r: { trips_today: number } }>(`select public.scan_driver_qr($1) r`, [qr]))[0].r
    expect(scan1.trips_today).toBe(1)
    expect(scan2.trips_today).toBe(2)

    // Dispatcher manually edits trips for yesterday (missed scans) -> allowed & audited
    await rpc(`select public.set_dispatch_daily_trips($1, '2026-12-01'::date, 5, 'Missed QR scans')`, [created.dispatch_id])

    // Admin manually edits trips for another date -> allowed & audited
    await as(admin)
    await rpc(`select public.set_dispatch_daily_trips($1, '2026-12-02'::date, 4, 'Manual correction')`, [created.dispatch_id])

    const summary = (
      await rpc<{ j: { trips_in_range: number; dispatches: { id: string; trips_in_range: number; trips_today: number }[] } }>(
        `select public.dispatch_trip_summary('2026-12-01'::date, '2026-12-02'::date) as j`,
      )
    )[0].j
    const row = summary.dispatches.find((d) => d.id === created.dispatch_id)
    expect(row?.trips_in_range).toBe(9)
    expect(row?.trips_today).toBe(2)

    // Plain member cannot edit trips or delete dispatch
    await asOwner()
    const memberUser = await makeUser('member-037@test', 'member')
    await as(memberUser)
    await expect(
      rpc(`select public.set_dispatch_daily_trips($1, '2026-12-01'::date, 99, null)`, [created.dispatch_id]),
    ).rejects.toThrow(/unauthorized/i)

    // Dispatcher CANNOT delete dispatch (Admin/Staff only)
    await as(dispatcher)
    await expect(rpc(`select public.delete_dispatch($1)`, [created.dispatch_id])).rejects.toThrow(/unauthorized/i)

    // Admin CAN delete dispatch, cascading daily trips and writing audit log
    await as(admin)
    await rpc(`select public.delete_dispatch($1)`, [created.dispatch_id])
    await asOwner()
    expect(await rpc(`select 1 from public.dispatches where id = $1`, [created.dispatch_id])).toHaveLength(0)
    expect(await rpc(`select 1 from public.dispatch_daily_trips where dispatch_id = $1`, [created.dispatch_id])).toHaveLength(0)
    expect(await rpc(`select 1 from public.audit_logs where action = 'delete_dispatch' and entity_id = $1`, [created.dispatch_id])).toHaveLength(1)
    expect(await rpc(`select 1 from public.audit_logs where action = 'adjust_daily_trips' and entity_id = $1`, [created.dispatch_id])).toHaveLength(2)

    // After deletion, driver & vehicle can be reassigned cleanly
    await as(admin)
    const reassigned = (
      await rpc<{ r: { dispatch_id: string } }>(`select public.create_dispatch($1::jsonb) r`, [
        json({ vehicle_id: veh, driver_id: drv, origin: 'Imus', destination: 'Dasmariñas' }),
      ])
    )[0].r
    expect(reassigned.dispatch_id).toBeTruthy()
  })

  it('cleanup_trial_data.sql removes trial input but keeps accounts and master data', async () => {
    await asOwner()
    const keep = async (sql: string) => Number((await rpc<{ n: string }>(sql))[0].n)
    const membersBefore = await keep(`select count(*)::text n from public.members`)
    const driversBefore = await keep(`select count(*)::text n from public.drivers`)
    const vehiclesBefore = await keep(`select count(*)::text n from public.vehicles`)
    const accountsBefore = await keep(`select count(*)::text n from public.profiles`)
    const coaBefore = await keep(`select count(*)::text n from public.chart_of_accounts`)
    const settingsBefore = await keep(`select count(*)::text n from public.system_settings`)
    const positionsBefore = await keep(`select count(*)::text n from public.coop_positions`)
    const memberPositionsBefore = await keep(`select count(*)::text n from public.member_positions`)
    const auditBefore = await keep(`select count(*)::text n from public.audit_logs`)

    // trial input: a fake journal entry, inventory quantity, and cash balance that describe it
    await rpc(`insert into public.journal_entries (id, reference, entry_date, status, source_type) values ($1, 'TEST-001', current_date, 'posted', 'trial')`, [uuid()])
    await db.query(`update public.inventory_items set quantity_on_hand = 99`)
    await db.query(`update public.cash_bank_accounts set current_balance = 12345`)
    await db.query(`update public.fixed_assets set accumulated_depreciation = 999`)
    await db.query(`insert into public.fiscal_periods (period, status) values ('2026-01', 'closed')`)

    await db.exec(fs.readFileSync(path.join(MIGRATIONS, '../cleanup_trial_data.sql'), 'utf8'))

    // transactional tables are empty
    for (const table of [
      'journal_entries',
      'journal_lines',
      'encoder_batches',
      'encoder_batch_lines',
      'collection_transactions',
      'collection_items',
      'contributions',
      'loans',
      'loan_applications',
      'loan_repayments',
      'loan_schedules',
      'dispatches',
      'trip_records',
      'dispatch_boarding_scans',
      'dispatch_boarding_tokens',
      'fuel_transactions',
      'operating_expenses',
      'maintenance_records',
      'inventory_movements',
      'accounts_payable',
      'accounts_receivable',
      'budgets',
      'payroll_runs',
      'payroll_items',
      'fixed_asset_depreciation',
      'fiscal_periods',
      'membership_applications',
      'membership_status_history',
      'documents',
    ]) {
      expect(await keep(`select count(*)::text n from public.${table}`), table).toBe(0)
    }

    // cached balances reset
    expect(await keep(`select count(*)::text n from public.inventory_items where quantity_on_hand <> 0`)).toBe(0)
    expect(await keep(`select count(*)::text n from public.cash_bank_accounts where current_balance <> 0`)).toBe(0)
    expect(await keep(`select count(*)::text n from public.fixed_assets where accumulated_depreciation <> 0`)).toBe(0)

    // accounts and master data untouched
    expect(await keep(`select count(*)::text n from public.members`)).toBe(membersBefore)
    expect(await keep(`select count(*)::text n from public.drivers`)).toBe(driversBefore)
    expect(await keep(`select count(*)::text n from public.vehicles`)).toBe(vehiclesBefore)
    expect(await keep(`select count(*)::text n from public.profiles`)).toBe(accountsBefore)
    expect(await keep(`select count(*)::text n from public.chart_of_accounts`)).toBe(coaBefore)
    expect(await keep(`select count(*)::text n from public.system_settings`)).toBe(settingsBefore)
    expect(await keep(`select count(*)::text n from public.coop_positions`)).toBe(positionsBefore)
    expect(await keep(`select count(*)::text n from public.member_positions`)).toBe(memberPositionsBefore)

    // the cleanup itself is audited (one new audit row, old audit rows kept)
    expect(await keep(`select count(*)::text n from public.audit_logs`)).toBe(auditBefore + 1)
    expect(await rpc(`select action from public.audit_logs where action = 'trial_data_cleanup'`)).toHaveLength(1)
  })

  it('cleanup_trial_data.sql still works when migration 032/034 tables are missing', async () => {
    await asOwner()
    // simulate the live database where 032 and 034 have not been applied yet
    await db.exec(`drop table if exists public.fixed_asset_depreciation cascade`)
    await db.exec(`drop table if exists public.fixed_assets cascade`)
    await db.exec(`drop table if exists public.fiscal_periods cascade`)
    await db.exec(`drop table if exists public.encoder_batch_lines cascade`)
    await db.exec(`drop table if exists public.encoder_batches cascade`)

    const membersBefore = Number((await rpc<{ n: string }>(`select count(*)::text n from public.members`))[0].n)
    const accountsBefore = Number((await rpc<{ n: string }>(`select count(*)::text n from public.profiles`))[0].n)

    // must not raise "relation does not exist"
    await db.exec(fs.readFileSync(path.join(MIGRATIONS, '../cleanup_trial_data.sql'), 'utf8'))

    expect(await rpc<{ n: string }>(`select count(*)::text n from public.journal_entries`)).toEqual([{ n: '0' }])
    expect(await rpc<{ n: string }>(`select count(*)::text n from public.loans`)).toEqual([{ n: '0' }])
    expect(Number((await rpc<{ n: string }>(`select count(*)::text n from public.members`))[0].n)).toBe(membersBefore)
    expect(Number((await rpc<{ n: string }>(`select count(*)::text n from public.profiles`))[0].n)).toBe(accountsBefore)
  })
})
