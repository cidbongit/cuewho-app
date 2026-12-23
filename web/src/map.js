// Between the service's rows and the shapes demo 1.1's screens read. Labels map one to one; an unknown label is an error.
const pairs = {
  task: { promise: 'Promise', reconnect: 'Reconnect', ask_advice: 'Ask advice', offer_help: 'Offer help', request_intro: 'Request introduction', share_feedback: 'Share feedback', collaborate: 'Collaborate', thank: 'Thank', check_in: 'Check in' },
  event: { spoke: 'Spoke', met: 'Met', received: 'Received', reply: 'Reply', attempted: 'Attempted', sent: 'Sent', delivered: 'Delivered', completed: 'Done', skipped: 'Skipped', reopened: 'Reopened', snoozed: 'Snoozed', rescheduled: 'Rescheduled' },
  fact: { skill: 'Skill', experience: 'Experience', interest: 'Interest', role: 'Role', offer: 'Offer', note: 'Private note' },
  state: { active: 'Active', archived: 'Archived', blocked: 'Do not contact' },
  link: { can_introduce: 'Can introduce', introduced_before: 'Introduced before', worked_with: 'Worked with', other: 'Other' },
  status: { open: 'Open', done: 'Done', skipped: 'Skipped' },
  side: { mine: 'Mine', theirs: 'Theirs' },
  proof: { entered: 'Entered', confirmed: 'Confirmed', linked: 'Linked' },
}
export const LABELS = pairs
const back = Object.fromEntries(Object.entries(pairs).map(([k, m]) => [k, Object.fromEntries(Object.entries(m).map(([w, l]) => [l, w]))]))
export function toWire(kind, label) {
  const w = back[kind]?.[label]
  if (!w) throw new Error(`No ${kind} called "${label}"`)
  return w
}
const label = (kind, wire) => pairs[kind][wire] ?? wire
const lagos = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos', year: 'numeric', month: '2-digit', day: '2-digit' })

export function toMirror(kind, r) {
  if (kind === 'person') return { id: r.id, v: r.version, name: r.displayName, org: r.organisation, role: r.roleTitle, city: r.city, email: r.email, phone: r.phoneE164,
    tie: r.tie, place: r.metAt, basis: r.noticeRef, state: label('state', r.state), created: Date.parse(r.createdAt) }
  if (kind === 'fact') return { id: r.id, version: r.version, pid: r.personId, body: r.body, kind: label('fact', r.kind), source: r.sourceKind, ref: r.sourceRef,
    proof: label('proof', r.provenance), date: r.observedOn, tags: r.tags ?? [], match: r.searchable, disputed: r.disputed }
  if (kind === 'link') return { id: r.id, v: r.version, via: r.viaId, target: r.targetId, type: label('link', r.relation), source: r.sourceNote, date: r.observedOn }
  if (kind === 'task') return { id: r.id, v: r.version, pid: r.personId, side: label('side', r.direction), type: label('task', r.action), summary: r.summary, tags: r.tags ?? [],
    due: r.dueOn ?? '', snooze: r.snoozedUntil ?? '', status: label('status', r.status), outcome: r.outcome ?? '', created: Date.parse(r.createdAt), project: '', rid: '', source: '' }
  if (kind === 'event') {
    const e = { id: r.id, pid: r.personId, task: r.taskId ?? '', kind: label('event', r.kind), date: lagos.format(new Date(r.happenedAt)), summary: r.summary ?? '', ref: r.referenceId ?? '' }
    return r.kind === 'met' ? { ...e, memory: true, event: e.summary, venue: '' } : e
  }
  throw new Error('Unknown kind ' + kind)
}
