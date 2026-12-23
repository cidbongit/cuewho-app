// The screens' copy of projects and shortlists: how service rows become what demo 1.1's screens read,
// and how a change on screen becomes one request to the service.
import { test, expect } from 'vitest'
import { toMirror as toMirrorJs, runBody } from '../../web/src/map.js'
import { plan as planJs } from '../../web/src/plan.js'
import { createServiceStore, settle } from '../../web/src/store.js'

// The screen modules are plain JavaScript; their inferred types are too narrow for these checks.
const toMirror = toMirrorJs as (kind: string, wire: any) => any, plan = planJs as (before: any, after: any, opts?: any) => any

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x))
const wire = (): any => ({ id: 'R1', version: 3, familyId: 'F1', revision: 2, projectId: 'PR', brief: 'Who can advise on mentoring?', helpType: 'advice', rankMode: 'fit', priority: -1,
  ruleVersion: 'Personal 1.1', status: 'ready', createdAt: '2026-12-22T23:30:00Z',
  filters: { cities: '', location: 'Any', exclude: '', avoid: '', focus: '', funding: false, mixedMoney: false, explain: '', omit: ['P3'], custom: false, unaided: ['P9'] },
  needs: [{ label: 'Mentoring', required: ['mentoring'], optional: [] }],
  cards: [
    { id: 'C2', personId: 'P2', linkId: null, slot: 2, quality: 1, rating: null, saved: false, prepared: false, drafts: {}, basis: { target: 'P2', hits: [0], refs: [['F2', 1]], tie: 1, owe: '' } },
    { id: 'C1', personId: 'P1', linkId: 'L1', slot: 1, quality: 2, rating: 'irrelevant', saved: true, prepared: true, basis: { target: 'P7', hits: [0], refs: [['F1', 4]], tie: 2, owe: 'T1' },
      drafts: { whatsapp: { subject: '', body: 'Hi Tunde' }, email: { subject: 'A question', body: 'Hello' } } },
    { id: 'C3', personId: 'P3', linkId: null, slot: null, quality: 1, rating: null, saved: false, prepared: false, drafts: {}, basis: { target: 'P3', hits: [0], refs: [['F3', 1]], tie: 0, owe: '' } }],
  review: { useful: true, newValue: null } })
const empty = (): any => ({ user: { name: 'Felix', remind: true, v: 1 }, people: [], facts: [], links: [], tasks: [], events: [], projects: [], runs: [], intros: [] })
const steps = (b: any, a: any) => plan(b, a, {}).steps.map((s: any) => ({ m: s.method, p: s.path.join(''), b: s.body, v: s.version, makes: s.makes }))

