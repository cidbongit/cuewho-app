// Release 2A: how you met. A meeting is a `met` history line with an event, a place and a private note.
import { test, expect, beforeAll, afterAll } from 'vitest'
import { kit, A, B } from './kit.ts'

let k: any, ada: string
const TODAY = '2026-12-23', RANDOM = '00000000-0000-4000-8000-00000000dead'
const add = async (as: string, name: string, extra: any = {}) => (await k.call(as, 'POST', '/people', { body: { displayName: name, noticeRef: 'n', ...extra } })).json.data.id as string
const meet = (as: string, body: any, key?: string) => k.call(as, 'POST', '/meetings', { body, key })
const lines = async (as: string, pid: string) => (await k.call(as, 'GET', '/people/' + pid)).json.data.events as any[]
const count = async (table: string, where = 'true', params: unknown[] = []) => (await k.owner.query(`select count(*)::int n from cue.${table} where ${where}`, params))[0].n as number

beforeAll(async () => { k = await kit(); ada = await add('A', 'Ada Obi') }, 60_000)
afterAll(() => k.close())

test('a meeting is saved as a met line at noon in Lagos on its day, and reads back with its event, place and note', async () => {
  const r = await meet('A', { personId: ada, metOn: '2026-12-20', event: 'Lagos Creative Forum', venue: 'Eko Hotel, Lagos', note: 'We spoke after the panel about studio space.' })
  expect(r.status).toBe(201); expect(Object.keys(r.json.data).sort()).toEqual(['id', 'version'])
  const [line] = await lines('A', ada)
  expect(line).toMatchObject({ id: r.json.data.id, version: r.json.data.version, kind: 'met', happenedAt: '2026-12-20T11:00:00Z', summary: 'Lagos Creative Forum · Eko Hotel, Lagos',
    meeting: { event: 'Lagos Creative Forum', venue: 'Eko Hotel, Lagos', note: 'We spoke after the panel about studio space.' } })
  const listed = (await k.call('A', 'GET', '/events')).json.data.items.find((e: any) => e.id === line.id)
  expect(listed.meeting.note).toBe('We spoke after the panel about studio space.')
  // the note stays on the meeting: it never becomes a detail that could be matched
  expect(await count('facts', 'owner_id = $1', [A])).toBe(0)
})

test('only the date is needed; a meeting with nothing else is "Met in person"', async () => {
  const p = await add('A', 'Bola Ade'), r = await meet('A', { personId: p, metOn: TODAY })
  expect(r.status).toBe(201)
  expect((await lines('A', p))[0]).toMatchObject({ summary: 'Met in person', meeting: { event: '', venue: '', note: '' } })
})

test('a date after today, a missing date, a sensitive note and over-long text are refused, and nothing is written', async () => {
  const p = await add('A', 'Chidi Eze'), before = await count('events', 'owner_id = $1', [A])
  const bad = async (body: any) => { const r = await meet('A', { personId: p, metOn: TODAY, ...body }); return [r.status, r.json.error.code] }
  expect(await bad({ metOn: '2026-12-24' })).toEqual([422, 'E00'])
  expect(await bad({ metOn: undefined })).toEqual([422, 'E00'])
  expect(await bad({ metOn: '23/12/2026' })).toEqual([422, 'E00'])
  expect(await bad({ note: 'He told me about his cancer diagnosis.' })).toEqual([422, 'E11'])
  expect(await bad({ event: 'x'.repeat(161) })).toEqual([422, 'E00'])
  expect(await bad({ venue: 'x'.repeat(141) })).toEqual([422, 'E00'])
  expect(await bad({ note: 'x'.repeat(801) })).toEqual([422, 'E00'])
  expect(await count('events', 'owner_id = $1', [A])).toBe(before)
})

test('a meeting cannot be added to an archived person, another member\'s person or nobody', async () => {
  const p = await add('A', 'Dayo Fashola')
  await k.call('A', 'PATCH', '/people/' + p, { version: 1, body: { state: 'archived' } })
  expect((await meet('A', { personId: p, metOn: TODAY })).json.error.code).toBe('E07')
  const theirs = await meet('B', { personId: ada, metOn: TODAY }), none = await meet('B', { personId: RANDOM, metOn: TODAY })
  expect([theirs.status, theirs.json.error]).toEqual([none.status, none.json.error]); expect(theirs.status).toBe(404)
})

