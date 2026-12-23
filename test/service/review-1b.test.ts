// Cases from the independent review of release 1B (23 December 2026). The first is the reviewer's own probe of the
// product's hardest rule, kept as a standing test; it passed as written. Each of the others failed before its fix.
import { test, expect, beforeAll, afterAll } from 'vitest'
import { kit, A, B } from './kit.ts'
import { seedPractice, bodyFor } from './seed.ts'
let k: any, a: any, b: any
const MENTOR = 'I need a mentor for a first-time builder.'
const BRIEF = 'Who can advise on mentoring, EV charging and safeguarding?'
const ZID = '7a1a0000-0000-4000-8000-00000000a001', ZFACT = '7a1a0000-0000-4000-8000-00000000a002', ZFACT2 = '7a1a0000-0000-4000-8000-00000000a003'
const RANDOM = '00000000-0000-4000-8000-00000000dead'
beforeAll(async () => {
  k = await kit(); a = await seedPractice(k.owner, A); b = await seedPractice(k.owner, B)
  await k.owner.query(`insert into cue.people(id,owner_id,display_name,city,notice_ref,tie) values($1,$2,'Zainab Uniquename','Kano','n',2)`, [ZID, A])
  await k.owner.query(`insert into cue.facts(id,owner_id,person_id,kind,body,source_kind,provenance,observed_on,confirmed_at,tags,searchable) values($1,$2,$3,'offer','Zainab offers mentoring to first-time builders','Conversation','confirmed','2026-12-20',now(),'{mentoring}',true)`, [ZFACT, A, ZID])
}, 60_000)
afterAll(() => k.close())
const post = (as: string, body: any, key?: string) => k.call(as, 'POST', '/requests', { body, key })
const get = async (as: string, id: string) => (await k.call(as, 'GET', '/requests/' + id)).json.data
const slots = (r: any) => r.cards.filter((c: any) => c.slot).sort((x: any, y: any) => x.slot - y.slot).map((c: any) => c.personId)
const patchAs = (as: string, id: string, version: number, body: any, key?: string) => k.call(as, 'PATCH', '/requests/' + id, { body, version, key })
const need = (label: string) => ({ label, required: [label.toLowerCase()], optional: [] })

