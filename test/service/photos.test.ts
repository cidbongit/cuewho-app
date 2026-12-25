// Release 2B: the selfie and the card picture. Every check here is made by calling the service directly, as someone
// bypassing the app would, so it proves the rule is held on the server and not only in the page.
import { test, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { kit, A, B } from './kit.ts'
import * as pic from '../fixtures/pictures.ts'

let k: any, ada: string
const TODAY = '2026-12-23', RANDOM = '00000000-0000-4000-8000-00000000dead'
const b64 = (b: Uint8Array) => Buffer.from(b).toString('base64')
const add = async (as: string, name: string) => (await k.call(as, 'POST', '/people', { body: { displayName: name, noticeRef: 'n' } })).json.data.id as string
const meet = async (as: string, pid: string, extra: any = {}) => (await k.call(as, 'POST', '/meetings', { body: { personId: pid, metOn: TODAY, ...extra } }))
const selfie = (as: string, mid: string, picture: Uint8Array | string, consent: any = true, key?: string) => k.call(as, 'POST', `/meetings/${mid}/photo`, { body: { jpeg: typeof picture === 'string' ? picture : b64(picture), consent }, key })
const card = (as: string, pid: string, side: any, picture: Uint8Array, keep: any = true) => k.call(as, 'POST', `/people/${pid}/cards`, { body: { side, jpeg: b64(picture), keep } })
const count = async (table: string, where = 'true', params: unknown[] = []) => (await k.owner.query(`select count(*)::int n from cue.${table} where ${where}`, params))[0].n as number
const code = (r: any) => [r.status, r.json.error?.code]
const lines = async (as: string, pid: string) => (await k.call(as, 'GET', '/people/' + pid)).json.data.events as any[]
const stored = async (id: string) => Buffer.from((await k.owner.query('select jpeg from cue.photos where id = $1', [id]))[0].jpeg)

beforeAll(async () => { k = await kit(); ada = await add('A', 'Ada Obi') }, 60_000)
afterAll(() => k.close())
beforeEach(async () => { // a clean slate for the hourly and daily photo limits, and both accounts as the kit made them
  await k.owner.query(`delete from cue.operations where command like 'photos.%' or (command = 'meetings.create' and result->'data' ? 'photoId')`)
  await k.owner.query(`update cue.accounts set photos = true, notice_version = 'founder-test-2027-05'`)
})

test('a selfie is saved on a meeting, read back by its owner, and stored without anything but the picture', async () => {
  const m = (await meet('A', ada)).json.data
  const r = await selfie('A', m.id, pic.dressed)
  expect(r.status).toBe(201); expect(Object.keys(r.json.data)).toEqual(['id'])
  expect((await lines('A', ada)).find((e: any) => e.id === m.id).photoId).toBe(r.json.data.id)
  const got = await k.call('A', 'GET', '/photos/' + r.json.data.id)
  expect(got.status).toBe(200); expect(got.json.data).toMatchObject({ id: r.json.data.id, kind: 'selfie', width: 320, height: 240 })
  const bytes = Buffer.from(got.json.data.jpeg, 'base64'), text = bytes.toString('latin1')
  expect(bytes.equals(await stored(r.json.data.id))).toBe(true)
  for (const marker of ['EXIFMARKER', 'CameraMaker', 'ICCMARKER', 'XMPMARKER', 'COMMENTMARKER', 'Exif', 'GPS']) expect(text).not.toContain(marker)
  expect([...bytes.subarray(0, 3)]).toEqual([0xff, 0xd8, 0xff]); expect([...bytes.subarray(-2)]).toEqual([0xff, 0xd9])
  const row = (await k.owner.query('select kind, bytes, width, height, notice_version, meeting_id, person_id, side from cue.photos where id = $1', [r.json.data.id]))[0]
  expect(row).toEqual({ kind: 'selfie', bytes: bytes.length, width: 320, height: 240, notice_version: 'founder-test-2027-05', meeting_id: m.id, person_id: null, side: null })
  // no log line carries anything but the four fields
  expect(k.logs.every((l: any) => Object.keys(l).sort().join() === 'ms,route,status,traceId')).toBe(true)
})

test('a new meeting and its selfie are saved together or not at all', async () => {
  const p = await add('A', 'Bola Ade')
  const ok = await meet('A', p, { event: 'Forum', photo: { jpeg: b64(pic.baseline), consent: true } })
  expect(ok.status).toBe(201); expect(ok.json.data.photoId).toMatch(/^[0-9a-f-]{36}$/)
  expect((await lines('A', p))[0].photoId).toBe(ok.json.data.photoId)
  const before = await count('events', 'person_id = $1', [p])
  for (const photo of [{ jpeg: b64(pic.png), consent: true }, { jpeg: b64(pic.baseline) }, { jpeg: b64(pic.baseline), consent: 'yes' }, { jpeg: b64(pic.tooSmall), consent: true }, 'x', {}])
    expect(code(await meet('A', p, { photo }))).toEqual([422, 'E00'])
  expect(await count('events', 'person_id = $1', [p])).toBe(before) // the meeting was not left behind without its photo
})

test('consent is needed every time, and one meeting holds one selfie', async () => {
  const m = (await meet('A', ada)).json.data
  for (const consent of [false, null, 'true', 1]) expect(code(await selfie('A', m.id, pic.baseline, consent))).toEqual([422, 'E00'])
  expect(code(await k.call('A', 'POST', `/meetings/${m.id}/photo`, { body: { jpeg: b64(pic.baseline) } }))).toEqual([422, 'E00']) // consent left out altogether
  expect((await selfie('A', m.id, pic.baseline)).status).toBe(201)
  expect(code(await selfie('A', m.id, pic.full))).toEqual([409, 'E15'])
  expect(await count('photos', 'meeting_id = $1', [m.id])).toBe(1)
})

test('what is not a JPEG photo is refused whatever it is called, and nothing is stored', async () => {
  const m = (await meet('A', ada)).json.data
  for (const name of ['png', 'gif', 'svg', 'html', 'jpegStartThenHtml', 'cutShort', 'noEnd', 'cmyk', 'twelveBit', 'twoFrames', 'arithmetic', 'lineCount'] as const)
    expect([name, ...code(await selfie('A', m.id, pic[name]))]).toEqual([name, 422, 'E00'])
  for (const text of ['', 'not base64 at all!', 'data:image/jpeg;base64,' + b64(pic.baseline), '<svg/>']) expect(code(await selfie('A', m.id, text))).toEqual([422, 'E00'])
  expect(await count('photos', 'meeting_id = $1', [m.id])).toBe(0)
  // a file with a script after its end is accepted as the picture it is; the script is not stored
  const r = await selfie('A', m.id, pic.trailing)
  expect(r.status).toBe(201); expect((await stored(r.json.data.id)).toString('latin1')).not.toMatch(/script|TRAILMARKER/)
})

test('size and dimensions are limited: 300 KB and 200 to 1280 px for a selfie', async () => {
  const fresh = async () => (await meet('A', ada)).json.data.id
  expect(code(await selfie('A', await fresh(), pic.tooHeavy))).toEqual([422, 'E00'])   // about 330 KB
  expect(code(await selfie('A', await fresh(), pic.tooWide))).toEqual([422, 'E00'])    // 1400 px wide
  expect(code(await selfie('A', await fresh(), pic.tooSmall))).toEqual([422, 'E00'])   // 150 px
  expect((await selfie('A', await fresh(), pic.selfieBig)).status).toBe(201)           // 1280 x 960
  const huge = await k.call('A', 'POST', `/meetings/${await fresh()}/photo`, { body: { jpeg: 'A'.repeat(600_000), consent: true } })
  expect(code(huge)).toEqual([413, 'E00'])
  // every other route keeps the small limit: a large body is refused before anything reads it
  expect(code(await k.call('A', 'POST', '/people', { body: { displayName: 'Big', noticeRef: 'n', relationship: 'A'.repeat(20_000) } }))).toEqual([413, 'E00'])
})

test('a card picture is kept only when asked, one a side, at most 800 px and 120 KB', async () => {
  const p = await add('A', 'Card Person')
  for (const keep of [false, null, 'yes']) expect(code(await card('A', p, 1, pic.card, keep))).toEqual([422, 'E00'])
  expect(code(await k.call('A', 'POST', `/people/${p}/cards`, { body: { side: 1, jpeg: b64(pic.card) } }))).toEqual([422, 'E00'])
  for (const side of [0, 3, '1', undefined]) expect(code(await card('A', p, side, pic.card))).toEqual([422, 'E00'])
  expect(code(await card('A', p, 1, pic.cardTooBig))).toEqual([422, 'E00']); expect(code(await card('A', p, 1, pic.png))).toEqual([422, 'E00'])
  const front = await card('A', p, 1, pic.card), back = await card('A', p, 2, pic.baseline)
  expect([front.status, back.status]).toEqual([201, 201])
  expect(code(await card('A', p, 1, pic.card))).toEqual([409, 'E15'])
  expect((await k.call('A', 'GET', '/people/' + p)).json.data.person.cards).toEqual([{ id: front.json.data.id, side: 1 }, { id: back.json.data.id, side: 2 }])
  expect((await k.call('A', 'GET', '/people?limit=500')).json.data.items.find((x: any) => x.id === p).cards).toHaveLength(2)
  expect((await k.call('A', 'GET', '/photos/' + front.json.data.id)).json.data).toMatchObject({ kind: 'card', width: 800, height: 480 })
})

test('another member cannot fetch, attach to or delete a photo, and learns nothing from the refusal', async () => {
  const m = (await meet('A', ada)).json.data, mine = (await selfie('A', m.id, pic.baseline)).json.data.id
  const same = (x: any, y: any) => expect([x.status, x.json.error]).toEqual([y.status, y.json.error])
  const read = await k.call('B', 'GET', '/photos/' + mine); same(read, await k.call('B', 'GET', '/photos/' + RANDOM)); expect(read.status).toBe(404)
  expect(JSON.stringify(read.json)).not.toContain('/9j/')
  const m2 = (await meet('A', ada)).json.data
  same(await selfie('B', m2.id, pic.baseline), await selfie('B', RANDOM, pic.baseline))
  same(await card('B', ada, 1, pic.card), await card('B', RANDOM, 1, pic.card))
  same(await k.call('B', 'POST', '/erase', { body: { kind: 'photo', id: mine } }), await k.call('B', 'POST', '/erase', { body: { kind: 'photo', id: RANDOM } }))
  expect(await count('photos', 'id = $1', [mine])).toBe(1); expect(await count('photos', 'owner_id = $1', [B])).toBe(0)
  expect(JSON.stringify((await k.call('B', 'GET', '/events?limit=500')).json)).not.toContain(mine)
})

test('with photos switched off the account can do everything else; photo routes answer E18', async () => {
  await k.owner.query('update cue.accounts set photos = false where id = $1', [B])
  const p = await add('B', 'Bisi Off'), m = await meet('B', p, { event: 'Still works' })
  expect(m.status).toBe(201)
  expect(code(await selfie('B', m.json.data.id, pic.baseline))).toEqual([403, 'E18'])
  expect(code(await card('B', p, 1, pic.card))).toEqual([403, 'E18'])
  expect(code(await meet('B', p, { photo: { jpeg: b64(pic.baseline), consent: true } }))).toEqual([403, 'E18'])
  expect((await k.call('B', 'GET', '/account')).json.data).toMatchObject({ photos: false, noticeCurrent: true })
  expect(await count('photos', 'owner_id = $1', [B])).toBe(0)
})

test('an account still on the earlier notice works as before, but must accept the current notice before any photo', async () => {
  await k.owner.query(`update cue.accounts set notice_version = 'founder-test-2027-01' where id = $1`, [B])
  expect((await k.call('B', 'GET', '/account')).json.data).toMatchObject({ noticeVersion: 'founder-test-2027-01', noticeCurrent: false, photos: true })
  const p = await add('B', 'Bisi Old Notice'), m = (await meet('B', p)).json.data
  expect(code(await selfie('B', m.id, pic.baseline))).toEqual([409, 'E19'])
  expect(code(await k.call('B', 'POST', '/account/notice', { body: { noticeVersion: 'founder-test-2027-01' } }))).toEqual([422, 'E00'])
  const ok = await k.call('B', 'POST', '/account/notice', { body: { noticeVersion: 'founder-test-2027-05' } })
  expect(ok.status).toBe(200); expect(ok.json.data).toMatchObject({ noticeVersion: 'founder-test-2027-05', noticeCurrent: true })
  expect((await selfie('B', m.id, pic.baseline)).status).toBe(201)
  expect(code(await k.call('A', 'POST', '/account', { body: { displayName: 'X', adult: true, noticeVersion: 'founder-test-2027-01' } }))).toEqual([422, 'E00']) // a new account must accept the current one
})

test('ten photos an hour and forty a day; a repeated request counts once; an hour later the count is clear', async () => {
  const p = await add('A', 'Rate Person')
  const key = crypto.randomUUID(), first = (await meet('A', p)).json.data
  const one = await selfie('A', first.id, pic.baseline, true, key), again = await selfie('A', first.id, pic.baseline, true, key)
  expect(again.json.data).toEqual(one.json.data); expect(await count('photos', 'meeting_id = $1', [first.id])).toBe(1)
  for (let i = 0; i < 8; i++) expect((await selfie('A', (await meet('A', p)).json.data.id, pic.baseline)).status).toBe(201)
  expect((await meet('A', p, { photo: { jpeg: b64(pic.baseline), consent: true } })).status).toBe(201)   // the tenth, with a new meeting
  const eleventh = await selfie('A', (await meet('A', p)).json.data.id, pic.baseline)
  expect(code(eleventh)).toEqual([429, 'E17'])
  expect(code(await card('A', p, 1, pic.card))).toEqual([429, 'E17'])                                    // card pictures share the limit
  expect(code(await meet('A', p, { photo: { jpeg: b64(pic.baseline), consent: true } }))).toEqual([429, 'E17'])
  expect((await meet('A', p)).status).toBe(201)                                                          // a meeting without a photo is not limited
  const theirs = await add('B', 'Other Member'); expect((await card('B', theirs, 1, pic.card)).status).toBe(201)                    // another member's count is their own
  k.setNow(new Date(k.now().getTime() + 61 * 60_000))
  expect((await card('A', p, 1, pic.card)).status).toBe(201)
})

test('a removed photo is gone for good with a receipt; the meeting stays; deleting the meeting or the person takes the photos', async () => {
  const p = await add('A', 'Delete Person'), m = (await meet('A', p, { event: 'Kept' })).json.data
  const s = (await selfie('A', m.id, pic.baseline)).json.data.id, c = (await card('A', p, 1, pic.card)).json.data.id
  const r = await k.call('A', 'POST', '/erase', { body: { kind: 'photo', id: s } })
  expect(r.status).toBe(200); expect(r.json.data.code).toMatch(/^[0-9A-F]{4}-[0-9A-F]{4}$/)
  expect((await k.call('A', 'GET', '/photos/' + s)).status).toBe(404)
  expect((await lines('A', p))[0]).toMatchObject({ id: m.id, photoId: null, meeting: { event: 'Kept' } })
  expect((await selfie('A', m.id, pic.full)).status).toBe(201)                                    // a new one can take its place
  expect((await k.call('A', 'POST', '/erase', { body: { kind: 'person', id: p } })).status).toBe(200)
  expect(await count('photos', 'id = $1 or meeting_id = $2', [c, m.id])).toBe(0)
})

test('a met line from before release 2A can take a selfie, and keeps showing what was written', async () => {
  const p = await add('A', 'Legacy Person')
  const old = (await k.call('A', 'POST', '/events', { body: { personId: p, kind: 'met', happenedAt: '2026-12-10T09:00:00Z', summary: 'Coffee at the hub' } })).json.data
  expect((await selfie('A', old.id, pic.baseline)).status).toBe(201)
  expect((await lines('A', p))[0]).toMatchObject({ summary: 'Coffee at the hub', meeting: { event: 'Coffee at the hub' } })
  const spoke = (await k.call('A', 'POST', '/events', { body: { personId: p, kind: 'spoke', happenedAt: '2026-12-11T09:00:00Z', summary: 'Call' } })).json.data
  expect(code(await selfie('A', spoke.id, pic.baseline))).toEqual([404, 'E14'])
  // repair 3: a long line keeps all its words when the selfie gives it its meeting, and when it is edited afterwards
  const long = 'Met at the Abuja infrastructure round table where we talked for an hour about the rail concession, the port access road, the dry dock financing and who to speak to at the ministry afterwards'
  const big = (await k.call('A', 'POST', '/events', { body: { personId: p, kind: 'met', happenedAt: '2026-12-12T09:00:00Z', summary: long } })).json.data
  expect((await selfie('A', big.id, pic.full)).status).toBe(201)
  const got = async () => (await lines('A', p)).find((e: any) => e.id === big.id)
  expect((await got()).meeting).toMatchObject({ event: long.slice(0, 160), note: long })
  expect((await k.call('A', 'PATCH', '/meetings/' + big.id, { version: (await got()).version, body: { venue: 'Hilton' } })).status).toBe(200)
  expect((await got()).meeting.note).toBe(long)
})

test('the export says how many photos are held and contains none of them', async () => {
  const made = await k.call('A', 'POST', '/export', {})
  const out = await k.call('A', 'GET', '/export/' + made.json.data.ticket)
  expect(out.json.data.photos).toEqual({ selfies: await count('photos', `owner_id = $1 and kind = 'selfie'`, [A]), cards: await count('photos', `owner_id = $1 and kind = 'card'`, [A]), contacts: 0, setAside: 0 })
  expect(out.json.data.photos.selfies).toBeGreaterThan(0)
  expect(JSON.stringify(out.json)).not.toContain('/9j/')
})