test('the same request sent twice writes one meeting', async () => {
  const p = await add('A', 'Efe Okoro'), key = crypto.randomUUID()
  const one = await meet('A', { personId: p, metOn: TODAY, event: 'Summit' }, key), two = await meet('A', { personId: p, metOn: TODAY, event: 'Summit' }, key)
  expect(two.json.data).toEqual(one.json.data); expect((await lines('A', p)).length).toBe(1)
})

test('an edit needs the current version, changes only what was sent, and moves the line with the date', async () => {
  const p = await add('A', 'Femi Alabi')
  const made = (await meet('A', { personId: p, metOn: '2026-12-01', event: 'Forum', venue: 'Abuja', note: 'First note' })).json.data
  const stale = await k.call('A', 'PATCH', '/meetings/' + made.id, { version: made.version + 5, body: { venue: 'Lagos' } })
  expect([stale.status, stale.json.error.code]).toEqual([412, 'E15'])
  const none = await k.call('A', 'PATCH', '/meetings/' + made.id, { version: made.version, body: {} })
  expect(none.status).toBe(422)
  const r = await k.call('A', 'PATCH', '/meetings/' + made.id, { version: made.version, body: { venue: 'Lagos', metOn: '2026-12-02' } })
  expect(r.status).toBe(200); expect(r.json.data.version).toBeGreaterThan(made.version)
  expect((await lines('A', p))[0]).toMatchObject({ version: r.json.data.version, happenedAt: '2026-12-02T11:00:00Z', summary: 'Forum · Lagos', meeting: { event: 'Forum', venue: 'Lagos', note: 'First note' } })
  const cleared = await k.call('A', 'PATCH', '/meetings/' + made.id, { version: r.json.data.version, body: { event: '', venue: '', note: '' } })
  expect((await lines('A', p))[0]).toMatchObject({ version: cleared.json.data.version, summary: 'Met in person', meeting: { event: '', venue: '', note: '' } })
  const future = await k.call('A', 'PATCH', '/meetings/' + made.id, { version: cleared.json.data.version, body: { metOn: '2027-01-01' } })
  expect(future.status).toBe(422)
})

test('a met line from before this release can be edited, which gives it its meeting; other history lines cannot', async () => {
  const p = await add('A', 'Gbenga Ojo')
  const old = (await k.call('A', 'POST', '/events', { body: { personId: p, kind: 'met', happenedAt: '2026-12-10T09:00:00Z', summary: 'Coffee at the hub' } })).json.data
  const spoke = (await k.call('A', 'POST', '/events', { body: { personId: p, kind: 'spoke', happenedAt: '2026-12-11T09:00:00Z', summary: 'Call' } })).json.data
  expect((await lines('A', p)).find((e: any) => e.id === old.id).meeting).toBeNull()
  const r = await k.call('A', 'PATCH', '/meetings/' + old.id, { version: old.version, body: { event: 'Coffee at the hub', venue: 'Yaba', note: 'Wants a demo' } })
  expect(r.status).toBe(200)
  expect((await lines('A', p)).find((e: any) => e.id === old.id)).toMatchObject({ happenedAt: '2026-12-10T09:00:00Z', summary: 'Coffee at the hub · Yaba', meeting: { event: 'Coffee at the hub', venue: 'Yaba', note: 'Wants a demo' } })
  const no = await k.call('A', 'PATCH', '/meetings/' + spoke.id, { version: spoke.version, body: { event: 'x' } })
  expect([no.status, no.json.error.code]).toEqual([404, 'E14'])
  expect(await count('meetings', 'id = $1', [spoke.id])).toBe(0)
})

test('another member cannot edit or delete a meeting, and gets the answer for a missing one', async () => {
  const [line] = await lines('A', ada)
  const edit = await k.call('B', 'PATCH', '/meetings/' + line.id, { version: line.version, body: { note: 'planted' } })
  const missing = await k.call('B', 'PATCH', '/meetings/' + RANDOM, { version: line.version, body: { note: 'planted' } })
  expect([edit.status, edit.json.error]).toEqual([missing.status, missing.json.error]); expect(edit.status).toBe(404)
  const del = await k.call('B', 'POST', '/erase', { body: { kind: 'meeting', id: line.id } })
  expect([del.status, del.json.error.code]).toEqual([404, 'E14'])
  expect((await lines('A', ada))[0].meeting.note).toBe('We spoke after the panel about studio space.')
  expect(JSON.stringify((await k.call('B', 'GET', '/events')).json)).not.toContain('studio space')
})

