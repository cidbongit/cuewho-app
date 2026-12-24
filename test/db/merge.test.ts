// Release 2D.2, migration 8: two saved contacts become one in a single step, the step can be undone for 30 days,
// and a person can have one small square photo. Everything here is checked against the database itself.
import { test, expect, beforeAll, afterAll } from 'vitest'
import { kit, A, B } from '../service/kit.ts'

let k: any
const as = (acc: string | null, text: string, params: unknown[] = []) => k.db.tx(acc, (s: any) => s.query(text, params))
const own = (text: string, params: unknown[] = []) => k.owner.query(text, params)
const uuid = () => crypto.randomUUID()
const one = async (text: string, params: unknown[] = []) => (await own(text, params))[0]
async function person(acc: string, name: string, extra: Record<string, unknown> = {}) {
  const id = uuid(), cols = Object.keys(extra)
  await as(acc, `insert into people(id, owner_id, display_name, notice_ref${cols.map(c => ', ' + c).join('')}) values($1::uuid, $2::uuid, $3, 'n'${cols.map((_, i) => `, $${i + 4}`).join('')})`, [id, acc, name, ...Object.values(extra)])
  return id
}
const fact = async (acc: string, pid: string, body: string) => { const id = uuid(); await as(acc, `insert into facts(id, owner_id, person_id, kind, body, source_kind, provenance) values($1::uuid,$2::uuid,$3::uuid,'note',$4,'typed','entered')`, [id, acc, pid, body]); return id }
const task = async (acc: string, pid: string, summary: string) => { const id = uuid(); await as(acc, `insert into tasks(id, owner_id, person_id, direction, action, summary) values($1::uuid,$2::uuid,$3::uuid,'mine','promise',$4)`, [id, acc, pid, summary]); return id }
const met = async (acc: string, pid: string) => {
  const id = uuid()
  await as(acc, `insert into events(id, owner_id, person_id, kind, happened_at) values($1::uuid,$2::uuid,$3::uuid,'met',now())`, [id, acc, pid])
  await as(acc, `insert into meetings(id, owner_id, event) values($1::uuid,$2::uuid,'Launch')`, [id, acc]); return id
}
const link = async (acc: string, via: string, target: string, relation = 'can_introduce') => { const id = uuid(); await as(acc, `insert into links(id, owner_id, via_id, target_id, relation, source_note, observed_on) values($1::uuid,$2::uuid,$3::uuid,$4::uuid,$5,'said so',current_date)`, [id, acc, via, target, relation]); return id }
// A stand-in picture: the table checks the first bytes, the byte count and the recorded size, not the image.
const photo = async (acc: string, kind: string, o: { person?: string; meeting?: string; side?: number; w?: number; h?: number; bytes?: number }) => {
  const id = uuid(), n = o.bytes ?? 8
  await as(acc, `insert into photos(id, owner_id, kind, meeting_id, person_id, side, jpeg, bytes, width, height, notice_version, consented_at)
    values($1::uuid,$2::uuid,$3,$4::uuid,$5::uuid,$6::smallint, decode('ffd8ff','hex') || decode(repeat('00', $7::int - 3),'hex'), $7::int, $8::int, $9::int, 'n', now())`,
    [id, acc, kind, o.meeting ?? null, o.person ?? null, o.side ?? null, n, o.w ?? 320, o.h ?? (kind === 'contact' ? o.w ?? 320 : 240)])
  return id
}
const points = (acc: string, pid: string, list: unknown[]) => as(acc, 'select cue.set_contact_points($1::uuid, $2::jsonb)', [pid, JSON.stringify(list)])
const P = (value: string, o: any = {}) => ({ kind: 'phone', value, label: 'mobile', whatsapp: false, main: false, ...o })
const E = (value: string, o: any = {}) => ({ kind: 'email', value, main: false, ...o })
const version = async (pid: string) => Number((await one('select version from cue.people where id = $1', [pid])).version)
async function merge(acc: string, keep: string, gone: string, details: Record<string, unknown> = {}, pts: unknown[] = [], versions?: [number, number]) {
  const v = versions ?? [await version(keep), await version(gone)]
  const r = await as(acc, 'select cue.merge_people($1::uuid, $2::uuid, $3::bigint, $4::bigint, $5::jsonb, $6::jsonb) as r', [keep, gone, v[0], v[1], JSON.stringify(details), JSON.stringify(pts)])
  return r[0].r as { merge: string; receipt: string }
}
const undo = async (acc: string, mid: string) => (await as(acc, 'select cue.undo_merge($1::uuid) as r', [mid]))[0].r
const owners = async (table: string, ids: string[], col = 'person_id') => Object.fromEntries((await own(`select id, ${col} as p from cue.${table} where id = any($1::uuid[])`, [ids])).map((r: any) => [r.id, r.p]))
const exists = async (pid: string) => (await own('select 1 from cue.people where id = $1', [pid])).length === 1