test('a person only in A’s network is invisible to B by name, focus, exclude, unaided, project, family and every change key', async () => {
  // sanity: A does get Zainab
  const aReq = await get('A', (await post('A', bodyFor(a.core, MENTOR))).json.data.id)
  expect(aReq.cards.some((c: any) => c.personId === ZID)).toBe(true)
  const aPeople = new Set((await k.owner.query('select id from cue.people where owner_id = $1', [A])).map((p: any) => p.id))
  const aRows = new Set((await k.owner.query(`select id from cue.facts where owner_id = $1 union select id from cue.links where owner_id=$1 union select id from cue.recommendations where owner_id=$1`, [A])).map((p: any) => p.id))
  // B names her in the question, and in the exclusions
  const plain = await get('B', (await post('B', bodyFor(b.core, MENTOR))).json.data.id)
  const named = await post('B', { ...bodyFor(b.core, MENTOR), brief: 'I need a mentor for a first-time builder like Zainab Uniquename.' })
  expect(named.status).toBe(201)
  const namedR = await get('B', named.json.data.id)
  const excl = await get('B', (await post('B', { ...bodyFor(b.core, MENTOR), filters: { ...bodyFor(b.core, MENTOR).filters, exclude: 'Zainab Uniquename' } })).json.data.id)
  const shape = (r: any) => r.cards.map((c: any) => [c.personId, c.slot, c.quality, c.basis])
  expect(shape(namedR)).toEqual(shape(plain)); expect(shape(excl)).toEqual(shape(plain))
  for (const r of [plain, namedR, excl]) {
    const text = JSON.stringify({ ...r, brief: '', filters: { ...r.filters, exclude: '' } })
    expect(text).not.toMatch(/Zainab|Uniquename/)
    for (const id of [...aPeople, ...aRows]) expect(text.includes(id as string)).toBe(false)
  }
  // ids
  const base = bodyFor(b.core, MENTOR)
  const tries: [string, any][] = [
    ['focus', { ...base, filters: { ...base.filters, focus: ZID } }], ['unaided', { ...base, unaided: [ZID] }],
    ['projectId', { ...base, projectId: a.uuid('she') }], ['familyId', { ...base, familyId: aReq.familyId }],
  ]
  const ghost: [string, any][] = [
    ['focus', { ...base, filters: { ...base.filters, focus: RANDOM } }], ['unaided', { ...base, unaided: [RANDOM] }],
    ['projectId', { ...base, projectId: RANDOM }], ['familyId', { ...base, familyId: RANDOM }],
  ]
  for (let i = 0; i < tries.length; i++) {
    const real = await post('B', tries[i][1]), none = await post('B', ghost[i][1])
    expect([tries[i][0], real.status, real.json.error], tries[i][0]).toEqual([tries[i][0], 404, none.json.error])
    expect(real.json.error.code).toBe('E14')
  }
  // PATCH on B's own shortlist with A's person
  for (const body of [{ order: [ZID] }, { omit: [ZID] }, { saved: { [ZID]: true } }, { prepared: { [ZID]: true } }, { ratings: { [ZID]: 'relevant' } }, { drafts: { [ZID]: { whatsapp: { body: 'Hi' } } } }]) {
    const real = await patchAs('B', plain.id, plain.version, body)
    const none = await patchAs('B', plain.id, plain.version, JSON.parse(JSON.stringify(body).replaceAll(ZID, RANDOM)))
    expect([JSON.stringify(body), real.status, real.json.error]).toEqual([JSON.stringify(body), 404, none.json.error])
  }
  expect((await get('B', plain.id)).version).toBe(plain.version)
  // B against A's request id directly, all verbs
  for (const r of [await k.call('B', 'GET', '/requests/' + aReq.id), await patchAs('B', aReq.id, aReq.version, { custom: true }), await patchAs('B', aReq.id, 99, { review: { useful: true } })])
    expect([r.status, r.json.error.code, r.json.error.message]).toEqual([404, 'E14', 'Not found.'])
  // list
  const list = (await k.call('B', 'GET', '/requests')).json.data.items
  expect(JSON.stringify(list.map((r: any) => ({ ...r, brief: '', filters: {} })))).not.toMatch(/Zainab/)
  // receipts and logs hold no text
  const ops = await k.owner.query(`select result::text r, pg_column_size(result) n, command from cue.operations`)
  expect(ops.every((o: any) => !/Zainab|mentor|builder|Uniquename/i.test(o.r))).toBe(true)
  expect(JSON.stringify(k.logs)).not.toMatch(/Zainab|mentor|builder/i)
  expect(Object.keys(k.logs[0]).sort()).toEqual(['ms', 'route', 'status', 'traceId'])
})

test('a clarified question may say "not", "without" or "except"', async () => {
  const base = bodyFor(a.core, MENTOR)
  for (const brief of ['Who can advise on mentoring, but not Tunde?', 'I am not sure who can advise on mentoring', 'Who can mentor a builder without travelling?', 'Anyone for mentoring except recruiters?']) {
    const r = await post('A', { ...base, brief, helpType: 'advice', needs: [need('Mentoring')], filters: { ...base.filters, exclude: 'Tunde Afolayan' } })
    expect([brief, r.status, r.json.error?.message]).toEqual([brief, 201, undefined])
    const made = await get('A', r.json.data.id)
    expect(made.cards.length).toBeGreaterThan(0); expect(made.cards.map((c: any) => a.nameOf(c.personId))).not.toContain('Tunde Afolayan')
  }
  // a question with nothing the rules can read is still refused
  expect((await post('A', { ...base, brief: 'Who do I know that is not busy?', needs: [] })).status).toBe(422)
})

