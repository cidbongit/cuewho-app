// Two guards on free text, applied in the screen and again in the service.
// restricted: demo 1.1's rule, unchanged (identity, card and account numbers, passwords, medical diagnosis).
// sensitive: new in release 1A. The design blocks health, faith, ethnicity and politics; demo 1.1 has no rule for them.
// The list is deliberately short. It cannot tell a subject from a person, so it sometimes over-blocks
// ("Runs an HIV charity"). Naming a language, a venue or a job does not match.
import { demoRules } from './demo-rules.js'

const demo = demoRules('2000-01-01')
export const restricted = (text: string): boolean => demo.restricted(text)

export type Sensitive = 'health' | 'faith' | 'ethnicity' | 'politics'
const LISTS: [Sensitive, RegExp][] = [
  ['health', /\b(?:diagnos(?:is|ed)|hiv|aids|cancer|diabet(?:es|ic)|pregnan(?:t|cy)|miscarriage|depress(?:ion|ed)|mental health|in therapy|rehab|on medication|disabilit(?:y|ies)|sickle cell|hospitali[sz]ed)\b/i],
  ['faith', /\b(?:(?:is|are|was|being|as) (?:a |an )?(?:devout |practising |born.again )?(?:muslim|christian|catholic|pentecostal|anglican|atheist|traditionalist)|his faith|her faith|their faith|religio(?:n|us beliefs?))\b/i],
  ['ethnicity', /\b(?:(?:is|are|was|being) (?:a |an )?(?:yoruba|igbo|hausa|fulani|ijaw|tiv|efik|kanuri|urhobo)\b|tribe|tribal|ethnic(?:ity| group)?)\b/i],
  ['politics', /\b(?:(?:member|supporter|chieftain|card.carrier) of (?:the )?(?:apc|pdp|lp|labour party|nnpp|adc)|votes? for|voted for|political (?:leaning|views|affiliation))\b/i],
]
export function sensitive(text: string): Sensitive | null {
  for (const [kind, re] of LISTS) if (re.test(text)) return kind
  return null
}
