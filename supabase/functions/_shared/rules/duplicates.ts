// Same-name check. Two people are "the same name" when their names match without case, spacing, punctuation or accents.
// Release 1A does not use the demo's looser first-name match: in a real network it would fire on every second Chidi.
import { demoRules } from './demo-rules.js'
const demo = demoRules('2000-01-01')
export const normaliseName = (s: string): string => demo.norm(s)
export const sameName = (a: string, b: string): boolean => normaliseName(a) !== '' && normaliseName(a) === normaliseName(b)
