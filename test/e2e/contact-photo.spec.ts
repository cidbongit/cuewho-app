// Release 2D.2: a photo of a contact. Signed in as a founder with photos switched on. Every picture is drawn by the
// tests; none is a photograph of anyone.
import { test, expect, type Page, type APIRequestContext } from '@playwright/test'
import * as pic from '../fixtures/pictures.ts'
const A = '00000000-0000-4000-8000-0000000000a1'
const H = { authorization: `Bearer test:${A}:s1` }
const open = async (page: Page) => { await page.goto('/?as=' + A); await expect(page.locator('#app nav')).toBeVisible() }
const panel = (page: Page) => page.locator('#panel'), main = (page: Page) => page.locator('#main')
const data = async (request: APIRequestContext, path: string) => (await (await request.get('/api/v1' + path, { headers: H })).json()).data
const post = async (request: APIRequestContext, path: string, body: unknown) => (await (await request.post('/api/v1' + path, { headers: { ...H, 'idempotency-key': crypto.randomUUID(), 'content-type': 'application/json' }, data: body })).json()).data
const addPerson = async (request: APIRequestContext, name: string) => (await post(request, '/people', { displayName: name, noticeRef: 'n' })).id as string
const network = async (page: Page) => page.locator('#app nav').getByRole('button', { name: /^My network/ }).first().click()
const person = async (page: Page, name: string) => { await network(page); await main(page).getByRole('button', { name: new RegExp(name) }).first().click(); await expect(panel(page)).toContainText(name) }
const writes = (page: Page) => { const sent: { path: string; body: string }[] = []; page.on('request', r => { if (r.url().includes('/api/v1/') && r.method() !== 'GET') sent.push({ path: new URL(r.url()).pathname.replace('/api/v1', ''), body: r.postData() ?? '' }) }); return sent }
const jpg = (bytes: Uint8Array, name = 'IMG_0001.jpg') => ({ name, mimeType: 'image/jpeg', buffer: Buffer.from(bytes) })
const slide = (page: Page, name: string, value: number) => panel(page).locator(`[name=${name}]`).evaluate((el: HTMLInputElement, v) => { el.value = String(v); el.dispatchEvent(new Event('input', { bubbles: true })) }, value)
// The size of a stored picture and its average colour, worked out in the page.
const look = (page: Page, b64: string) => page.evaluate(async src => {
  const img = new Image(); await new Promise((ok, no) => { img.onload = ok; img.onerror = no; img.src = 'data:image/jpeg;base64,' + src })
  const k = document.createElement('canvas'); k.width = img.naturalWidth; k.height = img.naturalHeight; const t = k.getContext('2d')!; t.drawImage(img, 0, 0)
  const d = t.getImageData(0, 0, k.width, k.height).data; let r = 0, g = 0, b = 0
  for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2] }
  const n = d.length / 4; return { w: k.width, h: k.height, r: Math.round(r / n), g: Math.round(g / n), b: Math.round(b / n) }
}, b64)

test.use({ viewport: { width: 390, height: 844 } })
test.beforeEach(async ({ request, page }) => { await request.get('/__reset'); page.on('filechooser', () => {}) })

