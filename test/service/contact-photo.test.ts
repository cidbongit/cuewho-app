// Release 2D.2: a contact photo. A new place the service accepts a file, so every upload rule is checked again here
// by calling the service directly.
import { test, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { kit, A } from './kit.ts'
import * as pic from '../fixtures/pictures.ts'

let k: any, ada: string
const RANDOM = '00000000-0000-4000-8000-00000000dead'
const b64 = (b: Uint8Array) => Buffer.from(b).toString('base64')
const code = (r: any) => [r.status, r.json.error?.code]
const add = async (as: string, name: string) => (await k.call(as, 'POST', '/people', { body: { displayName: name, noticeRef: 'n' } })).json.data.id as string
const face = (as: string, pid: string, picture: Uint8Array | string, consent: any = true, key?: string) => k.call(as, 'POST', `/people/${pid}/photo`, { body: { jpeg: typeof picture === 'string' ? picture : b64(picture), consent }, key })
const person = async (as: string, pid: string) => (await k.call(as, 'GET', '/people/' + pid)).json.data.person
const count = async (where = 'true', params: unknown[] = []) => (await k.owner.query(`select count(*)::int n from cue.photos where kind = 'contact' and ${where}`, params))[0].n as number

beforeAll(async () => { k = await kit(); ada = await add('A', 'Ada Obi') }, 60_000)
afterAll(() => k.close())
beforeEach(async () => {
  await k.owner.query(`delete from cue.operations where command like 'photos.%'`)
  await k.owner.query(`update cue.accounts set photos = true, notice_version = 'founder-test-2027-05'`)
})

test('a contact photo is saved with consent, shown on the person, read back by its owner, and holds nothing but the picture', async () => {
  const r = await face('A', ada, pic.faceDressed)
  expect(r.status).toBe(201); expect(Object.keys(r.json.data)).toEqual(['id'])
  expect((await person('A', ada)).photoId).toBe(r.json.data.id)
  expect((await k.call('A', 'GET', '/people?limit=500')).json.data.items.find((p: any) => p.id === ada).photoId).toBe(r.json.data.id)
  const got = await k.call('A', 'GET', '/photos/' + r.json.data.id)
  expect(got.json.data).toMatchObject({ kind: 'contact', width: 320, height: 320 })
  const text = Buffer.from(got.json.data.jpeg, 'base64').toString('latin1')
  for (const marker of ['EXIFMARKER', 'CameraMaker', 'XMPMARKER', 'COMMENTMARKER', 'Exif', 'GPS']) expect(text).not.toContain(marker)
  expect((await k.owner.query('select kind, width, height, notice_version, person_id, meeting_id, side, merge_id from cue.photos where id = $1', [r.json.data.id]))[0])
    .toEqual({ kind: 'contact', width: 320, height: 320, notice_version: 'founder-test-2027-05', person_id: ada, meeting_id: null, side: null, merge_id: null })
})

test('consent is needed every time, and a person holds one photo', async () => {
  const p = await add('A', 'Bola Ade')
  for (const consent of [false, null, 'true', 1]) expect(code(await face('A', p, pic.face, consent))).toEqual([422, 'E00'])
  expect(code(await k.call('A', 'POST', `/people/${p}/photo`, { body: { jpeg: b64(pic.face) } }))).toEqual([422, 'E00']) // consent left out altogether
  expect((await face('A', p, pic.face)).status).toBe(201)
  expect(code(await face('A', p, pic.tooSmall))).toEqual([409, 'E15'])
  expect(await count('person_id = $1', [p])).toBe(1)
})

test('only a small square JPEG is taken: anything else is refused whatever it is called, and nothing is stored', async () => {
  const p = await add('A', 'Chidi Eze')
  for (const [name, picture] of Object.entries({ png: pic.png, gif: pic.gif, svg: pic.svg, html: pic.html, jpegStartThenHtml: pic.jpegStartThenHtml, cutShort: pic.cutShort, cmyk: pic.cmyk, twoFrames: pic.twoFrames,
    notSquare: pic.baseline, tooLarge: pic.faceBig, tooHeavy: pic.faceHeavy }))
    expect([name, ...code(await face('A', p, picture))]).toEqual([name, 422, 'E00'])
  expect(code(await face('A', p, 'not base64 at all!'))).toEqual([422, 'E00'])
  expect(code(await k.call('A', 'POST', `/people/${p}/photo`, { raw: JSON.stringify({ consent: true, jpeg: 'A'.repeat(140_000) }) }))).toEqual([413, 'E00']) // more than the route reads
  expect(await count('person_id = $1', [p])).toBe(0)
  expect((await face('A', p, pic.tooSmall)).status).toBe(201) // 150 pixels square is within the limits
})

test('it needs photos switched on and the current notice; an archived person takes none; an unknown person is not found', async () => {
  const p = await add('A', 'Dayo Bello')
  await k.owner.query(`update cue.accounts set photos = false where id = $1`, [A])
  expect(code(await face('A', p, pic.face))).toEqual([403, 'E18'])
  await k.owner.query(`update cue.accounts set photos = true, notice_version = 'founder-test-2027-01' where id = $1`, [A])
  expect(code(await face('A', p, pic.face))).toEqual([409, 'E19'])
  await k.owner.query(`update cue.accounts set notice_version = 'founder-test-2027-05' where id = $1`, [A])
  expect(code(await face('A', RANDOM, pic.face))).toEqual([404, 'E14']); expect(code(await face('B', p, pic.face))).toEqual([404, 'E14'])
  await k.call('A', 'PATCH', '/people/' + p, { version: (await person('A', p)).version, body: { state: 'archived' } })
  expect(code(await face('A', p, pic.face))).toEqual([422, 'E07'])
  expect(await count('person_id = $1', [p])).toBe(0)
})

test('contact photos count toward the ten an hour that all photos share', async () => {
  const people = await Promise.all(Array.from({ length: 11 }, (_, i) => add('A', 'Limit Person ' + 'abcdefghijk'[i])))
  for (const p of people.slice(0, 10)) expect((await face('A', p, pic.face)).status).toBe(201)
  expect(code(await face('A', people[10], pic.face))).toEqual([429, 'E17'])
})

test('a contact photo is removed on its own with a receipt, and goes when its person is deleted', async () => {
  const p = await add('A', 'Efe Uwa'), id = (await face('A', p, pic.face)).json.data.id
  const gone = await k.call('A', 'POST', '/erase', { body: { kind: 'photo', id } })
  expect(gone.status).toBe(200); expect(gone.json.data.code).toMatch(/^[0-9A-F]{4}-[0-9A-F]{4}$/)
  expect((await person('A', p)).photoId).toBeNull(); expect(code(await k.call('A', 'GET', '/photos/' + id))).toEqual([404, 'E14'])
  await face('A', p, pic.face); await k.call('A', 'POST', '/erase', { body: { kind: 'person', id: p } })
  expect(await count('person_id = $1', [p])).toBe(0)
})

// Repair 2 (after the Stage 2 review): the review's file, sent straight to the service.
test('a file built like a JPEG with a web page inside is refused and nothing is stored; a real picture with words hidden in a table is stored without them', async () => {
  const p = await add('A', 'Repair Two Photo'), before = await count()
  for (const name of ['facePageInTable', 'faceJunkBeforeEnd'] as const) {
    const r = await face('A', p, pic[name])
    expect([name, ...code(r), r.json.error?.message]).toEqual([name, 422, 'E00', 'That file is not a photo CueWho can keep. Use a JPEG photo.'])
  }
  expect(await count()).toBe(before)
  expect(Buffer.from(pic.faceTextInTable).toString('latin1')).toContain('<script src=//x.example/a.js></script>')
  const r = await face('A', p, pic.faceTextInTable)
  expect(r.status).toBe(201)
  const stored = Buffer.from((await k.owner.query('select jpeg from cue.photos where id = $1', [r.json.data.id]))[0].jpeg)
  expect(stored.subarray(0, 4).toString('hex')).toBe('ffd8ffe0'); expect(stored.toString('latin1')).not.toMatch(/script|<html/)
})
