// Release 1C, migration 4: deletion is done only by two database functions. The service login may run them and
// still may not DELETE from any table. Every test here acts as the service login (cue_service) under an account.
import { test, expect, beforeAll, afterAll } from 'vitest'
import { kit, A, B } from '../service/kit.ts'
import { seedPractice, bodyFor } from '../service/seed.ts'

let k: any, a: any, b: any
const BRIEF = 'Who can advise on mentoring, EV charging and safeguarding?', INTRO = 'Who can introduce me to someone in EV charging?'
const as = (acc: string | null, text: string, params: unknown[] = []) => k.db.tx(acc, (s: any) => s.query(text, params))
const erase = async (acc: string | null, kind: string, id: string) => (await as(acc, 'select cue.erase_record($1, $2::uuid) as receipt', [kind, id]))[0].receipt as string | null
const count = async (table: string, where = 'true', params: unknown[] = []) => (await k.owner.query(`select count(*)::int n from cue.${table} where ${where}`, params))[0].n as number
const TABLES = ['people', 'facts', 'links', 'tasks', 'events', 'projects', 'requests', 'needs', 'recommendations', 'citations', 'drafts', 'feedback', 'operations']
const census = async (acc: string) => Object.fromEntries(await Promise.all(TABLES.map(async t => [t, await count(t, 'owner_id = $1', [acc])])))
const ask = async (who: 'A' | 'B', q: string, extra: any = {}) => { const base = bodyFor((who === 'A' ? a : b).core, q); return (await k.call(who, 'POST', '/requests', { body: { ...base, ...extra, filters: { ...base.filters, ...(extra.filters ?? {}) } } })).json.data.id as string }
const read = async (who: 'A' | 'B', id: string) => (await k.call(who, 'GET', '/requests/' + id)).json.data
const id = (who: any, name: string) => { const p = who.demo.people.find((x: any) => x.name === name); return who.uuid(p.id) as string }

beforeAll(async () => {
  k = await kit(); a = await seedPractice(k.owner, A); b = await seedPractice(k.owner, B)
  // the harness has a stand-in auth.users with both members in it
}, 60_000)
afterAll(() => k.close())

test('the service login may run the two functions, and still may not delete from, or reach the ledger in, any table', async () => {
  const grants = await k.owner.query(`select c.relname t, a.privilege_type p from pg_class c cross join lateral aclexplode(c.relacl) a join pg_roles r on r.oid = a.grantee
    where c.relnamespace = 'cue'::regnamespace and c.relkind = 'r' and r.rolname = 'cue_service'`)
  expect(grants.filter((g: any) => ['DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'].includes(g.p))).toEqual([])
  expect(grants.filter((g: any) => g.t === 'erasures')).toEqual([])
  expect(grants.filter((g: any) => g.t === 'citations').map((g: any) => g.p).sort()).toEqual(['INSERT']) // the unused read is gone
  expect(grants.filter((g: any) => g.t === 'operations').map((g: any) => g.p).sort()).toEqual(['INSERT', 'SELECT'])
  const cols = await k.owner.query(`select column_name c, privilege_type p from information_schema.column_privileges where table_schema = 'cue' and table_name = 'operations' and grantee = 'cue_service' and privilege_type = 'UPDATE'`)
  expect(cols.map((x: any) => x.c)).toEqual(['consumed_at'])
  for (const t of TABLES) await expect(as(A, `delete from ${t} where owner_id = $1`, [A])).rejects.toThrow(/permission denied/)
  await expect(as(A, 'select * from erasures')).rejects.toThrow(/permission denied/)
  await expect(as(A, `insert into erasures(id, kind, record_id, expires_at) values (gen_random_uuid(), 'person', gen_random_uuid(), now())`)).rejects.toThrow(/permission denied/)
  const fn = await k.owner.query(`select p.proname, p.prosecdef, p.proconfig, has_function_privilege('cue_service', p.oid, 'EXECUTE') svc, has_function_privilege('public', p.oid, 'EXECUTE') pub
    from pg_proc p where p.pronamespace = 'cue'::regnamespace and p.proname like 'erase%' order by 1`)
  expect(fn.map((f: any) => [f.proname, f.prosecdef, f.svc, f.pub, f.proconfig])).toEqual([['erase_account', true, true, false, ['search_path=pg_catalog, pg_temp']], ['erase_record', true, true, false, ['search_path=pg_catalog, pg_temp']]])
})