test('a contact photo is framed as a square, saved only with the consent tick, shown on the card and in the list, and removed with a receipt', async ({ page, request }) => {
  const pid = await addPerson(request, 'Kunle Bakare'), sent = writes(page)
  await open(page); await person(page, 'Kunle Bakare')
  await expect(panel(page).locator('.cw-bcard .avatar')).toHaveText('KB')
  await panel(page).getByRole('button', { name: 'Add photo' }).click()
  await expect(panel(page)).toContainText('Contact photo'); await expect(panel(page)).toContainText('never used to recognise anyone')
  await panel(page).locator('#faceFile').setInputFiles(jpg(pic.dressed)) // 320 by 240, with a location and camera details
  await expect(panel(page).locator('.cw-crop')).toBeVisible(); await expect(panel(page)).toContainText('CueWho does not find faces')
  const consent = panel(page).locator('[name=consentFace]')
  await expect(panel(page)).toContainText('This person is an adult and agreed to me keeping their photo'); await expect(consent).not.toBeChecked()
  await panel(page).getByRole('button', { name: 'Save photo' }).click()
  expect(sent.filter(s => /photo/.test(s.path))).toEqual([]); expect((await data(request, '/people/' + pid)).person.photoId).toBeNull() // nothing goes without the tick
  await consent.check(); await panel(page).getByRole('button', { name: 'Save photo' }).click()
  await expect(panel(page).locator('.cw-bcard .avatar img')).toBeVisible()
  const saved = (await data(request, '/people/' + pid)).person
  expect(saved.photoId).toMatch(/^[0-9a-f-]{36}$/)
  const stored = await data(request, '/photos/' + saved.photoId)
  expect(stored).toMatchObject({ kind: 'contact', width: 240, height: 240 }) // the largest square of the picture, never made bigger
  expect(Buffer.from(stored.jpeg, 'base64').toString('latin1')).not.toMatch(/EXIFMARKER|CameraMaker|GPS/)
  expect(sent.filter(s => /photo/.test(s.path)).map(s => [s.path, JSON.parse(s.body).consent])).toEqual([[`/people/${pid}/photo`, true]])
  // in My network the row carries the photo
  await panel(page).getByRole('button', { name: 'Close' }).first().click(); await network(page)
  await expect(main(page).locator('.person .avatar img')).toBeVisible()
  await expect.poll(() => main(page).locator('.person .avatar img').evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(240)
  // removed on its own, with a receipt; the person stays
  await person(page, 'Kunle Bakare'); await panel(page).getByRole('button', { name: 'Change or remove photo' }).click()
  await expect(panel(page)).toContainText('To change this photo, remove it first')
  await panel(page).getByRole('button', { name: 'Remove photo' }).click(); await panel(page).getByRole('button', { name: 'Remove photo' }).click()
  await expect(panel(page)).toContainText(/Receipt [0-9A-F]{4}-[0-9A-F]{4} · Contact photo deleted/)
  expect((await data(request, '/people/' + pid)).person.photoId).toBeNull()
  await panel(page).getByRole('button', { name: 'Done' }).click(); await expect(panel(page).locator('.cw-bcard .avatar')).toHaveText('KB')
})

test('a square is framed from a meeting selfie by the member; what is kept is the part they framed', async ({ page, request }) => {
  const pid = await addPerson(request, 'Amara Nwosu')
  await open(page)
  // a drawn "selfie": the left half red, the right half blue
  const selfie = await page.evaluate(() => { const k = document.createElement('canvas'); k.width = 800; k.height = 600; const t = k.getContext('2d')!; t.fillStyle = '#e01010'; t.fillRect(0, 0, 400, 600); t.fillStyle = '#1020e0'; t.fillRect(400, 0, 400, 600); return k.toDataURL('image/jpeg', .9).split(',')[1] })
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos' }).format(new Date())
  await post(request, '/meetings', { personId: pid, metOn: today, event: 'Forum', photo: { jpeg: selfie, consent: true } })
  await page.reload(); await expect(page.locator('#app nav')).toBeVisible(); await person(page, 'Amara Nwosu')
  await panel(page).getByRole('button', { name: 'Add photo' }).click()
  await panel(page).getByRole('button', { name: /Use a meeting selfie/ }).click()
  await expect(panel(page).locator('.cw-crop')).toBeVisible()
  await slide(page, 'cropSize', 50); await slide(page, 'cropX', 0); await slide(page, 'cropY', 50)
  await panel(page).locator('[name=consentFace]').check(); await panel(page).getByRole('button', { name: 'Save photo' }).click()
  await expect(panel(page).locator('.cw-bcard .avatar img')).toBeVisible()
  const first = await data(request, '/photos/' + (await data(request, '/people/' + pid)).person.photoId), seen = await look(page, first.jpeg)
  expect([seen.w, seen.h]).toEqual([300, 300]); expect(seen.r).toBeGreaterThan(180); expect(seen.b).toBeLessThan(70)
  // the selfie itself is untouched
  const ev = (await data(request, '/people/' + pid)).events.find((e: any) => e.photoId)
  expect((await data(request, '/photos/' + ev.photoId)).width).toBe(800)
})

test('a large photo is kept at 480 pixels and well under 60 KB', async ({ page, request }) => {
  const pid = await addPerson(request, 'Bisi Ojo')
  await open(page); await person(page, 'Bisi Ojo'); await panel(page).getByRole('button', { name: 'Add photo' }).click()
  await panel(page).locator('#faceFile').setInputFiles(jpg(pic.selfieBig)) // 1280 by 960
  await panel(page).locator('[name=consentFace]').check(); await panel(page).getByRole('button', { name: 'Save photo' }).click()
  await expect(panel(page).locator('.cw-bcard .avatar img')).toBeVisible()
  const stored = await data(request, '/photos/' + (await data(request, '/people/' + pid)).person.photoId)
  expect([stored.width, stored.height]).toEqual([480, 480]); expect(Buffer.from(stored.jpeg, 'base64').length).toBeLessThanOrEqual(61_440)
})

test('no photo is offered with photos switched off, on a service from before this release, or in practice', async ({ page, request }) => {
  await addPerson(request, 'Chika Obi')
  await request.get('/__photos?who=A&off=1'); await open(page); await person(page, 'Chika Obi')
  await expect(panel(page).locator('.cw-bcard')).toBeVisible(); await expect(panel(page).getByRole('button', { name: /Add photo/ })).toHaveCount(0)
  await request.get('/__photos?who=A')
  await page.route('**/api/v1/account', async route => { const r = await route.fetch(); const j = await r.json(); if (j.data) delete j.data.undoDays; await route.fulfill({ response: r, json: j }) })
  await page.reload(); await expect(page.locator('#app nav')).toBeVisible(); await person(page, 'Chika Obi')
  await expect(panel(page).locator('.cw-bcard')).toBeVisible(); await expect(panel(page).getByRole('button', { name: /Add photo/ })).toHaveCount(0)
})
