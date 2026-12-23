// "Who should I call first?" A question is matched by demo 1.1's rules over the member's own records and stored
// with the people found, the evidence used and the versions of that evidence. Nothing here reads anyone else's rows:
// every query runs under the member's account context.
import type { Ctx, Route } from '../types.ts'
import { ApiError, field, notFound } from '../errors.ts'
import { oneOf, question } from '../rules/fields.ts'
import { loadShape } from '../rules/shape.ts'
import { RULE_VERSION, coreFor, isStale, runMatch, type Core } from '../rules/match.ts'
import type { DemoCfg, DemoNeed } from '../rules/demo-core.d.ts'
import { LABELS, label } from '../labels.js'
import { isUuid } from '../http.ts'
import { TS, id, page } from './util.ts'

export const HELP = Object.keys(LABELS.help), MODES = Object.keys(LABELS.mode)
const LOCATIONS = ['Any', 'Only', 'Prefer'] as const
export const REQUEST_LIMITS = { brief: 650, label: 80, topic: 40, topics: 8, cities: 160, exclude: 180, avoid: 120, explain: 300, needs: 3, slots: 3, unaided: 5 }
const json = (ph: string) => `${ph}::text::jsonb`
const textArray = (ph: string) => `array(select jsonb_array_elements_text(${ph}::text::jsonb))`

type Filters = { cities: string; location: string; exclude: string; avoid: string; focus: string; funding: boolean; mixedMoney: boolean; explain: string
  omit: string[]; custom: boolean; unaided: string[] }

function topicList(core: Core, v: unknown, what: string, required: boolean): string[] {
  if (!Array.isArray(v) || v.length > REQUEST_LIMITS.topics) throw field(`Use up to eight ${what}.`)
  const out = [...new Set(v.map(t => core.norm(question(t, 'A topic', REQUEST_LIMITS.topic, true))).filter(Boolean))]
  if (required && !out.length) throw field('Give each need a label and at least one specific required topic.')
  return out
}
function people(v: unknown, known: Set<string>, max: number, what: string): string[] {
  if (v === undefined || v === null) return []
  if (!Array.isArray(v) || v.length > max || new Set(v).size !== v.length) throw field(`Choose up to ${max} different people for ${what}.`)
  return v.map(x => { const p = id(x); if (!known.has(p)) throw notFound(); return p })
}

/** The checks demo 1.1 makes before it searches, applied again here. Returns the question as the rules read it. */
function readQuestion(core: Core, b: Record<string, unknown>, known: Set<string>): { cfg: DemoCfg; helpType: string; rankMode: string; filters: Filters } {
  const brief = question(b.brief, 'The question', REQUEST_LIMITS.brief, true)
  if (core.unsafeQuestion(brief)) throw new ApiError(422, 'E11', 'Keep school runs adult-accompanied. Ask an aggregate question and leave out any pupil details.')
  const helpType = oneOf(b.helpType, 'the kind of help', HELP), rankMode = oneOf(b.rankMode ?? 'fit', 'the order', MODES)
  if (!Array.isArray(b.needs) || !b.needs.length || b.needs.length > REQUEST_LIMITS.needs) throw field('Confirm between one and three needs before searching.')
  const needs: DemoNeed[] = b.needs.map(raw => {
    const n = (raw ?? {}) as Record<string, unknown>
    const need = { label: question(n.label, 'A need', REQUEST_LIMITS.label, true), required: topicList(core, n.required, 'required topics', true), optional: topicList(core, n.optional ?? [], 'optional topics', false) }
    if (need.required.some(t => ['buyer', 'help'].includes(t))) throw field('Give each need a label and at least one specific required topic.')
    return need
  })
  if (new Set(needs.map(n => core.norm(n.label))).size < needs.length) throw field('Each need should be different.')
  const f = (b.filters ?? {}) as Record<string, unknown>
  const filters: Filters = {
    cities: question(f.cities, 'Cities', REQUEST_LIMITS.cities), location: oneOf(f.location ?? 'Any', 'the location rule', LOCATIONS),
    exclude: question(f.exclude, 'Exclusions', REQUEST_LIMITS.exclude), avoid: question(f.avoid, 'Excluded cities', REQUEST_LIMITS.avoid),
    focus: f.focus ? people([f.focus], known, 1, 'the search')[0] : '', funding: f.funding === true, mixedMoney: f.mixedMoney === true,
    explain: question(f.explain, 'The explanation', REQUEST_LIMITS.explain), omit: [], custom: false, unaided: people(b.unaided, known, REQUEST_LIMITS.unaided, 'your own list'),
  }
  const help = label('help', helpType), cities = core.tags(filters.cities), avoid = core.tags(filters.avoid), exclude = core.tags(filters.exclude)
  if (filters.location !== 'Any' && !cities.length) throw field('Enter a city for that preference or choose Any.')
  if (filters.location !== 'Any' && avoid.some(x => cities.includes(x))) throw field('A city is both included and excluded. Remove one constraint.')
  if (needs.some(n => n.required.some(t => exclude.includes(t)))) throw field('A required topic is excluded. Remove one constraint.')
  const money = core.tagKey(17) // "confirmed funding": funding is searched on its own, never mixed with another need
  if ((filters.funding || help === 'Funding' || needs.some(n => n.required.includes(money))) && (needs.length !== 1 || !needs[0].required.includes(money) || !['Funding', 'Introduction'].includes(help)))
    throw field('Funding requires a separate search with Confirmed funding as a required topic. Edit the question for a different ask.')
  if (core.briefIntent(brief).intro && help !== 'Introduction') throw field('Keep Introduction selected or edit the question for direct help.')
  let priority = b.priority === undefined || b.priority === null ? -1 : b.priority
  if (!Number.isInteger(priority) || (priority as number) < -1 || (priority as number) > 2) throw field('Check the priority.')
  if ((priority as number) >= needs.length) priority = -1
  const cfg: DemoCfg = { brief, project: '', help, needs, cities: filters.cities, location: filters.location, exclude: filters.exclude, avoid: filters.avoid,
    mode: label('mode', rankMode), priority: priority as number, focus: filters.focus, funding: filters.funding, mixedMoney: filters.mixedMoney, explain: filters.explain }
  if (core.needsClarifying(brief, cfg)) throw field('Clarify the question before searching.')
  return { cfg, helpType, rankMode, filters }
}

