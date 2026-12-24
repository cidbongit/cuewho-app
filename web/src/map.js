// Between the service's rows and the shapes demo 1.1's screens read. Labels map one to one; an unknown label is an error.
import { LABELS, toWire, label } from '../../supabase/functions/_shared/labels.js'
export { LABELS, toWire }
const lagos = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos', year: 'numeric', month: '2-digit', day: '2-digit' })

/** Where a person first came in, in the screens' words. */
export const SOURCE_LABEL = { card: 'Business card', phone: 'Phone contact', file: 'Connections file' }
export function toMirror(kind, r) {
  if (kind === 'person') return { id: r.id, v: r.version, name: r.displayName, org: r.organisation, role: r.roleTitle, city: r.city, email: r.email, phone: r.phoneE164,
    tie: r.tie, place: r.metAt, basis: r.noticeRef, state: label('state', r.state), created: Date.parse(r.createdAt),
    website: r.website ?? '', address: r.workAddress ?? '', entrySource: SOURCE_LABEL[r.source] ?? 'Manual',
    cards: r.cards ?? [],
    // the contact photo, by id (fetched only when shown), and the merges into this person that can still be undone
    photoId: r.photoId ?? '', merges: (r.merges ?? []).map(m => ({ id: m.id, name: m.name, at: m.mergedAt, until: m.undoUntil })),
    // the contact's other cards (release 2E.3): the main card is the person's own role and organisation above
    others: (r.otherCards ?? []).map(c => ({ id: c.id, role: c.roleTitle ?? '', org: c.organisation ?? '', website: c.website ?? '', address: c.workAddress ?? '', city: c.city ?? '', phones: [...(c.phones ?? [])], emails: [...(c.emails ?? [])] })),
    // every number and email; the main one of each is also `phone` and `email`, as before. A person from before
    // release 2D.1 has only the single number and email, shown here as the main ones.
    phones: (r.phones?.length ? r.phones : r.phoneE164 ? [{ value: r.phoneE164, main: true }] : []).map(n => ({ value: n.value, label: n.label ?? 'mobile', whatsapp: !!n.whatsapp, main: !!n.main })),
    emails: (r.emails?.length ? r.emails : r.email ? [{ value: r.email, main: true }] : []).map(n => ({ value: n.value, main: !!n.main })) } // kept card pictures, by id and side; a picture itself is fetched only when it is shown
  if (kind === 'fact') return { id: r.id, version: r.version, pid: r.personId, body: r.body, kind: label('fact', r.kind), source: r.sourceKind, ref: r.sourceRef,
    proof: label('proof', r.provenance), date: r.observedOn, tags: r.tags ?? [], match: r.searchable, disputed: r.disputed }
  if (kind === 'link') return { id: r.id, v: r.version, via: r.viaId, target: r.targetId, type: label('link', r.relation), source: r.sourceNote, date: r.observedOn }
  if (kind === 'task') return { id: r.id, v: r.version, pid: r.personId, side: label('side', r.direction), type: label('task', r.action), summary: r.summary, tags: r.tags ?? [],
    due: r.dueOn ?? '', snooze: r.snoozedUntil ?? '', status: label('status', r.status), outcome: r.outcome ?? '', created: Date.parse(r.createdAt),
    project: r.projectId ?? '', rid: r.requestId ?? '', parent: r.parentId ?? '', source: '' }
  if (kind === 'event') {
    const e = { id: r.id, v: r.version, pid: r.personId, task: r.taskId ?? '', kind: label('event', r.kind), date: lagos.format(new Date(r.happenedAt)), summary: r.summary ?? '', ref: r.referenceId ?? '', rid: r.requestId ?? '' }
    if (r.kind !== 'met') return e
    // How you met. A `met` line from before release 2A has no meeting: what was written then shows as the event.
    const m = r.meeting
    return { ...e, memory: true, event: m ? m.event : e.summary === 'Met in person' ? '' : e.summary, venue: m?.venue ?? '', note: m?.note ?? '', photoId: r.photoId ?? '' }
  }
  if (kind === 'project') return { id: r.id, v: r.version, name: r.title, desc: r.purpose ?? '', archived: !!r.archived, date: lagos.format(new Date(r.createdAt)), icon: 'FolderClosed' }
  if (kind === 'run') {
    const f = r.filters ?? {}, yesNo = v => v === true ? 'Yes' : v === false ? 'No' : ''
    // The question as the screens hold it. The demo writes the funding flags and the explanation only when they are set.
    const cfg = { brief: r.brief, project: r.projectId ?? '', help: label('help', r.helpType), needs: r.needs ?? [], cities: f.cities ?? '', location: f.location ?? 'Any',
      exclude: f.exclude ?? '', avoid: f.avoid ?? '', mode: label('mode', r.rankMode), priority: r.priority ?? -1, focus: f.focus ?? '' }
    if (f.funding) cfg.funding = true
    if (f.explain) cfg.explain = f.explain
    if (f.mixedMoney) cfg.mixedMoney = true
    cfg.unaided = f.unaided ?? []
    const cards = {}
    for (const c of r.cards ?? []) cards[c.personId] = { pid: c.personId, via: c.linkId ?? '', recId: c.id, ...c.basis, saved: !!c.saved, prepared: !!c.prepared,
      rating: c.rating ? label('rating', c.rating) : '',
      drafts: Object.fromEntries(Object.entries(c.drafts ?? {}).map(([ch, d]) => [label('channel', ch), { body: d.body, subject: d.subject ?? '' }])) }
    const order = (r.cards ?? []).filter(c => c.slot).sort((x, y) => x.slot - y.slot).map(c => c.personId)
    return { id: r.id, v: r.version, family: r.familyId, number: r.revision, date: lagos.format(new Date(r.createdAt)), at: r.createdAt, cfg, cards, order, omit: f.omit ?? [], undo: null,
      rule: r.ruleVersion, rating: yesNo(r.review?.useful), missed: yesNo(r.review?.newValue), stale: r.status === 'stale', custom: !!f.custom }
  }
  throw new Error('Unknown kind ' + kind)
}
/** What the service needs to answer a question the member has confirmed on screen. */
export function runBody(run) {
  const c = run.cfg, b = { brief: c.brief }
  if (c.project) b.projectId = c.project
  Object.assign(b, { helpType: toWire('help', c.help), rankMode: toWire('mode', c.mode), priority: c.priority ?? -1, needs: c.needs,
    filters: { cities: c.cities ?? '', location: c.location ?? 'Any', exclude: c.exclude ?? '', avoid: c.avoid ?? '', focus: c.focus ?? '', funding: !!c.funding, mixedMoney: !!c.mixedMoney, explain: c.explain ?? '' } })
  if (c.unaided?.length) b.unaided = c.unaided
  return b
}