beforeAll(async () => { k = await kit() }, 60_000)
afterAll(() => k.close())

test('a merge moves every note, follow-up, meeting and its selfie to the kept contact, and the other is gone', async () => {
  const keep = await person(A, 'Ada Obi'), gone = await person(A, 'Ada O.')
  const f = [await fact(A, keep, 'kept note'), await fact(A, gone, 'other note')], t = await task(A, gone, 'send the deck'), m = await met(A, gone)
  const selfie = await photo(A, 'selfie', { meeting: m })
  const r = await merge(A, keep, gone)
  expect(r.merge).toMatch(/^[0-9a-f-]{36}$/); expect(r.receipt).toMatch(/^[0-9a-f-]{36}$/)
  expect(await exists(gone)).toBe(false)
  expect(await owners('facts', f)).toEqual({ [f[0]]: keep, [f[1]]: keep })
  expect(await owners('tasks', [t])).toEqual({ [t]: keep }); expect(await owners('events', [m])).toEqual({ [m]: keep })
  expect((await own('select meeting_id from cue.photos where id = $1', [selfie]))[0].meeting_id).toBe(m)
  expect((await own('select 1 from cue.meetings where id = $1', [m])).length).toBe(1)
  const rec = await one('select keep_id, gone_id, gone_name, expires_at - merged_at = interval \'30 days\' as thirty from cue.merges where id = $1', [r.merge])
  expect(rec).toEqual({ keep_id: keep, gone_id: gone, gone_name: 'Ada O.', thirty: true })
  expect(await one('select kind, record_id from cue.erasures where id = $1', [r.receipt])).toEqual({ kind: 'merge', record_id: gone })
})

test('the chosen details and the chosen numbers and emails become the kept contact\'s', async () => {
  const keep = await person(A, 'Bola Ade', { organisation: 'Old Co', city: 'Lagos' }), gone = await person(A, 'Bola A', { organisation: 'New Co', role_title: 'Director' })
  await points(A, keep, [P('+2348030000001', { main: true })]); await points(A, gone, [P('+2348030000002', { main: true, whatsapp: true }), E('bola@example.test', { main: true })])
  await merge(A, keep, gone, { organisation: 'New Co', role_title: 'Director', display_name: 'Bola Adeyemi' },
    [P('+2348030000002', { main: true, whatsapp: true }), P('+2348030000001', { label: 'office' }), E('bola@example.test', { main: true })])
  expect(await one('select display_name, organisation, role_title, city, phone_e164, email from cue.people where id = $1', [keep]))
    .toEqual({ display_name: 'Bola Adeyemi', organisation: 'New Co', role_title: 'Director', city: 'Lagos', phone_e164: '+2348030000002', email: 'bola@example.test' })
  expect((await own('select value, is_main, whatsapp from cue.contact_points where person_id = $1 order by position', [keep])))
    .toEqual([{ value: '+2348030000002', is_main: true, whatsapp: true }, { value: '+2348030000001', is_main: false, whatsapp: false }, { value: 'bola@example.test', is_main: true, whatsapp: false }])
  expect((await own('select 1 from cue.contact_points where person_id = $1', [gone])).length).toBe(0)
})

test('routes follow the kept contact; a route between the two, and one both already had, do not survive as broken rows', async () => {
  const keep = await person(A, 'Chidi Eze'), gone = await person(A, 'Chidi E'), x = await person(A, 'Xavier Route'), y = await person(A, 'Yemi Route')
  const between = await link(A, keep, gone), both1 = await link(A, keep, x), both2 = await link(A, gone, x), only = await link(A, y, gone, 'worked_with')
  await merge(A, keep, gone)
  expect(await own('select id, via_id, target_id from cue.links where id = any($1::uuid[]) order by id', [[between, both1, both2, only].sort()]))
    .toEqual([{ id: both1, via_id: keep, target_id: x }, { id: only, via_id: y, target_id: keep }].sort((a, b) => a.id.localeCompare(b.id)))
})

