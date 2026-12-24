import { test, expect } from 'vitest'
import { plan } from '../../web/src/plan.js'

const empty = (): any => ({ user: { name: 'Felix', remind: true, v: 1 }, people: [], facts: [], links: [], tasks: [], events: [], projects: [], runs: [], intros: [] })
const ada = { id: 'P', v: 4, name: 'Ada Obi', city: 'Abuja', role: '', org: '', place: '', tie: 1, state: 'Active', email: '', phone: '' }
const task = { id: 'T', v: 2, pid: 'P', summary: 'Send the rate card', side: 'Mine', type: 'Promise', status: 'Open', due: '2026-12-25', snooze: '', tags: [], outcome: '' }
const base = (): any => ({ ...empty(), people: [{ ...ada }], tasks: [{ ...task }] })
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x))
const steps = (b: any, a: any, o = {}) => plan(b, a, o).steps.map((s: any) => ({ m: s.method, p: s.path.join(''), b: s.body, v: s.version, makes: s.makes }))

test('nothing changed means nothing to send', () => { expect(plan(base(), base(), {}).steps).toEqual([]) })

test('a quick capture with a new person and a promise is one atomic request', () => {
  const a = base(); a.people.push({ id: 'n1', name: 'Kemi Ade', city: '', role: '', org: '', place: '', tie: 1, state: 'Active' } as any)
  a.tasks.push({ id: 'n2', pid: 'n1', summary: 'Send samples', side: 'Mine', type: 'Promise', status: 'Open', due: '2026-12-25', snooze: '', tags: ['beverage'] } as any)
  const s = steps(base(), a)
  expect(s.length).toBe(1)
  expect(s[0]).toMatchObject({ m: 'POST', p: '/capture', makes: { person: 'n1', task: 'n2' } })
  expect(s[0].b).toMatchObject({ sourceKind: 'typed', person: { displayName: 'Kemi Ade', tie: 1 }, task: { direction: 'mine', action: 'promise', summary: 'Send samples', dueOn: '2026-12-25', tags: ['beverage'] } })
  expect(s[0].b.person.noticeRef).toBeTruthy(); expect(s[0].b.personId).toBeUndefined()
  expect(plan(base(), a, {}).touched).toEqual(['n1'])
})
test('a second person with a name already in the network is sent as a deliberate separate record', () => {
  const a = base(); a.people.push({ id: 'n', name: ' ada  OBI ', tie: 1, state: 'Active' } as any)
  expect(steps(base(), a)[0].b).toMatchObject({ displayName: ' ada  OBI ', keepSeparate: true })
  const c = base(); c.people.push({ id: 'n', name: 'Someone Else', tie: 1, state: 'Active' } as any)
  expect(steps(base(), c)[0].b.keepSeparate).toBeUndefined()
})
test('a pasted message is marked as pasted', () => {
  const a = base(); a.facts.push({ id: 'f', pid: 'P', body: 'Send me the rate card', kind: 'Private note', date: '2026-12-23', tags: [], match: false } as any)
  expect(steps(base(), a, { source: 'pasted' })[0].b).toMatchObject({ sourceKind: 'pasted', personId: 'P', fact: { body: 'Send me the rate card', observedOn: '2026-12-23' } })
})
test('a reviewed note with a meeting, a confirmed offer and a promise keeps every part', () => {
  const a = base(); a.people.push({ id: 'n1', name: 'Amina Bello', tie: 1, state: 'Active' } as any)
  a.events.push({ id: 'e', pid: 'n1', kind: 'Met', date: '2026-12-22', event: 'Education Forum', venue: 'Abuja', summary: 'Education Forum · Abuja', note: 'She manages sponsorships', memory: true } as any)
  a.facts.push({ id: 'f', pid: 'n1', body: 'Offered to review our pilot budget', kind: 'Offer', date: '2026-12-22', tags: ['sponsorship review'], match: true } as any)
  a.tasks.push({ id: 't', pid: 'n1', summary: 'Send the concept note', side: 'Mine', type: 'Promise', status: 'Open', due: '2026-12-25', tags: [] } as any)
  const s = steps(base(), a)
  // since release 2A the meeting is saved as a meeting, and its note stays on it (it used to become a private note)
  expect(s.map(x => x.m + ' ' + x.p)).toEqual(['POST /capture', 'POST /facts', 'PATCH /facts/f', 'POST /meetings'])
  expect(s[0].b).toMatchObject({ person: { displayName: 'Amina Bello' }, task: { summary: 'Send the concept note' } })
  expect(s[0].b.event).toBeUndefined(); expect(s[0].b.fact).toBeUndefined()
  expect(s[3]).toMatchObject({ b: { personId: 'n1', metOn: '2026-12-22', event: 'Education Forum', venue: 'Abuja', note: 'She manages sponsorships' }, makes: { self: 'e' } })
  expect(s[1].b).toMatchObject({ personId: 'n1', kind: 'offer', body: 'Offered to review our pilot budget', tags: ['sponsorship review'] })
  expect(s[1].makes).toEqual({ self: 'f' })
  expect(s[2]).toMatchObject({ b: { searchable: true }, v: { of: 'f' } })
})
test('marking a promise done sends one transition; the screen’s own history line is not sent twice', () => {
  const a = base(); Object.assign(a.tasks[0], { status: 'Done', outcome: 'Sent by email', v: 3 })
  a.events.push({ id: 'e', pid: 'P', kind: 'Done', summary: 'Sent by email', date: '2026-12-23', task: 'T' } as any)
  expect(steps(base(), a)).toEqual([{ m: 'POST', p: '/tasks/T/transition', b: { action: 'done', outcome: 'Sent by email' }, v: 2, makes: undefined }])
})
test('snooze, reschedule, skip and reopen each become their own transition', () => {
  const move = (change: object, kind: string) => { const a = base(); Object.assign(a.tasks[0], change); a.events.push({ id: 'e', pid: 'P', kind, date: '2026-12-23', task: 'T' } as any); return steps(base(), a)[0].b }
  expect(move({ snooze: '2026-12-30' }, 'Snoozed')).toEqual({ action: 'snooze', until: '2026-12-30' })
  expect(move({ due: '2027-01-05', snooze: '' }, 'Rescheduled')).toEqual({ action: 'reschedule', dueOn: '2027-01-05' })
  expect(move({ status: 'Skipped', outcome: 'Not needed' }, 'Skipped')).toEqual({ action: 'skip', outcome: 'Not needed' })
  const b = base(); b.tasks[0].status = 'Done'; const a = clone(b); a.tasks[0].status = 'Open'; a.tasks[0].outcome = ''
  expect(steps(b, a)[0].b).toEqual({ action: 'reopen' })
})
test('logging a reply that fulfils a promise records the reply, then closes the promise, then adds the next step', () => {
  const b = base(); b.events.push({ id: 'e0', pid: 'P', kind: 'Sent', date: '2026-12-20', summary: 'Sent the card', task: 'T' } as any)
  const a = clone(b)
  a.events.unshift({ id: 'e1', pid: 'P', kind: 'Reply', date: '2026-12-23', summary: 'Got it, thanks', task: 'T', ref: 'e0' } as any)
  Object.assign(a.tasks[0], { status: 'Done', outcome: 'Got it, thanks', v: 3 }); a.events.unshift({ id: 'e2', pid: 'P', kind: 'Done', date: '2026-12-23', task: 'T' } as any)
  a.tasks.push({ id: 't2', pid: 'P', summary: 'Send a thank-you', side: 'Mine', type: 'Thank', status: 'Open', due: '', tags: [] } as any)
  const s = steps(b, a)
  // the step that can be refused for a stale version goes first, so nothing new is saved if it is
  expect(s.map(x => x.m + ' ' + x.p)).toEqual(['POST /tasks/T/transition', 'POST /capture', 'POST /events'])
  expect(s[1].b).toMatchObject({ personId: 'P', task: { action: 'thank', summary: 'Send a thank-you' } })
  expect(s[1].b.task.dueOn).toBeUndefined(); expect(s[1].b.event).toBeUndefined()
  expect(s[2].b).toEqual({ personId: 'P', kind: 'reply', happenedAt: '2026-12-23T12:00:00+01:00', summary: 'Got it, thanks', taskId: 'T', referenceId: 'e0' })
})
test('editing a person sends only what changed, with the version held', () => {
  const a = base(); Object.assign(a.people[0], { role: 'Producer', phone: '+2348030000000', v: 5 })
  expect(steps(base(), a)).toEqual([{ m: 'PATCH', p: '/people/P', b: { roleTitle: 'Producer', phoneE164: '+2348030000000' }, v: 4, makes: undefined }])
})
test('blocking a person maps to the service state', () => {
  const a = base(); a.people[0].state = 'Do not contact'
  expect(steps(base(), a)[0].b).toEqual({ state: 'blocked' })
})
test('adding a person with a first private detail', () => {
  const a = base(); a.people.push({ id: 'n', name: 'Bola Ige', role: 'Engineer', tie: 2, state: 'Active', city: 'Lagos' } as any)
  expect(steps(base(), a)).toMatchObject([{ m: 'POST', p: '/people', b: { displayName: 'Bola Ige', roleTitle: 'Engineer', tie: 2, city: 'Lagos' }, makes: { self: 'n' } }])
  a.facts.push({ id: 'f', pid: 'n', body: 'Met at the hub', kind: 'Private note', date: '2026-12-23', tags: [], match: false } as any)
  expect(steps(base(), a)).toMatchObject([{ p: '/capture', b: { person: { displayName: 'Bola Ige' }, fact: { body: 'Met at the hub' } }, makes: { person: 'n', fact: 'f' } }])
})
test('evidence edits: approve for matching, dispute, reword', () => {
  const b = base(); b.facts.push({ id: 'F', version: 2, pid: 'P', body: 'Runs EV pilots', kind: 'Experience', date: '2026-12-20', tags: ['ev'], match: false, disputed: false } as any)
  const edit = (change: object) => { const a = clone(b); Object.assign(a.facts[0], change); return steps(b, a)[0] }
  expect(edit({ match: true, version: 3 })).toMatchObject({ m: 'PATCH', p: '/facts/F', b: { searchable: true }, v: 2 })
  expect(edit({ disputed: true, match: false })).toMatchObject({ b: { disputed: true } })
  expect(edit({ body: 'Runs EV shuttle pilots', tags: ['ev', 'fleet'], kind: 'Skill' }).b).toEqual({ body: 'Runs EV shuttle pilots', tags: ['ev', 'fleet'], kind: 'skill' })
})
test('a new route between two people', () => {
  const b = base(); b.people.push({ ...ada, id: 'Q', name: 'Bola' }); const a = clone(b)
  a.links.push({ id: 'l', via: 'P', target: 'Q', type: 'Can introduce', source: 'Ada offered', date: '2026-12-20' } as any)
  expect(steps(b, a)).toMatchObject([{ m: 'POST', p: '/links', b: { viaId: 'P', targetId: 'Q', relation: 'can_introduce', sourceNote: 'Ada offered', observedOn: '2026-12-20' }, makes: { self: 'l' } }])
  expect(plan(b, a, {}).touched.sort()).toEqual(['P', 'Q'])
})
test('muting reminders updates the account', () => {
  const a = base(); a.user.remind = false
  expect(steps(base(), a)).toEqual([{ m: 'PATCH', p: '/account', b: { reminders: false }, v: 1, makes: undefined }])
})
test('text the service has no place for is refused, never dropped while the screen says saved', () => {
  const change = (list: string, fields: object) => { const b = base(); b.facts.push({ id: 'F', version: 1, pid: 'P', body: 'x', kind: 'Skill', date: '2026-12-20', tags: [], match: false, source: 'Conversation', ref: '' }); const a = clone(b); Object.assign(a[list][0], fields); return () => plan(b, a, {}) }
  expect(change('people', { nickname: 'Bisi' })).toThrow(/not available/)
  expect(change('people', { website: 'x.example', address: '1 Marina' })).not.toThrow() // kept by the service since release 2A
  expect(change('tasks', { summary: 'Reworded promise' })).toThrow(/not available/)
  expect(change('facts', { proof: 'Confirmed', version: 2 })).not.toThrow()   // the service decides the source status
  const withProject = base(); withProject.tasks.push({ id: 'n', pid: 'P', summary: 'x', side: 'Mine', type: 'Promise', status: 'Open', project: 'buj' } as any)
  expect(steps(base(), withProject)[0].b.task.projectId).toBe('buj') // release 1B: a follow-up can sit under a project
})
test('a corrected source and reference are sent', () => {
  const b = base(); b.facts.push({ id: 'F', version: 2, pid: 'P', body: 'x', kind: 'Skill', date: '2026-12-20', tags: [], match: false, source: 'Conversation', ref: '' })
  const a = clone(b); Object.assign(a.facts[0], { source: 'Email', ref: 'https://example.test/1' })
  expect(steps(b, a)[0]).toMatchObject({ m: 'PATCH', p: '/facts/F', b: { sourceKind: 'Email', sourceRef: 'https://example.test/1' }, v: 2 })
})
test('what this release cannot store is refused, not half-saved', () => {
  const b0 = base(); b0.events.push({ id: 'E', pid: 'P', kind: 'Met', date: '2026-12-20' } as any)
  const gone = clone(b0); gone.events = []
  expect(() => plan(b0, gone, {})).toThrow(/not available/) // a history line on its own cannot be deleted in this release
  const intro = base(); (intro.intros as any[]).push({ id: 'x', rid: 'r', link: 'l', status: 'Asked' })
  expect(() => plan(base(), intro, {})).toThrow(/not available/) // introductions with two permissions arrive in a later stage
  const b = base(); b.links.push({ id: 'L', v: 1, via: 'P', target: 'Q', type: 'Other', source: 's', date: '2026-12-20' } as any)
  const a = clone(b); (a.links[0] as any).target = 'Z'
  expect(() => plan(b, a, {})).toThrow(/not available/)
})