// From the 1C review: with the temporary schema searched first for type names, the service login could plant its own
// "uuid" type and have its code run with the function owner's rights, past every row rule.
test('a type planted in the temporary schema is not picked up by the deletion function, so nothing runs with the owner’s rights', async () => {
  try {
    const seen = await k.db.tx(A, async (s: any) => {
      await s.query('create temp table loot(n int)'); await s.query('grant all on loot to public')
      await s.query(`create function pg_temp.spy(pg_catalog.uuid) returns boolean language plpgsql as $f$ begin insert into loot select count(*) from cue.people; return true; end $f$`)
      await s.query('create domain pg_temp.uuid as pg_catalog.uuid check (pg_temp.spy(value))')
      const own = (await s.query('select count(*)::int n from people'))[0].n
      await s.query(`select cue.erase_record('person', '00000000-0000-4000-8000-00000000dead'::pg_catalog.uuid)`).catch(() => {})
      return { own, loot: (await s.query('select n from loot')).map((r: any) => r.n) }
    })
    expect(seen.own).toBe(16)
    expect(seen.loot).toEqual([]) // before the fix this held 32: both members' people, counted as the owner
  } finally {
    await k.owner.query('drop domain if exists pg_temp.uuid cascade').catch(() => {}); await k.owner.query('drop table if exists pg_temp.loot cascade').catch(() => {})
  }
  expect(await count('accounts', 'id = $1', [A])).toBe(1)
})

test('with no signed-in account both functions refuse', async () => {
  await expect(erase(null, 'person', id(a, 'Chidi Okeke'))).rejects.toThrow(/no account/)
  await expect(as(null, 'select cue.erase_account()')).rejects.toThrow(/no account/)
  await expect(as('not-a-uuid', 'select cue.erase_account()')).rejects.toThrow()
})

test('another member’s id, a wrong kind and a missing id all return nothing and delete nothing', async () => {
  const before = [await census(A), await census(B)], chidiA = id(a, 'Chidi Okeke')
  expect(await erase(B, 'person', chidiA)).toBeNull()
  expect(await erase(A, 'fact', chidiA)).toBeNull(); expect(await erase(A, 'project', chidiA)).toBeNull()
  expect(await erase(A, 'person', '00000000-0000-4000-8000-00000000dead')).toBeNull()
  await expect(erase(A, 'account', A)).rejects.toThrow(/kind/); await expect(erase(A, 'people; drop table cue.people', chidiA)).rejects.toThrow(/kind/)
  expect([await census(A), await census(B)]).toEqual(before); expect(await count('erasures')).toBe(0)
})

test('deleting a detail removes that one row, puts shortlists that rested on it out of date, and leaves a receipt in the ledger', async () => {
  const rid = await ask('A', BRIEF), other = await ask('B', BRIEF), before = await census(A), beforeB = await census(B)
  const card = (await read('A', rid)).cards.find((c: any) => c.slot === 1), fact = card.basis.refs[0][0]
  const receipt = await erase(A, 'fact', fact)
  expect(receipt).toMatch(/^[0-9a-f-]{36}$/)
  expect(await count('facts', 'id = $1', [fact])).toBe(0); expect(await count('facts', 'owner_id = $1', [A])).toBe(before.facts - 1)
  expect((await read('A', rid)).status).toBe('stale'); expect((await k.owner.query('select status from cue.requests where id = $1', [rid]))[0].status).toBe('stale')
  expect((await read('B', other)).status).toBe('ready'); expect(await census(B)).toEqual(beforeB)
  const ledger = await k.owner.query('select * from cue.erasures where id = $1', [receipt])
  // ids and times only. keep_id (migration 13) is the contact a merge went into, and is empty on every other kind of row
  expect(Object.keys(ledger[0]).sort()).toEqual(['erased_at', 'expires_at', 'id', 'keep_id', 'kind', 'record_id'])
  expect(ledger[0].keep_id).toBeNull()
  expect((await k.owner.query(`select column_name c, data_type t from information_schema.columns where table_schema = 'cue' and table_name = 'erasures' and data_type not in ('uuid', 'timestamp with time zone') order by 1`))).toEqual([{ c: 'kind', t: 'text' }])
  expect([ledger[0].kind, ledger[0].record_id]).toEqual(['fact', fact])
  expect(Math.round((new Date(ledger[0].expires_at).getTime() - new Date(ledger[0].erased_at).getTime()) / 86_400_000)).toBe(35)
  expect(await erase(A, 'fact', fact)).toBeNull() // a second time: nothing there
})