test('evidence is recorded against the need it supports, and no other', async () => {
  await k.owner.query(`insert into cue.facts(id,owner_id,person_id,kind,body,source_kind,provenance,observed_on,confirmed_at,tags,searchable) values($1,$2,$3,'experience','Zainab reviewed handover procedures','Conversation','confirmed','2026-12-21',now(),'{safeguarding}',true)`, [ZFACT2, A, ZID])
  const base = bodyFor(a.core, MENTOR)
  const r = await post('A', { ...base, brief: 'Who can advise on mentoring and safeguarding?', helpType: 'advice', needs: [need('Mentoring'), need('Safeguarding')] })
  expect(r.status).toBe(201)
  const card = (await get('A', r.json.data.id)).cards.find((c: any) => c.personId === ZID)
  expect(card.basis.hits).toEqual([0, 1])
  const rows = await k.owner.query(`select n.label, c.fact_id from cue.citations c join cue.needs n on n.id = c.need_id where c.recommendation_id = $1 order by n.position, c.fact_id`, [card.id])
  expect(rows.map((x: any) => [x.label, x.fact_id])).toEqual([['Mentoring', ZFACT], ['Safeguarding', ZFACT2]])
  await k.owner.query(`delete from cue.citations where fact_id = $1`, [ZFACT2]); await k.owner.query(`delete from cue.facts where id = $1`, [ZFACT2])
})

test('out of date stays out of date: blocking then restoring a person does not bring an old shortlist back', async () => {
  const id = (await post('A', bodyFor(a.core, BRIEF))).json.data.id
  let r = await get('A', id); const [first, second] = slots(r)
  expect((await patchAs('A', id, r.version, { drafts: { [first]: { whatsapp: { body: 'Hello there' } } } })).status).toBe(200)
  await k.owner.query(`update cue.people set state = 'blocked' where id = $1`, [first])
  expect((await get('A', id)).status).toBe('stale')
  await k.owner.query(`update cue.people set state = 'active' where id = $1`, [first])
  r = await get('A', id)
  expect(r.status).toBe('stale'); expect(r.cards.every((c: any) => !Object.keys(c.drafts).length)).toBe(true)
  expect((await patchAs('A', id, r.version, { order: [second] })).status).toBe(409)
  expect((await post('A', bodyFor(a.core, BRIEF))).json.data.status).toBe('ready') // a fresh question stands on the records as they now are
})

test('correcting a person on a shortlist, or the note on a route it used, puts it out of date', async () => {
  const id = (await post('A', bodyFor(a.core, BRIEF))).json.data.id
  const r = await get('A', id); expect(r.status).toBe('ready')
  await k.owner.query(`update cue.people set city = 'Kano' where id = $1`, [slots(r)[2]])
  expect((await get('A', id)).status).toBe('stale')
  const base = bodyFor(a.core, 'Who can introduce me to someone in EV charging?')
  const intro = await get('A', (await post('A', base)).json.data.id)
  expect(intro.status).toBe('ready'); expect(intro.cards[0].linkId).toBeTruthy()
  await k.owner.query(`update cue.links set source_note = source_note || ' (corrected)' where id = $1`, [intro.cards[0].linkId])
  expect((await get('A', intro.id)).status).toBe('stale')
  await k.owner.query(`update cue.people set city = 'Abuja' where id = $1`, [intro.cards[0].basis.target]) // the person to be introduced
  const again = await get('A', (await post('A', base)).json.data.id); expect(again.status).toBe('ready')
  await k.owner.query(`update cue.people set role_title = 'Engineer' where id = $1`, [again.cards[0].basis.target])
  expect((await get('A', again.id)).status).toBe('stale')
})

test('a change to an out-of-date shortlist is told so with its own answer, and a saved call can still be removed', async () => {
  const id = (await post('A', bodyFor(a.core, MENTOR))).json.data.id
  let r = await get('A', id); const p = slots(r)[0]
  expect((await patchAs('A', id, r.version, { saved: { [p]: true } })).status).toBe(200)
  await k.owner.query(`update cue.facts set body = body || ' (changed)' where id = $1`, [r.cards.find((c: any) => c.personId === p).basis.refs[0][0]])
  r = await get('A', id); expect(r.status).toBe('stale')
  for (const body of [{ order: [p] }, { saved: { [p]: true } }, { prepared: { [p]: true } }, { saved: { [p]: false }, prepared: { [p]: true } }, { drafts: { [p]: { whatsapp: { body: 'Hi' } } } }]) {
    const refused = await patchAs('A', id, r.version, body)
    expect([JSON.stringify(body), refused.status, refused.json.error]).toEqual([JSON.stringify(body), 409, { code: 'E15', message: 'The evidence has changed. Run the question again.', retryable: false }])
  }
  const removed = await patchAs('A', id, r.version, { saved: { [p]: false } })
  expect(removed.status).toBe(200)
  r = await get('A', id); expect(r.cards.find((c: any) => c.personId === p).saved).toBe(false); expect(r.status).toBe('stale')
})

