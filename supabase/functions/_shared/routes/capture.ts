// Quick capture: one reviewed note saved as a person (new or existing) plus any of a promise, a private note
// and an interaction. All of it is written in the request's one transaction, or none of it is.
import type { Route } from '../types.ts'
import { field } from '../errors.ts'
import { LIMITS, oneOf, text } from '../rules/fields.ts'
import { activePerson, createPerson } from './people.ts'
import { createFact } from './facts.ts'
import { createTask, own } from './tasks.ts'
import { INTERACTIONS, happened, insertEvent } from './events.ts'

const SOURCES = ['typed', 'pasted'] as const
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

export const captureRoutes: Route[] = [
  { method: 'POST', path: '/capture', name: 'capture.create', run: async (ctx, _p, raw) => {
    const b = raw as Record<string, unknown>
    const sourceKind = oneOf(b.sourceKind, 'the source', SOURCES)
    if (b.projectId != null || b.requestId != null) throw field('Projects and searches are not linked to captures yet.')
    const hasNew = b.person != null, hasOld = b.personId != null
    if (hasNew === hasOld) throw field('Select or add one person.')
    for (const k of ['person', 'event', 'task', 'fact']) if (b[k] != null && !isObject(b[k])) throw field(`Check ${k}.`)
    if (b.event == null && b.task == null && b.fact == null) throw field('Add a note, a promise or an interaction to save.')

    const data: Record<string, unknown> = {}
    let personId: string
    if (hasNew) { const p = await createPerson(ctx, b.person as Record<string, unknown>); personId = p.id; data.person = p }
    else personId = await activePerson(ctx, b.personId)

    let taskId: string | null = null
    if (b.task != null) { const t = await createTask(ctx, personId, b.task as Record<string, unknown>); taskId = t.id; data.task = t }
    if (b.fact != null) {
      const f = b.fact as Record<string, unknown>
      const made = await createFact(ctx, personId, { kind: 'note', body: f.body, sourceKind, observedOn: f.observedOn, tags: f.tags })
      data.fact = { id: made.id, version: made.version }
    }
    if (b.event != null) {
      const e = b.event as Record<string, unknown>
      const ev = await insertEvent(ctx, { personId, taskId, kind: oneOf(e.kind, 'the kind of interaction', INTERACTIONS),
        happenedAt: happened(ctx, e.happenedAt), summary: text(e.summary, 'What was said', LIMITS.summary), requestId: await own(ctx, 'requests', e.requestId) })
      data.event = { id: ev.id, version: ev.version, kind: ev.kind }
    }
    return { status: 201, data }
  } },
]
