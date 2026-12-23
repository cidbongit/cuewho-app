// Release 2A, migration 5: a meeting is a `met` history line plus one meetings row with the same id.
// Every test acts as the service login (cue_service) under an account, as the service does.
import { test, expect, beforeAll, afterAll } from 'vitest'
import { kit, A, B } from '../service/kit.ts'

let k: any
const as = (acc: string | null, text: string, params: unknown[] = []) => k.db.tx(acc, (s: any) => s.query(text, params))
const erase = async (acc: string | null, kind: string, id: string) => (await as(acc, 'select cue.erase_record($1, $2::uuid) as receipt', [kind, id]))[0].receipt as string | null
const count = async (table: string, where = 'true', params: unknown[] = []) => (await k.owner.query(`select count(*)::int n from cue.${table} where ${where}`, params))[0].n as number
const uuid = () => crypto.randomUUID()
async function person(acc: string, name: string) {
  const id = uuid()
  await as(acc, `insert into people(id, owner_id, display_name, notice_ref) values($1::uuid, $2::uuid, $3, 'n')`, [id, acc, name]); return id
}
async function line(acc: string, pid: string, kind = 'met') {
  const id = uuid()
  await as(acc, `insert into events(id, owner_id, person_id, kind, happened_at, summary) values($1::uuid, $2::uuid, $3::uuid, $4, now(), 'x')`, [id, acc, pid, kind]); return id
}
const meeting = (acc: string, id: string, owner = acc, cols: Record<string, string> = {}) =>
  as(acc, `insert into meetings(id, owner_id, event, venue, note) values($1::uuid, $2::uuid, $3, $4, $5)`, [id, owner, cols.event ?? 'Forum', cols.venue ?? 'Eko Hotel', cols.note ?? 'Spoke after the panel'])

beforeAll(async () => { k = await kit() }, 60_000)
afterAll(() => k.close())

test('a meeting belongs to one member: the other sees none of it and cannot attach one to its line', async () => {
  const p = await person(A, 'Ada One'), e = await line(A, p); await meeting(A, e)
  expect((await as(A, 'select event from meetings where id = $1::uuid', [e]))[0].event).toBe('Forum')
  expect(await as(B, 'select 1 from meetings')).toEqual([])
  expect(await as(null, 'select 1 from meetings')).toEqual([])
  const other = await line(A, p)
  await expect(meeting(B, other, B)).rejects.toThrow()          // B's row pointing at A's line: no such line for B
  await expect(meeting(B, other, A)).rejects.toThrow()          // B writing a row as A: the row rule refuses
  expect((await as(B, `update meetings set note = 'changed' where id = $1::uuid returning id`, [e]))).toEqual([])
  expect(await count('meetings', 'owner_id = $1', [A])).toBe(1)
})

test('the lengths are held by the database, and a second meeting row for one line is refused', async () => {
  const p = await person(A, 'Ada Two'), e = await line(A, p)
  await expect(meeting(A, e, A, { event: 'x'.repeat(161) })).rejects.toThrow()
  await expect(meeting(A, e, A, { venue: 'x'.repeat(141) })).rejects.toThrow()
  await expect(meeting(A, e, A, { note: 'x'.repeat(801) })).rejects.toThrow()
  await meeting(A, e, A, { event: 'x'.repeat(160), venue: 'x'.repeat(140), note: 'x'.repeat(800) })
  await expect(meeting(A, e)).rejects.toThrow()
  await as(A, `update meetings set note = 'again' where id = $1::uuid`, [e])
  expect((await as(A, 'select version::int v from meetings where id = $1::uuid', [e]))[0].v).toBe(2)
})

test('a person records where they came from, a website and a work address, within limits', async () => {
  const p = await person(A, 'Ada Three')
  expect((await as(A, 'select source, website, work_address from people where id = $1::uuid', [p]))[0]).toEqual({ source: 'typed', website: null, work_address: null })
  for (const s of ['card', 'phone', 'file', 'typed']) await as(A, `update people set source = $2 where id = $1::uuid`, [p, s])
  await expect(as(A, `update people set source = 'scraped' where id = $1::uuid`, [p])).rejects.toThrow()
  await expect(as(A, `update people set website = $2 where id = $1::uuid`, [p, 'x'.repeat(241)])).rejects.toThrow()
  await expect(as(A, `update people set work_address = $2 where id = $1::uuid`, [p, 'x'.repeat(241)])).rejects.toThrow()
  await as(A, `update people set website = $2, work_address = $2 where id = $1::uuid`, [p, 'x'.repeat(240)])
})

test('deleting a meeting removes the line and its meeting, with one ledger row holding no text', async () => {
  const p = await person(A, 'Ada Four'), e = await line(A, p); await meeting(A, e)
  const legacy = await line(A, p), spoke = await line(A, p, 'spoke')
  expect(await erase(B, 'meeting', e)).toBeNull()                                  // another member's
  expect(await erase(A, 'meeting', uuid())).toBeNull()                             // not there
  expect(await erase(A, 'meeting', spoke)).toBeNull()                              // a history line that is not a meeting
  expect(await count('events', 'id = any($1::uuid[])', [[e, legacy, spoke]])).toBe(3)
  const receipt = await erase(A, 'meeting', e)
  expect(receipt).toMatch(/^[0-9a-f-]{36}$/)
  expect(await count('events', 'id = $1', [e])).toBe(0); expect(await count('meetings', 'id = $1', [e])).toBe(0)
  expect(await k.owner.query('select kind, record_id from cue.erasures where id = $1', [receipt])).toEqual([{ kind: 'meeting', record_id: e }])
  expect(await erase(A, 'meeting', legacy)).toMatch(/^[0-9a-f-]{36}$/)             // a `met` line with no meeting row is still a meeting
  expect(await count('events', 'id = $1', [spoke])).toBe(1)
  expect(await count('people', 'id = $1', [p])).toBe(1)
})

test('a deleted person takes their meetings; the service login still cannot delete from any table', async () => {
  const p = await person(A, 'Ada Five'), e = await line(A, p); await meeting(A, e)
  await expect(as(A, 'delete from meetings where id = $1::uuid', [e])).rejects.toThrow(/permission denied/)
  await expect(as(A, 'delete from events where id = $1::uuid', [e])).rejects.toThrow(/permission denied/)
  expect(await erase(A, 'person', p)).toBeTruthy()
  expect(await count('meetings', 'id = $1', [e])).toBe(0)
  const grants = await k.owner.query(`select a.privilege_type p from pg_class c cross join lateral aclexplode(c.relacl) a join pg_roles r on r.oid = a.grantee
    where c.relnamespace = 'cue'::regnamespace and c.relname = 'meetings' and r.rolname = 'cue_service'`)
  expect(grants.map((g: any) => g.p).sort()).toEqual(['INSERT', 'SELECT', 'UPDATE'])
  const rls = await k.owner.query(`select relrowsecurity r, relforcerowsecurity f from pg_class where oid = 'cue.meetings'::regclass`)
  expect(rls[0]).toEqual({ r: true, f: true })
})
