// Two guards on free text, applied in the screen and again in the service.
// restricted: demo 1.1's rule, unchanged (identity, card and account numbers, passwords, medical diagnosis).
// sensitive: new in release 1A. The design blocks health, faith, ethnicity and politics; demo 1.1 has no rule for them.
// The list is deliberately short. It cannot tell a subject from a person, so it sometimes over-blocks
// ("Runs an HIV charity"). Naming a language, a venue or a job does not match.
import { demoRules } from './demo-rules.js'

const demo = demoRules('2000-01-01')
/** Line breaks and runs of spaces are flattened first, so a pasted message cannot slip a phrase past the lists. */
const flat = (text: string) => text.replace(/\s+/g, ' ')
export const restricted = (text: string): boolean => demo.restricted(flat(text))

export type Sensitive = 'identity' | 'health' | 'faith' | 'ethnicity' | 'politics'
const LISTS: [Sensitive, RegExp][] = [
  ['identity', /\b(?:nin|bvn)\b\D{0,20}\d{6,}/i],
  ['health', /\b(?:diagnos(?:is|ed)|hiv|aids|cancer|diabet(?:es|ic)|pregnan(?:t|cy)|miscarriage|depress(?:ion|ed)|mental health|in therapy|rehab|on medication|disabilit(?:y|ies)|sickle cell|hospitali[sz]ed)\b/i],
  ['faith', /(?:\b(?:is|are|was|being|as)|['’]s) (?:a |an )?(?:devout |practising |born.again )?(?:muslim|christian|catholic|pentecostal|anglican|atheist|traditionalist)\b|\b(?:his faith|her faith|their faith|religio(?:n|us beliefs?))\b/i],
  ['ethnicity', /(?:\b(?:is|are|was|being)|['’]s) (?:a |an )?(?:yoruba|igbo|hausa|fulani|ijaw|tiv|efik|kanuri|urhobo)\b|\b(?:tribe|tribal|ethnic(?:ity| group)?)\b/i],
  ['politics', /\b(?:(?:member|supporter|chieftain|card.carrier) of (?:the )?(?:apc|pdp|lp|labour party|nnpp|adc)|votes? for|voted for|political (?:leaning|views|affiliation))\b/i],
]
/** health: false is for questions and drafts, which are about the member's project and not a note about a person. */
export function sensitive(text: string, opts: { health?: boolean } = {}): Sensitive | null {
  const t = flat(text)
  for (const [kind, re] of LISTS) if ((kind !== 'health' || opts.health !== false) && re.test(t)) return kind
  return null
}
/** The demo's rule for text that will leave CueWho in a draft: no address, link or phone number. */
export const risky = (text: string): boolean => /@|https?:\/\/|\+?\d[\d\s()-]{8,}\d/i.test(text)