const REQUEST = `id, version::int as version, family_id as "familyId", revision::int as revision, project_id as "projectId", brief, help_type as "helpType",
  rank_mode as "rankMode", coalesce(priority - 1, -1)::int as priority, rule_version as "ruleVersion", status, filters, ${TS('created_at')} as "createdAt"`

/** Stored shortlists in full, each marked out of date if anything it rests on has changed. */
export async function readRequests(ctx: Ctx, rows: any[], core?: Core): Promise<any[]> {
  if (!rows.length) return []
  const ids = JSON.stringify(rows.map(r => r.id)), inIds = `any(${textArray('$1')}::uuid[])`
  const needs = await ctx.sql.query<any>(`select request_id, label, required_tags as required, optional_tags as optional from needs where request_id = ${inIds} order by request_id, position`, [ids])
  const cards = await ctx.sql.query<any>(`select id, request_id, person_id as "personId", link_id as "linkId", slot::int as slot, quality::int as quality, basis,
    case when feedback in ('relevant','irrelevant','uncertain') then feedback end as rating, saved_at is not null as saved, prepared_at is not null as prepared
    from recommendations where request_id = ${inIds} order by request_id, slot nulls last, id`, [ids])
  const drafts = await ctx.sql.query<any>(`select d.recommendation_id, d.channel, coalesce(d.subject, '') as subject, d.body from drafts d
    join recommendations r on r.id = d.recommendation_id where r.request_id = ${inIds} and d.body <> ''`, [ids])
  const reviews = await ctx.sql.query<any>(`select request_id, useful, new_value as "newValue" from feedback where request_id = ${inIds}`, [ids])
  core ??= coreFor(await loadShape(ctx.sql), ctx.today, ctx.uuid)
  return rows.map(r => {
    const mine = cards.filter(c => c.request_id === r.id)
    const stale = isStale(core!, { ruleVersion: r.ruleVersion, cards: mine.map(c => ({ pid: c.personId, target: c.basis.target ?? c.personId, via: c.linkId ?? '', refs: c.basis.refs ?? [] })) })
    const review = reviews.find(v => v.request_id === r.id)
    return {
      ...r, status: stale ? 'stale' : r.status,
      filters: { cities: '', location: 'Any', exclude: '', avoid: '', focus: '', funding: false, mixedMoney: false, explain: '', omit: [], custom: false, unaided: [], ...r.filters },
      needs: needs.filter(n => n.request_id === r.id).map(({ label, required, optional }) => ({ label, required, optional })),
      cards: mine.map(({ request_id: _r, ...c }) => ({ ...c, drafts: stale ? {} : Object.fromEntries(drafts.filter(d => d.recommendation_id === c.id).map(d => [d.channel, { subject: d.subject, body: d.body }])) })),
      review: { useful: review?.useful ?? null, newValue: review?.newValue ?? null },
    }
  })
}

