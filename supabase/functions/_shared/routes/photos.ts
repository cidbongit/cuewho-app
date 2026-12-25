// Photos: a selfie on a meeting, a small picture of each side of a card when the member chooses to keep one, and
// (release 2D.2) one small square photo of a contact.
// This is the only place the service accepts a file, so every upload safety check that can be held on a server is
// held here, whatever the page did:
//   the real type is read from the bytes, and the picture is read and written out again with CueWho's own tables
//   (cleanJpeg): nothing of the upload is copied; only a baseline JPEG photo is accepted;
//   the size and the dimensions are limited; no file name is accepted or stored (the id is random);
//   the bytes are kept in the database, never on the site; only the signed-in owner can fetch a photo, and there
//   is no address that serves one as an image: it travels as base64 inside the usual answer;
//   an account may add 10 photos an hour and 40 a day;
//   a photo is stored only for an account with photos switched on that has accepted the current notice,
//   and only when the request itself says consent (selfie, contact photo) or keep (card picture).
// CueWho never looks for a face in a photo: the square of a contact photo is drawn by the member, on their device.
import type { Ctx, Route } from '../types.ts'
import { ApiError, field, notFound, noticeFirst, photosOff } from '../errors.ts'
import { cleanJpeg } from '../jpeg.ts'
import { NOTICE_VERSION } from './account.ts'
import { ensureMeeting } from './meetings.ts'
import { activePerson } from './people.ts'
import { id } from './util.ts'

export const PHOTO_LIMITS = { selfie: { bytes: 307_200, min: 200, max: 1280 }, card: { bytes: 122_880, min: 120, max: 800 }, contact: { bytes: 61_440, min: 120, max: 480 } } as const
// The largest request each photo route reads: the picture as base64 (4 bytes for every 3) and a little room for the rest.
// A file may arrive carrying data that is dropped, so the picture is allowed to arrive a quarter over its stored limit.
const bodyFor = (bytes: number) => Math.ceil(bytes * 1.25 * 4 / 3) + 2048
export const SELFIE_BODY = bodyFor(PHOTO_LIMITS.selfie.bytes), CARD_BODY = bodyFor(PHOTO_LIMITS.card.bytes), CONTACT_BODY = bodyFor(PHOTO_LIMITS.contact.bytes)
const PER_HOUR = 10, PER_DAY = 40
const KB = (n: number) => Math.round(n / 1024)

function decode(value: unknown): Uint8Array {
  if (typeof value !== 'string' || value.length < 8 || value.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) throw field('The photo could not be read. Choose it again.')
  const raw = atob(value), out = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i)
  return out
}
function encode(bytes: Uint8Array): string {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}
// The count reads the save receipts (cue.operations). If receipts are ever purged, they must be kept at least a day.
/** Photos added in a window, counted from the receipts: a selfie, a card picture, a contact photo, or a new meeting saved with a selfie. */
async function added(ctx: Ctx, ms: number): Promise<number> {
  const rows = await ctx.sql.query<{ n: number }>(
    `select count(*)::int as n from operations where created_at > $1::timestamptz
       and (command in ('photos.selfie','photos.card','photos.contact') or (command = 'meetings.create' and result->'data' ? 'photoId'))`, [new Date(ctx.now.getTime() - ms).toISOString()])
  return rows[0].n
}

type NewPhoto = { kind: 'selfie'; meetingId: string; jpeg: unknown; agreed: unknown } | { kind: 'card'; personId: string; side: 1 | 2; jpeg: unknown; agreed: unknown }
  | { kind: 'contact'; personId: string; jpeg: unknown; agreed: unknown }
const NEEDS = { selfie: 'Confirm that everyone in the photo is an adult and agreed to you keeping it.', card: 'Choose to keep the picture of this card first.',
  contact: 'Confirm that this person is an adult and agreed to you keeping their photo.' }
