// One-off tool. Slices the demo's own note-reading functions out of demo 1.1 and runs its sample notes through them,
// so the service's port can be proved equal to the demo. Output: test/rules/fixtures.json (committed).
// Usage: node tools/freeze-rules.mjs
import { readFileSync, writeFileSync } from 'node:fs'
import vm from 'node:vm'

const html = readFileSync('docs/demo-1.1/CueWho_Platform_Demo.html', 'utf8')
const start = html.indexOf('const factories={personal(document,platformAccount){')
if (start < 0) throw new Error('Personal factory not found')
const src = html.slice(start, html.indexOf('</script>', start)).split('\n')
const end = src.findIndex(l => l.includes('enterprise(document'))
const lines = src.slice(0, end)

/** Take the statement that starts on the first line matching `re`, up to its balanced end. */
function take(re) {
  const i = lines.findIndex(l => re.test(l))
  if (i < 0) throw new Error('not found: ' + re)
  let out = '', depth = 0, seen = false
  for (let j = i; j < lines.length; j++) {
    out += lines[j] + '\n'
    for (const ch of lines[j].replace(/\/(?:\\.|[^/\n])+\/[gimsuy]*|'(?:\\.|[^'])*'|"(?:\\.|[^"])*"/g, '')) {
      if ('{[('.includes(ch)) { depth++; seen = true } else if ('}])'.includes(ch)) depth--
    }
    if (depth <= 0 && (seen || /;?\s*$/.test(lines[j]))) break
  }
  return out
}
const parts = [/^function briefIntent\(/, /^const key='cuewho\.platform\.personal/, /^const ties=\[/, /^const patterns=\[/,
  /^function localDay\(/, /^const shift=/, /^function relative\(/, /^const voiceExamples=\[/, /^function proposeNote\(/, /^const restricted=/].map(take)

const FIXED = Date.parse('2026-12-23T10:00:00Z')
class FixedDate extends Date { constructor(...a) { a.length ? super(...a) : super(FIXED) } static now() { return FIXED } }
const box = { Date: FixedDate, Intl, JSON, Math, String, Object, Array, RegExp, Set, out: null }
vm.createContext(box)
const extra = [
  'I promised to send samples on Friday',
  'Met Sade Bello at the Lagos summit. I promised to send the deck on Friday.',
  'Spoke with Chidi Okeke in Abuja. He agreed to share the tender list tomorrow.',
  'Just met Amina Yusuf at the fintech roundtable in Lagos, she offered to review our grant budget.',
  'Note for Tunde Bakare. Remind me to thank him for the introduction.',
  'She might help with the pitch if the board agrees.',
  'Kemi wants bottled zobo samples',
]
vm.runInContext(`let db={projects:[],user:{zone:'Africa/Lagos'}},offset=0;\n${parts.join('\n')}
out={ notes:[...voiceExamples.map(x=>Array.isArray(x)?x[1]:x), ...${JSON.stringify(extra)}].filter(t=>typeof t==='string').map(text=>({text, proposal: proposeNote(text)})),
  restricted:['his passport number is A1234','card 4111111111111111','Send the deck on Friday','her medical diagnosis came up','my password is hunter2','account number for the transfer','Met at the church hall in Jos'].map(text=>({text, value: restricted(text)})),
  relative:['on Friday','tomorrow','today','next Monday','by Wednesday','no day here'].map(text=>({text, value: relative(text)})) }`, box)
for (const n of box.out.notes) delete n.proposal.project
writeFileSync('test/rules/fixtures.json', JSON.stringify({ today: '2026-12-23', ...box.out }, null, 1) + '\n')
console.log(box.out.notes.length, 'notes,', box.out.restricted.length, 'restricted,', box.out.relative.length, 'relative')
