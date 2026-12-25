// Release 2D.2: putting two saved contacts together, and putting them back. Every rule is checked by calling the
// service directly, as someone bypassing the app would.
import { test, expect, beforeAll, afterAll } from 'vitest'
import { kit, A, B } from './kit.ts'
import * as pic from '../fixtures/pictures.ts'

let k: any
const ISO = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/, TODAY = '2026-12-23', RANDOM = '00000000-0000-4000-8000-00000000dead'
const b64 = (b: Uint8Array) => Buffer.from(b).toString('base64')
const code = (r: any) => [r.status, r.json.error?.code]
const add = async (as: string, body: any) => (await k.call(as, 'POST', '/people', { body: { noticeRef: 'n', keepSeparate: true, ...body } })).json.data.id as string
const read = async (as: string, pid: string) => (await k.call(as, 'GET', '/people/' + pid)).json.data
const note = async (as: string, pid: string, body: string) => (await k.call(as, 'POST', '/facts', { body: { personId: pid, kind: 'note', body, sourceKind: 'Conversation' } })).json.data.id as string
const P = (value: string, o: any = {}) => ({ value, label: 'mobile', whatsapp: false, main: false, ...o })
async function merge(as: string, keep: string, other: string, body: any = {}, o: { version?: number | null; otherVersion?: number; key?: string } = {}) {
  const version = o.version === undefined ? (await read(as, keep))?.person?.version : o.version
  const otherVersion = o.otherVersion ?? (await read(as, other))?.person?.version ?? 1
  return k.call(as, 'POST', `/people/${keep}/merge`, { version, key: o.key, body: { otherId: other, otherVersion, phones: [], emails: [], ...body } })
}
const undo = (as: string, mid: string, key?: string) => k.call(as, 'POST', `/merges/${mid}/undo`, { key })
const count = async (table: string, where = 'true', params: unknown[] = []) => (await k.owner.query(`select count(*)::int n from cue.${table} where ${where}`, params))[0].n as number

beforeAll(async () => { k = await kit(); await k.owner.query(`update cue.accounts set notice_version = 'founder-test-2027-05'`) }, 60_000)
afterAll(() => k.close())

test('two contacts become one: the kept contact has the chosen details and everything from both, and says it can be undone', async () => {
  const keep = await add('A', { displayName: 'Ada Obi', organisation: 'Old Co', phoneE164: '+2348030000001' })
  const other = await add('A', { displayName: 'Ada O.', organisation: 'New Co', roleTitle: 'Director', phones: [P('+2348030000002', { main: true, whatsapp: true })], emails: [{ value: 'ada@example.test', main: true }] })
  const n1 = await note('A', keep, 'kept note'), n2 = await note('A', other, 'other note')
  const met = (await k.call('A', 'POST', '/meetings', { body: { personId: other, metOn: TODAY, event: 'Forum', photo: { jpeg: b64(pic.baseline), consent: true } } })).json.data
  const r = await merge('A', keep, other, { displayName: 'Ada Obi', organisation: 'New Co', roleTitle: 'Director',
    phones: [P('+2348030000001', { main: true }), P('+2348030000002', { whatsapp: true, label: 'office' })], emails: [{ value: 'Ada@Example.test', main: true }] })
  expect(r.status).toBe(200)
  expect(r.json.data).toMatchObject({ id: keep }); expect(r.json.data.mergeId).toMatch(/^[0-9a-f-]{36}$/); expect(r.json.data.code).toMatch(/^[0-9A-F]{4}-[0-9A-F]{4}$/)
  const now = await read('A', keep)
  expect(now.person).toMatchObject({ displayName: 'Ada Obi', organisation: 'New Co', roleTitle: 'Director', phoneE164: '+2348030000001', email: 'ada@example.test' })
  expect(now.person.phones).toEqual([P('+2348030000001', { main: true }), P('+2348030000002', { whatsapp: true, label: 'office' })])
  expect(now.person.merges).toEqual([{ id: r.json.data.mergeId, name: 'Ada O.', mergedAt: expect.stringMatching(ISO), undoUntil: r.json.data.undoUntil }])
  expect(Date.parse(r.json.data.undoUntil) - Date.parse(now.person.merges[0].mergedAt)).toBe(30 * 86_400_000)
  expect(now.facts.map((f: any) => f.id).sort()).toEqual([n1, n2].sort())
  expect(now.events.find((e: any) => e.id === met.id)).toMatchObject({ personId: keep, photoId: met.photoId })
  expect(code(await k.call('A', 'GET', '/people/' + other))).toEqual([404, 'E14'])
  expect((await k.call('A', 'GET', '/people?limit=500')).json.data.items.find((p: any) => p.id === keep).merges).toHaveLength(1)
})

