// Release 2B: the selfie on a meeting and the kept picture of a card. Signed in as a founder with photos switched on.
// Every picture here is made by the tests; the cards carry invented details.
import { test, expect, type Page, type APIRequestContext } from '@playwright/test'
import * as pic from '../fixtures/pictures.ts'
const A = '00000000-0000-4000-8000-0000000000a1'
const H = { authorization: `Bearer test:${A}:s1` }
const open = async (page: Page) => { await page.goto('/?as=' + A); await expect(page.locator('#app nav')).toBeVisible() }
const panel = (page: Page) => page.locator('#panel')
const field = (page: Page, name: string) => panel(page).locator(`#cwDraft [name=${name}]`)
const get = async (request: APIRequestContext, path: string) => (await request.get('/api/v1' + path, { headers: H }))
const data = async (request: APIRequestContext, path: string) => (await (await get(request, path)).json()).data
const addPerson = async (request: APIRequestContext, name: string) => (await (await request.post('/api/v1/people', { headers: { ...H, 'idempotency-key': crypto.randomUUID(), 'content-type': 'application/json' }, data: { displayName: name, noticeRef: 'n' } })).json()).data.id as string
const person = async (page: Page, name: string) => { await page.locator('#app nav').getByRole('button', { name: /^My network/ }).first().click(); await page.locator('#main').getByRole('button', { name: new RegExp(name) }).first().click(); await expect(panel(page)).toContainText(name) }
const writes = (page: Page) => { const sent: { path: string; body: string }[] = []; page.on('request', r => { if (r.url().includes('/api/v1/') && r.method() !== 'GET') sent.push({ path: new URL(r.url()).pathname.replace('/api/v1', ''), body: r.postData() ?? '' }) }); return sent }
const jpg = (bytes: Uint8Array, name = 'IMG_0001.jpg') => ({ name, mimeType: 'image/jpeg', buffer: Buffer.from(bytes) })
// A card drawn in the page, as a PNG.
async function card(page: Page, lines: string[]): Promise<Buffer> {
  return Buffer.from(await page.evaluate(ls => {
    const k = document.createElement('canvas'); k.width = 1400; k.height = 800
    const t = k.getContext('2d')!; t.fillStyle = '#fff'; t.fillRect(0, 0, 1400, 800); t.fillStyle = '#111'
    ls.forEach((l, i) => { t.font = `${i < 2 ? '700 ' : ''}${i < 2 ? 56 : 44}px Arial, Helvetica, sans-serif`; t.fillText(l, 90, 150 + i * 110) })
    return k.toDataURL('image/png').split(',')[1]
  }, lines), 'base64')
}
const FRONT = ['Sterling Wave Logistics Ltd', 'Engr. Musa A. Bello', 'Managing Director', '0803 000 0103', 'Plot 12, Aminu Kano Crescent, Abuja']
const BACK = ['Sterling Wave Logistics Ltd', 'musa.bello@sterlingwave.example', 'www.sterlingwave.example']

test.beforeEach(async ({ request, page }) => { await request.get('/__reset'); page.on('filechooser', () => {}) })

