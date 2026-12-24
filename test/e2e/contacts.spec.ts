// Release 2D.1: several numbers and emails with a WhatsApp mark and one main; the member's card colour.
import { test, expect, type Page, type APIRequestContext } from '@playwright/test'
const A = '00000000-0000-4000-8000-0000000000a1'
const H = { authorization: `Bearer test:${A}:s1` }
const open = async (page: Page) => { await page.goto('/?as=' + A); await expect(page.locator('#app nav')).toBeVisible() }
const panel = (page: Page) => page.locator('#panel'), main = (page: Page) => page.locator('#main')
const field = (page: Page, name: string) => panel(page).locator(`#cwDraft [name=${name}]`)
const add = async (request: APIRequestContext, body: Record<string, unknown>) => (await (await request.post('/api/v1/people', { headers: { ...H, 'idempotency-key': crypto.randomUUID(), 'content-type': 'application/json' }, data: { noticeRef: 'n', ...body } })).json()).data
const people = async (request: APIRequestContext) => (await (await request.get('/api/v1/people?limit=500', { headers: H })).json()).data.items as any[]
const network = async (page: Page) => page.locator('#app nav').getByRole('button', { name: /^My network/ }).first().click()
const vals = (list: any[]) => list.map(x => x.value)
const settings = async (page: Page) => { await page.getByRole('button', { name: 'Profile and settings' }).click(); await panel(page).getByRole('button', { name: /Profile and preferences/ }).click(); await expect(main(page).locator('h1')).toHaveText('Settings') }

test.use({ viewport: { width: 390, height: 844 } })
test.beforeEach(async ({ request, page }) => { await request.get('/__reset'); page.on('filechooser', () => {}) })

