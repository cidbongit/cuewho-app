// Release 2A: how you met, on a person already saved. Add, edit, meet again, delete with a receipt. No photo anywhere.
import { test, expect, type Page, type APIRequestContext } from '@playwright/test'
const A = '00000000-0000-4000-8000-0000000000a1'
const H = { authorization: `Bearer test:${A}:s1` }
const open = async (page: Page) => { await page.goto('/?as=' + A); await expect(page.locator('#app nav')).toBeVisible() }
const panel = (page: Page) => page.locator('#panel')
const lines = async (request: APIRequestContext, pid: string) => (await (await request.get('/api/v1/people/' + pid, { headers: H })).json()).data.events as any[]
const person = async (page: Page, name: string) => { await page.locator('#app nav').getByRole('button', { name: /^My network/ }).first().click(); await page.locator('#main').getByRole('button', { name: new RegExp(name) }).first().click(); await expect(panel(page)).toContainText(name) }

// Photos are switched off for this account, as they are for every account by default: nothing may offer one.
test.beforeEach(async ({ request }) => { await request.get('/__reset'); await request.get('/__photos?who=A&off=1') })

test('how you met is added, edited, added again and deleted with a receipt; nothing offers a photo', async ({ page, request }) => {
  const made = await (await request.post('/api/v1/people', { headers: { ...H, 'idempotency-key': crypto.randomUUID(), 'content-type': 'application/json' }, data: { displayName: 'Kunle Bakare', noticeRef: 'n' } })).json()
  const pid = made.data.id
  await open(page); await person(page, 'Kunle Bakare')
  await expect(panel(page).getByText(/selfie|photo/i)).toHaveCount(0)
  await panel(page).getByRole('button', { name: /Add how you met/ }).click()
  await expect(panel(page).getByText(/selfie|photo|only this browser/i)).toHaveCount(0)
  await panel(page).locator('[name=event]').fill('Abuja Tech Week'); await panel(page).locator('[name=venue]').fill('Transcorp Hilton'); await panel(page).locator('[name=metOn]').fill('2026-12-01')
  await panel(page).locator('[name=conversation]').fill('Asked about the solar pilot.')
  await panel(page).getByRole('button', { name: 'Save meeting' }).click()
  await expect(panel(page)).toContainText('First meeting'); await expect(panel(page)).toContainText('Abuja Tech Week'); await expect(panel(page)).toContainText('Asked about the solar pilot.')
  let rows = await lines(request, pid)
  expect(rows).toHaveLength(1); expect(rows[0]).toMatchObject({ kind: 'met', happenedAt: '2026-12-01T11:00:00Z', meeting: { event: 'Abuja Tech Week', venue: 'Transcorp Hilton', note: 'Asked about the solar pilot.' } })

  await panel(page).getByRole('button', { name: 'Edit meeting' }).click()
  await expect(panel(page).locator('[name=venue]')).toHaveValue('Transcorp Hilton')
  await panel(page).locator('[name=venue]').fill('Hilton, Abuja')
  await panel(page).getByRole('button', { name: 'Save meeting' }).click()
  await expect(panel(page)).toContainText('Hilton, Abuja')
  rows = await lines(request, pid); expect(rows).toHaveLength(1); expect(rows[0].meeting.venue).toBe('Hilton, Abuja'); expect(rows[0].summary).toBe('Abuja Tech Week · Hilton, Abuja')

  await panel(page).getByRole('button', { name: 'Add meeting' }).click()
  await panel(page).locator('[name=event]').fill('Lagos follow-up'); await panel(page).locator('[name=metOn]').fill('2026-12-10')
  await panel(page).getByRole('button', { name: 'Save meeting' }).click()
  await expect(panel(page)).toContainText('Met again'); expect(await lines(request, pid)).toHaveLength(2)

  // a date after today is refused on the screen
  await panel(page).getByRole('button', { name: 'Add meeting' }).click()
  await panel(page).locator('[name=metOn]').fill('2031-01-01'); await panel(page).getByRole('button', { name: 'Save meeting' }).click()
  await expect(panel(page).getByRole('button', { name: 'Save meeting' })).toBeVisible() // still on the form: nothing was saved
  await page.waitForTimeout(400)
  await panel(page).getByRole('button', { name: 'Cancel' }).click(); await page.getByRole('button', { name: 'Discard changes' }).click()
  expect(await lines(request, pid)).toHaveLength(2)

  await panel(page).getByRole('button', { name: 'Edit meeting' }).first().click()
  await panel(page).getByRole('button', { name: 'Delete meeting' }).click()
  await expect(page.getByText('up to seven days')).toBeVisible()
  await page.getByRole('button', { name: 'Delete meeting', exact: true }).last().click()
  await expect(panel(page)).toContainText(/Receipt [0-9A-F]{4}-[0-9A-F]{4}/)
  await panel(page).getByRole('button', { name: 'Done' }).click()
  rows = await lines(request, pid); expect(rows).toHaveLength(1)
  await page.reload(); await person(page, 'Kunle Bakare')
  await expect(panel(page)).toContainText(rows[0].meeting.event); await expect(panel(page).getByText(/selfie|photo/i)).toHaveCount(0)
})

test('a website and a work address can be added to a person and are kept', async ({ page, request }) => {
  const made = await (await request.post('/api/v1/people', { headers: { ...H, 'idempotency-key': crypto.randomUUID(), 'content-type': 'application/json' }, data: { displayName: 'Sade Ogun', noticeRef: 'n' } })).json()
  await open(page); await person(page, 'Sade Ogun')
  await panel(page).getByRole('button', { name: 'Edit person' }).click()
  await panel(page).locator('[name=website]').fill('sadeogun.example'); await panel(page).locator('[name=address]').fill('3 Admiralty Way, Lekki')
  await panel(page).getByRole('button', { name: 'Save person' }).click()
  await expect(panel(page)).toContainText('sadeogun.example')
  const p = (await (await request.get('/api/v1/people/' + made.data.id, { headers: H })).json()).data.person
  expect(p).toMatchObject({ website: 'sadeogun.example', workAddress: '3 Admiralty Way, Lekki', source: 'typed' })
})