const TAKEN = { selfie: 'This meeting already has a photo. Remove it first.', card: 'This side of the card already has a picture. Remove it first.', contact: 'This person already has a photo. Remove it first.' }
/** Checks, rebuilds and stores one photo. Throws without storing anything if any check fails. Returns the photo's id. */
export async function storePhoto(ctx: Ctx, p: NewPhoto): Promise<string> {
  // The account row is held from here to the end of this save, so two uploads at once are counted one after the other.
  const acct = await ctx.sql.query<{ photos: boolean; notice: string }>('select photos, notice_version as notice from accounts where id = $1::uuid for update', [ctx.accountId])
  if (!acct[0]?.photos) throw photosOff()
  if (acct[0].notice !== NOTICE_VERSION) throw noticeFirst()
  if (p.agreed !== true) throw field(NEEDS[p.kind])
  const limit = PHOTO_LIMITS[p.kind]
  const { jpeg, width, height } = cleanJpeg(decode(p.jpeg), limit.bytes)
  if (jpeg.length > limit.bytes) throw field(`That photo is too large. Keep it under ${KB(limit.bytes)} KB.`)
  if (Math.min(width, height) < limit.min || Math.max(width, height) > limit.max) throw field(`That photo is the wrong size. Each side must be between ${limit.min} and ${limit.max} pixels.`)
  if (p.kind === 'contact' && width !== height) throw field('A contact photo must be square.')
  if (await added(ctx, 3_600_000) >= PER_HOUR) throw new ApiError(429, 'E17', `You have added ${PER_HOUR} photos in the last hour. Try again later.`, true)
  if (await added(ctx, 86_400_000) >= PER_DAY) throw new ApiError(429, 'E17', `You have added ${PER_DAY} photos today. Try again tomorrow.`, true)
  const taken = p.kind === 'selfie' ? await ctx.sql.query(`select 1 from photos where meeting_id = $1::uuid and kind = 'selfie'`, [p.meetingId])
    : p.kind === 'card' ? await ctx.sql.query(`select 1 from photos where person_id = $1::uuid and kind = 'card' and side = $2::smallint`, [p.personId, p.side])
    : await ctx.sql.query(`select 1 from photos where person_id = $1::uuid and kind = 'contact'`, [p.personId])
  if (taken.length) throw new ApiError(409, 'E15', TAKEN[p.kind])
  const photoId = ctx.uuid()
  await ctx.sql.query(
    `insert into photos(id, owner_id, kind, meeting_id, person_id, side, jpeg, bytes, width, height, notice_version, consented_at, created_at)
     values($1::uuid, $2::uuid, $3, $4::uuid, $5::uuid, $6::smallint, decode($7, 'base64'), $8::int, $9::int, $10::int, $11, $12::timestamptz, $12::timestamptz)`,
    [photoId, ctx.accountId, p.kind, p.kind === 'selfie' ? p.meetingId : null, p.kind === 'selfie' ? null : p.personId, p.kind === 'card' ? p.side : null,
      encode(jpeg), jpeg.length, width, height, NOTICE_VERSION, ctx.now.toISOString()])
  return photoId
}

export const photoRoutes: Route[] = [
  { method: 'POST', path: '/meetings/:id/photo', name: 'photos.selfie', maxBody: SELFIE_BODY, run: async (ctx, params, raw) => {
    const b = raw as Record<string, unknown>, mid = id(params.id)
    // Nothing new is added to an archived or blocked contact: the meeting's person is checked as a new meeting's is.
    const whose = await ctx.sql.query<{ personId: string }>(`select person_id as "personId" from events where id = $1::uuid and kind = 'met'`, [mid])
    if (!whose.length) throw notFound()
    await activePerson(ctx, whose[0].personId)
    await ensureMeeting(ctx, mid)
    return { status: 201, data: { id: await storePhoto(ctx, { kind: 'selfie', meetingId: mid, jpeg: b.jpeg, agreed: b.consent }) } }
  } },
  { method: 'POST', path: '/people/:id/cards', name: 'photos.card', maxBody: CARD_BODY, run: async (ctx, params, raw) => {
    const b = raw as Record<string, unknown>
    if (b.side !== 1 && b.side !== 2) throw field('Say which side of the card this is.')
    const personId = await activePerson(ctx, params.id)
    return { status: 201, data: { id: await storePhoto(ctx, { kind: 'card', personId, side: b.side, jpeg: b.jpeg, agreed: b.keep }) } }
  } },
  // One photo of a contact, square and small, kept only with the member's confirmation that the person agreed.
  { method: 'POST', path: '/people/:id/photo', name: 'photos.contact', maxBody: CONTACT_BODY, run: async (ctx, params, raw) => {
    const b = raw as Record<string, unknown>
    const personId = await activePerson(ctx, params.id)
    return { status: 201, data: { id: await storePhoto(ctx, { kind: 'contact', personId, jpeg: b.jpeg, agreed: b.consent }) } }
  } },
  // The picture comes back inside the usual answer, to its owner only. Nothing serves it at an address of its own.
  // A picture set aside by a merge is not served at all: it comes back only if the merge is undone.
  { method: 'GET', path: '/photos/:id', name: 'photos.read', run: async (ctx, params) => {
    const rows = await ctx.sql.query(
      `select id, kind, width, height, translate(encode(jpeg, 'base64'), E'\\n', '') as jpeg from photos where id = $1::uuid and merge_id is null`, [id(params.id)])
    if (!rows.length) throw notFound()
    return { status: 200, data: rows[0] }
  } },
]