test('a person is added with a main number on WhatsApp, an office number and two emails; the card shows the main ones and opens the rest', async ({ page, request }) => {
  await open(page); await network(page); await main(page).getByRole('button', { name: 'Add person' }).first().click()
  await panel(page).locator('[name=name]').fill('Ngozi Adeyemi'); await panel(page).locator('[name=phone]').fill('0803 000 0142'); await panel(page).locator('[name=email]').fill('ngozi@harbourlights.example')
  await panel(page).locator('[name=phoneWa]').check()
  await panel(page).getByRole('button', { name: 'Add another number' }).click()
  await panel(page).locator('[name=op_0]').fill('+234 9 000 0143'); await panel(page).locator('[name=ok_0]').selectOption('office')
  await panel(page).getByRole('button', { name: 'Add another email' }).click(); await panel(page).locator('[name=oe_0]').fill('Office@HarbourLights.example')
  await panel(page).locator('input[name=basis]').check(); await panel(page).getByRole('button', { name: 'Save person' }).click()
  const card = panel(page).locator('.cw-bcard'); await expect(card).toContainText('Ngozi Adeyemi')
  const saved = (await people(request))[0]
  expect(saved.phones).toEqual([{ value: '+2348030000142', label: 'mobile', whatsapp: true, main: true }, { value: '+23490000143', label: 'office', whatsapp: false, main: false }])
  expect(saved.emails).toEqual([{ value: 'ngozi@harbourlights.example', main: true }, { value: 'office@harbourlights.example', main: false }])
  // the card: the main number and email, each with "1 more"; the WhatsApp mark is a link to a chat with that number
  await expect(card.locator('a[href="tel:+2348030000142"]')).toBeVisible(); await expect(card.locator('a[href="tel:+23490000143"]')).toBeHidden()
  const wa = card.locator('a[href="https://wa.me/2348030000142"]')
  await expect(wa).toHaveText(/WhatsApp/); await expect(wa).toHaveAttribute('target', '_blank'); await expect(wa).toHaveAttribute('rel', /noopener/)
  await expect(card.locator('a[href^="https://wa.me/"]')).toHaveCount(1)
  const more = card.getByRole('button', { name: /1 more/ })
  await expect(more).toHaveCount(2)
  await more.first().click()
  await expect(card.locator('a[href="tel:+23490000143"]')).toBeVisible(); await expect(card).toContainText('Office')
  await more.nth(1).click(); await expect(card.locator('a[href="mailto:office@harbourlights.example"]')).toBeVisible()
  expect(await card.locator('.cw-bin').evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
  // the other number can be made the main one
  await card.getByRole('button', { name: 'Edit person' }).click()
  await expect(panel(page).locator('[name=op_0]')).toHaveValue('+23490000143'); await expect(panel(page).locator('[name=phoneWa]')).toBeChecked()
  await panel(page).getByRole('button', { name: 'Make main' }).first().click()
  await expect(panel(page).locator('[name=phone]')).toHaveValue('+23490000143'); await expect(panel(page).locator('[name=op_0]')).toHaveValue('+2348030000142')
  await expect(panel(page).locator('[name=phoneKind]')).toHaveValue('office'); await expect(panel(page).locator('[name=phoneWa]')).not.toBeChecked(); await expect(panel(page).locator('[name=ow_0]')).toBeChecked()
  await panel(page).getByRole('button', { name: 'Save person' }).click(); await expect(panel(page).locator('.cw-bcard a[href="tel:+23490000143"]')).toBeVisible()
  const now = (await people(request))[0]
  expect(now.phones.map((x: any) => [x.value, x.label, x.whatsapp, x.main])).toEqual([['+23490000143', 'office', false, true], ['+2348030000142', 'mobile', true, false]]); expect(now.phoneE164).toBe('+23490000143')
  // a person is found by a number that is not their main one
  await page.keyboard.press('Escape'); await main(page).locator('input[name=q]').fill('0000142'); await expect(main(page).locator('.person')).toHaveCount(1)
})

test('a scanned card keeps every number and email it carries; nothing has to be chosen and lost', async ({ page, request }) => {
  await open(page); await page.locator('#platCapture').click(); await panel(page).getByRole('button', { name: 'Choose photo' }).first().click()
  await panel(page).getByRole('button', { name: 'Paste text' }).click()
  await panel(page).locator('textarea[name=printed]').fill(['Justice Okoro', 'Chairman', 'Northgate Hub Limited', 'NIGERIA: 0803 000 0151; 0803 000 0152', 'USA: +1 404 555 0103', 'justice@northgate.example', 'servicehub@northgate.example'].join('\n'))
  await panel(page).getByRole('button', { name: 'Fill draft' }).click()
  await expect(field(page, 'name')).toHaveValue('Justice Okoro'); await expect(field(page, 'phone')).toHaveValue('+2348030000151')
  await expect(panel(page).getByText(/Choose a phone number|Choose an email/)).toHaveCount(0)
  await expect(field(page, 'op_0')).toHaveValue('+2348030000152'); await expect(field(page, 'op_1')).toHaveValue('+14045550103'); await expect(field(page, 'oe_0')).toHaveValue('servicehub@northgate.example')
  await field(page, 'ow_0').check()
  await panel(page).locator('#cwDraft [name=met]').uncheck(); await panel(page).locator('#cwDraft input[name=basis]').check()
  await panel(page).getByRole('button', { name: 'Confirm & save' }).click()
  await expect(panel(page).locator('.cw-bcard')).toContainText('Justice Okoro')
  const p = (await people(request))[0]
  expect(p.phones.map((x: any) => [x.value, x.whatsapp, x.main])).toEqual([['+2348030000151', false, true], ['+2348030000152', true, false], ['+14045550103', false, false]])
  expect(vals(p.emails)).toEqual(['justice@northgate.example', 'servicehub@northgate.example'])
  await expect(panel(page).locator('.cw-bcard').getByRole('button', { name: /2 more/ })).toHaveCount(1)
})

test('merging a card into someone saved can keep both numbers, and brings the card’s other numbers across', async ({ page, request }) => {
  const saved = await add(request, { displayName: 'Justice Okoro', organisation: 'Northgate Hub', phoneE164: '+2348030000150' })
  await open(page); await page.locator('#platCapture').click(); await panel(page).getByRole('button', { name: 'Choose photo' }).first().click()
  await panel(page).getByRole('button', { name: 'Paste text' }).click()
  await panel(page).locator('textarea[name=printed]').fill(['Justice Okoro', 'Northgate Hub', '0803 000 0151; 0803 000 0152', 'justice@northgate.example'].join('\n'))
  await panel(page).getByRole('button', { name: 'Fill draft' }).click(); await expect(field(page, 'phone')).toHaveValue('+2348030000151')
  await panel(page).locator('#cwDraft [name=met]').uncheck(); await panel(page).locator('#cwDraft input[name=basis]').check()
  await panel(page).getByRole('button', { name: 'Confirm & save' }).click()
  await panel(page).getByRole('button', { name: 'Merge into Justice Okoro' }).click()
  await expect(panel(page).locator('select[name=pick_phone] option')).toHaveText(['Keep saved · +2348030000150', 'Use the card’s · +2348030000151', 'Keep both'])
  await panel(page).locator('select[name=pick_phone]').selectOption('both')
  await expect(panel(page).locator('[name=more_0]')).toBeChecked(); await expect(panel(page)).toContainText('Phone · +2348030000152')
  await panel(page).getByRole('button', { name: 'Merge', exact: true }).click()
  await expect(panel(page).locator('.cw-bcard')).toContainText('Justice Okoro')
  const all = await people(request); expect(all).toHaveLength(1)
  expect(all[0].id).toBe(saved.id); expect(vals(all[0].phones)).toEqual(['+2348030000150', '+2348030000151', '+2348030000152']); expect(all[0].phones[0].main).toBe(true)
  expect(vals(all[0].emails)).toEqual(['justice@northgate.example'])
})

test('a card that carries a saved person’s second number is noticed as a possible duplicate', async ({ page, request }) => {
  await add(request, { displayName: 'J. Okoro', phones: [{ value: '+2348030000150', main: true }, { value: '+2348030000152' }] })
  await open(page); await page.locator('#platCapture').click(); await panel(page).getByRole('button', { name: 'Choose photo' }).first().click()
  await panel(page).getByRole('button', { name: 'Paste text' }).click()
  await panel(page).locator('textarea[name=printed]').fill(['Emeka Nwosu', 'Director', 'Northgate Hub', '0803 000 0152'].join('\n'))
  await panel(page).getByRole('button', { name: 'Fill draft' }).click(); await expect(field(page, 'phone')).toHaveValue('+2348030000152')
  await panel(page).locator('#cwDraft [name=met]').uncheck(); await panel(page).locator('#cwDraft input[name=basis]').check()
  await panel(page).getByRole('button', { name: 'Confirm & save' }).click()
  await expect(panel(page)).toContainText('Possible duplicate'); await expect(panel(page).getByRole('button', { name: 'Merge into J. Okoro' })).toBeVisible()
})

test('the member chooses one colour for all their contact cards; it is kept with the account', async ({ page, request }) => {
  await add(request, { displayName: 'Ngozi Adeyemi' })
  await open(page); await network(page); await main(page).getByRole('button', { name: /Ngozi Adeyemi/ }).click()
  const card = panel(page).locator('.cw-bcard'), look = () => card.evaluate(el => { const s = getComputedStyle(el); return s.backgroundImage + '|' + s.color })
  await expect(card).toHaveClass(/k-violet/); const violet = await look()
  await page.keyboard.press('Escape')
  await settings(page)
  const swatches = page.locator('.cw-swatches button')
  await expect(swatches).toHaveCount(5); await expect(page.locator('.cw-swatches button[aria-pressed=true]')).toHaveAttribute('aria-label', /Violet/)
  await page.locator('.cw-swatches').getByRole('button', { name: /Green/ }).click()
  await expect(page.locator('.cw-swatches button[aria-pressed=true]')).toHaveAttribute('aria-label', /Green/)
  await expect.poll(async () => (await (await request.get('/api/v1/account', { headers: H })).json()).data.cardColour).toBe('green')
  await open(page); await network(page); await main(page).getByRole('button', { name: /Ngozi Adeyemi/ }).click()
  await expect(card).toHaveClass(/k-green/); expect(await look()).not.toBe(violet)
  // coral is light, so its words are dark
  await page.keyboard.press('Escape'); await settings(page); await page.locator('.cw-swatches').getByRole('button', { name: /Coral/ }).click()
  await expect.poll(async () => (await (await request.get('/api/v1/account', { headers: H })).json()).data.cardColour).toBe('coral')
  await open(page); await network(page); await main(page).getByRole('button', { name: /Ngozi Adeyemi/ }).click()
  expect(await card.evaluate(el => getComputedStyle(el).color)).toBe('rgb(29, 25, 48)')
  // My network keeps its own alternating colours
  await page.keyboard.press('Escape'); await expect(main(page).locator('.person').first()).toHaveClass(/c0/)
})

test('if the site is published before the service, the new controls stay hidden and a number is saved the old way, never dropped', async ({ page, request }) => {
  // an account answer as the service gave it before release 2D.1: no card colour in it
  await page.route('**/api/v1/account', async route => { const r = await route.fetch(); const j = await r.json(); if (j.data) delete j.data.cardColour; await route.fulfill({ response: r, json: j }) })
  const sent: string[] = []; page.on('request', r => { if (r.url().includes('/api/v1/people') && r.method() !== 'GET') sent.push(r.postData() ?? '') })
  await open(page); await network(page); await main(page).getByRole('button', { name: 'Add person' }).first().click()
  await expect(panel(page).locator('#cwPoints')).toHaveCount(0); await expect(panel(page).getByText(/WhatsApp|Add another/)).toHaveCount(0)
  await panel(page).locator('[name=name]').fill('Old Service'); await panel(page).locator('[name=phone]').fill('0803 000 0170'); await panel(page).locator('input[name=basis]').check()
  await panel(page).getByRole('button', { name: 'Save person' }).click(); await expect(panel(page).locator('.cw-bcard')).toContainText('Old Service')
  expect(JSON.parse(sent[0])).toMatchObject({ phoneE164: '+2348030000170' }); expect(JSON.parse(sent[0]).phones).toBeUndefined()
  expect((await people(request))[0].phoneE164).toBe('+2348030000170')
  await page.keyboard.press('Escape'); await settings(page); await expect(page.locator('.cw-swatches')).toHaveCount(0)
})