test('where both had a picture in the same place the kept contact\'s stays and the other\'s is set aside; any other picture moves across', async () => {
  const keep = await person(A, 'Dayo Bello'), gone = await person(A, 'Dayo B')
  const kFront = await photo(A, 'card', { person: keep, side: 1 }), gFront = await photo(A, 'card', { person: gone, side: 1 }), gBack = await photo(A, 'card', { person: gone, side: 2 })
  const kFace = await photo(A, 'contact', { person: keep }), gFace = await photo(A, 'contact', { person: gone })
  const r = await merge(A, keep, gone)
  expect(await own('select id, person_id, merge_id from cue.photos where id = any($1::uuid[])', [[kFront, gFront, gBack, kFace, gFace]])).toEqual(expect.arrayContaining([
    { id: kFront, person_id: keep, merge_id: null }, { id: gBack, person_id: keep, merge_id: null }, { id: kFace, person_id: keep, merge_id: null },
    { id: gFront, person_id: null, merge_id: r.merge }, { id: gFace, person_id: null, merge_id: r.merge }]))
})

test('a merge is refused, and changes nothing, when either contact has changed, is the same one, or is not the member\'s', async () => {
  const keep = await person(A, 'Efe Uwa'), gone = await person(A, 'Efe U'), f = await fact(A, gone, 'stays put'), theirs = await person(B, 'Not Yours')
  await expect(merge(A, keep, gone, {}, [], [9, 1])).rejects.toThrow(/cue: changed/)
  await expect(merge(A, keep, gone, {}, [], [1, 9])).rejects.toThrow(/cue: changed/)
  await expect(merge(A, keep, keep)).rejects.toThrow(/cue: /)
  await expect(merge(A, keep, theirs, {}, [], [1, 1])).rejects.toThrow(/cue: no such person/)
  await expect(merge(B, keep, gone, {}, [], [1, 1])).rejects.toThrow(/cue: no such person/)
  await expect(merge(null as any, keep, gone, {}, [], [1, 1])).rejects.toThrow(/cue: no account/)
  await expect(merge(A, keep, gone, { display_name: '' })).rejects.toThrow()
  await expect(merge(A, keep, gone, {}, [P('+2348030000001'), P('+2348030000002')])).rejects.toThrow() // numbers, none of them the main one
  expect(await exists(gone)).toBe(true); expect(await owners('facts', [f])).toEqual({ [f]: gone })
  expect((await own('select 1 from cue.merges where keep_id = $1', [keep])).length).toBe(0)
})

test('shortlists that named the contact that goes read as out of date, and a "Do not contact" mark is kept', async () => {
  const keep = await person(A, 'Femi Ojo'), gone = await person(A, 'Femi O', { state: 'blocked' }), rid = uuid()
  await as(A, `insert into requests(id,owner_id,family_id,revision,brief,help_type,rule_version,status,evaluated_at) values($1,$2,$1,1,'Who can advise?','advice','Personal 1.1','ready',now())`, [rid, A])
  await as(A, `insert into recommendations(id,owner_id,request_id,person_id,slot,quality) values($1,$2,$3,$4,1,2)`, [uuid(), A, rid, gone])
  const r = await merge(A, keep, gone)
  expect((await one('select status from cue.requests where id = $1', [rid])).status).toBe('stale')
  expect((await one('select state from cue.people where id = $1', [keep])).state).toBe('blocked')
  await undo(A, r.merge)
  expect((await own('select id, state from cue.people where id = any($1::uuid[]) order by display_name', [[keep, gone]])).map((p: any) => p.state)).toEqual(['blocked', 'active'])
})

