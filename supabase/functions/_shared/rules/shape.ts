// Reads the signed-in member's rows into the shapes demo 1.1's matching code works on.
// It runs inside the request's transaction, so the database's row rules already limit it to that member.
import type { Sql } from '../types.ts'
import type { DemoData } from './demo-core.d.ts'
import { label } from '../labels.js'

const day = (col: string) => `coalesce(to_char(${col}, 'YYYY-MM-DD'), '')`
const lagosDay = (col: string) => `to_char(${col} at time zone 'Africa/Lagos', 'YYYY-MM-DD')`

export async function loadShape(sql: Sql): Promise<DemoData & { runs: never[]; intros: never[] }> {
  const people = await sql.query<any>(`select id, display_name as name, coalesce(organisation,'') as org, coalesce(role_title,'') as role, coalesce(city,'') as city,
    coalesce(met_at,'') as place, tie::int as tie, state from people order by created_at, id`)
  const facts = await sql.query<any>(`select id, person_id as pid, body, ${day('observed_on')} as date, kind, source_kind as source, coalesce(source_ref,'') as ref,
    tags, searchable as match, provenance as proof, version::int as version, disputed from facts order by created_at, id`)
  const links = await sql.query<any>(`select id, via_id as via, target_id as target, relation as type, source_note as source, ${day('observed_on')} as date
    from links where active order by created_at, id`)
  const projects = await sql.query<any>(`select id, title as name, coalesce(purpose,'') as "desc", archived_at is not null as archived from projects order by created_at, id`)
  const tasks = await sql.query<any>(`select id, person_id as pid, summary, direction as side, action as type, status, ${day('due_on')} as due, ${day('snoozed_until')} as snooze,
    coalesce(project_id::text,'') as project, tags from tasks order by created_at, id`)
  const events = await sql.query<any>(`select id, person_id as pid, kind, ${lagosDay('happened_at')} as date, coalesce(summary,'') as summary, coalesce(task_id::text,'') as task
    from events order by happened_at desc, id`)
  return {
    people: people.map(p => ({ ...p, state: label('state', p.state) })),
    facts: facts.map(f => ({ ...f, kind: label('fact', f.kind), proof: label('proof', f.proof) })),
    links: links.map(l => ({ ...l, type: label('link', l.type) })),
    projects,
    tasks: tasks.map(t => ({ ...t, side: label('side', t.side), type: label('task', t.type), status: label('status', t.status) })),
    events: events.map(e => ({ ...e, kind: label('event', e.kind) })),
    runs: [], intros: [],
  }
}