test('a stored shortlist becomes the run the screens read', () => {
  const r = toMirror('run', wire())
  expect(r).toMatchObject({ id: 'R1', v: 3, family: 'F1', number: 2, date: '2026-12-23', rule: 'Personal 1.1', stale: false, rating: 'Yes', missed: '', custom: false, omit: ['P3'], undo: null, order: ['P1', 'P2'] })
  expect(r.cfg).toEqual({ brief: 'Who can advise on mentoring?', project: 'PR', help: 'Advice', needs: [{ label: 'Mentoring', required: ['mentoring'], optional: [] }], cities: '', location: 'Any',
    exclude: '', avoid: '', mode: 'Best fit', priority: -1, focus: '', unaided: ['P9'] })
  expect(Object.keys(r.cards).sort()).toEqual(['P1', 'P2', 'P3'])
  expect(r.cards.P1).toEqual({ pid: 'P1', via: 'L1', recId: 'C1', target: 'P7', hits: [0], refs: [['F1', 4]], tie: 2, owe: 'T1', saved: true, prepared: true, rating: 'Not relevant',
    drafts: { WhatsApp: { body: 'Hi Tunde', subject: '' }, Email: { body: 'Hello', subject: 'A question' } } })
  expect(r.cards.P2).toMatchObject({ via: '', rating: '', drafts: {} })
})
test('funding flags and the explanation appear only when set, as the demo writes them', () => {
  const w = wire(); Object.assign(w.filters, { funding: true, mixedMoney: true, explain: 'Funding needs direct evidence.' }); w.helpType = 'funding'; w.status = 'stale'; w.review = { useful: false, newValue: true }
  const r = toMirror('run', w)
  expect(r.cfg).toMatchObject({ help: 'Funding', funding: true, mixedMoney: true, explain: 'Funding needs direct evidence.' })
  expect(r).toMatchObject({ stale: true, rating: 'No', missed: 'Yes' })
})
test('a project, and a follow-up tied to a question, map too', () => {
  expect(toMirror('project', { id: 'PR', version: 2, title: 'SheCode.ai', purpose: 'First apps', archived: false, createdAt: '2026-12-22T23:30:00Z' }))
    .toEqual({ id: 'PR', v: 2, name: 'SheCode.ai', desc: 'First apps', archived: false, date: '2026-12-23', icon: 'FolderClosed' })
  const t = toMirror('task', { id: 'T', version: 1, personId: 'P', projectId: 'PR', requestId: 'R1', parentId: 'T0', direction: 'mine', action: 'promise', summary: 's', status: 'open', createdAt: '2026-12-22T10:00:00Z' })
  expect(t).toMatchObject({ project: 'PR', rid: 'R1', parent: 'T0' })
  expect(toMirror('event', { id: 'E', personId: 'P', kind: 'spoke', happenedAt: '2026-12-22T10:00:00Z', requestId: 'R1' })).toMatchObject({ rid: 'R1' })
})
test('a new question is one request, carrying how the member confirmed it', () => {
  const a = empty(), r = toMirror('run', wire()); r.id = 'local-run'; r.family = 'local-family'; a.runs.unshift(r)
  const s = steps(empty(), a)
  expect(s).toEqual([{ m: 'POST', p: '/requests', v: undefined, makes: { self: 'local-run' }, b: { brief: 'Who can advise on mentoring?', projectId: 'PR', helpType: 'advice', rankMode: 'fit', priority: -1,
    needs: [{ label: 'Mentoring', required: ['mentoring'], optional: [] }], filters: { cities: '', location: 'Any', exclude: '', avoid: '', focus: '', funding: false, mixedMoney: false, explain: '' }, unaided: ['P9'] } }])
  expect(runBody(r)).toEqual(s[0].b)
  expect(plan(empty(), a, {}).runs).toEqual(['local-run'])
})
test('a revision names its family; a first question does not', () => {
  const b = empty(); b.runs.push(toMirror('run', wire()))
  const a = clone(b), next = toMirror('run', wire()); next.id = 'local-2'; next.number = 3; a.runs.unshift(next)
  expect(steps(b, a)[0].b.familyId).toBe('F1')
})
test('a change to a shortlist is one request with only what changed, at the version the screen holds', () => {
  const b = empty(); b.runs.push(toMirror('run', wire()))
  const a = clone(b), r = a.runs[0]
  r.undo = { order: ['P1', 'P2'], omit: ['P3'] }; r.order = ['P2']; r.omit = ['P3', 'P1']; r.custom = true; r.cfg.mode = 'Closest ties'; r.cfg.priority = 0; r.cfg.cities = 'Lagos'
  r.cards.P2.saved = true; r.cards.P1.prepared = false; r.cards.P1.rating = ''; r.cards.P2.rating = 'Relevant'
  r.cards.P2.drafts = { WhatsApp: { body: 'Hello Ifeoma', subject: '' } }; delete r.cards.P1.drafts.Email; r.rating = 'No'; r.missed = 'Yes'
  expect(steps(b, a)).toEqual([{ m: 'PATCH', p: '/requests/R1', v: 3, makes: undefined, b: { order: ['P2'], omit: ['P3', 'P1'], custom: true, rankMode: 'close', priority: 0, cities: 'Lagos',
    saved: { P2: true }, prepared: { P1: false }, ratings: { P1: null, P2: 'relevant' }, drafts: { P1: { email: null }, P2: { whatsapp: { body: 'Hello Ifeoma' } } }, review: { useful: false, newValue: true } } }])
  expect(plan(b, a, {}).runs).toEqual(['R1'])
})
test('undo alone, or the screen marking a shortlist out of date, sends nothing', () => {
  const b = empty(); b.runs.push(toMirror('run', wire()))
  const a = clone(b); a.runs[0].undo = { order: [] }
  expect(steps(b, a)).toEqual([])
  const c = clone(b); c.runs[0].stale = true; c.runs[0].cards.P1.drafts = {}
  expect(steps(b, c)).toEqual([])
})
test('a change the service cannot store is refused, not dropped', () => {
  const b = empty(); b.runs.push(toMirror('run', wire()))
  for (const change of [(r: any) => { r.cfg.brief = 'Another question' }, (r: any) => { r.cards.P1.tie = 0 }, (r: any) => { delete r.cards.P3 }, (r: any) => { r.note = 'x' }]) {
    const a = clone(b); change(a.runs[0]); expect(() => plan(b, a, {})).toThrow(/not available/)
  }
  const gone = clone(b); gone.runs = []; expect(plan(b, gone, {}).steps.map((x: any) => x.body)).toEqual([{ kind: 'request', id: b.runs[0].id }]) // deleting a shortlist arrived in release 1C
})
test('projects are created and changed, and come before the questions and follow-ups that point at them', () => {
  const b = empty(); b.people.push({ id: 'P', v: 1, name: 'Ada', tie: 1, state: 'Active' }); b.projects.push({ id: 'PR', v: 2, name: 'SheCode.ai', desc: '', archived: false, date: '2026-12-01', icon: 'FolderClosed' })
  const a = clone(b); a.projects[0].name = 'SheCode.ai cohort 2'; a.projects[0].archived = true
  a.projects.unshift({ id: 'new-pr', name: 'Kalmev', desc: 'School run', archived: false, date: '2026-12-23', icon: 'FolderClosed' })
  const r = toMirror('run', wire()); r.id = 'local-run'; r.cfg.project = 'new-pr'; a.runs.unshift(r)
  a.tasks.push({ id: 'new-task', pid: 'P', summary: 'Send the deck', side: 'Mine', type: 'Promise', status: 'Open', due: '', snooze: '', tags: [], project: 'new-pr', rid: 'local-run', parent: '' })
  const s = steps(b, a)
  expect(s.map((x: any) => x.m + ' ' + x.p)).toEqual(['PATCH /projects/PR', 'POST /projects', 'POST /requests', 'POST /capture'])
  expect(s[0]).toMatchObject({ v: 2, b: { title: 'SheCode.ai cohort 2', archived: true } })
  expect(s[1]).toMatchObject({ b: { title: 'Kalmev', purpose: 'School run' }, makes: { self: 'new-pr' } })
  expect(s[2].b.projectId).toBe('new-pr')
  expect(s[3].b.task).toMatchObject({ projectId: 'new-pr', requestId: 'local-run' })
  expect(plan(b, a, {}).projects).toBe(true)
})
test('putting the service’s copy into the screen keeps the objects open screens already hold', () => {
  const run = toMirror('run', wire()), card = run.cards.P1, cfg = run.cfg; run.undo = { order: ['P2'] }
  const w = wire(); w.version = 4; w.cards[1].saved = false; w.cards[1].drafts = {}; w.rankMode = 'close'
  settle(run, toMirror('run', w), ['undo'])
  expect(run.cards.P1).toBe(card); expect(run.cfg).toBe(cfg)
  expect(card.saved).toBe(false); expect(card.drafts).toEqual({}); expect(cfg.mode).toBe('Closest ties'); expect(run.v).toBe(4)
  expect(run.undo).toEqual({ order: ['P2'] }) // undo belongs to this sitting and is kept
})
test('loading fills projects and shortlists, newest first, and a save re-reads the shortlists it touched', async () => {
  const older = wire(); older.id = 'R0'; older.createdAt = '2026-12-20T10:00:00Z'
  const served: Record<string, any> = { '/account': { id: 'A', displayName: 'Felix', timezone: 'Africa/Lagos', reminders: true, version: 1 },
    '/projects': { items: [{ id: 'PR', version: 2, title: 'SheCode.ai', purpose: '', archived: false, createdAt: '2026-12-01T10:00:00Z' }], next: null },
    '/requests': { items: [older, wire()], next: null } }
  const calls: string[] = []
  const api = { request: async (method: string, path: string) => { calls.push(method + ' ' + path); const p = path.split('?')[0]
    if (p === '/requests/R1') { const w = wire(); w.version = 9; return w }
    return served[p] ?? { items: [], next: null } } }
  const store = createServiceStore(api), db = empty()
  await store.loadAll(db)
  expect(db.projects.map((p: any) => p.name)).toEqual(['SheCode.ai']); expect(db.runs.map((r: any) => r.id)).toEqual(['R1', 'R0'])
  const held = db.runs[0]
  await store.refresh(db, { touched: [], runs: ['R1'], projects: true, account: false })
  expect(db.runs[0]).toBe(held); expect(held.v).toBe(9)
  expect(calls).toContain('GET /requests/R1'); expect(calls.filter(c => c.startsWith('GET /projects')).length).toBe(2)
})

// From the independent review of release 1B: a screen holding a shortlist must see it go out of date after a full re-read.
test('loading again keeps the shortlists a screen is holding, and they read as out of date when the service says so', async () => {
  const state = { stale: false }
  const api = { request: async (_m: string, path: string) => { const p = path.split('?')[0]
    if (p === '/account') return { id: 'A', displayName: 'Felix', timezone: 'Africa/Lagos', reminders: true, version: 1 }
    if (p === '/requests') { const w = wire(); if (state.stale) { w.status = 'stale'; for (const c of w.cards) c.drafts = {} } return { items: [w], next: null } }
    return { items: [], next: null } } }
  const store = createServiceStore(api), db = empty()
  await store.loadAll(db)
  const held = db.runs[0], card = held.cards.P1; held.undo = { order: ['P1'] }
  expect(held.stale).toBe(false); expect(Object.keys(card.drafts)).toEqual(['WhatsApp', 'Email'])
  state.stale = true; await store.loadAll(db)
  expect(db.runs[0]).toBe(held); expect(held.cards.P1).toBe(card)
  expect(held.stale).toBe(true); expect(card.drafts).toEqual({})
})