test('a merge that is not fully and properly asked for is refused, and nothing changes', async () => {
  const keep = await add('A', { displayName: 'Bola Ade' }), other = await add('A', { displayName: 'Bola A' }), n = await note('A', other, 'stays')
  const theirs = await add('B', { displayName: 'Not Yours' })
  expect(code(await merge('A', keep, other, {}, { version: null }))).toEqual([428, 'E15'])           // no version of the kept contact
  expect(code(await merge('A', keep, other, {}, { version: 9 }))).toEqual([412, 'E15'])
  expect(code(await merge('A', keep, other, {}, { otherVersion: 9 }))).toEqual([412, 'E15'])
  expect(code(await merge('A', keep, keep))).toEqual([422, 'E00'])
  expect(code(await merge('A', keep, RANDOM))).toEqual([404, 'E14']); expect(code(await merge('A', keep, theirs))).toEqual([404, 'E14'])
  expect(code(await merge('A', RANDOM, other, {}, { version: 1 }))).toEqual([404, 'E14'])
  for (const body of [{ otherVersion: 'one' }, { phones: undefined }, { emails: 'x' }, { phones: [P('08030000001')] }, { phones: [P('+2348030000001'), P('+2348030000001')] },
    { displayName: '' }, { displayName: 'x'.repeat(200) }, { tie: 9 }, { website: 'javascript:alert(1)' }, { state: 'archived' }, { email: 'a@example.test' }, { phoneE164: '+2348030000001' }, { noticeRef: 'changed' }])
    expect([JSON.stringify(body), ...code(await merge('A', keep, other, body))]).toEqual([JSON.stringify(body), 422, 'E00'])
  expect((await read('A', other)).facts.map((f: any) => f.id)).toEqual([n]); expect(await count('merges', 'keep_id = $1', [keep])).toBe(0)
})

test('another member cannot merge with, merge into, or undo what is not theirs, and is told only "not found"', async () => {
  const keep = await add('A', { displayName: 'Chidi Eze' }), other = await add('A', { displayName: 'Chidi E' }), own = await add('B', { displayName: 'Bee Own' }), own2 = await add('B', { displayName: 'Bee Two' })
  const mine = (await merge('A', keep, other)).json.data.mergeId
  const spare = await add('A', { displayName: 'Chidi Spare' })
  expect(code(await merge('B', own, spare, {}, { otherVersion: 1 }))).toEqual([404, 'E14'])
  expect(code(await merge('B', spare, own, {}, { version: 1 }))).toEqual([404, 'E14'])
  expect(code(await undo('B', mine))).toEqual([404, 'E14']); expect(code(await undo('B', RANDOM))).toEqual([404, 'E14']); expect(code(await undo('A', 'not-an-id'))).toEqual([404, 'E14'])
  expect((await read('B', own)).person.merges).toEqual([]); expect((await read('A', keep)).person.merges).toHaveLength(1)
  expect((await merge('B', own, own2)).status).toBe(200) // B's own merge is unaffected by any of it
})

test('an undo brings the other contact back with what came from it, once, and only within 30 days', async () => {
  const keep = await add('A', { displayName: 'Dayo Bello', city: 'Ibadan' }), other = await add('A', { displayName: 'Dayo B', city: 'Abuja', phoneE164: '+2348030000021' })
  const n = await note('A', other, 'came across')
  const m = (await merge('A', keep, other, { city: 'Abuja', phones: [P('+2348030000021', { main: true })] })).json.data
  const later = await note('A', keep, 'added after')
  const r = await undo('A', m.mergeId)
  expect(r.status).toBe(200); expect(r.json.data).toMatchObject({ keptId: keep, restoredId: other }); expect(r.json.data.code).toMatch(/^[0-9A-F]{4}-[0-9A-F]{4}$/)
  const back = await read('A', other), kept = await read('A', keep)
  expect(back.person).toMatchObject({ displayName: 'Dayo B', city: 'Abuja', phoneE164: '+2348030000021' }); expect(back.facts.map((f: any) => f.id)).toEqual([n])
  expect(kept.person).toMatchObject({ city: 'Ibadan', phoneE164: '', merges: [] }); expect(kept.facts.map((f: any) => f.id)).toEqual([later])
  expect(code(await undo('A', m.mergeId))).toEqual([404, 'E14'])
  // Past its 30 days a merge cannot be undone, and is no longer offered.
  const again = (await merge('A', keep, other)).json.data
  await k.owner.query(`update cue.merges set expires_at = now() - interval '1 second' where id = $1`, [again.mergeId]) // the database's own clock decides
  expect((await read('A', keep)).person.merges).toEqual([]); expect(code(await undo('A', again.mergeId))).toEqual([404, 'E14'])
  // Opening CueWho removes what is past its 30 days.
  expect(await count('merges', 'id = $1', [again.mergeId])).toBe(1)
  expect((await k.call('A', 'GET', '/account')).json.data.undoDays).toBe(30)
  expect(await count('merges', 'id = $1', [again.mergeId])).toBe(0)
})

