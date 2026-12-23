export type DemoNeed = { label: string; required: string[]; optional: string[] }
export type DemoCfg = { brief: string; project: string; help: string; needs: DemoNeed[]; cities: string; location: string; exclude: string; avoid: string
  mode: string; priority: number; focus: string; funding?: boolean; mixedMoney?: boolean; explain?: string; [k: string]: unknown }
export type DemoCard = { pid: string; target: string; via: string; hits: number[]; refs: [string, number][]; offers: boolean; strong: boolean; extras: number
  recent: number; tie: number; last: number; city: boolean; owe: string; deadline: string; saved: boolean; prepared: boolean; drafts: Record<string, unknown>; rating: string }
export type DemoRun = { id: string; family: string; number: number; date: string; cfg: DemoCfg; cards: Record<string, DemoCard>; order: string[]; omit: string[]
  undo: unknown; rule: string; rating: string; stale: boolean; custom?: boolean }
export type DemoData = { user?: Record<string, unknown>; people: any[]; facts: any[]; links: any[]; projects: any[]; tasks: any[]; events: any[]; runs?: DemoRun[]; intros?: any[] }
export function demoCore(today: string, makeId: () => string): {
  load(data: DemoData): DemoData & { runs: DemoRun[] }
  seed(): DemoData & { runs: DemoRun[] }
  db(): DemoData & { runs: DemoRun[] }
  parseBrief(q: string, projectId?: string): DemoCfg
  needsClarifying(q: string, cfg: DemoCfg): boolean
  unsafeQuestion(q: string): boolean
  briefIntent(q: string): { intro?: boolean; money?: boolean; [k: string]: unknown }
  makeRun(cfg: DemoCfg, family?: string): DemoRun
  stale(run: DemoRun): boolean
  gaps(run: DemoRun, order?: string[]): DemoNeed[]
  rank(cfg: DemoCfg, cards: DemoCard[], omit?: string[]): DemoCard[]
  candidates(cfg: DemoCfg): DemoCard[]
  norm(s: unknown): string
  tags(s: unknown): string[]
  tagKey(i: number): string
  topics: string[]
  usable(f: unknown): boolean
  routeOK(l: unknown): boolean
  helpTypes: string[]
  modes: string[]
  person(id: string): any
}
