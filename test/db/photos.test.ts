// Release 2B, migration 6: photos are rows only their owner can reach, with the limits held by the database too.
import { test, expect, beforeAll, afterAll } from 'vitest'
import { kit, A, B } from '../service/kit.ts'

let k: any
const as = (acc: string | null, text: string, params: unknown[] = []) => k.db.tx(acc, (s: any) => s.query(text, params))
const erase = async (acc: string | null, kind: string, id: string) => (await as(acc, 'select cue.erase_record($1, $2::uuid) as receipt', [kind, id]))[0].receipt as string | null
const count = async (table: string, where = 'true', params: unknown[] = []) => (await k.owner.query(`select count(*)::int n from cue.${table} where ${where}`, params))[0].n as number
const uuid = () => crypto.randomUUID()
const jpeg = (n = 400) => { const b = new Uint8Array(n); b[0] = 0xff; b[1] = 0xd8; b[2] = 0xff; return Buffer.from(b).toString('hex') }
async function person(acc: string, name: string) { const id = uuid(); await as(acc, `insert into people(id, owner_id, display_name, notice_ref) values($1::uuid, $2::uuid, $3, 'n')`, [id, acc, name]); return id }
async function meeting(acc: string, pid: string) {
  const id = uuid()
  await as(acc, `insert into events(id, owner_id, person_id, kind, happened_at, summary) values($1::uuid, $2::uuid, $3::uuid, 'met', now(), 'x')`, [id, acc, pid])
  await as(acc, `insert into meetings(id, owner_id) values($1::uuid, $2::uuid)`, [id, acc]); return id
}
type P = { kind?: string; meeting?: string | null; person?: string | null; side?: number | null; hex?: string; bytes?: number; w?: number; h?: number; owner?: string }
const photo = async (acc: string, p: P) => {
  const id = uuid(), hex = p.hex ?? jpeg()
  await as(acc, `insert into photos(id, owner_id, kind, meeting_id, person_id, side, jpeg, bytes, width, height, notice_version, consented_at)
    values($1::uuid, $2::uuid, $3, $4::uuid, $5::uuid, $6::smallint, decode($7, 'hex'), $8::int, $9::int, $10::int, 'founder-test-2027-01', now())`,
    [id, p.owner ?? acc, p.kind ?? 'selfie', p.meeting ?? null, p.person ?? null, p.side ?? null, hex, p.bytes ?? hex.length / 2, p.w ?? 640, p.h ?? 480])
  return id
}

beforeAll(async () => { k = await kit() }, 60_000)
afterAll(() => k.close())

test('a photo belongs to one member: the other cannot see it, attach one to its meeting or person, or write as its owner', async () => {
  const p = await person(A, 'Ada One'), m = await meeting(A, p)
  const id = await photo(A, { meeting: m })
  expect((await as(A, 'select kind, bytes from photos where id = $1::uuid', [id]))[0]).toEqual({ kind: 'selfie', bytes: 400 })
  expect(await as(B, 'select 1 from photos')).toEqual([]); expect(await as(null, 'select 1 from photos')).toEqual([])
  const m2 = await meeting(A, p)
  await expect(photo(B, { meeting: m2 })).rejects.toThrow()            // B's row on A's meeting: no such meeting for B
  await expect(photo(B, { meeting: m2, owner: A })).rejects.toThrow()  // B writing a row as A
  await expect(photo(B, { kind: 'card', person: p, side: 1 })).rejects.toThrow()
  expect(await count('photos', 'owner_id = $1', [A])).toBe(1)
})

test('a selfie hangs on a meeting and a card picture on a person and a side; nothing else is accepted', async () => {
  const p = await person(A, 'Ada Two'), m = await meeting(A, p)
  await expect(photo(A, { kind: 'selfie', person: p })).rejects.toThrow()
  await expect(photo(A, { kind: 'selfie', meeting: m, side: 1 })).rejects.toThrow()
  await expect(photo(A, { kind: 'card', meeting: m, side: 1 })).rejects.toThrow()
  await expect(photo(A, { kind: 'card', person: p })).rejects.toThrow()
  await expect(photo(A, { kind: 'card', person: p, side: 3 })).rejects.toThrow()
  await expect(photo(A, { kind: 'scan', person: p, side: 1 })).rejects.toThrow()
  await photo(A, { meeting: m }); await expect(photo(A, { meeting: m })).rejects.toThrow()                 // one selfie a meeting
  await photo(A, { kind: 'card', person: p, side: 1, w: 800, h: 480 }); await photo(A, { kind: 'card', person: p, side: 2, w: 800, h: 480 })
  await expect(photo(A, { kind: 'card', person: p, side: 1, w: 800, h: 480 })).rejects.toThrow()           // one picture a side
})