export const requestRoutes: Route[] = [
  { method: 'GET', path: '/requests', name: 'requests.list', run: async (ctx, params) => {
    const { limit, cursor } = page(params)
    const rows = await ctx.sql.query<any>(`select ${REQUEST} from requests where id > $1::uuid order by id limit ${limit + 1}`, [cursor])
    const items = await readRequests(ctx, rows.slice(0, limit))
    return { status: 200, data: { items, next: rows.length > limit ? items[items.length - 1].id : null } }
  } },
  { method: 'GET', path: '/requests/:id', name: 'requests.read', run: async (ctx, params) => {
    const rows = await ctx.sql.query<any>(`select ${REQUEST} from requests where id = $1::uuid`, [id(params.id)])
    if (!rows.length) throw notFound()
    return { status: 200, data: (await readRequests(ctx, rows))[0] }
  } },
  { method: 'POST', path: '/requests', name: 'requests.create', run: async (ctx, _p, raw) => {
    const b = raw as Record<string, unknown>
    const data = await loadShape(ctx.sql), core = coreFor(data, ctx.today, ctx.uuid)
    const { cfg, helpType, rankMode, filters } = readQuestion(core, b, new Set(data.people.map(p => p.id)))
    let projectId: string | null = null
    if (b.projectId) {
      const project = data.projects.find(p => p.id === id(b.projectId))
      if (!project) throw notFound()
      if (project.archived) throw field('Restore this project before submitting.')
      projectId = project.id
    }
    const requestId = ctx.uuid(); let familyId = requestId, revision = 1
    if (b.familyId) {
      if (!isUuid(b.familyId)) throw notFound()
      const top = await ctx.sql.query<{ n: number }>('select max(revision)::int as n from requests where family_id = $1::uuid', [b.familyId])
      if (top[0]?.n == null) throw notFound()
      familyId = (b.familyId as string).toLowerCase(); revision = top[0].n + 1
    }
    const { cards, order } = runMatch(core, { ...cfg, project: projectId ?? '' })
    const now = ctx.now.toISOString(), status = order.length ? 'ready' : 'empty'
    await ctx.sql.query(
      `insert into requests(id, owner_id, project_id, family_id, revision, brief, help_type, filters, rank_mode, priority, rule_version, status, evaluated_at, created_at, updated_at)
       values($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::int, $6, $7, ${json('$8')}, $9, $10::smallint, $11, $12, $13::timestamptz, $13::timestamptz, $13::timestamptz)`,
      [requestId, ctx.accountId, projectId, familyId, revision, cfg.brief, helpType, JSON.stringify(filters), rankMode, cfg.priority < 0 ? null : cfg.priority + 1, RULE_VERSION, status, now])
    const needIds: string[] = []
    for (const [i, n] of cfg.needs.entries()) {
      needIds.push(ctx.uuid())
      await ctx.sql.query(`insert into needs(id, owner_id, request_id, position, label, required_tags, optional_tags, created_at, updated_at)
        values($1::uuid, $2::uuid, $3::uuid, $4::smallint, $5, ${textArray('$6')}, ${textArray('$7')}, $8::timestamptz, $8::timestamptz)`,
        [needIds[i], ctx.accountId, requestId, i + 1, n.label, JSON.stringify(n.required), JSON.stringify(n.optional), now])
    }
    const owner = new Map(data.facts.map(f => [f.id, f.pid]))
    for (const k of cards) {
      const recId = ctx.uuid(), slot = order.indexOf(k.pid)
      const { pid, via, saved: _s, prepared: _p2, drafts: _d, rating: _r, ...basis } = k
      await ctx.sql.query(`insert into recommendations(id, owner_id, request_id, person_id, link_id, slot, quality, basis, created_at, updated_at)
        values($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid, $6::smallint, $7::smallint, ${json('$8')}, $9::timestamptz, $9::timestamptz)`,
        [recId, ctx.accountId, requestId, pid, via || null, slot < 0 ? null : slot + 1, k.strong ? 2 : 1, JSON.stringify(basis), now])
      for (const hit of k.hits) for (const [factId, version] of k.refs) {
        const scope = owner.get(factId) === pid ? (via ? 'connector' : 'direct') : 'target'
        await ctx.sql.query(`insert into citations(id, owner_id, recommendation_id, need_id, fact_id, fact_version, scope, created_at, updated_at)
          values($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid, $6::bigint, $7, $8::timestamptz, $8::timestamptz)`,
          [ctx.uuid(), ctx.accountId, recId, needIds[hit], factId, version, scope, now])
      }
    }
    return { status: 201, data: { id: requestId, version: 1, familyId, revision, status } }
  } },
]