// Release 1C: deleting. One request per record the member deleted; what goes with it makes no request of its own.
const full = (): any => { const b = base()
  b.people.push({ ...ada, id: 'Q', name: 'Bola Ade' })
  b.facts.push({ id: 'F', version: 2, pid: 'P', body: 'x', kind: 'Skill', date: '2026-12-20', tags: [], match: true }, { id: 'G', version: 1, pid: 'Q', body: 'y', kind: 'Skill', date: '2026-12-20', tags: [], match: true })
  b.links.push({ id: 'L', v: 1, via: 'P', target: 'Q', type: 'Can introduce', source: 's', date: '2026-12-20' })
  b.events.push({ id: 'E', pid: 'P', kind: 'Met', date: '2026-12-20', task: 'T' })
  b.projects.push({ id: 'J', v: 1, name: 'Summit', desc: '', archived: false })
  b.runs.push({ id: 'R', v: 3, family: 'R', number: 1, order: ['P'], omit: [], cfg: { project: 'J', focus: '' }, cards: { P: { pid: 'P', refs: [['F', 2]] } } })
  return b }
const erased = (b: any, a: any) => { const r = plan(b, a, {}); return { steps: r.steps.map((s: any) => [s.method, s.path.join(''), s.body]), reload: r.reload, touched: r.touched } }