test('undo puts the other contact back as it was, with everything that came from it; what was added since stays', async () => {
  const keep = await person(A, 'Gbenga Ali', { organisation: 'Old Co', city: 'Ibadan' }), gone = await person(A, 'Gbenga A', { organisation: 'New Co', city: 'Abuja', website: 'example.org', phone_e164: '+2348030000012', email: 'g@example.test' }), x = await person(A, 'Xena Third')
  await points(A, keep, [P('+2348030000011', { main: true })]); await points(A, gone, [P('+2348030000012', { main: true, label: 'office' }), E('g@example.test', { main: true })])
  const fk = await fact(A, keep, 'kept'), fg = await fact(A, gone, 'came across'), tg = await task(A, gone, 'call back'), mg = await met(A, gone)
  const between = await link(A, keep, gone), lg = await link(A, gone, x)
  const gFront = await photo(A, 'card', { person: gone, side: 1 }), kFace = await photo(A, 'contact', { person: keep }), gFace = await photo(A, 'contact', { person: gone })
  const r = await merge(A, keep, gone, { organisation: 'New Co', city: 'Abuja' }, [P('+2348030000011', { main: true }), P('+2348030000012', { label: 'office' }), E('g@example.test', { main: true })])
  // After the merge: a new note, a new number, an edit to the city, and the moved follow-up deleted.
  const later = await fact(A, keep, 'added after')
  await points(A, keep, [P('+2348030000011', { main: true }), P('+2348030000012', { label: 'office' }), P('+2348030000013'), E('g@example.test', { main: true })])
  await as(A, `update people set city = 'Kano' where id = $1::uuid`, [keep])
  await as(A, `select cue.erase_record('task', $1::uuid)`, [tg])
  const back = await undo(A, r.merge)
  expect(back).toMatchObject({ keep, gone }); expect(back.receipt).toMatch(/^[0-9a-f-]{36}$/)
  expect(await one('select display_name, organisation, city, website, phone_e164, email, state from cue.people where id = $1', [gone]))
    .toEqual({ display_name: 'Gbenga A', organisation: 'New Co', city: 'Abuja', website: 'example.org', phone_e164: '+2348030000012', email: 'g@example.test', state: 'active' })
  // The organisation still read as the merge left it, so it goes back. The city was edited afterwards, so it stays.
  expect(await one('select organisation, city, phone_e164, email from cue.people where id = $1', [keep])).toEqual({ organisation: 'Old Co', city: 'Kano', phone_e164: '+2348030000011', email: null })
  expect(await owners('facts', [fk, fg, later])).toEqual({ [fk]: keep, [fg]: gone, [later]: keep })
  expect(await owners('events', [mg])).toEqual({ [mg]: gone })
  expect((await own('select value, label, is_main from cue.contact_points where person_id = $1 order by position', [gone]))).toEqual([{ value: '+2348030000012', label: 'office', is_main: true }, { value: 'g@example.test', label: null, is_main: true }])
  expect((await own('select value, is_main from cue.contact_points where person_id = $1 order by position', [keep]))).toEqual([{ value: '+2348030000011', is_main: true }, { value: '+2348030000013', is_main: false }])
  expect(await own('select id, via_id, target_id from cue.links where id = any($1::uuid[]) order by id', [[between, lg].sort()]))
    .toEqual([{ id: between, via_id: keep, target_id: gone }, { id: lg, via_id: gone, target_id: x }].sort((a, b) => a.id.localeCompare(b.id)))
  expect(await own('select id, person_id, merge_id from cue.photos where id = any($1::uuid[])', [[gFront, kFace, gFace]])).toEqual(expect.arrayContaining([
    { id: gFront, person_id: gone, merge_id: null }, { id: kFace, person_id: keep, merge_id: null }, { id: gFace, person_id: gone, merge_id: null }]))
  expect((await own('select 1 from cue.merges where id = $1', [r.merge])).length).toBe(0)
  expect(await one('select kind, record_id from cue.erasures where id = $1', [back.receipt])).toEqual({ kind: 'unmerge', record_id: gone })
  expect(await undo(A, r.merge)).toBeNull() // once
})

test('an undo is the member\'s own, and only for 30 days; after that the record and any picture set aside are removed', async () => {
  const keep = await person(A, 'Halima Sani'), gone = await person(A, 'Halima S')
  await photo(A, 'contact', { person: keep }); const aside = await photo(A, 'contact', { person: gone })
  const r = await merge(A, keep, gone)
  expect(await undo(B, r.merge)).toBeNull(); expect(await undo(null as any, r.merge).catch(() => 'refused')).toBe('refused')
  await own(`update cue.merges set expires_at = now() - interval '1 second' where id = $1`, [r.merge])
  expect(await undo(A, r.merge)).toBeNull(); expect(await exists(gone)).toBe(false)
  await as(A, 'select cue.purge_merges()')
  expect((await own('select 1 from cue.merges where id = $1', [r.merge])).length).toBe(0)
  expect((await own('select 1 from cue.photos where id = $1', [aside])).length).toBe(0)
})

