import { test, expect } from 'vitest'
import { LABELS, toMirror, toWire } from '../../web/src/map.js'

// The label lists the demo's screens use (taskNames, interactions, fact kinds, states, link types).
const DEMO = {
  task: ['Promise', 'Reconnect', 'Ask advice', 'Offer help', 'Request introduction', 'Share feedback', 'Collaborate', 'Thank', 'Check in'],
  event: ['Spoke', 'Met', 'Received', 'Reply', 'Attempted', 'Sent', 'Delivered', 'Skipped', 'Reopened', 'Snoozed', 'Rescheduled'],
  fact: ['Skill', 'Experience', 'Interest', 'Role', 'Offer', 'Private note'],
  state: ['Active', 'Archived', 'Do not contact'],
  link: ['Can introduce', 'Introduced before', 'Worked with', 'Other'],
  status: ['Open', 'Done', 'Skipped'], side: ['Mine', 'Theirs'],
}
test.each(Object.entries(DEMO))('every %s label the screens use maps to the service and back', (...args: any[]) => {
  const [kind, labels] = args
  for (const label of labels) { const wire = toWire(kind, label); expect(wire).toMatch(/^[a-z_]+$/); expect((LABELS as any)[kind][wire]).toBe(label) }
})
test('an unknown label is an error, not a silent blank', () => { expect(() => toWire('task', 'Gossip')).toThrow() })
test('a person row becomes the shape the screens read', () => {
  expect(toMirror('person', { id: 'p1', version: 3, displayName: 'Ada Obi', organisation: 'Hub', roleTitle: 'Producer', city: 'Abuja', email: '', phoneE164: '+2348030000000', relationship: '', tie: 2, metAt: 'Film Forum', noticeRef: 'n', state: 'blocked', createdAt: '2026-12-23T10:00:00Z' }))
    .toMatchObject({ id: 'p1', v: 3, name: 'Ada Obi', org: 'Hub', role: 'Producer', city: 'Abuja', phone: '+2348030000000', tie: 2, place: 'Film Forum', state: 'Do not contact' })
})
test('a task row becomes the shape the screens read', () => {
  expect(toMirror('task', { id: 't1', version: 2, personId: 'p1', direction: 'theirs', action: 'request_intro', summary: 'Intro to Tunde', tags: ['mentoring'], dueOn: null, snoozedUntil: '2026-12-30', status: 'open', outcome: '', createdAt: '2026-12-23T10:00:00Z' }))
    .toMatchObject({ id: 't1', v: 2, pid: 'p1', side: 'Theirs', type: 'Request introduction', summary: 'Intro to Tunde', due: '', snooze: '2026-12-30', status: 'Open', tags: ['mentoring'] })
})
test('an event is dated by the Lagos day and a meeting shows under how you met', () => {
  const e = toMirror('event', { id: 'e1', version: 1, personId: 'p1', taskId: null, kind: 'met', happenedAt: '2026-12-22T23:30:00Z', summary: 'Film Forum · Abuja', referenceId: null })
  expect(e).toMatchObject({ id: 'e1', pid: 'p1', kind: 'Met', date: '2026-12-23', summary: 'Film Forum · Abuja', task: '', ref: '', memory: true, event: 'Film Forum · Abuja' })
})
test('evidence keeps its private-by-default flags', () => {
  expect(toMirror('fact', { id: 'f1', version: 1, personId: 'p1', kind: 'note', body: 'Prefers calls', sourceKind: 'typed', sourceRef: '', provenance: 'entered', observedOn: '2026-12-20', tags: [], searchable: false, disputed: false }))
    .toMatchObject({ id: 'f1', version: 1, pid: 'p1', kind: 'Private note', body: 'Prefers calls', date: '2026-12-20', match: false, proof: 'Entered', disputed: false })
})

// Release 2A
test('a person carries a website, a work address and where they came from', () => {
  const row = { id: 'p', version: 2, displayName: 'Ife Card', organisation: '', roleTitle: '', city: '', email: '', phoneE164: '', tie: 1, metAt: '', noticeRef: 'n', state: 'active', createdAt: '2026-12-23T10:00:00Z' }
  expect(toMirror('person', { ...row, website: 'example.org', workAddress: '12 Marina Road', source: 'card' })).toMatchObject({ website: 'example.org', address: '12 Marina Road', entrySource: 'Business card' })
  for (const source of ['typed', 'phone', 'file']) expect((toMirror('person', { ...row, website: '', workAddress: '', source }) as any).entrySource).toBe(source === 'typed' ? 'Manual' : source === 'phone' ? 'Phone contact' : 'Connections file')
})
test('a meeting reads its event, place and note from the service, with the line\'s version', () => {
  const line = { id: 'e', version: 3, personId: 'p', taskId: null, requestId: null, kind: 'met', happenedAt: '2026-12-20T11:00:00Z', summary: 'Forum · Eko Hotel', referenceId: null }
  expect(toMirror('event', { ...line, meeting: { event: 'Forum', venue: 'Eko Hotel', note: 'Spoke after the panel' } }))
    .toMatchObject({ id: 'e', v: 3, pid: 'p', kind: 'Met', date: '2026-12-20', memory: true, event: 'Forum', venue: 'Eko Hotel', note: 'Spoke after the panel', summary: 'Forum · Eko Hotel' })
  // a met line from before release 2A: what was written shows as the event, as it did then
  expect(toMirror('event', { ...line, summary: 'Coffee at the hub', meeting: null })).toMatchObject({ memory: true, event: 'Coffee at the hub', venue: '', note: '' })
  expect(toMirror('event', { ...line, summary: 'Met in person', meeting: null })).toMatchObject({ memory: true, event: '', venue: '' })
  expect((toMirror('event', { ...line, kind: 'spoke', meeting: null }) as any).memory).toBeUndefined()
})