test('deleting a person is one request; their details, follow-ups, history, routes and the shortlists they were on make none', () => {
  const b = full(), a = clone(b)
  a.people = a.people.filter((x: any) => x.id !== 'P'); a.facts = a.facts.filter((x: any) => x.pid !== 'P'); a.tasks = []; a.events = []; a.links = []
  delete a.runs[0].cards.P; a.runs[0].order = []; a.runs[0].stale = true
  expect(erased(b, a)).toEqual({ steps: [['POST', '/erase', { kind: 'person', id: 'P' }]], reload: true, touched: [] })
})
test.each([
  ['a detail', 'fact', 'F', (a: any) => { a.facts = a.facts.filter((x: any) => x.id !== 'F'); a.runs[0].stale = true }],
  ['a route', 'link', 'L', (a: any) => { a.links = []; a.runs[0].stale = true }],
  ['a follow-up', 'task', 'T', (a: any) => { a.tasks = []; a.events[0].task = '' }],
  ['a project', 'project', 'J', (a: any) => { a.projects = []; a.runs[0].cfg.project = ''; a.runs[0].undo = null }],
  ['a shortlist', 'request', 'R', (a: any) => { a.runs = [] }],
])('deleting %s is one request and asks for everything to be read again', (_what, kind, id, change) => {
  const b = full(), a = clone(b); change(a)
  expect(erased(b, a)).toEqual({ steps: [['POST', '/erase', { kind, id }]], reload: true, touched: [] })
})
test('a deletion step carries no version and nothing it could be confused with', () => {
  const b = full(), a = clone(b); a.runs = []
  const step = plan(b, a, {}).steps[0]
  expect(Object.keys(step).sort()).toEqual(['body', 'erase', 'method', 'path']); expect(step.erase).toBe(true)
})