test('a merge or an undo sent twice with the same key happens once', async () => {
  const keep = await add('A', { displayName: 'Efe Uwa' }), other = await add('A', { displayName: 'Efe U' }), key = crypto.randomUUID(), key2 = crypto.randomUUID()
  const version = (await read('A', keep)).person.version
  const first = await merge('A', keep, other, {}, { key, version, otherVersion: 1 }), second = await merge('A', keep, other, {}, { key, version, otherVersion: 1 })
  expect(second.json.data).toEqual(first.json.data); expect(await count('merges', 'keep_id = $1', [keep])).toBe(1)
  const u1 = await undo('A', first.json.data.mergeId, key2), u2 = await undo('A', first.json.data.mergeId, key2)
  expect(u2.json.data).toEqual(u1.json.data); expect(u1.status).toBe(200)
})

test('a picture set aside by a merge cannot be fetched, and comes back with an undo', async () => {
  const keep = await add('A', { displayName: 'Femi Ojo' }), other = await add('A', { displayName: 'Femi O' })
  const face = (p: string, picture: Uint8Array) => k.call('A', 'POST', `/people/${p}/photo`, { body: { jpeg: b64(picture), consent: true } })
  const kept = (await face(keep, pic.face)).json.data.id, aside = (await face(other, pic.faceDressed)).json.data.id
  const m = (await merge('A', keep, other)).json.data
  expect((await read('A', keep)).person.photoId).toBe(kept)
  expect(code(await k.call('A', 'GET', '/photos/' + aside))).toEqual([404, 'E14'])
  await undo('A', m.mergeId)
  expect((await read('A', other)).person.photoId).toBe(aside); expect((await k.call('A', 'GET', '/photos/' + aside)).status).toBe(200)
})

test('the export lists merges that can still be undone, with the other contact as it was, and counts contact photos', async () => {
  const keep = await add('A', { displayName: 'Gbenga Ali' }), other = await add('A', { displayName: 'Gbenga A', city: 'Enugu' })
  await k.call('A', 'POST', `/people/${keep}/photo`, { body: { jpeg: b64(pic.face), consent: true } })
  const m = (await merge('A', keep, other)).json.data
  const ticket = (await k.call('A', 'POST', '/export')).json.data.ticket, copy = (await k.call('A', 'GET', '/export/' + ticket)).json.data
  expect(copy.merges.find((x: any) => x.id === m.mergeId)).toMatchObject({ keptId: keep, mergedAt: expect.stringMatching(ISO), undoUntil: m.undoUntil, other: { displayName: 'Gbenga A', city: 'Enugu' } })
  expect(copy.photos.contacts).toBeGreaterThanOrEqual(1); expect(copy.readme).toMatch(/merges/)
  expect(JSON.stringify(copy)).not.toContain(b64(pic.face).slice(0, 60))
  const theirs = (await k.call('B', 'POST', '/export')).json.data.ticket
  expect(JSON.stringify((await k.call('B', 'GET', '/export/' + theirs)).json)).not.toContain(m.mergeId)
})

// Repair 1 after the Stage 2 independent review: the fault as a member met it, through the service.
test('undo gives the kept contact back the number and email that were unticked on the merge screen', async () => {
  const keep = await add('A', { displayName: 'Undo Keep', phoneE164: '+2348030000901', email: 'undo.keep@example.test' }), gone = await add('A', { displayName: 'Undo Gone', phoneE164: '+2348030000902' })
  const m = await merge('A', keep, gone, { phones: [P('+2348030000902', { main: true })], emails: [] })
  expect(m.status).toBe(200); expect((await read('A', keep)).person).toMatchObject({ phoneE164: '+2348030000902', email: '' })
  expect((await undo('A', m.json.data.mergeId)).status).toBe(200)
  const back = (await read('A', keep)).person
  expect(back).toMatchObject({ phoneE164: '+2348030000901', email: 'undo.keep@example.test' })
  expect(back.phones.map((n: any) => [n.value, n.main])).toEqual([['+2348030000901', true]]); expect(back.emails.map((n: any) => [n.value, n.main])).toEqual([['undo.keep@example.test', true]])
  expect((await read('A', gone)).person.phoneE164).toBe('+2348030000902')
})
