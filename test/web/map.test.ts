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