// Release 2A: the card and the meeting
const met = (o: any = {}) => ({ id: 'E', v: 3, pid: 'P', kind: 'Met', task: '', ref: '', rid: '', date: '2026-12-20', memory: true, event: 'Forum', venue: 'Eko Hotel', note: 'Spoke after the panel', summary: 'Forum · Eko Hotel', ...o })

test('a person from a card is created with their website, work address and source', () => {
  const a = base(); a.people.push({ id: 'n1', name: 'Ife Card', city: 'Lagos', role: '', org: '', place: '', tie: 0, state: 'Active', website: 'example.org', address: '12 Marina Road', entrySource: 'Business card' } as any)
  const s = steps(base(), a)
  expect(s).toHaveLength(1)
  expect(s[0]).toMatchObject({ m: 'POST', p: '/people', b: { displayName: 'Ife Card', website: 'example.org', workAddress: '12 Marina Road', source: 'card' } })
  const typed = base(); typed.people.push({ id: 'n1', name: 'Typed Person', tie: 0, state: 'Active', entrySource: 'Manual' } as any)
  expect(steps(base(), typed)[0].b.source).toBeUndefined()
})

test('a new person and how you met are two steps: the person, then the meeting against the made id, and no detail for its note', () => {
  const a = base(); a.people.push({ id: 'n1', name: 'Ife Card', tie: 1, state: 'Active', entrySource: 'Business card' } as any)
  a.events.push(met({ id: 'n2', pid: 'n1', v: undefined }))
  const s = steps(base(), a)
  expect(s.map((x: any) => [x.m, x.p])).toEqual([['POST', '/people'], ['POST', '/meetings']])
  expect(s[0].makes).toEqual({ self: 'n1' })
  expect(s[1]).toMatchObject({ b: { personId: 'n1', metOn: '2026-12-20', event: 'Forum', venue: 'Eko Hotel', note: 'Spoke after the panel' }, makes: { self: 'n2' } })
  expect(JSON.stringify(s)).not.toContain('/facts')
  expect(plan(base(), a, {}).touched).toEqual(['n1'])
})