// Release 2B
test('a meeting carries the id of its selfie, and a person the ids of their kept card pictures; never the pictures', () => {
  const line = { id: 'e1', version: 2, personId: 'p1', kind: 'met', happenedAt: '2026-12-20T11:00:00Z', summary: 'Forum', meeting: { event: 'Forum', venue: '', note: '' } }
  expect(toMirror('event', { ...line, photoId: 'f1' })).toMatchObject({ photoId: 'f1' })
  expect(toMirror('event', { ...line, photoId: null })).toMatchObject({ photoId: '' })
  expect((toMirror('event', { ...line, kind: 'spoke' }) as any).photoId).toBeUndefined()
  const row = { id: 'p1', version: 1, displayName: 'Ada', state: 'active', createdAt: '2026-12-20T11:00:00Z', tie: 1 }
  expect((toMirror('person', { ...row, cards: [{ id: 'c1', side: 1 }] }) as any).cards).toEqual([{ id: 'c1', side: 1 }])
  expect((toMirror('person', row) as any).cards).toEqual([])
})
// Release 2D.1
test('a person carries all their numbers and emails; one from before this release shows its single number as the main one', () => {
  const row = { id: 'p1', version: 1, displayName: 'Ada', state: 'active', createdAt: '2026-12-20T11:00:00Z', tie: 1, phoneE164: '+2348030000001', email: 'ada@example.test' }
  const full: any = toMirror('person', { ...row, phones: [{ value: '+2348030000001', label: 'mobile', whatsapp: true, main: true }, { value: '+2348030000002', label: 'office', whatsapp: false, main: false }], emails: [{ value: 'ada@example.test', main: true }] })
  expect(full.phones).toHaveLength(2); expect(full.phones[0]).toEqual({ value: '+2348030000001', label: 'mobile', whatsapp: true, main: true }); expect(full.phone).toBe('+2348030000001')
  const old: any = toMirror('person', row)
  expect(old.phones).toEqual([{ value: '+2348030000001', label: 'mobile', whatsapp: false, main: true }]); expect(old.emails).toEqual([{ value: 'ada@example.test', main: true }])
  expect((toMirror('person', { ...row, phoneE164: '', email: '' }) as any).phones).toEqual([])
})

test('a person carries their contact photo and the merges that can still be undone', async () => {
  const { toMirror } = await import('../../web/src/map.js')
  const row = { id: 'p', version: 1, displayName: 'Ada', state: 'active', createdAt: '2026-12-24T10:00:00Z', photoId: 'ph', merges: [{ id: 'm', name: 'Ada O.', mergedAt: '2026-12-24T10:00:00Z', undoUntil: '2027-01-23T10:00:00Z' }] }
  expect(toMirror('person', row)).toMatchObject({ photoId: 'ph', merges: [{ id: 'm', name: 'Ada O.', at: '2026-12-24T10:00:00Z', until: '2027-01-23T10:00:00Z' }] })
  expect(toMirror('person', { ...row, photoId: null, merges: undefined })).toMatchObject({ photoId: '', merges: [] }) // a service from before release 2D.2
})

test('a person carries their other cards in the screens’ own words', async () => {
  const { toMirror } = await import('../../web/src/map.js')
  const row = { id: 'p', version: 1, displayName: 'Ngozi', state: 'active', createdAt: '2026-12-24T10:00:00Z', otherCards: [{ id: 'k1', roleTitle: 'Founder', organisation: 'Brightfield Farms', website: 'brightfield.example', workAddress: '4 Ring Road', city: 'Ibadan', phones: ['+2348005550177'], emails: ['n@brightfield.example'] }] }
  expect((toMirror('person', row) as any).others).toEqual([{ id: 'k1', role: 'Founder', org: 'Brightfield Farms', website: 'brightfield.example', address: '4 Ring Road', city: 'Ibadan', phones: ['+2348005550177'], emails: ['n@brightfield.example'] }])
  expect((toMirror('person', { ...row, otherCards: undefined }) as any).others).toEqual([]) // a service from before release 2E.3
})
