// Turns "what the screen changed" into the service requests that save it.
// The screens are demo 1.1's: they change an in-memory copy and call commit(). plan() compares the copy before and
// after one save and works out the requests. Anything the service cannot store is refused here, before anything is sent.
import { runBody, toWire, SOURCE_LABEL } from './map.js'

export class StoreError extends Error {
  constructor(code, message, retryable = false, extra = {}) { super(message); this.code = code; this.retryable = retryable; Object.assign(this, extra) }
}
const unsupported = () => new StoreError('E00', 'This change is not available in this release yet.')
/** The note the member confirms when adding a person: an adult, recorded under the current notice. */
export const NOTICE_REF = 'Adult contact, recorded by the member · founder-test-2027-04'
const TRANSITIONS = new Set(['Done', 'Skipped', 'Reopened', 'Snoozed', 'Rescheduled'])
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
const noon = day => `${day}T12:00:00+01:00` // the screens record a day; noon in Lagos keeps it on that day
const index = list => new Map((list ?? []).map(x => [x.id, x]))
const put = (o, k, v) => { if (v !== undefined && v !== '' && v !== null) o[k] = v }

const plainName = s => String(s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
/** Any change outside what the service stores is refused, so text is never dropped while the screen says "saved". */
function strict(was, now, stored, bookkeeping = []) {
  for (const k of new Set([...Object.keys(was), ...Object.keys(now)])) if (!stored.includes(k) && !bookkeeping.includes(k) && !same(was[k] ?? '', now[k] ?? '')) throw unsupported()
}
const PERSON = ['name', 'org', 'role', 'city', 'place', 'email', 'phone', 'tie', 'state', 'website', 'address', 'phones', 'emails', 'others'], PERSON_BOOK = ['v', 'created', 'basis', 'entrySource', 'id', 'cards', 'cardShots', 'keepCard', 'photoId', 'photoShot', 'photoConsent', 'merges']
/** No more than one number or email, with no mark on it: what CueWho kept before release 2D.1. */
const plainList = list => !list?.length || list.length === 1 && !list[0].whatsapp && (list[0].label ?? 'mobile') === 'mobile'
function personBody(p, everyone = []) {
  const b = { displayName: p.name, noticeRef: NOTICE_REF }
  // The screen has already shown its "similar name" prompt and the member chose to keep both.
  if (everyone.some(x => x.id !== p.id && plainName(x.name) === plainName(p.name))) b.keepSeparate = true
  put(b, 'organisation', p.org); put(b, 'roleTitle', p.role); put(b, 'city', p.city); put(b, 'metAt', p.place)
  // Several numbers or emails, or a mark on the only one, go as the list. One plain number or email goes the simple way.
  if (plainList(p.phones)) put(b, 'phoneE164', p.phones?.[0]?.value ?? p.phone); else b.phones = p.phones
  if (plainList(p.emails)) put(b, 'email', p.emails?.[0]?.value ?? p.email); else b.emails = p.emails
  if (typeof p.tie === 'number') b.tie = p.tie
  put(b, 'website', p.website); put(b, 'workAddress', p.address)
  put(b, 'source', Object.keys(SOURCE_LABEL).find(k => SOURCE_LABEL[k] === p.entrySource)) // a typed person needs no source: it is the default
  return b
}
function taskBody(t) {
  const b = { direction: toWire('side', t.side), action: toWire('task', t.type), summary: t.summary }
  if (t.tags?.length) b.tags = t.tags; put(b, 'dueOn', t.due)
  put(b, 'projectId', t.project); put(b, 'requestId', t.rid); put(b, 'parentId', t.parent)
  return b
}
const yesNo = v => v === 'Yes' ? true : v === 'No' ? false : null
/** One of a contact's other cards as the service keeps it. */
const otherCard = c => ({ id: c.id, roleTitle: c.role ?? '', organisation: c.org ?? '', website: c.website ?? '', workAddress: c.address ?? '', city: c.city ?? '', phones: [...(c.phones ?? [])], emails: [...(c.emails ?? [])] })
/** One of the member's own cards as the service keeps it: its details and nothing the screens added. */
const ownCard = c => ({ id: c.id, label: c.label ?? '', displayName: c.displayName ?? '', roleTitle: c.roleTitle ?? '', organisation: c.organisation ?? '', phones: [...(c.phones ?? [])],
  email: c.email ?? '', website: c.website ?? '', city: c.city ?? '', colour: c.colour ?? 'violet', hidden: [...(c.hidden ?? [])] })
/** What changed on a shortlist, as one request. null when nothing the service keeps has changed. */
function runChange(was, now) {
  if (now.stale && !was.stale) return null // the screen marked it out of date and cleared its drafts; the service works that out itself
  strict(was, now, ['order', 'omit', 'custom', 'cfg', 'cards', 'rating', 'missed'], ['undo', 'stale', 'v', 'id', 'family', 'number', 'date', 'at', 'rule'])
  const body = {}
  if (!same(was.order, now.order)) body.order = now.order
  if (!same(was.omit ?? [], now.omit ?? [])) body.omit = now.omit ?? []
  if (!!was.custom !== !!now.custom) body.custom = !!now.custom
  strict(was.cfg, now.cfg, ['mode', 'priority', 'cities'])
  if (was.cfg.mode !== now.cfg.mode) body.rankMode = toWire('mode', now.cfg.mode)
  if ((was.cfg.priority ?? -1) !== (now.cfg.priority ?? -1)) body.priority = now.cfg.priority ?? -1
  if ((was.cfg.cities ?? '') !== (now.cfg.cities ?? '')) body.cities = now.cfg.cities ?? ''
  if (!same(Object.keys(was.cards).sort(), Object.keys(now.cards).sort())) throw unsupported()
  for (const pid of Object.keys(now.cards)) {
    const a = was.cards[pid], b = now.cards[pid]
    strict(a, b, ['saved', 'prepared', 'rating', 'drafts'])
    if (!!a.saved !== !!b.saved) (body.saved ??= {})[pid] = !!b.saved
    if (!!a.prepared !== !!b.prepared) (body.prepared ??= {})[pid] = !!b.prepared
    if ((a.rating || '') !== (b.rating || '')) (body.ratings ??= {})[pid] = b.rating ? toWire('rating', b.rating) : null
    for (const ch of new Set([...Object.keys(a.drafts ?? {}), ...Object.keys(b.drafts ?? {})])) {
      const d = b.drafts?.[ch]
      if (same(a.drafts?.[ch], d)) continue
      ((body.drafts ??= {})[pid] ??= {})[toWire('channel', ch)] = !d ? null : ch === 'Email' ? { subject: d.subject, body: d.body } : { body: d.body }
    }
  }
  if ((was.rating || '') !== (now.rating || '')) (body.review ??= {}).useful = yesNo(now.rating)
  if ((was.missed || '') !== (now.missed || '')) (body.review ??= {}).newValue = yesNo(now.missed)
  return Object.keys(body).length ? body : null
}
const noteBody = f => { const b = { body: f.body }; put(b, 'observedOn', f.date); if (f.tags?.length) b.tags = f.tags; return b }

/**
 * @returns {{steps: Array<{method:string, path:string[], body:object, version?:number|{of:string}, makes?:object}>, touched:string[]}}
 * path segments and body values may be ids the screen made up; the store swaps them for the service's as they are created.
 */
/**
 * What the member deleted, as one request each. Rows that go with a deleted person (their details, follow-ups, history
 * and routes) make no request of their own: the service removes them with the person.
 */
/** How you met: a `Met` history line the screens keep an event, a place and a private note on. */
const isMeeting = e => !!e.memory && e.kind === 'Met'
// Photos (release 2B). The screen holds a new picture as a JPEG address it drew itself; the service is sent the
// picture alone. A selfie goes only with the consent tick, a card picture only with the keep tick, and the
// practice sample never goes at all. The service checks all of this again.
const JPEG = /^data:image\/jpeg;base64,([A-Za-z0-9+/]+={0,2})$/
function jpegOf(address) { const m = JPEG.exec(String(address ?? '')); if (!m) throw unsupported(); return m[1] }
function selfieOf(e) {
  if (!e.photo) return null
  if (e.photoSample) throw unsupported()
  if (e.photoConsent !== true) throw new StoreError('E00', 'Confirm that everyone in the photo is an adult and agreed to you keeping it.')
  return { jpeg: jpegOf(e.photo), consent: true }
}
function cardSteps(p) {
  const shots = p.cardShots ?? []
  if (!shots.length) return []
  if (p.keepCard !== true || shots.length > 2 || shots.some(s => s.side !== 1 && s.side !== 2) || new Set(shots.map(s => s.side)).size !== shots.length) throw unsupported()
  return shots.map(s => ({ method: 'POST', path: ['/people/', p.id, '/cards'], body: { side: s.side, jpeg: jpegOf(s.jpeg), keep: true } }))
}
/** A contact photo the member has just added: sent only with the consent tick, and only where the person has none. */
function faceSteps(p, had) {
  if (!p.photoShot) return []
  if (had) throw unsupported() // one photo a person: the first is removed before another is added
  if (p.photoConsent !== true) throw new StoreError('E00', 'Confirm that this person is an adult and agreed to you keeping their photo.')
  return [{ method: 'POST', path: ['/people/', p.id, '/photo'], body: { jpeg: jpegOf(p.photoShot), consent: true } }]
}
function meetingBody(e) { const b = { personId: e.pid, metOn: e.date }; put(b, 'event', e.event); put(b, 'venue', e.venue); put(b, 'note', e.note); const shot = selfieOf(e); if (shot) b.photo = shot; return b }
function erasures(before, after) {
  const gone = k => (before[k] ?? []).filter(x => !(after[k] ?? []).some(y => y.id === x.id))
  const people = new Set(gone('people').map(p => p.id)), steps = []
  const add = (kind, id) => steps.push({ method: 'POST', path: ['/erase'], body: { kind, id }, erase: true })
  for (const id of people) add('person', id)
  for (const f of gone('facts')) if (!people.has(f.pid)) add('fact', f.id)
  for (const l of gone('links')) if (!people.has(l.via) && !people.has(l.target)) add('link', l.id)
  for (const t of gone('tasks')) if (!people.has(t.pid)) add('task', t.id)
  for (const e of gone('events')) if (!people.has(e.pid)) {
    if (!isMeeting(e)) throw unsupported() // only a meeting can be deleted on its own; any other history line cannot
    add('meeting', e.id)
  }
  // A selfie or a kept card picture removed on its own. One that goes with its meeting or its person makes no request.
  const was = { events: index(before.events), people: index(before.people) }
  for (const e of after.events ?? []) { const o = was.events.get(e.id); if (o?.photoId && !e.photoId) add('photo', o.photoId) }
  for (const p of after.people ?? []) for (const c of was.people.get(p.id)?.cards ?? []) if (!(p.cards ?? []).some(x => x.id === c.id)) add('photo', c.id)
  for (const p of after.people ?? []) { const o = was.people.get(p.id); if (o?.photoId && !p.photoId) add('photo', o.photoId) } // a contact photo removed on its own
  for (const p of gone('projects')) add('project', p.id)
  for (const r of gone('runs')) add('request', r.id)
  return steps
}

export function plan(before, after, opts = {}) {
  // Putting two contacts together, or putting them back, is one request that the service carries out whole. It is
  // sent alone, and everything is read again afterwards. Whatever the screen did around it is not sent.
  const alone = step => ({ steps: [step], touched: [], account: false, runs: [], projects: false, reload: true })
  if (after.merging) return alone({ method: 'POST', path: ['/people/', after.merging.keep, '/merge'], version: after.merging.v, body: after.merging.body, receipt: true })
  if (after.unmerging) return alone({ method: 'POST', path: ['/merges/', after.unmerging.id, '/undo'], body: {}, receipt: true })
  // A deletion is sent on its own. What the screen tidied around it (a shortlist marked out of date, a follow-up
  // detached from its project) is the service's to do, and everything is read again afterwards.
  const erase = erasures(before, after)
  if (erase.length) return { steps: erase, touched: [], account: false, runs: [], projects: false, reload: true }
  const steps = [], touched = new Set(), source = opts.source === 'pasted' ? 'pasted' : 'typed'
  if (!same(before.intros ?? [], after.intros ?? [])) throw unsupported() // introductions with two permissions arrive in a later stage
  const runs = new Set(), early = [], firstCreates = []
  let projects = false
  // Projects and shortlists. Edits carry the version the screen holds; new ones are created before anything that points at them.
  const PB = index(before.projects), RB = index(before.runs)
  for (const p of after.projects ?? []) {
    const o = PB.get(p.id)
    if (!o) { const body = { title: p.name }; put(body, 'purpose', p.desc); firstCreates.push({ method: 'POST', path: ['/projects'], body, makes: { self: p.id } }); projects = true; continue }
    strict(o, p, ['name', 'desc', 'archived'], ['v', 'id', 'date', 'icon'])
    const body = {}
    if (p.name !== o.name) body.title = p.name
    if ((p.desc ?? '') !== (o.desc ?? '')) body.purpose = p.desc ?? ''
    if (!!p.archived !== !!o.archived) body.archived = !!p.archived
    if (Object.keys(body).length) { early.push({ method: 'PATCH', path: ['/projects/', p.id], version: o.v, body }); projects = true }
  }
  for (const r of after.runs ?? []) {
    const o = RB.get(r.id)
    if (!o) {
      const body = runBody(r)
      if ((before.runs ?? []).some(x => x.family === r.family)) body.familyId = r.family
      firstCreates.push({ method: 'POST', path: ['/requests'], body, makes: { self: r.id } }); runs.add(r.id); continue
    }
    const body = runChange(o, r)
    if (body) { early.push({ method: 'PATCH', path: ['/requests/', r.id], version: o.v, body }); runs.add(r.id) }
  }
  const B = {}, A = {}
  for (const k of ['people', 'facts', 'links', 'tasks', 'events']) {
    B[k] = index(before[k]); A[k] = index(after[k])
  }
  const fresh = k => (after[k] ?? []).filter(x => !B[k].has(x.id))

  // 1. New things, grouped by the person they belong to
  const groups = new Map()
  const group = pid => { if (!groups.has(pid)) groups.set(pid, { tasks: [], notes: [], facts: [], events: [] }); return groups.get(pid) }
  for (const p of fresh('people')) group(p.id).person = p
  for (const t of fresh('tasks')) group(t.pid).tasks.push(t)
  for (const f of fresh('facts')) (f.kind === 'Private note' && !f.match ? group(f.pid).notes : group(f.pid).facts).push(f)
  const pictures = [] // sent last, so a picture the service refuses never holds back the words saved with it
  const explained = new Set() // history lines the service writes itself when a follow-up moves
  const moves = []
  for (const t of after.tasks ?? []) {
    const o = B.tasks.get(t.id); if (!o) continue
    let body = null
    if (o.status !== t.status) body = t.status === 'Open' ? { action: 'reopen' } : { action: t.status === 'Done' ? 'done' : 'skip', outcome: t.outcome }
    else if ((t.snooze || '') !== (o.snooze || '') && t.snooze) body = { action: 'snooze', until: t.snooze }
    else if ((t.due || '') !== (o.due || '')) { if (!t.due) throw unsupported(); body = { action: 'reschedule', dueOn: t.due } }
    if (!body) continue
    const line = fresh('events').find(e => e.task === t.id && TRANSITIONS.has(e.kind) && !explained.has(e.id))
    if (line) explained.add(line.id)
    moves.push({ method: 'POST', path: ['/tasks/', t.id, '/transition'], version: o.v, body }); touched.add(t.pid)
  }
  const meetings = []
  for (const e of fresh('events')) {
    if (isMeeting(e)) { meetings.push(e); touched.add(e.pid); continue } // saved on its own, so its note stays a meeting note
    if (explained.has(e.id)) continue
    if (TRANSITIONS.has(e.kind)) throw unsupported()
    group(e.pid).events.push(e)
  }
  for (const [pid, g] of groups) {
    touched.add(pid)
    const isNew = !!g.person
    const own = e => !e.task && !e.ref // an interaction with no earlier record to point at can ride in the capture
    const first = { task: g.tasks.shift(), event: g.events.find(own) }
    if (first.event) g.events.splice(g.events.indexOf(first.event), 1)
    if (first.event?.note) g.notes.unshift({ id: null, body: first.event.note, date: first.event.date })
    first.note = g.notes.shift()
    if (isNew && !first.task && !first.event && !first.note) steps.push({ method: 'POST', path: ['/people'], body: personBody(g.person, after.people), makes: { self: pid } })
    else if (first.task || first.event || first.note || isNew) {
      const body = { sourceKind: source }, makes = {}
      if (isNew) { body.person = personBody(g.person, after.people); makes.person = pid } else body.personId = pid
      if (first.task) { body.task = taskBody(first.task); makes.task = first.task.id }
      if (first.note) { body.fact = noteBody(first.note); if (first.note.id) makes.fact = first.note.id }
      if (first.event) { body.event = { kind: toWire('event', first.event.kind), happenedAt: noon(first.event.date) }; put(body.event, 'summary', first.event.summary); put(body.event, 'requestId', first.event.rid); makes.event = first.event.id }
      steps.push({ method: 'POST', path: ['/capture'], body, makes })
    }
    if (isNew) pictures.push(...cardSteps(g.person), ...faceSteps(g.person, false))
    for (const t of g.tasks) steps.push({ method: 'POST', path: ['/capture'], body: { sourceKind: source, personId: pid, task: taskBody(t) }, makes: { task: t.id } })
    for (const f of [...g.notes, ...g.facts]) {
      const body = { personId: pid, kind: toWire('fact', f.kind ?? 'Private note'), body: f.body, sourceKind: f.source || 'Conversation' }
      put(body, 'sourceRef', f.ref); put(body, 'observedOn', f.date); if (f.tags?.length) body.tags = f.tags
      steps.push({ method: 'POST', path: ['/facts'], body, makes: f.id ? { self: f.id } : undefined })
      if (f.match) steps.push({ method: 'PATCH', path: ['/facts/', f.id], version: { of: f.id }, body: { searchable: true } })
    }
    for (const e of g.events) {
      const body = { personId: pid, kind: toWire('event', e.kind), happenedAt: noon(e.date) }
      put(body, 'summary', e.summary); put(body, 'taskId', e.task); put(body, 'referenceId', e.ref); put(body, 'requestId', e.rid)
      steps.push({ method: 'POST', path: ['/events'], body, makes: { self: e.id } })
      if (e.note) steps.push({ method: 'POST', path: ['/facts'], body: { personId: pid, kind: 'note', body: e.note, sourceKind: 'Conversation', observedOn: e.date } })
    }
  }

  for (const e of meetings) steps.push({ method: 'POST', path: ['/meetings'], body: meetingBody(e), makes: { self: e.id } })

  // 2. Edits to what already exists. These carry the version the screen holds, so they go first:
  //    if another device has changed the record, the save stops before anything new is created.
  const created = [...firstCreates, ...steps.splice(0)]
  steps.push(...early)
  for (const p of after.people ?? []) {
    const o = B.people.get(p.id); if (!o) continue
    strict(o, p, PERSON, PERSON_BOOK)
    const body = {}, f = [['name', 'displayName'], ['org', 'organisation'], ['role', 'roleTitle'], ['city', 'city'], ['place', 'metAt'], ['email', 'email'], ['phone', 'phoneE164'], ['tie', 'tie'], ['website', 'website'], ['address', 'workAddress']]
    for (const [k, w] of f) if ((p[k] ?? '') !== (o[k] ?? '')) body[w] = p[k] ?? ''
    // A changed list of numbers or emails is sent whole, and then the single main value is not sent as well.
    // One plain value replacing one plain value (or none) goes the simple way, which an older service also understands.
    for (const [list, single, of] of [['phones', 'phoneE164', 'phone'], ['emails', 'email', 'email']]) {
      if (same(p[list] ?? [], o[list] ?? [])) continue
      if (plainList(p[list]) && plainList(o[list])) body[single] = p[list]?.[0]?.value ?? p[of] ?? ''
      else { body[list] = p[list] ?? []; delete body[single] }
    }
    if (p.state !== o.state) body.state = toWire('state', p.state)
    // The contact's other cards (release 2E.3) are sent whole when any of them changed.
    const others = (p.others ?? []).map(otherCard); if (JSON.stringify(others) !== JSON.stringify((o.others ?? []).map(otherCard))) body.otherCards = others
    if (Object.keys(body).length) { steps.push({ method: 'PATCH', path: ['/people/', p.id], version: o.v, body }); touched.add(p.id) }
    const kept = [...cardSteps(p), ...faceSteps(p, !!o.photoId)]; if (kept.length) { pictures.push(...kept); touched.add(p.id) }
  }
  for (const f of after.facts ?? []) {
    const o = B.facts.get(f.id); if (!o) continue
    strict(o, f, ['body', 'tags', 'kind', 'date', 'disputed', 'match', 'source', 'ref'], ['version', 'v', 'proof', 'template', 'id', 'pid'])
    const body = {}
    if (f.body !== o.body) body.body = f.body
    if ((f.source ?? '') !== (o.source ?? '')) body.sourceKind = f.source ?? ''
    if ((f.ref ?? '') !== (o.ref ?? '')) body.sourceRef = f.ref ?? ''
    if (!same(f.tags ?? [], o.tags ?? [])) body.tags = f.tags ?? []
    if (f.kind !== o.kind) body.kind = toWire('fact', f.kind)
    if ((f.date ?? '') !== (o.date ?? '')) body.observedOn = f.date
    if (!!f.disputed !== !!o.disputed) body.disputed = !!f.disputed
    if (!!f.match !== !!o.match && !(f.disputed && !f.match)) body.searchable = !!f.match
    else if (f.match && (body.body !== undefined)) body.searchable = true // the member re-approved the new wording in the same form
    if (Object.keys(body).length) { steps.push({ method: 'PATCH', path: ['/facts/', f.id], version: o.version, body }); touched.add(f.pid) }
  }
  for (const l of fresh('links')) {
    created.push({ method: 'POST', path: ['/links'], body: { viaId: l.via, targetId: l.target, relation: toWire('link', l.type), sourceNote: l.source, observedOn: l.date }, makes: { self: l.id } })
    touched.add(l.via); touched.add(l.target)
  }
  for (const l of after.links ?? []) {
    const o = B.links.get(l.id); if (!o) continue
    if (l.via !== o.via || l.target !== o.target || l.type !== o.type || (l.date ?? '') !== (o.date ?? '')) throw unsupported()
    if (l.source !== o.source) { steps.push({ method: 'PATCH', path: ['/links/', l.id], version: o.v, body: { sourceNote: l.source } }); touched.add(l.via); touched.add(l.target) }
  }
  for (const t of after.tasks ?? []) { const o = B.tasks.get(t.id); if (o) strict(o, t, ['status', 'snooze', 'due', 'outcome'], ['v', 'id']) }
  for (const e of after.events ?? []) {
    const o = B.events.get(e.id); if (!o) continue
    if (!isMeeting(o)) { strict(o, e, [], ['id', 'v']); continue }
    strict(o, e, ['date', 'event', 'venue', 'note'], ['id', 'v', 'summary', 'photo', 'photoConsent', 'photoSample']) // the service writes the summary from the event and the place
    if (e.photo && e.photo !== o.photo) {
      if (o.photoId) throw unsupported() // one selfie a meeting: the first is removed before another is added
      pictures.push({ method: 'POST', path: ['/meetings/', e.id, '/photo'], body: selfieOf(e) }); touched.add(e.pid)
    } else if ((e.photoSample ?? false) !== (o.photoSample ?? false)) throw unsupported()
    const body = {}
    if (e.date !== o.date) body.metOn = e.date
    for (const k of ['event', 'venue', 'note']) if ((e[k] ?? '') !== (o[k] ?? '')) body[k] = e[k] ?? ''
    if (Object.keys(body).length) { steps.push({ method: 'PATCH', path: ['/meetings/', e.id], version: o.v, body }); touched.add(e.pid) }
  }
  steps.push(...moves)

  // 3. The member's own settings. Only the name and reminders are kept by the service in release 1A.
  const u = {}, ub = before.user ?? {}, ua = after.user ?? {}
  if ((ua.name ?? '') !== (ub.name ?? '')) u.displayName = ua.name
  if (!!ua.remind !== !!ub.remind) u.reminders = !!ua.remind
  if (ua.cardColour && ua.cardColour !== (ub.cardColour ?? 'violet')) u.cardColour = ua.cardColour
  if (Object.keys(u).length) steps.push({ method: 'PATCH', path: ['/account'], version: ub.v, body: u })
  // The member's own cards (release 2E.2): the whole list, in order, under the account's version. When a settings
  // change goes first in the same save, the cards follow under the version that change made.
  const cardsNow = (ua.myCards ?? []).map(ownCard), cardsWere = (ub.myCards ?? []).map(ownCard), cardsChanged = JSON.stringify(cardsNow) !== JSON.stringify(cardsWere)
  if (cardsChanged) steps.push({ method: 'POST', path: ['/account/cards'], version: Object.keys(u).length ? { of: ub.id } : ub.v, body: { cards: cardsNow } })
  steps.push(...created, ...pictures)
  return { steps, touched: [...touched], account: Object.keys(u).length > 0 || cardsChanged, runs: [...runs], projects, reload: false }
}