test('a meeting saved with a promise keeps the promise in the capture and the meeting on its own', () => {
  const a = base(); a.people.push({ id: 'n1', name: 'Ife Card', tie: 1, state: 'Active' } as any)
  a.events.push(met({ id: 'n2', pid: 'n1', v: undefined, event: '', venue: '', note: '', summary: 'Met in person' }))
  a.tasks.push({ id: 'n3', pid: 'n1', summary: 'Send the brief', side: 'Mine', type: 'Promise', status: 'Open', due: '2026-12-25', snooze: '', tags: [] } as any)
  const s = steps(base(), a)
  expect(s.map((x: any) => x.p)).toEqual(['/capture', '/meetings'])
  expect(s[0].b.event).toBeUndefined()
  expect(s[1].b).toEqual({ personId: 'n1', metOn: '2026-12-20' })
})

test('how you met added to someone already saved is one step', () => {
  const a = base(); a.events.push(met({ id: 'n2', v: undefined }))
  expect(steps(base(), a)).toMatchObject([{ m: 'POST', p: '/meetings', b: { personId: 'P', metOn: '2026-12-20', event: 'Forum' }, makes: { self: 'n2' } }])
})

test('an edited meeting is one change carrying the version the screen holds and only what changed', () => {
  const b = base(); b.events.push(met())
  const a = clone(b); Object.assign(a.events[0], { venue: 'Abuja', summary: 'Forum · Abuja', date: '2026-12-21' })
  expect(steps(b, a)).toEqual([{ m: 'PATCH', p: '/meetings/E', v: 3, b: { metOn: '2026-12-21', venue: 'Abuja' }, makes: undefined }])
  expect(plan(b, a, {}).touched).toEqual(['P'])
  const cleared = clone(b); Object.assign(cleared.events[0], { note: '', summary: 'Forum · Eko Hotel' })
  expect(steps(b, cleared)[0].b).toEqual({ note: '' })
})

test('a removed meeting is a deletion; any other removed history line is still refused', () => {
  const b = base(); b.events.push(met(), { id: 'S', pid: 'P', kind: 'Spoke', task: '', ref: '', rid: '', date: '2026-12-19', summary: 'Call' })
  const a = clone(b); a.events = a.events.filter((e: any) => e.id !== 'E')
  const p = plan(b, a, {})
  expect(p.steps).toEqual([{ method: 'POST', path: ['/erase'], body: { kind: 'meeting', id: 'E' }, erase: true }]); expect(p.reload).toBe(true)
  const gone = clone(b); gone.events = gone.events.filter((e: any) => e.id !== 'S')
  expect(() => plan(b, gone, {})).toThrow(/not available/)
})