test('a selfie is saved on a meeting only with the consent tick, shown from the service, and removed with a receipt', async ({ page, request }) => {
  const pid = await addPerson(request, 'Kunle Bakare'), sent = writes(page)
  await open(page); await person(page, 'Kunle Bakare')
  await panel(page).getByRole('button', { name: /Add how you met/ }).click()
  await expect(panel(page)).toContainText('Meeting selfie'); await expect(panel(page).getByText(/sample|fictional|staged/i)).toHaveCount(0)
  await panel(page).locator('[name=event]').fill('Abuja Tech Week')
  await panel(page).locator('#selfFile').setInputFiles(jpg(pic.dressed))
  await expect(panel(page).locator('.cw-shot img')).toBeVisible()
  const consent = panel(page).locator('[name=consentPhoto]')
  await expect(panel(page)).toContainText('Everyone in this photo is an adult and agreed to me keeping it'); await expect(consent).not.toBeChecked()
  await panel(page).getByRole('button', { name: 'Save meeting' }).click()
  await expect(panel(page).getByRole('button', { name: 'Save meeting' })).toBeVisible(); expect(sent).toHaveLength(0) // not saved without the tick
  await consent.check(); await panel(page).getByRole('button', { name: 'Save meeting' }).click()
  await expect(panel(page)).toContainText('First meeting')
  await expect(panel(page).locator('.cw-memory img')).toHaveAttribute('src', /^data:image\/jpeg;base64,/)

  // what was sent: one request, the picture and the consent, no file name and nothing a phone hides in a photo
  expect(sent.map(s => s.path)).toEqual(['/meetings'])
  const body = JSON.parse(sent[0].body); expect(Object.keys(body.photo)).toEqual(['jpeg', 'consent']); expect(body.photo.consent).toBe(true)
  expect(sent[0].body).not.toContain('IMG_0001')
  expect(Buffer.from(body.photo.jpeg, 'base64').toString('latin1')).not.toMatch(/EXIFMARKER|CameraMaker|XMPMARKER|ICCMARKER|COMMENTMARKER/)
  const line = (await data(request, '/people/' + pid)).events[0]
  expect(line.photoId).toBeTruthy(); expect(line.meeting.event).toBe('Abuja Tech Week')
  expect(await data(request, '/photos/' + line.photoId)).toMatchObject({ kind: 'selfie', width: 320, height: 240 })

  // a reload shows it again, fetched from the service
  await open(page); await person(page, 'Kunle Bakare')
  await expect(panel(page).locator('.cw-memory img')).toHaveAttribute('src', /^data:image\/jpeg;base64,/)
  // editing the meeting does not offer a second selfie and leaves the first alone
  await panel(page).getByRole('button', { name: 'Edit meeting' }).click()
  await expect(panel(page).locator('#selfFile')).toHaveCount(0); await expect(panel(page).locator('.cw-shot img')).toHaveAttribute('src', /^data:image\/jpeg/)
  await panel(page).locator('[name=venue]').fill('Transcorp Hilton'); await panel(page).getByRole('button', { name: 'Save meeting' }).click()
  await expect(panel(page)).toContainText('Transcorp Hilton')
  expect((await data(request, '/people/' + pid)).events[0].photoId).toBe(line.photoId)

  // view it large, then remove it: the photo goes, the meeting stays
  await panel(page).locator('.cw-memory .cw-view').click()
  await expect(panel(page).locator('img.cw-large')).toHaveAttribute('src', /^data:image\/jpeg;base64,/)
  await panel(page).getByRole('button', { name: 'Remove selfie' }).click()
  await expect(panel(page)).toContainText('cannot be undone')
  await panel(page).getByRole('button', { name: 'Remove selfie' }).click()
  await expect(panel(page)).toContainText(/Receipt [0-9A-F]{4}-[0-9A-F]{4}/); await panel(page).getByRole('button', { name: 'Done' }).click()
  await expect(panel(page).locator('.cw-memory img')).toHaveCount(0); await expect(panel(page)).toContainText('Abuja Tech Week')
  const after = (await data(request, '/people/' + pid)).events[0]
  expect(after.photoId).toBeNull(); expect(after.meeting.venue).toBe('Transcorp Hilton')
  expect((await get(request, '/photos/' + line.photoId)).status()).toBe(404)
  // and one can be added again, to the meeting already saved
  await panel(page).getByRole('button', { name: 'Add selfie' }).click()
  await panel(page).locator('#selfFile').setInputFiles(jpg(pic.selfieBig)); await panel(page).locator('[name=consentPhoto]').check()
  await panel(page).getByRole('button', { name: 'Save meeting' }).click()
  await expect(panel(page).locator('.cw-memory img')).toHaveAttribute('src', /^data:image\/jpeg;base64,/)
  const again = (await data(request, '/people/' + pid)).events[0].photoId
  expect(again).toBeTruthy(); const kept = await data(request, '/photos/' + again)
  expect(Math.max(kept.width, kept.height)).toBeLessThanOrEqual(1280); expect(Buffer.from(kept.jpeg, 'base64').length).toBeLessThanOrEqual(307200)
})