test('two contacts merged into the same one can be put back in either order', async () => {
  for (const order of [[0, 1], [1, 0]]) {
    const keep = await person(A, 'Ife Kalu'), a = await person(A, 'Ife K'), b = await person(A, 'I. Kalu')
    const fa = await fact(A, a, 'from a'), fb = await fact(A, b, 'from b')
    const m = [await merge(A, keep, a, { organisation: 'A Co' }), await merge(A, keep, b, { organisation: 'B Co' })]
    for (const i of order) await undo(A, m[i].merge)
    expect(await owners('facts', [fa, fb])).toEqual({ [fa]: a, [fb]: b })
    expect((await own('select 1 from cue.people where id = any($1::uuid[])', [[keep, a, b]])).length).toBe(3)
  }
})

test('merging a contact away makes an earlier merge into it permanent; deleting the kept contact removes the record and what was set aside', async () => {
  const mid = await person(A, 'Jide Ola'), first = await person(A, 'Jide O'), top = await person(A, 'Olajide')
  await photo(A, 'contact', { person: mid }); const aside = await photo(A, 'contact', { person: first })
  const r1 = await merge(A, mid, first), r2 = await merge(A, top, mid)
  expect((await own('select 1 from cue.merges where id = $1', [r1.merge])).length).toBe(0)
  expect((await own('select 1 from cue.photos where id = $1', [aside])).length).toBe(0)
  await as(A, `select cue.erase_record('person', $1::uuid)`, [top])
  expect((await own('select 1 from cue.merges where id = $1', [r2.merge])).length).toBe(0)
})

test('the service login can read a merge record but not write one, and never sees another member\'s', async () => {
  const keep = await person(A, 'Kemi Odu'), gone = await person(A, 'Kemi O'), r = await merge(A, keep, gone)
  expect((await as(A, 'select id from merges')).some((x: any) => x.id === r.merge)).toBe(true)
  expect((await as(B, 'select id from merges')).length).toBe(0)
  await expect(as(A, `update merges set gone_name = 'x' where id = $1::uuid`, [r.merge])).rejects.toThrow(/permission denied/)
  await expect(as(A, `delete from merges where id = $1::uuid`, [r.merge])).rejects.toThrow(/permission denied/)
  await expect(as(A, `insert into merges(id, owner_id, keep_id, gone_id, gone_name, expires_at, record) values($1::uuid,$2::uuid,$3::uuid,$1::uuid,'x',now(),'{}')`, [uuid(), A, keep])).rejects.toThrow(/permission denied/)
  await expect(as(A, `update photos set person_id = $1::uuid`, [keep])).rejects.toThrow(/permission denied/)
})

test('a contact photo is one a person, square, and small; the table refuses anything else', async () => {
  const p = await person(A, 'Lola Bada'), q = await person(A, 'Lola Two')
  await photo(A, 'contact', { person: p, w: 480, bytes: 61_440 })
  await expect(photo(A, 'contact', { person: p })).rejects.toThrow()                       // a second one
  await expect(photo(A, 'contact', { person: q, w: 481 })).rejects.toThrow()               // too large
  await expect(photo(A, 'contact', { person: q, w: 119 })).rejects.toThrow()               // too small
  await expect(photo(A, 'contact', { person: q, w: 320, h: 240 })).rejects.toThrow()       // not square
  await expect(photo(A, 'contact', { person: q, bytes: 61_441 })).rejects.toThrow()        // too heavy
  await expect(photo(A, 'contact', { person: q, side: 1 })).rejects.toThrow()              // a contact photo has no side
  await expect(photo(A, 'contact', {})).rejects.toThrow()                                  // belongs to nobody
  await photo(A, 'contact', { person: q, w: 120 })
  // Deleting the person deletes the photo; the photo can be deleted on its own.
  const id = (await one(`select id from cue.photos where person_id = $1 and kind = 'contact'`, [q])).id
  expect((await as(A, `select cue.erase_record('photo', $1::uuid) as r`, [id]))[0].r).toMatch(/^[0-9a-f-]{36}$/)
  await as(A, `select cue.erase_record('person', $1::uuid)`, [p])
  expect((await own(`select 1 from cue.photos where person_id = any($1::uuid[])`, [[p, q]])).length).toBe(0)
})