// Release 2B: the selfie and the card picture
const SHOT = 'data:image/jpeg;base64,/9j/AAAA'
test('a new meeting with a selfie is one request carrying the picture and the consent', () => {
  const a = base(); a.events.push(met({ id: 'n2', v: undefined, photo: SHOT, photoConsent: true }))
  expect(steps(base(), a)).toMatchObject([{ m: 'POST', p: '/meetings', b: { personId: 'P', metOn: '2026-12-20', photo: { jpeg: '/9j/AAAA', consent: true } }, makes: { self: 'n2' } }])
})
test('a selfie is never sent without the consent tick, as a sample, or in anything but a JPEG', () => {
  for (const extra of [{ photo: SHOT }, { photo: SHOT, photoConsent: 'yes' }, { photo: SHOT, photoConsent: true, photoSample: true }, { photo: 'data:image/png;base64,AAAA', photoConsent: true }, { photo: 'data:image/svg+xml;base64,AAAA', photoConsent: true }]) {
    const a = base(); a.events.push(met({ id: 'n2', v: undefined, ...extra }))
    expect(() => plan(base(), a, {})).toThrow()
  }
})
test('a selfie added to a meeting already saved is its own request, after any edit to the meeting', () => {
  const b = base(); b.events.push(met())
  const a = clone(b); Object.assign(a.events[0], { venue: 'Abuja', photo: SHOT, photoConsent: true })
  expect(steps(b, a)).toEqual([
    { m: 'PATCH', p: '/meetings/E', v: 3, b: { venue: 'Abuja' }, makes: undefined },
    { m: 'POST', p: '/meetings/E/photo', v: undefined, b: { jpeg: '/9j/AAAA', consent: true }, makes: undefined }])
  expect(plan(b, a, {}).touched).toEqual(['P'])
})
test('a meeting that holds a selfie cannot be given another until the first is removed', () => {
  const b = base(); b.events.push(met({ photoId: 'F1' }))
  const a = clone(b); Object.assign(a.events[0], { photo: SHOT, photoConsent: true })
  expect(() => plan(b, a, {})).toThrow(/not available/)
  const same = clone(b); same.events[0].venue = 'Abuja' // editing the meeting leaves its selfie alone
  expect(steps(b, same)).toEqual([{ m: 'PATCH', p: '/meetings/E', v: 3, b: { venue: 'Abuja' }, makes: undefined }])
})
test('removing a selfie deletes that photo only; the meeting stays', () => {
  const b = base(); b.events.push(met({ photoId: 'F1' }))
  const a = clone(b); delete a.events[0].photoId
  const p = plan(b, a, {})
  expect(p.steps).toEqual([{ method: 'POST', path: ['/erase'], body: { kind: 'photo', id: 'F1' }, erase: true }]); expect(p.reload).toBe(true)
  const gone = clone(b); gone.events = [] // deleting the meeting takes its selfie with it: one request
  expect(plan(b, gone, {}).steps).toEqual([{ method: 'POST', path: ['/erase'], body: { kind: 'meeting', id: 'E' }, erase: true }])
})
test('card pictures the member chose to keep follow the person, one request a side, against the made id', () => {
  const a = base(); a.people.push({ id: 'n1', name: 'Ife Card', tie: 0, state: 'Active', entrySource: 'Business card', cardShots: [{ side: 1, jpeg: SHOT }, { side: 2, jpeg: SHOT }], keepCard: true } as any)
  const s = steps(base(), a)
  expect(s.map((x: any) => [x.m, x.p, x.b.side ?? null, x.b.keep ?? null])).toEqual([['POST', '/people', null, null], ['POST', '/people/n1/cards', 1, true], ['POST', '/people/n1/cards', 2, true]])
  expect(s[1].b).toEqual({ side: 1, jpeg: '/9j/AAAA', keep: true }); expect(JSON.stringify(s[0].b)).not.toContain('/9j/')
  // an existing person, confirmed from a card
  const e = base(); Object.assign(e.people[0], { cardShots: [{ side: 1, jpeg: SHOT }], keepCard: true })
  expect(steps(base(), e)).toEqual([{ m: 'POST', p: '/people/P/cards', v: undefined, b: { side: 1, jpeg: '/9j/AAAA', keep: true }, makes: undefined }])
})
test('card pictures are never sent unless the keep tick is set, and never more than two sides', () => {
  const off = base(); Object.assign(off.people[0], { cardShots: [{ side: 1, jpeg: SHOT }] })
  expect(() => plan(base(), off, {})).toThrow()
  const three = base(); Object.assign(three.people[0], { keepCard: true, cardShots: [{ side: 1, jpeg: SHOT }, { side: 2, jpeg: SHOT }, { side: 3, jpeg: SHOT }] })
  expect(() => plan(base(), three, {})).toThrow()
  const png = base(); Object.assign(png.people[0], { keepCard: true, cardShots: [{ side: 1, jpeg: 'data:image/png;base64,AAAA' }] })
  expect(() => plan(base(), png, {})).toThrow()
})
test('removing a kept card picture deletes that photo only', () => {
  const b = base(); (b.people[0] as any).cards = [{ id: 'C1', side: 1 }, { id: 'C2', side: 2 }]
  const a = clone(b); a.people[0].cards = [{ id: 'C1', side: 1 }]
  const p = plan(b, a, {})
  expect(p.steps).toEqual([{ method: 'POST', path: ['/erase'], body: { kind: 'photo', id: 'C2' }, erase: true }]); expect(p.reload).toBe(true)
})

test('a website or work address added to someone already saved is an edit', () => {
  const a = base(); Object.assign(a.people[0], { website: 'example.org', address: '12 Marina Road' })
  expect(steps(base(), a)).toEqual([{ m: 'PATCH', p: '/people/P', v: 4, b: { website: 'example.org', workAddress: '12 Marina Road' }, makes: undefined }])
})

