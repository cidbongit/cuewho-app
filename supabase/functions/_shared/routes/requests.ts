// "Who should I call first?" A question is matched by demo 1.1's rules over the member's own records and stored
// with the people found, the evidence used and the versions of that evidence. Nothing here reads anyone else's rows:
// every query runs under the member's account context.
import type { Ctx, Route } from '../types.ts'
import { ApiError, changed, field, notFound } from '../errors.ts'
import { draftText, oneOf, question } from '../rules/fields.ts'
import { loadShape } from '../rules/shape.ts'
import { RULE_VERSION, coreFor, isStale, runMatch, type Core } from '../rules/match.ts'
import type { DemoCfg, DemoNeed } from '../rules/demo-core.d.ts'
import { LABELS, label } from '../labels.js'
import { isUuid } from '../http.ts'
import { TS, edit, id, page, sent, type Sets } from './util.ts'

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
  if (sent(b, 'filters') && (b.filters === null || typeof b.filters !== 'object' || Array.isArray(b.filters))) throw field('Check the filters.')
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
  return { cfg, helpType, rankMode, filters }
}

export const REQUEST = `id, version::int as version, family_id as "familyId", revision::int as revision, project_id as "projectId", brief, help_type as "helpType",
  rank_mode as "rankMode", coalesce(priority - 1, -1)::int as priority, rule_version as "ruleVersion", status, filters, ${TS('created_at')} as "createdAt"`

/** The current version of each of the member's people and routes. A card records the ones it was built on. */
async function versionsNow(ctx: Ctx): Promise<Map<string, number>> {
  const rows = await ctx.sql.query<{ id: string; version: number }>('select id, version::int as version from people union all select id, version::int as version from links')
  return new Map(rows.map(r => [r.id, r.version]))
}
/** True when a person or a route the card was built on has been edited since, even if it was later put back. */
const moved = (now: Map<string, number>, c: { personId: string; linkId: string | null; basis: any }) => {
  const seen = c.basis?.seen
  if (!seen) return false
  return now.get(c.personId) !== seen.person || now.get(c.basis.target ?? c.personId) !== seen.target || (!!c.linkId && now.get(c.linkId) !== seen.link)
}
/** Out of date is told with its own answer, so the screen re-reads the shortlist instead of treating it as a field mistake. */
const outOfDate = () => new ApiError(409, 'E15', 'The evidence has changed. Run the question again.')

/**
 * Stored shortlists in full, each marked out of date if anything it rests on has changed. The screens are not given the
 * drafts of an out-of-date shortlist; the member's own export (everyDraft) is, because the drafts are still held.
 */