test('migration 8 leaves what was already saved as it was', async () => {
  // A database at release 2D.1 with a person, a card picture and a selfie; then migration 8.
  const { PGlite } = await import('@electric-sql/pglite'), { readdirSync, readFileSync } = await import('node:fs')
  const pg = new PGlite(), files = readdirSync('supabase/migrations').filter(f => f.endsWith('.sql')).sort()
  for (const f of files.filter(f => f < '20261224000008')) await pg.exec(readFileSync('supabase/migrations/' + f, 'utf8'))
  const pid = uuid(), eid = uuid()
  await pg.exec(`insert into cue.accounts(id,subject_key,display_name,notice_version,accepted_at,status,photos) values('${A}','${A}','Founder','founder-test-2027-01',now(),'active',true);
    insert into cue.people(id,owner_id,display_name,notice_ref) values('${pid}','${A}','Ada','n');
    insert into cue.events(id,owner_id,person_id,kind,happened_at) values('${eid}','${A}','${pid}','met',now()); insert into cue.meetings(id,owner_id) values('${eid}','${A}');
    insert into cue.photos(id,owner_id,kind,person_id,side,jpeg,bytes,width,height,notice_version,consented_at) values('${uuid()}','${A}','card','${pid}',1,decode('ffd8ff00','hex'),4,320,240,'n',now());
    insert into cue.photos(id,owner_id,kind,meeting_id,jpeg,bytes,width,height,notice_version,consented_at) values('${uuid()}','${A}','selfie','${eid}',decode('ffd8ff00','hex'),4,320,240,'n',now())`)
  await pg.exec(readFileSync('supabase/migrations/' + files.find(f => f.startsWith('20261224000008'))!, 'utf8'))
  expect((await pg.query(`select kind, merge_id from cue.photos order by kind`)).rows).toEqual([{ kind: 'card', merge_id: null }, { kind: 'selfie', merge_id: null }])
  expect((await pg.query(`select count(*)::int n from cue.merges`)).rows).toEqual([{ n: 0 }])
  await pg.close()
})

test('a message drafted to the contact that goes is not lost: its place on the out-of-date shortlist moves to the kept contact, and back on undo', async () => {
  const keep = await person(A, 'Musa Bello'), gone = await person(A, 'Musa B'), rid = [uuid(), uuid()], rec = [uuid(), uuid(), uuid()], draft = [uuid(), uuid()]
  for (const r of rid) await as(A, `insert into requests(id,owner_id,family_id,revision,brief,help_type,rule_version,status,evaluated_at) values($1,$2,$1,1,'Who can advise?','advice','Personal 1.1','ready',now())`, [r, A])
  // On the first shortlist only the contact that goes; on the second, both.
  await as(A, `insert into recommendations(id,owner_id,request_id,person_id,slot,quality) values($1,$2,$3,$4,1,2)`, [rec[0], A, rid[0], gone])
  await as(A, `insert into recommendations(id,owner_id,request_id,person_id,slot,quality) values($1,$2,$3,$4,1,2)`, [rec[1], A, rid[1], gone])
  await as(A, `insert into recommendations(id,owner_id,request_id,person_id,slot,quality) values($1,$2,$3,$4,2,2)`, [rec[2], A, rid[1], keep])
  for (const [i, r] of [rec[0], rec[1]].entries()) await as(A, `insert into drafts(id,owner_id,recommendation_id,channel,body,template_version) values($1,$2,$3,'whatsapp','Hello Musa','t1')`, [draft[i], A, r])
  const m = await merge(A, keep, gone)
  expect(await owners('recommendations', [rec[0], rec[2]])).toEqual({ [rec[0]]: keep, [rec[2]]: keep })
  expect((await own('select id from cue.drafts where id = any($1::uuid[])', [draft])).map((d: any) => d.id)).toEqual([draft[0]]) // where both were listed, the kept contact's place stands
  expect((await own('select status from cue.requests where id = any($1::uuid[])', [rid])).map((r: any) => r.status)).toEqual(['stale', 'stale'])
  await undo(A, m.merge)
  expect(await owners('recommendations', [rec[0], rec[2]])).toEqual({ [rec[0]]: gone, [rec[2]]: keep })
  expect((await own('select 1 from cue.drafts where id = $1', [draft[0]])).length).toBe(1)
})