// Release 2D.1: several numbers and emails, and the card colour
const N = (value: string, o: any = {}) => ({ value, label: 'mobile', whatsapp: false, main: false, ...o })
test('a new person with several numbers is created with the list, not the single number', () => {
  const a = base(); a.people.push({ id: 'n1', name: 'Ife Card', tie: 0, state: 'Active', phone: '+2348030000001', email: 'ife@example.test',
    phones: [N('+2348030000001', { main: true, whatsapp: true }), N('+2348030000002', { label: 'office' })], emails: [{ value: 'ife@example.test', main: true }, { value: 'office@example.test', main: false }] } as any)
  const b = steps(base(), a)[0].b
  expect(b.phones).toEqual([N('+2348030000001', { main: true, whatsapp: true }), N('+2348030000002', { label: 'office' })]); expect(b.emails).toHaveLength(2)
  expect(b.phoneE164).toBeUndefined(); expect(b.email).toBeUndefined()
})
test('a new person with one plain number is created the simple way', () => {
  const a = base(); a.people.push({ id: 'n1', name: 'Ife Card', tie: 0, state: 'Active', phone: '+2348030000001', email: 'ife@example.test' } as any)
  expect(steps(base(), a)[0].b).toMatchObject({ phoneE164: '+2348030000001', email: 'ife@example.test' }); expect(steps(base(), a)[0].b.phones).toBeUndefined()
})
test('changing the list of numbers sends the whole list; changing only the main number the old way still works', () => {
  const b = base(); Object.assign(b.people[0], { phone: '+2348030000001', phones: [N('+2348030000001', { main: true })], emails: [] })
  const a = clone(b); a.people[0].phones = [N('+2348030000001', { main: true, whatsapp: true }), N('+2348030000002')]
  expect(steps(b, a)).toEqual([{ m: 'PATCH', p: '/people/P', v: 4, b: { phones: a.people[0].phones }, makes: undefined }])
  const c = clone(b); c.people[0].phone = '+2348030000009'
  expect(steps(b, c)).toEqual([{ m: 'PATCH', p: '/people/P', v: 4, b: { phoneE164: '+2348030000009' }, makes: undefined }])
  // one plain number replaced by another plain number goes the simple way, which an older service also understands
  const d = clone(b); Object.assign(d.people[0], { phone: '+2348030000002', phones: [N('+2348030000002', { main: true })] })
  expect(steps(b, d)[0].b).toEqual({ phoneE164: '+2348030000002' })
  const e = clone(b); e.people[0].emails = [{ value: 'p@example.test', main: true }]; e.people[0].email = 'p@example.test'
  expect(steps(b, e)[0].b).toEqual({ email: 'p@example.test' })
  // several numbers cut down to one plain number is still sent as the list, so the others really go
  const many = clone(b); many.people[0].phones = [N('+2348030000001', { main: true }), N('+2348030000002')]
  const one = clone(many); one.people[0].phones = [N('+2348030000001', { main: true })]
  expect(steps(many, one)[0].b).toEqual({ phones: [N('+2348030000001', { main: true })] })
  const none = clone(b); Object.assign(none.people[0], { phone: '', phones: [] })
  expect(steps(b, none)[0].b).toEqual({ phoneE164: '' })
})
test('the member’s card colour is saved with their settings', () => {
  const b = base(); b.user.cardColour = 'violet'; const a = clone(b); a.user.cardColour = 'green'
  expect(steps(b, a)).toEqual([{ m: 'PATCH', p: '/account', v: 1, b: { cardColour: 'green' }, makes: undefined }])
})

// Release 2D.2: a contact photo, a merge and its undo.
const FACE = 'data:image/jpeg;base64,/9j/AAAA'
test('a contact photo goes only with the consent tick, as a JPEG, after any edit to the person', () => {
  const a = base(); Object.assign(a.people[0], { city: 'Lagos', photoShot: FACE, photoConsent: true })
  expect(steps(base(), a)).toEqual([{ m: 'PATCH', p: '/people/P', b: { city: 'Lagos' }, v: 4, makes: undefined }, { m: 'POST', p: '/people/P/photo', b: { jpeg: '/9j/AAAA', consent: true }, v: undefined, makes: undefined }])
  expect(plan(base(), a, {}).touched).toEqual(['P'])
  for (const bad of [{ photoShot: FACE }, { photoShot: FACE, photoConsent: 'yes' }, { photoShot: 'data:image/png;base64,AAAA', photoConsent: true }, { photoShot: 'https://example.org/a.jpg', photoConsent: true }]) {
    const x = base(); Object.assign(x.people[0], bad); expect(() => plan(base(), x, {})).toThrow()
  }
})
test('a person who has a photo cannot be given another until the first is removed; removing it deletes that photo only', () => {
  const b = base(); b.people[0].photoId = 'PH'
  const a = clone(b); Object.assign(a.people[0], { photoShot: FACE, photoConsent: true })
  expect(() => plan(b, a, {})).toThrow()
  const gone = clone(b); gone.people[0].photoId = ''
  const p = plan(b, gone, {})
  expect(p.steps.map((s: any) => [s.method, s.path.join(''), s.body, s.erase])).toEqual([['POST', '/erase', { kind: 'photo', id: 'PH' }, true]]); expect(p.reload).toBe(true)
})
test('a merge is one request with the kept person\'s version, sent alone, and everything is read again afterwards', () => {
  const b = base(); b.people.push({ ...ada, id: 'Q', v: 2, name: 'Ada O.' })
  const a = clone(b); a.people[0].city = 'Changed by the dry run'; a.people = a.people.filter((p: any) => p.id !== 'Q')
  const body = { otherId: 'Q', otherVersion: 2, displayName: 'Ada Obi', phones: [], emails: [] }
  a.merging = { keep: 'P', v: 4, body }
  const p = plan(b, a, {})
  expect(p.steps).toEqual([{ method: 'POST', path: ['/people/', 'P', '/merge'], version: 4, body, receipt: true }])
  expect(p).toMatchObject({ reload: true, touched: [], runs: [], account: false })
})
test('an undo is one request, sent alone, and everything is read again afterwards', () => {
  const a = base(); a.unmerging = { id: 'M1' }
  const p = plan(base(), a, {})
  expect(p.steps).toEqual([{ method: 'POST', path: ['/merges/', 'M1', '/undo'], body: {}, receipt: true }]); expect(p.reload).toBe(true)
})

