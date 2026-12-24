// The access rules, route by route. The cases are checked against the service's own route list, so a route added
// later without a case here fails this file. For every route:
//   1. with no sign-in it answers 401;
//   2. where it takes an id (in the path or the body), member B using member A's id gets exactly the answer B gets
//      for an id that does not exist;
//   3. nothing of A's changes, and B's lists hold none of A's rows.
import { baseline, face } from '../fixtures/pictures.ts'
import { test, expect, beforeAll, afterAll } from 'vitest'
import { kit, A, B } from './kit.ts'
import { seedPractice, bodyFor } from './seed.ts'
import { routes } from '../../supabase/functions/_shared/routes/index.ts'

type Ids = { person: string; fact: string; link: string; task: string; event: string; project: string; request: string; ticket: string; photo: string; merge: string }
type Probe = { path?: string; body?: unknown; version?: number }
let k: any, a: any, b: any, mine: Ids, own: Ids
const RANDOM: Ids = { person: '0', fact: '1', link: '2', task: '3', event: '4', project: '5', request: '6', ticket: '7', photo: '8', merge: '9' } as any
for (const key of Object.keys(RANDOM) as (keyof Ids)[]) RANDOM[key] = `00000000-0000-4000-8000-0000dead000${RANDOM[key]}`
const TODAY = '2026-12-23'
const PICTURE = Buffer.from(baseline).toString('base64'), FACE = Buffer.from(face).toString('base64')

