import { test, expect, beforeAll, afterAll } from 'vitest'
import { freshDb, type TestDb } from './harness.ts'

const A = '00000000-0000-4000-8000-0000000000a1', B = '00000000-0000-4000-8000-0000000000b1'
const P = '00000000-0000-4000-8000-00000000aa01'
let t: TestDb
const mk = (id: string, name: string) => t.db.tx(id, s => s.query(
  `insert into accounts(id,subject_key,display_name,notice_version,accepted_at,status) values($1::uuid,$1::text,$2,'n1',now(),'active')`, [id, name]))
beforeAll(async () => {
  t = await freshDb()
  await mk(A, 'A'); await mk(B, 'B')
  await t.db.tx(A, s => s.query(`insert into people(id,owner_id,display_name,notice_ref) values($1,$2,'Ada Test','n1')`, [P, A]))
})
afterAll(() => t.close())

test('the service login has no elevated powers', async () => {
  const r = await t.owner.query(`select rolsuper, rolbypassrls, rolcreaterole, rolcreatedb from pg_roles where rolname='cue_service'`)
  expect(r).toEqual([{ rolsuper: false, rolbypassrls: false, rolcreaterole: false, rolcreatedb: false }])
})
test('transactions run as the service login', async () => {
  expect(await t.db.tx(A, s => s.query('select current_user u'))).toEqual([{ u: 'cue_service' }])
})
test('an account cannot create an account row for another id', async () => {
  await expect(t.db.tx(A, s => s.query(
    `insert into accounts(id,subject_key,display_name,notice_version,accepted_at,status) values('00000000-0000-4000-8000-0000000000c1','c','C','n1',now(),'active')`)))
    .rejects.toThrow(/row-level security/)
})
test('B cannot see A’s people, by list or by id', async () => {
  expect(await t.db.tx(B, s => s.query('select id from people'))).toEqual([])
  expect(await t.db.tx(B, s => s.query('select id from people where id=$1', [P]))).toEqual([])
  expect(await t.db.tx(A, s => s.query('select id from people'))).toEqual([{ id: P }])
})
test('B cannot change A’s person', async () => {
  expect(await t.db.tx(B, s => s.query(`update people set display_name='x' where id=$1 returning id`, [P]))).toEqual([])
  expect((await t.owner.query<{ display_name: string }>('select display_name from cue.people where id=$1', [P]))[0].display_name).toBe('Ada Test')
})
test('B cannot insert a person owned by A', async () => {
  await expect(t.db.tx(B, s => s.query(`insert into people(id,owner_id,display_name,notice_ref) values(gen_random_uuid(),$1,'Planted','n1')`, [A])))
    .rejects.toThrow(/row-level security/)
})
test('B cannot attach a fact to A’s person', async () => {
  await expect(t.db.tx(B, s => s.query(
    `insert into facts(id,owner_id,person_id,kind,body,source_kind,provenance) values(gen_random_uuid(),$1,$2,'note','x','typed','entered')`, [B, P])))
    .rejects.toThrow(/foreign key/)
})
test('with no account set nothing is visible', async () => {
  expect(await t.db.tx(null, s => s.query('select id from people'))).toEqual([])
  expect(await t.db.tx(null, s => s.query('select id from accounts'))).toEqual([])
})
test('the account setting does not survive its transaction', async () => {
  await t.db.tx(A, s => s.query('select 1'))
  const r = await t.owner.query<{ v: string | null }>(`select current_setting('cue.account_id', true) v`)
  expect(r[0].v ?? '').toBe('')
})
test('tables outside release 1A are not reachable', async () => {
  await expect(t.db.tx(A, s => s.query('select id from requests'))).rejects.toThrow(/permission denied/)
  await expect(t.db.tx(A, s => s.query('select id from audit'))).rejects.toThrow(/permission denied/)
})
test('nothing can be deleted in release 1A', async () => {
  await expect(t.db.tx(A, s => s.query('delete from accounts'))).rejects.toThrow(/permission denied/)
  await expect(t.db.tx(A, s => s.query('delete from people where id=$1', [P]))).rejects.toThrow(/permission denied/)
})
test('an edit bumps the version', async () => {
  expect(await t.db.tx(A, s => s.query(`update people set city='Abuja' where id=$1 returning version::int v`, [P]))).toEqual([{ v: 2 }])
})
test('one receipt per key', async () => {
  const ins = () => t.db.tx(A, s => s.query(
    `insert into operations(id,owner_id,command,key_digest,payload_digest,epoch,state,expires_at,result)
     values(gen_random_uuid(),$1,'x','k1','p1',1,'done',now()+interval '1 day','{"status":201}'::jsonb)`, [A]))
  await ins(); await expect(ins()).rejects.toThrow(/unique|duplicate/)
})
