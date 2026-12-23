// Reading a typed or pasted note into reviewable fields. The reading is demo 1.1's own (see demo-rules.js).
// Nothing here saves anything: the member reviews every field before a capture is sent.
import { demoRules } from './demo-rules.js'

export type Proposal = {
  privateText: string; name: string; event: string; venue: string; when: string; summary: string
  side: 'Mine' | 'Theirs' | ''; topic: string; offer: string; metOn: string; met: boolean; context: string
}
/** today is 'YYYY-MM-DD' in Africa/Lagos. */
export function proposeNote(text: string, today: string): Proposal {
  const { project: _unused, ...rest } = demoRules(today).proposeNote(text)
  return rest as Proposal
}
export function relative(text: string, today: string): string {
  return demoRules(today).relative(text)
}
