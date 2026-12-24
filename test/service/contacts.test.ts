// Release 2D.1: several phone numbers and emails for one person, with a kind, a WhatsApp mark and one main; and the
// member's card colour. Every rule is checked by calling the service directly.
import { test, expect, beforeAll, afterAll } from 'vitest'
import { kit, A, B } from './kit.ts'

let k: any
const read = async (as: string, pid: string) => (await k.call(as, 'GET', '/people/' + pid)).json.data.person
const make = async (as: string, body: any) => k.call(as, 'POST', '/people', { body: { noticeRef: 'n', ...body } })
const edit = async (as: string, pid: string, body: any, version?: number) => k.call(as, 'PATCH', '/people/' + pid, { body, version: version ?? (await read(as, pid)).version })
const code = (r: any) => [r.status, r.json.error?.code]
const count = async (where = 'true', params: unknown[] = []) => (await k.owner.query(`select count(*)::int n from cue.contact_points where ${where}`, params))[0].n as number
const P = (value: string, o: any = {}) => ({ value, label: 'mobile', whatsapp: false, main: false, ...o })

beforeAll(async () => { k = await kit() }, 60_000)
afterAll(() => k.close())

test('a person is saved with several numbers and emails; the main ones lead, and stay where the main number and email always were', async () => {
  const r = await make('A', { displayName: 'Ada Obi', phones: [P('+2348030000002', { label: 'office' }), P('+2348030000001', { main: true, whatsapp: true }), P('+14045550103', { label: 'other' })],
    emails: [{ value: 'Ada@Example.test', main: true }, { value: 'office@example.test' }] })
  expect(r.status).toBe(201)
  const p = await read('A', r.json.data.id)
  expect(p.phones).toEqual([{ value: '+2348030000001', label: 'mobile', whatsapp: true, main: true }, { value: '+2348030000002', label: 'office', whatsapp: false, main: false }, { value: '+14045550103', label: 'other', whatsapp: false, main: false }])
  expect(p.emails).toEqual([{ value: 'ada@example.test', main: true }, { value: 'office@example.test', main: false }])
  expect([p.phoneE164, p.email]).toEqual(['+2348030000001', 'ada@example.test'])
  expect((await k.call('A', 'GET', '/people?limit=500')).json.data.items.find((x: any) => x.id === p.id).phones).toHaveLength(3)
})
test('with no main marked the first is the main; kinds default to mobile', async () => {
  const r = await make('A', { displayName: 'Bola Ade', phones: [{ value: '+2348030000011' }, { value: '+2348030000012', whatsapp: true }], emails: [{ value: 'bola@example.test' }] })
  const p = await read('A', r.json.data.id)
  expect(p.phones).toEqual([{ value: '+2348030000011', label: 'mobile', whatsapp: false, main: true }, { value: '+2348030000012', label: 'mobile', whatsapp: true, main: false }])
  expect(p.emails).toEqual([{ value: 'bola@example.test', main: true }]); expect(p.phoneE164).toBe('+2348030000011')
})
test('what is not a proper list of numbers or emails is refused and nothing is saved', async () => {
  const before = await count()
  const seven = Array.from({ length: 7 }, (_, i) => P('+234803000002' + i)), five = Array.from({ length: 5 }, (_, i) => ({ value: `a${i}@example.test` }))
  for (const body of [{ phones: seven }, { emails: five }, { phones: [P('08030000001')] }, { phones: [P('+2348030000001', { label: 'fax' })] }, { phones: [P('+2348030000001', { whatsapp: 'yes' })] },
    { phones: [P('+2348030000001', { main: true }), P('+2348030000002', { main: true })] }, { phones: [P('+2348030000001'), P('+2348030000001')] }, { phones: 'x' }, { phones: [null] }, { phones: [{}] },
    { emails: [{ value: 'nope' }] }, { emails: [{ value: 'a@example.test' }, { value: 'A@example.test' }] }, { emails: [{ value: 'a@example.test', main: true }, { value: 'b@example.test', main: true }] }, { emails: {} }])
    expect([JSON.stringify(body).slice(0, 40), ...code(await make('A', { displayName: 'Nobody Here', keepSeparate: true, ...body }))]).toEqual([JSON.stringify(body).slice(0, 40), 422, 'E00'])
  expect(await count()).toBe(before)
  expect((await k.call('A', 'GET', '/people?limit=500')).json.data.items.filter((x: any) => /^Nobody/.test(x.displayName))).toEqual([]) // the person was not left behind either
})
test('an edit replaces the whole list, needs the version the screen holds, and moves the version once', async () => {
  const id = (await make('A', { displayName: 'Chidi Eze', phones: [P('+2348030000031', { main: true }), P('+2348030000032')] })).json.data.id
  const was = await read('A', id)
  expect(code(await k.call('A', 'PATCH', '/people/' + id, { body: { phones: [P('+2348030000033', { main: true })] } }))).toEqual([428, 'E15'])
  expect(code(await edit('A', id, { phones: [P('+2348030000033', { main: true })] }, was.version + 5))).toEqual([412, 'E15'])
  const r = await edit('A', id, { phones: [P('+2348030000033', { main: true, label: 'home' }), P('+2348030000031', { whatsapp: true })], emails: [{ value: 'chidi@example.test' }] }, was.version)
  expect(r.status).toBe(200)
  const now = await read('A', id)
  expect(now.version).toBe(r.json.data.version); expect(now.version).toBe(was.version + 1)
  expect(now.phones.map((x: any) => [x.value, x.label, x.whatsapp, x.main])).toEqual([['+2348030000033', 'home', false, true], ['+2348030000031', 'mobile', true, false]])
  expect([now.phoneE164, now.email]).toEqual(['+2348030000033', 'chidi@example.test'])
  // an empty list removes them all
  await edit('A', id, { phones: [], emails: [] }); const none = await read('A', id)
  expect([none.phones, none.emails, none.phoneE164, none.email]).toEqual([[], [], '', ''])
})
test('the older way of sending one number or one email still works, and keeps the other numbers', async () => {
  const id = (await make('A', { displayName: 'Dayo Bello', phoneE164: '+2348030000041', email: 'dayo@example.test' })).json.data.id
  let p = await read('A', id)
  expect(p.phones).toEqual([{ value: '+2348030000041', label: 'mobile', whatsapp: false, main: true }]); expect(p.emails).toEqual([{ value: 'dayo@example.test', main: true }])
  await edit('A', id, { phones: [P('+2348030000041', { main: true }), P('+2348030000042', { label: 'office', whatsapp: true })] })
  await edit('A', id, { phoneE164: '+2348030000043' }); p = await read('A', id) // a new main number: the old main is replaced, the office line stays
  expect(p.phones.map((x: any) => [x.value, x.main])).toEqual([['+2348030000043', true], ['+2348030000042', false]]); expect(p.phoneE164).toBe('+2348030000043')
  await edit('A', id, { phoneE164: '+2348030000042' }); p = await read('A', id) // naming a number already held makes it the main one
  expect(p.phones.map((x: any) => [x.value, x.label, x.whatsapp, x.main])).toEqual([['+2348030000042', 'office', true, true], ['+2348030000043', 'mobile', false, false]])
  await edit('A', id, { phoneE164: '' }); p = await read('A', id) // clearing the main number promotes the next
  expect(p.phones.map((x: any) => [x.value, x.main])).toEqual([['+2348030000043', true]]); expect(p.phoneE164).toBe('+2348030000043')
  await edit('A', id, { email: '' }); p = await read('A', id); expect([p.emails, p.email]).toEqual([[], ''])
  await edit('A', id, { city: 'Abuja' }); p = await read('A', id); expect(p.phones).toHaveLength(1) // an edit that says nothing about numbers leaves them alone
})
test('another member cannot read or change a person’s numbers', async () => {
  const id = (await make('A', { displayName: 'Efe Okoro', phones: [P('+2348030000051', { main: true })] })).json.data.id
  expect(code(await k.call('B', 'GET', '/people/' + id))).toEqual([404, 'E14'])
  expect(code(await k.call('B', 'PATCH', '/people/' + id, { body: { phones: [] }, version: 1 }))).toEqual([404, 'E14'])
  expect(JSON.stringify((await k.call('B', 'GET', '/people?limit=500')).json)).not.toContain('+2348030000051')
  expect((await read('A', id)).phones).toHaveLength(1)
})
test('a quick capture can carry the numbers of the person it creates', async () => {
  const r = await k.call('A', 'POST', '/capture', { body: { sourceKind: 'typed', person: { displayName: 'Femi Kuti', noticeRef: 'n', phones: [P('+2348030000061', { main: true }), P('+2348030000062')] }, task: { direction: 'mine', action: 'promise', summary: 'Send the brief', dueOn: '2026-12-30' } } })
  expect(r.status).toBe(201); expect((await read('A', r.json.data.person.id)).phones).toHaveLength(2)
})
test('the export carries every number and email', async () => {
  const out = await k.call('A', 'GET', '/export/' + (await k.call('A', 'POST', '/export', {})).json.data.ticket)
  const ada = out.json.data.people.find((p: any) => p.displayName === 'Ada Obi')
  expect(ada.phones).toHaveLength(3); expect(ada.emails).toHaveLength(2)
})
test('the member’s card colour is violet until they choose one of the five', async () => {
  expect((await k.call('A', 'GET', '/account')).json.data.cardColour).toBe('violet')
  const a = (await k.call('A', 'GET', '/account')).json.data
  const r = await k.call('A', 'PATCH', '/account', { body: { cardColour: 'green' }, version: a.version })
  expect(r.status).toBe(200); expect((await k.call('A', 'GET', '/account')).json.data.cardColour).toBe('green')
  expect(code(await k.call('A', 'PATCH', '/account', { body: { cardColour: 'pink' }, version: r.json.data.version }))).toEqual([422, 'E00'])
  expect((await k.call('B', 'GET', '/account')).json.data.cardColour).toBe('violet')
})
