// The service's matching core is demo 1.1's own code. These are the pack's locked questions, answered on the demo's
// practice network: each must reach the decision the pack recorded for demo 1.1.
import { test, expect } from 'vitest'
import { execFileSync } from 'node:child_process'
import { readFileSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { demoCore } from '../../supabase/functions/_shared/rules/demo-core.js'

type Locked = { id: string; query: string; interpretation: string[]; help: string; people: string[]; decision: 'clarify' | 'gap' | 'supported' }
const locked: Locked[] = JSON.parse(readFileSync('docs/pack-1.1/Demo_regression.json', 'utf8')).lockedQuestions
const fresh = () => { let n = 0; const core = demoCore('2026-12-23', () => 't' + (++n)); core.seed(); return core }

test('the pack locks thirteen questions', () => { expect(locked).toHaveLength(13) })

test.each(locked)('$id $decision: $query', q => {
  const core = fresh(), cfg = core.parseBrief(q.query, '')
  if (q.decision === 'clarify') { expect(core.needsClarifying(q.query, cfg)).toBe(true); return }
  expect(core.needsClarifying(q.query, cfg)).toBe(false)
  expect(cfg.help).toBe(q.help)
  expect(cfg.needs.map(n => n.label)).toEqual(q.interpretation)
  const run = core.makeRun(cfg, '')
  expect(run.order.map(id => core.person(id).name)).toEqual(q.people)
  expect(run.rule).toBe('Personal 1.1')
  if (q.decision === 'gap') expect(core.gaps(run).map(n => n.label)).toEqual(q.interpretation)
  else expect(core.gaps(run)).toEqual([])
})

test('a mentor or a reviewer is never offered as a funder', () => {
  const core = fresh(), q = 'Who can fund a mentoring programme for SheCode.ai?', cfg = core.parseBrief(q, '')
  expect(cfg.funding).toBe(true)
  expect(core.makeRun(cfg, '').order).toEqual([])
})

test('the generated file is exactly what the tool writes from the demo', () => {
  const out = join(mkdtempSync(join(tmpdir(), 'cuewho-core-')), 'demo-core.js')
  execFileSync('node', ['tools/port-core.mjs'], { env: { ...process.env, CUEWHO_CORE_OUT: out } })
  expect(readFileSync(out, 'utf8')).toBe(readFileSync('supabase/functions/_shared/rules/demo-core.js', 'utf8'))
})
