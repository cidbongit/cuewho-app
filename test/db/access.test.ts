// The access rules at the database itself, whatever the service does: who holds what, and that every table is closed
// by row rules keyed on the signed-in account. Supabase's public roles are created here as they exist there.
import { test, expect, beforeAll, afterAll } from 'vitest'
import { freshDb, type TestDb } from './harness.ts'

let t: TestDb
const OUTSIDE = ['anon', 'authenticated', 'service_role']
beforeAll(async () => {
  t = await freshDb()
  for (const r of OUTSIDE) if (!(await t.owner.query('select 1 from pg_roles where rolname = $1', [r])).length) await t.owner.query(`create role ${r} nologin`)
}, 60_000)
afterAll(() => t.close())

test('the public roles, and PUBLIC itself, hold nothing on CueWho’s schema, tables or deletion functions', async () => {
  for (const role of [...OUTSIDE, 'public']) {
    expect([role, (await t.owner.query(`select has_schema_privilege($1, 'cue', 'USAGE') u, has_schema_privilege($1, 'cue', 'CREATE') c`, [role]))[0]]).toEqual([role, { u: false, c: false }])
    const tables = await t.owner.query(`select c.relname from pg_class c where c.relnamespace = 'cue'::regnamespace and c.relkind in ('r','v','m','S')
      and has_table_privilege($1, c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')`, [role])
    expect([role, tables]).toEqual([role, []])
    const fns = await t.owner.query(`select p.proname from pg_proc p where p.pronamespace = 'cue'::regnamespace and p.proname like 'erase%' and has_function_privilege($1, p.oid, 'EXECUTE')`, [role])
    expect([role, fns]).toEqual([role, []])
  }
})
test('the service login holds no DELETE or TRUNCATE anywhere, owns nothing, and cannot bypass the row rules', async () => {
  const role = (await t.owner.query(`select rolsuper s, rolbypassrls b, rolcreaterole cr, rolcreatedb cd from pg_roles where rolname = 'cue_service'`))[0]
  expect(role).toEqual({ s: false, b: false, cr: false, cd: false })
  expect(await t.owner.query(`select c.relname from pg_class c where c.relnamespace = 'cue'::regnamespace and c.relkind = 'r' and has_table_privilege('cue_service', c.oid, 'DELETE,TRUNCATE')`)).toEqual([])
  expect(await t.owner.query(`select c.relname from pg_class c join pg_roles r on r.oid = c.relowner where c.relnamespace = 'cue'::regnamespace and r.rolname = 'cue_service'`)).toEqual([])
  expect(await t.owner.query(`select p.proname from pg_proc p join pg_roles r on r.oid = p.proowner where p.pronamespace = 'cue'::regnamespace and r.rolname = 'cue_service'`)).toEqual([])
})
test('every table is closed by forced row rules, and every rule keys on the signed-in account and nothing else', async () => {
  const open = await t.owner.query(`select c.relname from pg_class c where c.relnamespace = 'cue'::regnamespace and c.relkind = 'r' and not (c.relrowsecurity and c.relforcerowsecurity)`)
  expect(open).toEqual([])
  const policies = await t.owner.query(`select tablename, cmd, roles::text roles, qual, with_check from pg_policies where schemaname = 'cue' order by tablename`)
  expect(policies.length).toBe(24)
  const owner = /^\(\(?(owner_id|id) = \(?NULLIF\(current_setting\('cue\.account_id'::text, true\), ''::text\)\)?::uuid\)?\)$/
  // One table asks more of a row being written, never less (repair 5): a photo must also not be filed under a merge, and its account must have photos on.
  const more: Record<string, RegExp> = { photos: /^\(\(owner_id = \(NULLIF\(current_setting\('cue\.account_id'::text, true\), ''::text\)\)::uuid\) AND \(merge_id IS NULL\) AND \(EXISTS \( SELECT 1 FROM cue\.accounts a WHERE \(\(a\.id = photos\.owner_id\) AND a\.photos\)\)\)\)$/ }
  for (const p of policies) {
    expect([p.tablename, p.cmd, p.roles]).toEqual([p.tablename, 'ALL', '{public}'])
    const check = String(p.with_check).replace(/\s+/g, ' ')
    expect([p.tablename, owner.test(String(p.qual)), (more[String(p.tablename)] ?? owner).test(check), check]).toEqual([p.tablename, true, true, check])
  }
  expect(policies.map((p: any) => p.tablename)).not.toContain('erasures') // no rule at all: closed to everyone but the two functions
})
test('with no account set, the service login sees and can write nothing', async () => {
  await t.owner.query(`insert into cue.accounts(id,subject_key,display_name,notice_version,accepted_at,status) values('00000000-0000-4000-8000-0000000000a1','a','A','n',now(),'active')`)
  await t.owner.query(`insert into cue.people(id,owner_id,display_name,notice_ref) values('00000000-0000-4000-8000-00000000000a','00000000-0000-4000-8000-0000000000a1','Ada','n')`)
  for (const table of ['accounts', 'people', 'facts', 'requests', 'operations']) expect([table, await t.db.tx(null, s => s.query(`select * from ${table}`))]).toEqual([table, []])
  await expect(t.db.tx(null, s => s.query(`insert into people(id,owner_id,display_name,notice_ref) values(gen_random_uuid(),'00000000-0000-4000-8000-0000000000a1','Planted','n')`))).rejects.toThrow(/row-level security/)
  expect(await t.db.tx(null, s => s.query(`update people set display_name = 'Changed' returning id`))).toEqual([])
})