test('the database refuses what the service should already have refused: size, dimensions, a wrong count, a file that is not a JPEG', async () => {
  const p = await person(A, 'Ada Three')
  const m = () => meeting(A, p)
  await expect(photo(A, { meeting: await m(), hex: jpeg(307_201) })).rejects.toThrow()
  await photo(A, { meeting: await m(), hex: jpeg(307_200) })
  await expect(photo(A, { meeting: await m(), w: 1281 })).rejects.toThrow(); await expect(photo(A, { meeting: await m(), h: 199 })).rejects.toThrow()
  await expect(photo(A, { meeting: await m(), bytes: 399 })).rejects.toThrow()                              // the count must be the real length
  await expect(photo(A, { meeting: await m(), hex: '89504e470d0a1a0a' + '00'.repeat(392) })).rejects.toThrow() // a PNG
  await expect(photo(A, { kind: 'card', person: p, side: 1, hex: jpeg(122_881), w: 800, h: 480 })).rejects.toThrow()
  await expect(photo(A, { kind: 'card', person: p, side: 1, w: 801, h: 480 })).rejects.toThrow()
  await expect(photo(A, { kind: 'card', person: p, side: 1, w: 800, h: 119 })).rejects.toThrow()
})

test('a photo is deleted by its owner only, with one ledger row; its meeting and person stay', async () => {
  const p = await person(A, 'Ada Four'), m = await meeting(A, p), id = await photo(A, { meeting: m })
  expect(await erase(B, 'photo', id)).toBeNull(); expect(await erase(A, 'photo', uuid())).toBeNull()
  expect(await count('photos', 'id = $1', [id])).toBe(1)
  const receipt = await erase(A, 'photo', id)
  expect(receipt).toMatch(/^[0-9a-f-]{36}$/); expect(await count('photos', 'id = $1', [id])).toBe(0)
  expect(await k.owner.query('select kind, record_id from cue.erasures where id = $1', [receipt])).toEqual([{ kind: 'photo', record_id: id }])
  expect(await count('meetings', 'id = $1', [m])).toBe(1); expect(await count('people', 'id = $1', [p])).toBe(1)
})

test('photos go with their meeting, their person and their account; the service login can add and read but not change or delete', async () => {
  const p = await person(A, 'Ada Five'), m = await meeting(A, p)
  const selfie = await photo(A, { meeting: m }), card = await photo(A, { kind: 'card', person: p, side: 1, w: 800, h: 480 })
  await expect(as(A, 'delete from photos where id = $1::uuid', [selfie])).rejects.toThrow(/permission denied/)
  await expect(as(A, `update photos set width = 700 where id = $1::uuid`, [selfie])).rejects.toThrow(/permission denied/)
  expect(await erase(A, 'meeting', m)).toBeTruthy(); expect(await count('photos', 'id = $1', [selfie])).toBe(0)
  expect(await erase(A, 'person', p)).toBeTruthy(); expect(await count('photos', 'id = $1', [card])).toBe(0)
  const grants = await k.owner.query(`select a.privilege_type p from pg_class c cross join lateral aclexplode(c.relacl) a join pg_roles r on r.oid = a.grantee
    where c.relnamespace = 'cue'::regnamespace and c.relname = 'photos' and r.rolname = 'cue_service'`)
  expect(grants.map((g: any) => g.p).sort()).toEqual(['INSERT', 'SELECT'])
  expect((await k.owner.query(`select relrowsecurity r, relforcerowsecurity f from pg_class where oid = 'cue.photos'::regclass`))[0]).toEqual({ r: true, f: true })
})

test('photos are off for an account unless switched on', async () => {
  const id = uuid()
  await k.owner.query(`insert into cue.accounts(id, subject_key, display_name, notice_version, accepted_at, status) values($1::uuid, $1::text, 'New', 'founder-test-2027-01', now(), 'active')`, [id])
  expect((await k.owner.query('select photos from cue.accounts where id = $1', [id]))[0].photos).toBe(false)
})