export async function readRequests(ctx: Ctx, rows: any[], core?: Core, opts: { everyDraft?: boolean } = {}): Promise<any[]> {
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
  const versions = await versionsNow(ctx)
  return rows.map(r => {
    const mine = cards.filter(c => c.request_id === r.id)
    const stale = mine.some(c => moved(versions, c)) || isStale(core!, { ruleVersion: r.ruleVersion, cards: mine.map(c => ({ pid: c.personId, target: c.basis.target ?? c.personId, via: c.linkId ?? '', refs: c.basis.refs ?? [] })) })
    const review = reviews.find(v => v.request_id === r.id)
    return {
      ...r, status: stale ? 'stale' : r.status,
      filters: { cities: '', location: 'Any', exclude: '', avoid: '', focus: '', funding: false, mixedMoney: false, explain: '', omit: [], custom: false, unaided: [], ...r.filters },
      needs: needs.filter(n => n.request_id === r.id).map(({ label, required, optional }) => ({ label, required, optional })),
      cards: mine.map(({ request_id: _r, ...c }) => ({ ...c, drafts: stale && !opts.everyDraft ? {} : Object.fromEntries(drafts.filter(d => d.recommendation_id === c.id).map(d => [d.channel, { subject: d.subject, body: d.body }])) })),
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
    const owner = new Map(data.facts.map(f => [f.id, f.pid])), tagsOf = new Map(data.facts.map(f => [f.id, f.tags as string[]])), versions = await versionsNow(ctx)
    for (const k of cards) {
      const recId = ctx.uuid(), slot = order.indexOf(k.pid)
      const { pid, via, saved: _s, prepared: _p2, drafts: _d, rating: _r, ...found } = k
      const basis = { ...found, seen: { person: versions.get(pid), target: versions.get(k.target ?? pid), link: via ? versions.get(via) : null } }
      await ctx.sql.query(`insert into recommendations(id, owner_id, request_id, person_id, link_id, slot, quality, basis, created_at, updated_at)
        values($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid, $6::smallint, $7::smallint, ${json('$8')}, $9::timestamptz, $9::timestamptz)`,
        [recId, ctx.accountId, requestId, pid, via || null, slot < 0 ? null : slot + 1, k.strong ? 2 : 1, JSON.stringify(basis), now])
      // A card with one need rests all its evidence on that need (a funding need is always alone). With several, a detail
      // supports the needs whose required topics it carries.
      for (const hit of k.hits) for (const [factId, version] of k.refs) {
        if (k.hits.length > 1 && !cfg.needs[hit].required.some(t => (tagsOf.get(factId) ?? []).includes(t))) continue
        const scope = owner.get(factId) === pid ? (via ? 'connector' : 'direct') : 'target'
        await ctx.sql.query(`insert into citations(id, owner_id, recommendation_id, need_id, fact_id, fact_version, scope, created_at, updated_at)
          values($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid, $6::bigint, $7, $8::timestamptz, $8::timestamptz)`,
          [ctx.uuid(), ctx.accountId, recId, needIds[hit], factId, version, scope, now])
      }
    }
    return { status: 201, data: { id: requestId, version: 1, familyId, revision, status } }
  } },
  { method: 'PATCH', path: '/requests/:id', name: 'requests.edit', edit: true, run: async (ctx, params, raw, version) => {
    const b = raw as Record<string, unknown>, rid = id(params.id)
    const rows = await ctx.sql.query<any>(`select ${REQUEST} from requests where id = $1::uuid`, [rid])
    if (!rows.length) throw notFound()
    const KEYS = ['order', 'omit', 'custom', 'rankMode', 'priority', 'cities', 'saved', 'prepared', 'ratings', 'drafts', 'review']
    if (!KEYS.some(key => sent(b, key))) throw field('Nothing to change.')
    if (rows[0].version !== version) throw changed() // told first, before anything about the change itself is judged
    const now = ctx.now.toISOString(), current = (await readRequests(ctx, rows))[0]
    // Out of date: the review answers can still be given and a bookmark can still be taken off. Nothing else.
    const unsave = sent(b, 'saved') && !!b.saved && typeof b.saved === 'object' && !Array.isArray(b.saved) && Object.values(b.saved as object).every(v => v === false)
    if (current.status === 'stale' && KEYS.some(key => key !== 'review' && !(key === 'saved' && unsave) && sent(b, key))) throw outOfDate()
    const cardOf = new Map<string, any>(current.cards.map((c: any) => [c.personId, c]))
    const card = (v: unknown) => { const c = cardOf.get(id(v)); if (!c) throw notFound(); return c }
    const perPerson = (v: unknown, what: string): [any, unknown][] => {
      if (!v || typeof v !== 'object' || Array.isArray(v)) throw field(`Check ${what}.`)
      return Object.entries(v).map(([pid, value]) => [card(pid), value])
    }
    const flag = (v: unknown, what: string) => { if (typeof v !== 'boolean') throw field(`Check ${what}.`); return v }

    // The request row itself. It is always written, so every change to a shortlist moves its version on.
    const filters = { ...current.filters }, sets: Sets = {}
    let order: string[] = current.cards.filter((c: any) => c.slot).sort((x: any, y: any) => x.slot - y.slot).map((c: any) => c.personId)
    const reorder = sent(b, 'order') || sent(b, 'omit')
    if (sent(b, 'omit')) { if (!Array.isArray(b.omit)) throw field('Check the dismissed calls.'); filters.omit = [...new Set(b.omit.map(p => card(p).personId))] }
    if (sent(b, 'order')) {
      if (!Array.isArray(b.order) || b.order.length > REQUEST_LIMITS.slots) throw field('A shortlist holds up to three calls.')
      order = b.order.map(p => card(p).personId)
      if (new Set(order).size !== order.length) throw field('Each person can appear once.')
    }
    if (order.some(p => filters.omit.includes(p))) throw field('A dismissed call cannot stay in the order.')
    if (sent(b, 'custom')) filters.custom = flag(b.custom, 'the order')
    if (sent(b, 'cities')) {
      filters.cities = question(b.cities, 'The preferred city', REQUEST_LIMITS.cities)
      if (filters.location !== 'Any' && !/[^\s,;]/.test(filters.cities)) throw field('Enter a city for that preference or choose Any.')
    }
    if (sent(b, 'rankMode')) sets.rank_mode = ['', oneOf(b.rankMode, 'the order', MODES)]
    if (sent(b, 'priority')) {
      if (!Number.isInteger(b.priority) || (b.priority as number) < -1 || (b.priority as number) >= current.needs.length) throw field('Check the priority.')
      sets.priority = ['::smallint', (b.priority as number) < 0 ? null : (b.priority as number) + 1]
    }
    if ((sent(b, 'rankMode') || sent(b, 'priority')) && (sent(b, 'rankMode') ? b.rankMode : current.rankMode) === 'need' && ((sent(b, 'priority') ? b.priority : current.priority) as number) < 0)
      throw field('Choose which need comes first.')
    sets.filters = [json, JSON.stringify(filters)]
    const status = order.length ? 'ready' : 'empty'
    if (reorder) sets.status = ['', status]
    const saved = await edit(ctx.sql, 'requests', rid, version!, sets)

    if (reorder) {
      // Slots are unique per shortlist, so they are all released before any is taken again.
      await ctx.sql.query('update recommendations set slot = null where request_id = $1::uuid and slot is not null', [rid])
      for (const [i, p] of order.entries()) await ctx.sql.query('update recommendations set slot = $2::smallint where id = $1::uuid', [cardOf.get(p).id, i + 1])
    }
    if (sent(b, 'saved')) for (const [c, v] of perPerson(b.saved, 'the saved calls'))
      await ctx.sql.query('update recommendations set saved_at = $2::timestamptz where id = $1::uuid', [c.id, flag(v, 'the saved calls') ? now : null])
    if (sent(b, 'prepared')) for (const [c, v] of perPerson(b.prepared, 'the prepared calls'))
      await ctx.sql.query('update recommendations set prepared_at = $2::timestamptz where id = $1::uuid', [c.id, flag(v, 'the prepared calls') ? now : null])
    if (sent(b, 'ratings')) for (const [c, v] of perPerson(b.ratings, 'the ratings'))
      await ctx.sql.query('update recommendations set feedback = $2 where id = $1::uuid', [c.id, v === null ? null : oneOf(v, 'the rating', Object.keys(LABELS.rating))])
    if (sent(b, 'drafts')) for (const [c, channels] of perPerson(b.drafts, 'the drafts')) {
      if (!channels || typeof channels !== 'object') throw field('Check the drafts.')
      for (const [channel, d] of Object.entries(channels as Record<string, any>)) {
        oneOf(channel, 'the channel', Object.keys(LABELS.channel))
        const body = d === null ? '' : draftText(d?.body, 'The message', 3000, true), subject = d === null ? '' : draftText(d?.subject, 'The subject', 160, channel === 'email')
        await ctx.sql.query(`insert into drafts(id, owner_id, recommendation_id, channel, subject, body, template_version, reviewed_at, created_at, updated_at)
          values($1::uuid, $2::uuid, $3::uuid, $4, nullif($5, ''), $6, $7, $8::timestamptz, $8::timestamptz, $8::timestamptz)
          on conflict (owner_id, recommendation_id, channel) do update set subject = excluded.subject, body = excluded.body, reviewed_at = excluded.reviewed_at`,
          [ctx.uuid(), ctx.accountId, c.id, channel, subject, body, RULE_VERSION, now])
      }
    }
    if (sent(b, 'review')) {
      if (b.review === null || typeof b.review !== 'object' || Array.isArray(b.review)) throw field('Check the review.')
      const v = b.review as Record<string, unknown>, answer = (x: unknown) => { if (x !== null && typeof x !== 'boolean') throw field('Check the review.'); return x }
      const useful = sent(v, 'useful') ? answer(v.useful) : current.review.useful, newValue = sent(v, 'newValue') ? answer(v.newValue) : current.review.newValue
      await ctx.sql.query(`insert into feedback(id, owner_id, request_id, useful, new_value, reviewed_at, created_at, updated_at)
        values($1::uuid, $2::uuid, $3::uuid, $4::boolean, $5::boolean, $6::timestamptz, $6::timestamptz, $6::timestamptz)
        on conflict (owner_id, request_id) do update set useful = excluded.useful, new_value = excluded.new_value, reviewed_at = excluded.reviewed_at`,
        [ctx.uuid(), ctx.accountId, rid, useful, newValue, now])
    }
    return { status: 200, data: { id: rid, version: saved.version, status: current.status === 'stale' ? 'stale' : reorder ? status : current.status } }
  } },
]