// What B sends. `ids` is either A's real ids or ids that do not exist; `own` is always B's own rows, so everything
// else about the request is valid and only the borrowed id can be the reason for a refusal.
const CASES: Record<string, { plain?: () => Probe; probes?: (ids: Ids) => Probe[] }> = {
  'account.read': { plain: () => ({}) },
  'account.create': { plain: () => ({ body: { displayName: 'B', adult: true, noticeVersion: 'founder-test-2027-03' } }) },
  'account.edit': { plain: () => ({ version: 1, body: { reminders: false } }) },
  'account.cards': { plain: () => ({ version: 1, body: { cards: [] } }) }, // takes no id of anyone's: it replaces the caller's own cards
  'people.list': { plain: () => ({}) }, 'facts.list': { plain: () => ({}) }, 'links.list': { plain: () => ({}) }, 'tasks.list': { plain: () => ({}) },
  'events.list': { plain: () => ({}) }, 'projects.list': { plain: () => ({}) }, 'requests.list': { plain: () => ({}) },
  'people.create': { plain: () => ({ body: { displayName: 'Someone New For This Test', noticeRef: 'n' } }) },
  'projects.create': { plain: () => ({ body: { title: 'A project made by the access test' } }) },
  'export.create': { plain: () => ({}) },
  'erase.account': { plain: () => ({ body: { confirm: 'no' } }) },
  'people.read': { probes: i => [{ path: '/people/' + i.person }] },
  'people.edit': { probes: i => [1, 2, 7].map(version => ({ path: '/people/' + i.person, version, body: { city: 'Changed' } })) },
  'facts.create': { probes: i => [{ body: { personId: i.person, kind: 'skill', body: 'planted', sourceKind: 'Conversation' } }] },
  'facts.edit': { probes: i => [1, 2].map(version => ({ path: '/facts/' + i.fact, version, body: { body: 'changed' } })) },
  'links.create': { probes: i => [
    { body: { viaId: i.person, targetId: own.person, relation: 'worked_with', sourceNote: 'x', observedOn: TODAY } },
    { body: { viaId: own.person, targetId: i.person, relation: 'worked_with', sourceNote: 'x', observedOn: TODAY } }] },
  'links.edit': { probes: i => [{ path: '/links/' + i.link, version: 1, body: { active: false } }] },
  'capture.create': { probes: i => [
    { body: { sourceKind: 'typed', personId: i.person, fact: { body: 'planted' } } },
    { body: { sourceKind: 'typed', personId: own.person, task: { direction: 'mine', action: 'promise', summary: 'x', projectId: i.project } } },
    { body: { sourceKind: 'typed', personId: own.person, task: { direction: 'mine', action: 'promise', summary: 'x', requestId: i.request } } },
    { body: { sourceKind: 'typed', personId: own.person, task: { direction: 'mine', action: 'promise', summary: 'x', parentId: i.task } } },
    { body: { sourceKind: 'typed', personId: own.person, event: { kind: 'spoke', happenedAt: TODAY + 'T09:00:00Z', requestId: i.request } } }] },
  'events.create': { probes: i => [
    { body: { personId: i.person, kind: 'spoke', happenedAt: TODAY + 'T09:00:00Z' } },
    { body: { personId: own.person, kind: 'spoke', happenedAt: TODAY + 'T09:00:00Z', taskId: i.task } },
    { body: { personId: own.person, kind: 'spoke', happenedAt: TODAY + 'T09:00:00Z', referenceId: i.event } },
    { body: { personId: own.person, kind: 'spoke', happenedAt: TODAY + 'T09:00:00Z', requestId: i.request } }] },
  'tasks.transition': { probes: i => [1, 2].map(version => ({ path: `/tasks/${i.task}/transition`, version, body: { action: 'done', outcome: 'x' } })) },
  'projects.edit': { probes: i => [{ path: '/projects/' + i.project, version: 1, body: { title: 'Taken over' } }] },
  'requests.read': { probes: i => [{ path: '/requests/' + i.request }] },
  'requests.create': { probes: i => { const base = bodyFor(b.core, 'I need a mentor for a first-time builder.'); return [
    { body: { ...base, projectId: i.project } }, { body: { ...base, familyId: i.request } },
    { body: { ...base, filters: { ...base.filters, focus: i.person } } }, { body: { ...base, unaided: [i.person] } }] } },
  'requests.edit': { probes: i => ([1, 2, 3].map(version => ({ path: '/requests/' + i.request, version, body: { review: { useful: true } } })) as Probe[])
    .concat(['order', 'omit'].map(key => ({ path: '/requests/' + own.request, version: -1, body: { [key]: [i.person] } })))
    .concat(['saved', 'prepared', 'ratings', 'drafts'].map(key => ({ path: '/requests/' + own.request, version: -1, body: { [key]: { [i.person]: key === 'drafts' ? { whatsapp: { body: 'hi' } } : key === 'ratings' ? 'relevant' : true } } }))) },
  'export.read': { probes: i => [{ path: '/export/' + i.ticket }] },
  'erase.record': { probes: i => [...(['person', 'fact', 'link', 'task', 'project', 'request'] as const).map(kind => ({ body: { kind, id: i[kind] } })), { body: { kind: 'meeting', id: i.event } }, { body: { kind: 'photo', id: i.photo } }] },
  'meetings.create': { probes: i => [{ body: { personId: i.person, metOn: TODAY, note: 'planted' } }] },
  'account.notice': { plain: () => ({ body: { noticeVersion: 'founder-test-2027-03' } }) },
  'photos.selfie': { probes: i => [{ path: `/meetings/${i.event}/photo`, body: { jpeg: PICTURE, consent: true } }] },
  'photos.card': { probes: i => [{ path: `/people/${i.person}/cards`, body: { side: 2, jpeg: PICTURE, keep: true } }] },
  'photos.read': { probes: i => [{ path: '/photos/' + i.photo }] },
  'photos.contact': { probes: i => [{ path: `/people/${i.person}/photo`, body: { jpeg: FACE, consent: true } }] },
  // A's person as the one to keep, and A's person as the one to merge into B's own (version -2: B's own person, as it stands).
  'people.merge': { probes: i => ([1, 2, 7].map(version => ({ path: `/people/${i.person}/merge`, version, body: { otherId: own.person, otherVersion: 1, phones: [], emails: [] } })) as Probe[])
    .concat([{ path: `/people/${own.person}/merge`, version: -2, body: { otherId: i.person, otherVersion: 1, phones: [], emails: [] } }]) },
  'merges.undo': { probes: i => [{ path: `/merges/${i.merge}/undo` }] },
  'meetings.edit': { probes: i => [1, 2].map(version => ({ path: '/meetings/' + i.event, version, body: { note: 'planted' } })) },
}

const TABLES = ['accounts', 'people', 'facts', 'links', 'tasks', 'events', 'projects', 'requests', 'needs', 'recommendations', 'citations', 'drafts', 'feedback', 'meetings', 'photos', 'contact_points', 'merges']
const digest = async (acc: string) => Object.fromEntries(await Promise.all(TABLES.map(async t =>
  [t, (await k.owner.query(`select count(*)::int n, coalesce(md5(string_agg(md5(r::text), '' order by r.id)), '') h from cue.${t} r where ${t === 'accounts' ? 'id' : 'owner_id'} = $1`, [acc]))[0]])))
