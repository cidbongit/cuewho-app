// Repair 5, second batch (after the Stage 2 review): minor findings in the service. Each test is one of them, made by
// calling the service directly. Invented people.
import { test, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { kit, A } from './kit.ts'
import * as pic from '../fixtures/pictures.ts'

let k: any
const code = (r: any) => [r.status, r.json?.error?.code]
const add = async (as: string, name: string, extra: any = {}) => (await k.call(as, 'POST', '/people', { body: { displayName: name, noticeRef: 'n', keepSeparate: true, ...extra } })).json.data as { id: string; version: number }
const read = async (as: string, pid: string) => (await k.call(as, 'GET', '/people/' + pid)).json.data
const account = async (as: string) => (await k.call(as, 'GET', '/account')).json.data
const b64 = (b: Uint8Array) => Buffer.from(b).toString('base64')

beforeAll(async () => { k = await kit() }, 60_000)
afterAll(() => k.close())
beforeEach(async () => { await k.owner.query(`update cue.accounts set photos = true, notice_version = 'founder-test-2027-04'`); await k.owner.query(`delete from cue.operations where command like 'photos.%' or command = 'export.create'`) })

test('text holding a character that cannot be kept is refused plainly, not with a server error; ordinary line breaks are fine', async () => {
  for (const [what, name] of [['a NUL character', 'Ada\u0000Obi'], ['half of a character pair', 'Ada \ud83d'], ['a bell character', 'Ada\u0007 Obi'], ['a next-line control', 'Ada\u0085Obi'], ['a delete character', 'Ada\u007fObi']] as const)
    expect([what, ...code(await k.call('A', 'POST', '/people', { body: { displayName: name, noticeRef: 'n' } }))]).toEqual([what, 422, 'E00'])
  const p = await add('A', 'Clean Text')
  expect(code(await k.call('A', 'PATCH', '/people/' + p.id, { version: p.version, body: { website: 'exam\u0085ple.org' } }))).toEqual([422, 'E00'])
  expect(code(await k.call('A', 'POST', '/facts', { body: { personId: p.id, kind: 'note', body: 'nested\u0000', sourceKind: 'Conversation', tags: ['a\u0000b'] } }))).toEqual([422, 'E00'])
  const ok = await k.call('A', 'POST', '/facts', { body: { personId: p.id, kind: 'note', body: 'line one\nline two\twith a tab', sourceKind: 'Conversation' } })
  expect(ok.status).toBe(201)
  expect((await read('A', p.id)).facts[0].body).toBe('line one\nline two\twith a tab')
})
test('an address that is not properly written answers "not found", not a server error', async () => {
  for (const path of ['/people/%E0%A4%A', '/people/%', '/photos/%ZZ', '/merges/%E0/undo'])
    expect([path, ...code(await k.call('A', path.endsWith('undo') ? 'POST' : 'GET', path))]).toEqual([path, 404, 'E14'])
})
test('the same card id sent twice is refused plainly, for a contact’s cards and for the member’s own', async () => {
  const p = await add('A', 'Twice Cards'), same = '11111111-1111-4111-8111-111111111111'
  expect(code(await k.call('A', 'PATCH', '/people/' + p.id, { version: p.version, body: { otherCards: [{ id: same, organisation: 'One' }, { id: same, organisation: 'Two' }] } }))).toEqual([422, 'E00'])
  const mine = (o: string) => ({ id: same, displayName: 'N', organisation: o, colour: 'violet' })
  expect(code(await k.call('A', 'POST', '/account/cards', { version: (await account('A')).version, body: { cards: [mine('One'), mine('Two')] } }))).toEqual([422, 'E00'])
})
test('a member whose own role or organisation has a health word can save their card; an identity number is still refused', async () => {
  const save = async (card: any) => k.call('A', 'POST', '/account/cards', { version: (await account('A')).version, body: { cards: [{ displayName: 'Dr Ngozi Adeyemi', colour: 'violet', ...card }] } })
  expect((await save({ roleTitle: 'Consultant Oncologist', organisation: 'Abuja Diabetes and Cancer Centre', label: 'Clinic' })).status).toBe(200)
  expect((await account('A')).cards[0]).toMatchObject({ roleTitle: 'Consultant Oncologist', organisation: 'Abuja Diabetes and Cancer Centre' })
  expect(code(await save({ organisation: 'NIN 12345678901' }))).toEqual([422, 'E11'])
  // a contact's details are another person's: the rule there is unchanged
  expect(code(await k.call('A', 'POST', '/people', { body: { displayName: 'Someone Else', noticeRef: 'n', organisation: 'Abuja Diabetes and Cancer Centre' } }))).toEqual([422, 'E11'])
})
test('the export holds everything CueWho keeps: the card colour and the notice accepted, and for a merge the kept contact as it was, the numbers it dropped and the routes taken out', async () => {
  await k.call('A', 'PATCH', '/account', { version: (await account('A')).version, body: { cardColour: 'green' } })
  const keep = await add('A', 'Export Keep', { organisation: 'Before Co', phoneE164: '+2348030000701', relationship: 'Client' }), gone = await add('A', 'Export Gone', { organisation: 'Other Co', phoneE164: '+2348030000702', tie: 2 })
  const third = await add('A', 'Export Third')
  for (const via of [keep.id, gone.id]) await k.call('A', 'POST', '/links', { body: { viaId: via, targetId: third.id, relation: 'can_introduce', sourceNote: via === gone.id ? 'route note of the other' : 'route note of the kept', observedOn: '2026-12-01' } })
  const m = await k.call('A', 'POST', '/people/' + keep.id + '/merge', { version: (await read('A', keep.id)).person.version, body: { otherId: gone.id, otherVersion: (await read('A', gone.id)).person.version, organisation: 'Other Co', phones: [{ value: '+2348030000702', main: true }], emails: [] } })
  expect(m.status).toBe(200)
  const t = (await k.call('A', 'POST', '/export')).json.data.ticket, d = (await k.call('A', 'GET', '/export/' + t)).json.data
  expect(d.account).toMatchObject({ displayName: 'Founder A', cardColour: 'green', noticeVersion: 'founder-test-2027-04', photos: true }); expect(d.account.noticeAcceptedAt).toMatch(/^\d{4}-\d\d-\d\dT/)
  const row = d.merges.find((x: any) => x.id === m.json.data.mergeId)
  expect(row.other).toMatchObject({ displayName: 'Export Gone', organisation: 'Other Co', tie: 2, state: 'active' })
  expect(row.kept).toMatchObject({ displayName: 'Export Keep', organisation: 'Before Co', relationship: 'Client' })           // what the merge replaced is still held, so it is in the export
  expect(row.kept.numbersAndEmails.map((n: any) => n.value)).toEqual(['+2348030000701'])
  expect(row.routesTakenOut).toEqual([{ viaId: gone.id, targetId: third.id, relation: 'can_introduce', note: 'route note of the other' }])
  expect(d.readme).toMatch(/kept/)
})
test('nothing new is added to an archived contact: no selfie on their meeting, no other card', async () => {
  const p = await add('A', 'Archived Person')
  const mt = (await k.call('A', 'POST', '/meetings', { body: { personId: p.id, metOn: '2026-12-20', event: 'Forum' } })).json.data
  const v = (await read('A', p.id)).person.version
  const off = await k.call('A', 'PATCH', '/people/' + p.id, { version: v, body: { state: 'archived' } }); expect(off.status).toBe(200)
  expect(code(await k.call('A', 'POST', `/meetings/${mt.id}/photo`, { body: { jpeg: b64(pic.baseline), consent: true } }))).toEqual([422, 'E07'])
  expect(code(await k.call('A', 'PATCH', '/people/' + p.id, { version: off.json.data.version, body: { otherCards: [{ organisation: 'New Co' }] } }))).toEqual([422, 'E07'])
  // made active again in the same save, the card is taken; and the selfie then
  const on = await k.call('A', 'PATCH', '/people/' + p.id, { version: off.json.data.version, body: { state: 'active', otherCards: [{ organisation: 'New Co' }] } }); expect(on.status).toBe(200)
  expect((await k.call('A', 'POST', `/meetings/${mt.id}/photo`, { body: { jpeg: b64(pic.baseline), consent: true } })).status).toBe(201)
})
test('a member still on an earlier notice must accept the current one before another card is kept for a contact or two contacts are merged; the rest works as before', async () => {
  const p = await add('A', 'Notice Keep'), q = await add('A', 'Notice Gone')
  await k.owner.query(`update cue.accounts set notice_version = 'founder-test-2027-01' where id = $1`, [A])
  expect(code(await k.call('A', 'PATCH', '/people/' + p.id, { version: p.version, body: { otherCards: [{ organisation: 'Second Co' }] } }))).toEqual([409, 'E19'])
  expect(code(await k.call('A', 'POST', '/people/' + p.id + '/merge', { version: p.version, body: { otherId: q.id, otherVersion: q.version, phones: [], emails: [] } }))).toEqual([409, 'E19'])
  expect((await k.call('A', 'PATCH', '/people/' + p.id, { version: p.version, body: { city: 'Lagos' } })).status).toBe(200)          // an ordinary edit is not held up
  await k.owner.query(`update cue.accounts set notice_version = 'founder-test-2027-04' where id = $1`, [A])
  const v = (await read('A', p.id)).person.version
  expect((await k.call('A', 'POST', '/people/' + p.id + '/merge', { version: v, body: { otherId: q.id, otherVersion: q.version, phones: [], emails: [] } })).status).toBe(200)
})
