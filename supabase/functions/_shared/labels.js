// The words the screens show for the values the service stores, one to one. Shared by the service and the screens.
const pairs = {
  task: { promise: 'Promise', reconnect: 'Reconnect', ask_advice: 'Ask advice', offer_help: 'Offer help', request_intro: 'Request introduction', share_feedback: 'Share feedback', collaborate: 'Collaborate', thank: 'Thank', check_in: 'Check in' },
  event: { spoke: 'Spoke', met: 'Met', received: 'Received', reply: 'Reply', attempted: 'Attempted', sent: 'Sent', delivered: 'Delivered', completed: 'Done', skipped: 'Skipped', reopened: 'Reopened', snoozed: 'Snoozed', rescheduled: 'Rescheduled' },
  fact: { skill: 'Skill', experience: 'Experience', interest: 'Interest', role: 'Role', offer: 'Offer', note: 'Private note' },
  state: { active: 'Active', archived: 'Archived', blocked: 'Do not contact' },
  link: { can_introduce: 'Can introduce', introduced_before: 'Introduced before', worked_with: 'Worked with', other: 'Other' },
  status: { open: 'Open', done: 'Done', skipped: 'Skipped' },
  side: { mine: 'Mine', theirs: 'Theirs' },
  proof: { entered: 'Entered', confirmed: 'Confirmed', linked: 'Linked' },
  help: { advice: 'Advice', funding: 'Funding', introduction: 'Introduction', feedback: 'Feedback', collaboration: 'Collaboration', encouragement: 'Encouragement', hands_on: 'Hands-on work' },
  mode: { fit: 'Best fit', close: 'Closest ties', recent: 'Recent contact', city: 'City first', need: 'Priority need' },
  rating: { relevant: 'Relevant', irrelevant: 'Not relevant', uncertain: 'Not sure' },
  channel: { whatsapp: 'WhatsApp', email: 'Email' },
}
export const LABELS = pairs
const back = Object.fromEntries(Object.entries(pairs).map(([k, m]) => [k, Object.fromEntries(Object.entries(m).map(([w, l]) => [l, w]))]))
export function toWire(kind, label) {
  const w = back[kind]?.[label]
  if (!w) throw new Error(`No ${kind} called "${label}"`)
  return w
}
/** The screen label for a stored value. A value with no label is returned as it is. */
export const label = (kind, wire) => pairs[kind]?.[wire] ?? wire