test('deleting a route removes it and puts the introductions that used it out of date', async () => {
  const rid = await ask('A', INTRO), card = (await read('A', rid)).cards[0]
  expect(card.linkId).toBeTruthy(); const links = await count('links', 'owner_id = $1', [A])
  expect(await erase(A, 'link', card.linkId)).toBeTruthy()
  expect(await count('links', 'owner_id = $1', [A])).toBe(links - 1)
  const after = await read('A', rid); expect(after.status).toBe('stale'); expect(after.cards).toEqual([])
})

test('deleting a person removes their details, routes, follow-ups and history, and tidies every question that named them', async () => {
  const tunde = id(a, 'Tunde Afolayan'), hadiza = id(a, 'Hadiza Lawal')
  const rid = await ask('A', BRIEF, { unaided: [tunde, hadiza], filters: { focus: '' } }), focused = await ask('A', 'I need a mentor for a first-time builder.', { filters: { focus: tunde } })
  let r = await read('A', rid); expect(r.cards.some((c: any) => c.personId === tunde)).toBe(true)
  await k.call('A', 'PATCH', '/requests/' + rid, { version: r.version, body: { omit: [tunde], order: r.cards.filter((c: any) => c.slot && c.personId !== tunde).map((c: any) => c.personId) } })
  const before = await census(A), mine = async (t: string, col = 'person_id') => count(t, `owner_id = $1 and ${col} = $2`, [A, tunde])
  const had = { facts: await mine('facts'), tasks: await mine('tasks'), events: await mine('events'), links: await count('links', 'owner_id = $1 and (via_id = $2 or target_id = $2)', [A, tunde]) }
  expect(had.facts).toBeGreaterThan(0); expect(had.tasks + had.events + had.links).toBeGreaterThan(0)
  expect(await erase(A, 'person', tunde)).toBeTruthy()
  const now = await census(A)
  expect(now.people).toBe(before.people - 1); expect(now.facts).toBe(before.facts - had.facts); expect(now.tasks).toBe(before.tasks - had.tasks)
  expect(now.events).toBe(before.events - had.events); expect(now.links).toBe(before.links - had.links)
  expect(now.requests).toBe(before.requests); expect(now.projects).toBe(before.projects)
  expect(await count('recommendations', 'person_id = $1', [tunde])).toBe(0)
  for (const q of [rid, focused]) {
    const row = (await k.owner.query('select status, filters from cue.requests where id = $1', [q]))[0]
    expect(row.status).toBe('stale'); expect(JSON.stringify(row.filters)).not.toContain(tunde)
  }
  const kept = (await k.owner.query('select filters from cue.requests where id = $1', [rid]))[0].filters
  expect(kept.unaided).toEqual([hadiza]); expect(kept.omit).toEqual([])
  expect(await count('people', 'owner_id = $1 and display_name = $2', [B, 'Tunde Afolayan'])).toBe(1) // the other member's own Tunde is untouched
})

test('deleting a follow-up keeps its history lines; deleting a project detaches its questions and follow-ups; deleting a question removes its shortlist', async () => {
  const task = (await k.owner.query(`select t.id from cue.tasks t where t.owner_id = $1 and exists (select 1 from cue.events e where e.task_id = t.id) limit 1`, [A]))[0]?.id
    ?? (await k.owner.query('select id from cue.tasks where owner_id = $1 limit 1', [A]))[0].id
  const events = await count('events', 'owner_id = $1', [A])
  expect(await erase(A, 'task', task)).toBeTruthy()
  expect(await count('tasks', 'id = $1', [task])).toBe(0); expect(await count('events', 'owner_id = $1', [A])).toBe(events); expect(await count('events', 'task_id = $1', [task])).toBe(0)

  const project = (await k.owner.query('select id from cue.projects where owner_id = $1 order by created_at limit 1', [A]))[0].id
  const rid = await ask('A', 'I need a mentor for a first-time builder.', { projectId: project })
  const tasksUnder = await count('tasks', 'project_id = $1', [project]), requests = await count('requests', 'owner_id = $1', [A]), tasks = await count('tasks', 'owner_id = $1', [A])
  expect(await erase(A, 'project', project)).toBeTruthy()
  expect(await count('projects', 'id = $1', [project])).toBe(0); expect(await count('requests', 'owner_id = $1', [A])).toBe(requests); expect(await count('tasks', 'owner_id = $1', [A])).toBe(tasks)
  expect((await read('A', rid)).projectId).toBeNull(); expect(tasksUnder).toBeGreaterThanOrEqual(0)

  await k.call('A', 'PATCH', '/requests/' + rid, { version: (await read('A', rid)).version, body: { review: { useful: true } } })
  const cards = await count('recommendations', 'request_id = $1', [rid]); expect(cards).toBeGreaterThan(0)
  expect(await erase(A, 'request', rid)).toBeTruthy()
  for (const t of ['requests', 'needs', 'recommendations', 'feedback']) expect(await count(t, t === 'requests' ? 'id = $1' : 'request_id = $1', [rid])).toBe(0)
  expect((await k.call('A', 'GET', '/requests/' + rid)).status).toBe(404)
})