const first = async (acc: string, table: string) => (await k.owner.query(`select id from cue.${table} where owner_id = $1 order by created_at, id limit 1`, [acc]))[0].id as string
const idsOf = async (acc: string, who: 'A' | 'B', seed: any): Promise<Ids> => {
  const request = (await k.call(who, 'POST', '/requests', { body: bodyFor(seed.core, 'Who can advise on mentoring, EV charging and safeguarding?') })).json.data.id
  const ticket = (await k.call(who, 'POST', '/export')).json.data.ticket
  // a card picture on this member's first person, side 1 (the probes use the selfie and side 2, so they stay valid)
  const photo = (await k.call(who, 'POST', `/people/${await first(acc, 'people')}/cards`, { body: { side: 1, jpeg: PICTURE, keep: true } })).json.data.id as string
  // two people of this member's put together, so there is a merge to try to undo
  const pair = await Promise.all(['Merge Kept', 'Merge Other'].map(async displayName => (await k.call(who, 'POST', '/people', { body: { displayName, noticeRef: 'n' } })).json.data.id as string))
  const merge = (await k.call(who, 'POST', `/people/${pair[0]}/merge`, { version: 1, body: { otherId: pair[1], otherVersion: 1, phones: [], emails: [] } })).json.data.mergeId as string
  return { merge, photo, person: await first(acc, 'people'), fact: await first(acc, 'facts'), link: await first(acc, 'links'), task: await first(acc, 'tasks'), event: (await k.owner.query(`select id from cue.events where owner_id = $1 order by (kind = 'met') desc, created_at, id limit 1`, [acc]))[0].id as string, project: await first(acc, 'projects'), request, ticket }
}
const send = async (as: string | null, r: (typeof routes)[number], p: Probe) => {
  let version = p.version
  if (version === -1) version = (await k.call('B', 'GET', '/requests/' + own.request)).json.data.version // B's own shortlist, at its current version
  if (version === -2) version = (await k.call('B', 'GET', '/people/' + own.person)).json.data.person.version // B's own person, as it stands
  return k.call(as, r.method, p.path ?? r.path, { body: p.body, version })
}

beforeAll(async () => {
  k = await kit(); a = await seedPractice(k.owner, A); b = await seedPractice(k.owner, B)
  mine = await idsOf(A, 'A', a); own = await idsOf(B, 'B', b)
}, 120_000)
afterAll(() => k.close())

test('every route of the service has an access case, and there is no case for a route that does not exist', () => {
  expect(Object.keys(CASES).sort()).toEqual(routes.map(r => r.name).sort())
  for (const [name, c] of Object.entries(CASES)) expect([name, !!c.plain !== !!c.probes]).toEqual([name, true])
})

test('with no sign-in, or a sign-in the service does not know, every route answers 401 and nothing else', async () => {
  for (const r of routes) {
    const c = CASES[r.name], probes = c.plain ? [c.plain()] : c.probes!(mine)
    for (const p of probes) for (const token of [null, 'tok-nobody']) {
      const res = await send(token, r, p)
      expect([r.name, res.status, res.json.error.code]).toEqual([r.name, 401, 'E13'])
    }
  }
})

test('B using A’s ids gets exactly what B gets for ids that do not exist, and nothing of A’s changes', async () => {
  const before = await digest(A); let checked = 0
  for (const r of routes) {
    const c = CASES[r.name]; if (!c.probes) continue
    const real = c.probes(mine), fake = c.probes(RANDOM)
    for (let i = 0; i < real.length; i++) {
      const got = await send('B', r, real[i]), want = await send('B', r, fake[i])
      const label = `${r.name} #${i}`
      expect([label, got.status, got.json.error]).toEqual([label, want.status, want.json.error])
      expect([label, got.status, got.json.error?.code]).toEqual([label, 404, 'E14'])
      expect(JSON.stringify(got.json)).not.toContain(a.nameOf(mine.person))
      checked++
    }
  }
  expect(checked).toBeGreaterThan(35)
  expect(await digest(A)).toEqual(before)
})

test('B’s lists and B’s export hold none of A’s rows', async () => {
  const theirs = new Set<string>()
  for (const t of TABLES.slice(1)) for (const row of await k.owner.query(`select id from cue.${t} where owner_id = $1`, [A])) theirs.add(row.id)
  expect(theirs.size).toBeGreaterThan(60)
  const texts: string[] = []
  for (const r of routes.filter(x => x.method === 'GET' && !x.path.includes(':'))) texts.push(JSON.stringify((await k.call('B', 'GET', r.path)).json))
  k.setNow(new Date(k.now().getTime() + 2 * 3_600_000))
  const ticket = (await k.call('B', 'POST', '/export')).json.data.ticket; texts.push(JSON.stringify((await k.call('B', 'GET', '/export/' + ticket)).json))
  const all = texts.join('\n'); expect(all.length).toBeGreaterThan(5000)
  for (const id of theirs) expect(all.includes(id), id).toBe(false)
  expect(all).not.toContain(A)
})