// Two of the demo's submit rules the service repeats had no test of their own (found while writing the 1B test record).
test('a city both required and excluded is refused, and so is a question about unaccompanied school runs; neither is stored', async () => {
  const base = bodyFor(a.core, MENTOR), count = async () => (await k.owner.query(`select count(*)::int n from cue.requests where owner_id = $1`, [A]))[0].n
  const before = await count()
  const clash = await post('A', { ...base, filters: { ...base.filters, location: 'Only', cities: 'Lagos', avoid: 'Lagos' } })
  expect([clash.status, clash.json.error.message]).toEqual([422, 'A city is both included and excluded. Remove one constraint.'])
  const topic = await post('A', { ...base, needs: [need('Mentoring')], filters: { ...base.filters, exclude: 'mentoring' } })
  expect([topic.status, topic.json.error.message]).toEqual([422, 'A required topic is excluded. Remove one constraint.'])
  const unsafe = await post('A', { ...base, brief: 'Who can plan unaccompanied school runs for pupils?', needs: [need('Mentoring')] })
  expect([unsafe.status, unsafe.json.error.code]).toEqual([422, 'E11'])
  expect(await count()).toBe(before)
})

// Carried into release 1C from the 1B review's minor findings.
test('a question refuses every phrase the screen refuses, so the two cannot disagree', async () => {
  const base = bodyFor(a.core, MENTOR)
  for (const phrase of ['her medical diagnosis', 'the pupil details', 'restricted data', 'restricted\n data']) {
    const r = await post('A', { ...base, brief: `Who can advise on mentoring, given ${phrase}?` })
    expect([phrase, r.status, r.json.error?.code]).toEqual([phrase, 422, 'E11'])
  }
  expect((await post('A', { ...base, brief: 'Who can advise on our sickle cell awareness campaign and mentoring?' })).status).toBe(201) // a health topic is still allowed
})
test('a change with a malformed review, an emptied city under a city rule, or "by need" with no need chosen is refused and stores nothing', async () => {
  const base = bodyFor(a.core, BRIEF)
  const made = (await post('A', { ...base, filters: { ...base.filters, location: 'Prefer', cities: 'Lagos' } })).json.data
  const before = await get('A', made.id)
  const tries: [string, any][] = [['review as text', { review: 'yes' }], ['review as a list', { review: [true] }], ['review as nothing', { review: null }],
    ['city emptied', { cities: '' }], ['city of spaces', { cities: '  ' }], ['by need, none chosen', { rankMode: 'need', priority: -1 }], ['by need, none sent', { rankMode: 'need' }]]
  for (const [what, body] of tries) {
    const r = await patchAs('A', made.id, before.version, body)
    expect([what, r.status, r.json.error?.code]).toEqual([what, 422, 'E00'])
  }
  expect(await get('A', made.id)).toEqual(before)
  expect((await patchAs('A', made.id, before.version, { rankMode: 'need', priority: 0 })).status).toBe(200) // with a need chosen it is accepted
  const any = (await post('A', bodyFor(a.core, MENTOR))).json.data, anyNow = await get('A', any.id)
  expect((await patchAs('A', any.id, anyNow.version, { cities: '' })).status).toBe(200) // with no city rule, the city may be cleared
})
test('a question whose filters are not an object is refused', async () => {
  const base = bodyFor(a.core, MENTOR)
  for (const filters of ['Lagos', ['Lagos'], 7, null]) {
    const r = await post('A', { ...base, filters })
    expect([JSON.stringify(filters), r.status, r.json.error?.code]).toEqual([JSON.stringify(filters), 422, 'E00'])
  }
})
