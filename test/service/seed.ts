// Loads demo 1.1's practice network into one test account, as rows. Test-only: never deployed.
import type { Sql } from '../../supabase/functions/_shared/types.ts'
import { demoCore } from '../../supabase/functions/_shared/rules/demo-core.js'
import { toWire } from '../../supabase/functions/_shared/labels.js'

export async function seedPractice(owner: Sql, account: string, today = '2026-12-23') {
  let n = 0; const core = demoCore(today, () => 's' + (++n)), d = core.seed()
  const ids = new Map<string, string>(), names = new Map<string, string>(), tail = account.slice(-4)
  const uuid = (demoId: string) => { if (!ids.has(demoId)) ids.set(demoId, `5eed0000-0000-4000-8000-${tail}${String(ids.size + 1).padStart(8, '0')}`); return ids.get(demoId)! }
  for (const p of d.projects) await owner.query(`insert into cue.projects(id,owner_id,title,purpose,archived_at) values($1,$2,$3,$4,$5)`,
    [uuid(p.id), account, p.name, p.desc || null, p.archived ? new Date().toISOString() : null])
  for (const p of d.people) {
    names.set(uuid(p.id), p.name)
    await owner.query(`insert into cue.people(id,owner_id,display_name,organisation,role_title,city,met_at,tie,notice_ref,state) values($1,$2,$3,$4,$5,$6,$7,$8,'Practice network',$9)`,
      [uuid(p.id), account, p.name, p.org || null, p.role || null, p.city || null, p.place || null, p.tie, toWire('state', p.state)])
  }
  for (const f of d.facts) await owner.query(
    `insert into cue.facts(id,owner_id,person_id,kind,body,source_kind,source_ref,provenance,observed_on,confirmed_at,tags,searchable,disputed)
     values($1,$2,$3,$4,$5,$6,$7,$8,$9::date,$10::timestamptz,$11::text[],$12,$13)`,
    [uuid(f.id), account, uuid(f.pid), toWire('fact', f.kind), f.body, f.source, f.ref || null, toWire('proof', f.proof), f.date,
      f.proof === 'Confirmed' ? today + 'T08:00:00Z' : null, f.tags, f.match, f.disputed])
  for (const l of d.links) await owner.query(`insert into cue.links(id,owner_id,via_id,target_id,relation,source_note,observed_on) values($1,$2,$3,$4,$5,$6,$7::date)`,
    [uuid(l.id), account, uuid(l.via), uuid(l.target), toWire('link', l.type), l.source, l.date])
  for (const t of d.tasks) await owner.query(
    `insert into cue.tasks(id,owner_id,person_id,project_id,direction,action,summary,tags,due_on,status,closed_at,outcome) values($1,$2,$3,$4,$5,$6,$7,$8::text[],$9::date,$10,$11::timestamptz,$12)`,
    [uuid(t.id), account, uuid(t.pid), t.project ? uuid(t.project) : null, toWire('side', t.side), toWire('task', t.type), t.summary, t.tags, t.due || null,
      toWire('status', t.status), t.status === 'Open' ? null : today + 'T08:00:00Z', t.status === 'Open' ? null : 'Closed in the practice network'])
  for (const e of d.events) await owner.query(`insert into cue.events(id,owner_id,person_id,task_id,kind,happened_at,summary) values($1,$2,$3,$4,$5,$6::timestamptz,$7)`,
    [uuid(e.id), account, uuid(e.pid), e.task ? uuid(e.task) : null, toWire('event', e.kind), e.date + 'T12:00:00+01:00', e.summary || null])
  return { core, uuid, nameOf: (id: string) => names.get(id) ?? id, demo: d }
}

/** The request body the screen would send for a question, as the demo's own reading of it. */
export function bodyFor(core: ReturnType<typeof demoCore>, q: string, extra: Record<string, unknown> = {}) {
  const c = core.parseBrief(q, '')
  return { brief: q, helpType: toWire('help', c.help), rankMode: toWire('mode', c.mode), priority: c.priority, needs: c.needs,
    filters: { cities: c.cities, location: c.location, exclude: c.exclude, avoid: c.avoid, focus: '', funding: !!c.funding, mixedMoney: !!c.mixedMoney, explain: c.explain ?? '' }, ...extra }
}
