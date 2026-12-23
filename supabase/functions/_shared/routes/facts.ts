// Evidence and private notes about a person. Saved private. Used for matching only after the member approves it.
import type { Route } from '../types.ts'
import { field, notFound } from '../errors.ts'
import { LIMITS, isoDate, oneOf, tagList, text } from '../rules/fields.ts'
import { FACT, activePerson } from './people.ts'
import { asTextArray, edit, id, list, sent, type Sets } from './util.ts'
import type { Ctx } from '../types.ts'

export const FACT_KINDS = ['skill', 'experience', 'interest', 'role', 'offer', 'note'] as const

/** Insert one fact. Always private and marked as entered. */
export async function createFact(ctx: Ctx, personId: string, b: Record<string, unknown>): Promise<{ id: string; version: number; searchable: boolean }> {
  const kind = oneOf(b.kind, 'the kind of detail', FACT_KINDS)
  const body = text(b.body, 'The detail', LIMITS.factBody, true)
  const sourceKind = text(b.sourceKind, 'Source', 100, true)
  const sourceRef = text(b.sourceRef, 'Source reference', LIMITS.short) || null
  const observedOn = sent(b, 'observedOn') && b.observedOn ? isoDate(b.observedOn, 'The date', { notAfter: ctx.today }) : ctx.today
  const rows = await ctx.sql.query<{ id: string; version: number; searchable: boolean }>(
    `insert into facts(id, owner_id, person_id, kind, body, source_kind, source_ref, provenance, observed_on, tags, searchable, created_at, updated_at)
     values($1::uuid, $2::uuid, $3::uuid, $4, $5, $6, $7, 'entered', $8::date, array(select jsonb_array_elements_text($9::text::jsonb)), false, $10::timestamptz, $10::timestamptz)
     returning id, version::int as version, searchable`,
    [ctx.uuid(), ctx.accountId, personId, kind, body, sourceKind, sourceRef, observedOn, JSON.stringify(tagList(b.tags)), ctx.now.toISOString()])
  return rows[0]
}

export const factRoutes: Route[] = [
  { method: 'GET', path: '/facts', name: 'facts.list', run: (ctx, params) => list(ctx.sql, FACT, 'facts', params) },
  { method: 'POST', path: '/facts', name: 'facts.create', run: async (ctx, _p, raw) => {
    const b = raw as Record<string, unknown>
    return { status: 201, data: await createFact(ctx, await activePerson(ctx, b.personId), b) }
  } },
  { method: 'PATCH', path: '/facts/:id', name: 'facts.edit', edit: true, run: async (ctx, params, raw, version) => {
    const b = raw as Record<string, unknown>, fid = id(params.id)
    const now = await ctx.sql.query<{ kind: string; disputed: boolean; body: string }>('select kind, disputed, body from facts where id = $1::uuid', [fid])
    if (!now.length) throw notFound()
    const sets: Sets = {}
    let kind = now[0].kind, disputed = now[0].disputed, reworded = false
    if (sent(b, 'kind')) sets.kind = ['', kind = oneOf(b.kind, 'the kind of detail', FACT_KINDS)]
    if (sent(b, 'body')) { const v = text(b.body, 'The detail', LIMITS.factBody, true); reworded = v !== now[0].body; sets.body = ['', v] }
    if (sent(b, 'sourceKind')) sets.source_kind = ['', text(b.sourceKind, 'Source', 100, true)]
    if (sent(b, 'sourceRef')) sets.source_ref = ['', text(b.sourceRef, 'Source reference', LIMITS.short) || null]
    if (sent(b, 'observedOn')) sets.observed_on = ['::date', isoDate(b.observedOn, 'The date', { notAfter: ctx.today })]
    if (sent(b, 'tags')) sets.tags = [asTextArray, JSON.stringify(tagList(b.tags))]
    if (sent(b, 'disputed')) { if (typeof b.disputed !== 'boolean') throw field('Check disputed.'); sets.disputed = ['::boolean', disputed = b.disputed] }
    if (sent(b, 'searchable') && typeof b.searchable !== 'boolean') throw field('Check the matching choice.')
    if (b.searchable === true) {
      if (kind === 'note') throw field('Private notes are not used for matching.')
      if (disputed) throw field('A disputed detail is not used for matching.')
      Object.assign(sets, { searchable: ['::boolean', true], provenance: ['', 'confirmed'], confirmed_at: ['::timestamptz', ctx.now.toISOString()] })
    } else if (b.searchable === false || (sent(b, 'disputed') && disputed) || (sent(b, 'kind') && kind === 'note') || reworded) {
      // Leaving matching: an explicit choice, a dispute, a change to a private note, or new wording the member has not approved.
      Object.assign(sets, { searchable: ['::boolean', false], provenance: ['', 'entered'], confirmed_at: ['::timestamptz', null] })
    }
    const row = await edit(ctx.sql, 'facts', fid, version!, sets, 'searchable, disputed')
    return { status: 200, data: row }
  } },
]
