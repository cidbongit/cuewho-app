// Runs demo 1.1's matching over one member's records. The rules themselves live in demo-core.js, generated from the demo.
import { demoCore } from './demo-core.js'
import type { DemoCard, DemoCfg, DemoData } from './demo-core.d.ts'

export const RULE_VERSION = 'Personal 1.1'
export type Core = ReturnType<typeof demoCore>

/** A core loaded with this member's records for today (Africa/Lagos). */
export function coreFor(data: DemoData, today: string, makeId: () => string): Core {
  const core = demoCore(today, makeId)
  core.load({ ...data, runs: [], intros: [] })
  return core
}
/** Everyone the rules find eligible, and the first three in order. */
export function runMatch(core: Core, cfg: DemoCfg): { cards: DemoCard[]; order: string[] } {
  const run = core.makeRun(cfg, '')
  return { cards: Object.values(run.cards), order: run.order }
}
/** True when a stored shortlist no longer stands: a person, a route or a piece of evidence it used has changed. */
export function isStale(core: Core, stored: { ruleVersion: string; cards: Pick<DemoCard, 'pid' | 'target' | 'via' | 'refs'>[] }): boolean {
  return core.stale({ rule: stored.ruleVersion, stale: false, cards: Object.fromEntries(stored.cards.map(k => [k.pid, k])) } as never)
}