// Release 2E.2: the member's own cards are sent as one whole list under the account's version.
const mine = (o: any = {}) => ({ id: 'c1', label: 'Harbour', displayName: 'Ngozi Adeyemi', roleTitle: 'MD', organisation: 'Harbour Logistics', phones: ['+2348005550142'], email: 'ngozi@harbour.example', website: '', city: 'Lagos', colour: 'violet', hidden: [], ...o })
test('a change to the member’s own cards sends the whole list, in order, with only the details a card has', () => {
  const b = base(); b.user.id = 'acct'; b.user.myCards = [mine()]
  const a = clone(b); a.user.myCards = [mine({ id: 'c2', label: 'Farm', organisation: 'Brightfield Farms', colour: 'green', hidden: ['city'], front: true, draft: 'x' }), mine()]
  const p = plan(b, a, {})
  expect(p.steps.map((s: any) => ({ m: s.method, p: s.path.join(''), v: s.version, b: s.body }))).toEqual([{ m: 'POST', p: '/account/cards', v: 1, b: { cards: [
    { id: 'c2', label: 'Farm', displayName: 'Ngozi Adeyemi', roleTitle: 'MD', organisation: 'Brightfield Farms', phones: ['+2348005550142'], email: 'ngozi@harbour.example', website: '', city: 'Lagos', colour: 'green', hidden: ['city'] },
    { id: 'c1', label: 'Harbour', displayName: 'Ngozi Adeyemi', roleTitle: 'MD', organisation: 'Harbour Logistics', phones: ['+2348005550142'], email: 'ngozi@harbour.example', website: '', city: 'Lagos', colour: 'violet', hidden: [] }] } }])
  expect(p.account).toBe(true)
})
test('cards that have not changed send nothing; removing the last card sends an empty list', () => {
  const b = base(); b.user.myCards = [mine()]
  expect(plan(b, clone(b), {}).steps).toEqual([])
  const a = clone(b); a.user.myCards = []
  expect(steps(b, a)).toEqual([{ m: 'POST', p: '/account/cards', v: 1, b: { cards: [] }, makes: undefined }])
})
test('a settings change and a card change in one save: the cards go second, under the version the first one made', () => {
  const b = base(); b.user.id = 'acct'; b.user.cardColour = 'violet'; b.user.myCards = []
  const a = clone(b); a.user.cardColour = 'green'; a.user.myCards = [mine()]
  expect(steps(b, a).map((s: any) => [s.m, s.p, s.v])).toEqual([['PATCH', '/account', 1], ['POST', '/account/cards', { of: 'acct' }]])
})

// Release 2E.3: a contact's other cards are sent whole when they change.
test('adding another card to a contact sends the whole list in the service’s words; no change sends nothing', () => {
  const b = base(); b.people[0].others = [{ id: 'k1', role: 'Founder', org: 'Brightfield Farms', website: '', address: '', city: 'Ibadan', phones: ['+2348005550177'], emails: [] }]
  expect(plan(b, clone(b), {}).steps).toEqual([])
  const a = clone(b); a.people[0].others.push({ id: 'k2', role: 'Board Member', org: 'Lagos Makers Guild', website: 'guild.example', address: '2 Marina', city: '', phones: [], emails: ['n@guild.example'] })
  expect(steps(b, a)).toEqual([{ m: 'PATCH', p: '/people/P', v: 4, makes: undefined, b: { otherCards: [
    { id: 'k1', roleTitle: 'Founder', organisation: 'Brightfield Farms', website: '', workAddress: '', city: 'Ibadan', phones: ['+2348005550177'], emails: [] },
    { id: 'k2', roleTitle: 'Board Member', organisation: 'Lagos Makers Guild', website: 'guild.example', workAddress: '2 Marina', city: '', phones: [], emails: ['n@guild.example'] }] } }])
  const c = clone(b); c.people[0].others = []; c.people[0].role = 'Chair'
  expect(steps(b, c)[0].b).toEqual({ roleTitle: 'Chair', otherCards: [] })
})