test('a file that is not a usable photo is refused on the screen and nothing is sent', async ({ page, request }) => {
  await addPerson(request, 'Kunle Bakare'); const sent = writes(page)
  await open(page); await person(page, 'Kunle Bakare')
  await panel(page).getByRole('button', { name: /Add how you met/ }).click()
  const pick = panel(page).locator('#selfFile')
  await pick.setInputFiles(jpg(pic.tooSmall)); await expect(panel(page)).toContainText(/too small/i); await expect(panel(page).locator('.cw-shot img')).toHaveCount(0)
  await pick.setInputFiles(jpg(pic.html, 'holiday.jpg')); await expect(panel(page)).toContainText(/could not read|JPG or PNG/i); await expect(panel(page).locator('.cw-shot img')).toHaveCount(0)
  await pick.setInputFiles({ name: 'drawing.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(pic.svg) }); await expect(panel(page)).toContainText(/photograph|JPG or PNG/i)
  await expect(panel(page).locator('.cw-shot img')).toHaveCount(0); expect(sent).toHaveLength(0)
})

test('a card picture is kept only when the member ticks it: both sides, small, shown on the person, removable alone', async ({ page, request }) => {
  const sent = writes(page)
  await open(page); await page.locator('#platCapture').click()
  await panel(page).getByRole('button', { name: 'Choose photo' }).first().click()
  await panel(page).locator('#cardFile').setInputFiles({ name: 'card.png', mimeType: 'image/png', buffer: await card(page, FRONT) })
  await expect(field(page, 'name')).toHaveValue(/Musa A\. Bello/, { timeout: 45_000 })
  const keep = panel(page).locator('[name=keepCard]')
  await expect(keep).not.toBeChecked()
  await expect(panel(page)).toContainText('The picture is kept as it is. CueWho cannot check what is printed or written on it.')
  await keep.check()
  await panel(page).getByRole('button', { name: 'Add the other side' }).click()
  await panel(page).locator('#cardFile').setInputFiles({ name: 'back.png', mimeType: 'image/png', buffer: await card(page, BACK) })
  await expect(field(page, 'email')).toHaveValue('musa.bello@sterlingwave.example', { timeout: 45_000 })
  await panel(page).locator('#cwDraft [name=met]').uncheck()
  await panel(page).locator('#cwDraft input[name=basis]').check()
  await panel(page).getByRole('button', { name: 'Confirm & save' }).click()
  await expect(panel(page).locator('.cw-cards img')).toHaveCount(2)
  await expect(panel(page).locator('.cw-cards img').first()).toHaveAttribute('src', /^data:image\/jpeg;base64,/)

  expect(sent.map(s => s.path.replace(/[0-9a-f-]{36}/, ':id'))).toEqual(['/people', '/people/:id/cards', '/people/:id/cards'])
  expect(sent[0].body).not.toContain('/9j/') // the person is saved in words; the pictures follow on their own
  expect(JSON.parse(sent[1].body)).toMatchObject({ side: 1, keep: true }); expect(JSON.parse(sent[2].body)).toMatchObject({ side: 2, keep: true })
  const people = (await data(request, '/people?limit=500')).items, saved = people.find((p: any) => /Musa A\. Bello/.test(p.displayName))
  expect(saved.cards.map((c: any) => c.side)).toEqual([1, 2])
  for (const c of saved.cards) {
    const k = await data(request, '/photos/' + c.id)
    expect(k.kind).toBe('card'); expect(Math.max(k.width, k.height)).toBeLessThanOrEqual(800); expect(Buffer.from(k.jpeg, 'base64').length).toBeLessThanOrEqual(122880)
  }
  // remove the back alone
  await panel(page).locator('.cw-cards .cw-view').nth(1).click()
  await panel(page).getByRole('button', { name: 'Remove picture' }).click()
  await expect(panel(page)).toContainText('cannot be undone')
  await panel(page).getByRole('button', { name: 'Remove picture' }).click()
  await expect(panel(page)).toContainText(/Receipt [0-9A-F]{4}-[0-9A-F]{4}/); await panel(page).getByRole('button', { name: 'Done' }).click()
  await expect(panel(page).locator('.cw-cards img')).toHaveCount(1)
  const now = (await data(request, '/people/' + saved.id)).person
  expect(now.cards).toEqual([{ id: saved.cards[0].id, side: 1 }]); expect(now.displayName).toMatch(/Musa A\. Bello/)
})

test('without the tick, scanning a card sends no picture, exactly as before', async ({ page, request }) => {
  const sent = writes(page)
  await open(page); await page.locator('#platCapture').click()
  await panel(page).getByRole('button', { name: 'Choose photo' }).first().click()
  await panel(page).locator('#cardFile').setInputFiles({ name: 'card.png', mimeType: 'image/png', buffer: await card(page, FRONT) })
  await expect(field(page, 'name')).toHaveValue(/Musa A\. Bello/, { timeout: 45_000 })
  await panel(page).locator('#cwDraft [name=met]').uncheck(); await panel(page).locator('#cwDraft input[name=basis]').check()
  await panel(page).getByRole('button', { name: 'Confirm & save' }).click()
  await expect(panel(page).getByRole('button', { name: 'Add detail' })).toBeVisible()
  expect(sent.map(s => s.path)).toEqual(['/people']); expect(sent[0].body).not.toContain('/9j/')
  await expect(panel(page).locator('.cw-cards')).toHaveCount(0)
  expect((await data(request, '/people?limit=500')).items[0].cards).toEqual([])
})

test('an account with photos switched off is offered no selfie and no card picture', async ({ page, request }) => {
  await request.get('/__photos?who=A&off=1')
  await addPerson(request, 'Kunle Bakare')
  await open(page); await person(page, 'Kunle Bakare')
  await expect(panel(page).getByText(/selfie|photo|picture/i)).toHaveCount(0)
  await panel(page).getByRole('button', { name: /Add how you met/ }).click()
  await expect(panel(page).locator('#selfFile')).toHaveCount(0); await expect(panel(page).getByText(/selfie/i)).toHaveCount(0)
  await page.keyboard.press('Escape'); await page.keyboard.press('Escape')
  await page.locator('#platCapture').click(); await panel(page).getByRole('button', { name: 'Choose photo' }).first().click(); await panel(page).getByRole('button', { name: 'Paste text' }).click()
  await panel(page).locator('textarea[name=printed]').fill(FRONT.join('\n')); await panel(page).getByRole('button', { name: 'Fill draft' }).click()
  await expect(field(page, 'name')).toHaveValue(/Musa A\. Bello/)
  await expect(panel(page).locator('[name=keepCard]')).toHaveCount(0); await expect(panel(page).getByText(/selfie|Keep a picture/i)).toHaveCount(0)
})

test('a founder on the earlier notice is asked to accept the new one before going in; not now signs out', async ({ page, request }) => {
  await request.get('/__old-notice?who=A&v=01') // from before release 2D.2: told what that release added as well
  await page.goto('/?as=' + A)
  await expect(panel(page)).toContainText('The privacy notice has changed'); await expect(panel(page)).toContainText(/a photo of a contact/i)
  await expect(panel(page)).toContainText(/WhatsApp/); await expect(panel(page)).toContainText(/undo a merge/i)
  await expect(page.locator('#app nav')).toHaveCount(0)
  await panel(page).getByRole('button', { name: 'Accept and continue' }).click()
  await expect(page.locator('#app nav')).toHaveCount(0) // the tick is required
  expect((await data(request, '/account')).noticeCurrent).toBe(false)
  await panel(page).getByRole('button', { name: 'Read the privacy notice' }).click()
  await expect(panel(page)).toContainText('founder-test-2027-05'); await expect(panel(page)).toContainText(/Keep a picture of this card/)
  for (const words of [/a photo of a contact/i, /On WhatsApp/, /hands that number to WhatsApp/, /hands that address to Google/, /for 30 days/, /set aside/]) await expect(panel(page)).toContainText(words)
  await panel(page).getByRole('button', { name: 'Done' }).click()
  await panel(page).locator('[name=accept]').check(); await panel(page).getByRole('button', { name: 'Accept and continue' }).click()
  await expect(page.locator('#app nav')).toBeVisible()
  expect(await data(request, '/account')).toMatchObject({ noticeCurrent: true, noticeVersion: 'founder-test-2027-05' })

  await request.get('/__old-notice?who=A'); await page.goto('/?as=' + A)
  await expect(panel(page)).toContainText('The privacy notice has changed')
  await panel(page).getByRole('button', { name: 'Not now' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/You already know\s*who to call\./)
  expect((await data(request, '/account')).noticeCurrent).toBe(false)
})

test('a selfie can also be removed from inside the meeting form', async ({ page, request }) => {
  const pid = await addPerson(request, 'Kunle Bakare')
  const made = await (await request.post('/api/v1/meetings', { headers: { ...H, 'idempotency-key': crypto.randomUUID(), 'content-type': 'application/json' }, data: { personId: pid, metOn: '2026-12-01', event: 'Abuja Tech Week', photo: { jpeg: Buffer.from(pic.baseline).toString('base64'), consent: true } } })).json()
  expect(made.data.photoId).toBeTruthy()
  await open(page); await person(page, 'Kunle Bakare')
  await panel(page).getByRole('button', { name: 'Edit meeting' }).click()
  await expect(panel(page).locator('.cw-shot img')).toHaveAttribute('src', /^data:image\/jpeg/); await expect(panel(page)).toContainText('To change this photo, remove it first.')
  await panel(page).getByRole('button', { name: 'Remove selfie' }).click()
  await expect(panel(page)).toContainText('cannot be undone'); await panel(page).getByRole('button', { name: 'Remove selfie' }).click()
  await expect(panel(page)).toContainText(/Receipt [0-9A-F]{4}-[0-9A-F]{4}/); await panel(page).getByRole('button', { name: 'Done' }).click()
  await expect(panel(page)).toContainText('Abuja Tech Week'); await expect(panel(page).locator('.cw-memory img')).toHaveCount(0)
  expect((await data(request, '/people/' + pid)).events[0].photoId).toBeNull()
})