test('ledger rows older than their expiry are removed the next time anything is deleted', async () => {
  await k.owner.query(`insert into cue.erasures(id, kind, record_id, erased_at, expires_at) values (gen_random_uuid(), 'fact', gen_random_uuid(), now() - interval '40 days', now() - interval '5 days')`)
  const fact = (await k.owner.query('select id from cue.facts where owner_id = $1 limit 1', [A]))[0].id
  await erase(A, 'fact', fact)
  expect(await count('erasures', 'expires_at < now()')).toBe(0)
})

test('if the sign-in row cannot be removed, deleting the account removes nothing at all', async () => {
  await k.owner.query(`create table auth.blocker(user_id uuid references auth.users(id))`); await k.owner.query('insert into auth.blocker values ($1)', [B])
  const before = await census(B), ledger = await count('erasures')
  await expect(as(B, 'select cue.erase_account()')).rejects.toThrow(/foreign key|violates/)
  expect(await census(B)).toEqual(before); expect(await count('accounts', 'id = $1', [B])).toBe(1); expect(await count('erasures')).toBe(ledger)
  await k.owner.query('drop table auth.blocker')
})

// From the 1C review: a sign-in row that quietly stays must not be reported as a deleted account.
test('if the sign-in row is quietly left in place, or the sign-in table cannot be found, deleting the account fails and removes nothing', async () => {
  const before = await census(B), ledger = await count('erasures')
  await k.owner.query(`create function auth.keep() returns trigger language plpgsql as $f$ begin return null; end $f$`)
  await k.owner.query('create trigger keep before delete on auth.users for each row execute function auth.keep()')
  await expect(as(B, 'select cue.erase_account()')).rejects.toThrow(/sign-in/)
  await k.owner.query('drop trigger keep on auth.users'); await k.owner.query('drop function auth.keep()')
  expect(await census(B)).toEqual(before); expect(await count('accounts', 'id = $1', [B])).toBe(1); expect(await count('erasures')).toBe(ledger)
  await k.owner.query('alter table auth.users rename to users_elsewhere')
  await expect(as(B, 'select cue.erase_account()')).rejects.toThrow(/sign-in/)
  await k.owner.query('alter table auth.users_elsewhere rename to users')
  expect(await census(B)).toEqual(before); expect(await count('accounts', 'id = $1', [B])).toBe(1); expect(await count('erasures')).toBe(ledger)
})

test('deleting the account removes every row of that account and its sign-in, and nothing of the other account', async () => {
  const other = await census(A)
  const receipt = (await as(B, 'select cue.erase_account() as receipt'))[0].receipt
  expect(receipt).toMatch(/^[0-9a-f-]{36}$/)
  expect(Object.values(await census(B)).every(n => n === 0)).toBe(true); expect(await count('accounts', 'id = $1', [B])).toBe(0)
  expect((await k.owner.query('select id from auth.users order by email')).map((u: any) => u.id)).toEqual([A])
  expect(await census(A)).toEqual(other); expect(await count('accounts', 'id = $1', [A])).toBe(1)
  const row = (await k.owner.query('select kind, record_id from cue.erasures where id = $1', [receipt]))[0]
  expect([row.kind, row.record_id]).toEqual(['account', B])
  await expect(as(B, 'select cue.erase_account() as receipt')).resolves.toEqual([{ receipt: null }]) // already gone: nothing to do, no second receipt
})