test('deleting a meeting answers with a receipt and removes the line and its note; the person stays', async () => {
  const p = await add('A', 'Hauwa Bello'), made = (await meet('A', { personId: p, metOn: TODAY, note: 'Private words' })).json.data
  const r = await k.call('A', 'POST', '/erase', { body: { kind: 'meeting', id: made.id } })
  expect(r.status).toBe(200); expect(r.json.data).toMatchObject({ kind: 'meeting', id: made.id }); expect(r.json.data.code).toMatch(/^[0-9A-F]{4}-[0-9A-F]{4}$/)
  expect(await lines('A', p)).toEqual([]); expect(await count('meetings', 'id = $1', [made.id])).toBe(0)
  expect((await k.call('A', 'GET', '/people/' + p)).status).toBe(200)
  expect(k.logs.every((l: any) => Object.keys(l).sort().join() === 'ms,route,status,traceId')).toBe(true)
})

test('a person keeps a website, a work address and where they came from; the source is set once', async () => {
  const p = await add('A', 'Ife Card', { website: 'example.org', workAddress: '12 Marina Road, Lagos', source: 'card' })
  const read = async () => (await k.call('A', 'GET', '/people/' + p)).json.data.person
  expect(await read()).toMatchObject({ website: 'example.org', workAddress: '12 Marina Road, Lagos', source: 'card' })
  expect((await k.call('A', 'GET', '/people/' + ada)).json.data.person).toMatchObject({ website: '', workAddress: '', source: 'typed' })
  const e = await k.call('A', 'PATCH', '/people/' + p, { version: 1, body: { website: 'example.com', workAddress: '', source: 'file' } })
  expect(e.status).toBe(200)
  expect(await read()).toMatchObject({ website: 'example.com', workAddress: '', source: 'card' })
  for (const body of [{ source: 'scraped' }, { website: 'x'.repeat(241) }, { workAddress: 'x'.repeat(241) }, { website: 'javascript:alert(1)' }, { website: 'data:text/html,x' }])
    expect((await k.call('A', 'POST', '/people', { body: { displayName: 'Bad ' + JSON.stringify(body).slice(0, 20), noticeRef: 'n', ...body } })).status).toBe(422)
})

// Repair 3 (after the Stage 2 review): a long line written before release 2A is not cut when it gets its meeting.
test('a long met line from before this release keeps all its words when it is edited: what does not fit the event goes to the note', async () => {
  const p = await add('A', 'Long Line Person'), long = 'Met at the Abuja infrastructure round table where we talked for an hour about the rail concession, the port access road, the dry dock financing and who to speak to at the ministry afterwards'
  expect(long.length).toBeGreaterThan(160)
  const make = async () => (await k.call('A', 'POST', '/events', { body: { personId: p, kind: 'met', happenedAt: '2026-12-10T09:00:00Z', summary: long } })).json.data
  const line = async (id: string) => (await lines('A', p)).find((e: any) => e.id === id)
  // edited: only the place is sent
  const one = await make()
  expect((await k.call('A', 'PATCH', '/meetings/' + one.id, { version: one.version, body: { venue: 'Transcorp Hilton' } })).status).toBe(200)
  expect((await line(one.id)).meeting).toEqual({ event: long.slice(0, 160), venue: 'Transcorp Hilton', note: long })
  // edited with a note of the member's own: both are kept
  const two = await make()
  expect((await k.call('A', 'PATCH', '/meetings/' + two.id, { version: two.version, body: { note: 'Call her in January.' } })).status).toBe(200)
  expect((await line(two.id)).meeting.note).toBe(long + '\nCall her in January.')
  // a note that would not fit beside the earlier words is refused, and nothing changes
  const three = await make(), r = await k.call('A', 'PATCH', '/meetings/' + three.id, { version: three.version, body: { note: 'x'.repeat(700) } })
  expect([r.status, r.json.error.code]).toEqual([422, 'E00']); expect((await line(three.id)).summary).toBe(long)
  // a short earlier line is as before: no note is made up
  const four = (await k.call('A', 'POST', '/events', { body: { personId: p, kind: 'met', happenedAt: '2026-12-10T09:00:00Z', summary: 'Coffee at the hub' } })).json.data
  await k.call('A', 'PATCH', '/meetings/' + four.id, { version: four.version, body: { venue: 'Yaba' } })
  expect((await line(four.id)).meeting).toEqual({ event: 'Coffee at the hub', venue: 'Yaba', note: '' })
})
