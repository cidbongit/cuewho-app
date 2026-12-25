// Repair 3 (after the Stage 2 review): faults in the screens. Signed in as a founder. Every person, number and code is invented.
import { test, expect, type Page, type APIRequestContext } from '@playwright/test'
import encodeQR from 'qr'
const A = '00000000-0000-4000-8000-0000000000a1'
const H = { authorization: `Bearer test:${A}:s1` }
const panel = (page: Page) => page.locator('#panel'), main = (page: Page) => page.locator('#main')
const data = async (request: APIRequestContext, path: string) => (await (await request.get('/api/v1' + path, { headers: H })).json()).data
const people = async (request: APIRequestContext) => (await data(request, '/people?limit=500')).items as any[]
const send = async (request: APIRequestContext, method: 'post' | 'patch', path: string, body: unknown, version?: number) => { const r = await request[method]('/api/v1' + path, { headers: { ...H, 'idempotency-key': crypto.randomUUID(), 'content-type': 'application/json', ...(version ? { 'if-match': `"${version}"` } : {}) }, data: body }); const j = await r.json(); if (!r.ok()) throw new Error(`${r.status()} ${JSON.stringify(j.error)}`); return j.data }
const add = async (request: APIRequestContext, body: Record<string, unknown>) => (await send(request, 'post', '/people', { noticeRef: 'n', keepSeparate: true, ...body })) as { id: string; version: number }
const open = async (page: Page) => { await page.goto('/?as=' + A); await expect(page.locator('#app nav')).toBeVisible() }
const network = async (page: Page) => page.locator('#app nav').getByRole('button', { name: /^My network/ }).first().click()
const person = async (page: Page, name: string) => { await network(page); await main(page).getByRole('button', { name }).first().click(); await expect(panel(page).locator('.cw-bcard')).toContainText(name) }
const by = (list: any[], id: string) => list.find(p => p.id === id)
const values = (list: any[]) => list.map(n => n.value)

const FARM = ['BEGIN:VCARD', 'VERSION:3.0', 'N:;Ngozi Adeyemi;;;', 'FN:Ngozi Adeyemi', 'ORG:Brightfield Farms', 'TITLE:Founder', 'TEL;TYPE=CELL:+2348005550177', 'EMAIL;TYPE=WORK:ngozi@brightfield.example', 'URL:brightfield.example', 'ADR;TYPE=WORK:;;;Ibadan;;;', 'END:VCARD'].join('\r\n')
/** A camera for the page that shows a QR code holding `text`. */
async function camera(page: Page, text: string) {
  await page.addInitScript(({ matrix }) => { const w = window as any; delete w.BarcodeDetector
    navigator.mediaDevices.getUserMedia = async () => { const k = document.createElement('canvas'); k.width = 960; k.height = 720; const t = k.getContext('2d')!; let tick = 0
      const draw = () => { t.fillStyle = tick++ % 2 ? '#f4f4f4' : '#f6f6f6'; t.fillRect(0, 0, 960, 720); const n = matrix.length, cell = Math.floor(520 / n), x0 = Math.round((960 - cell * n) / 2), y0 = Math.round((720 - cell * n) / 2); t.fillStyle = '#fff'; t.fillRect(x0 - 24, y0 - 24, cell * n + 48, cell * n + 48); t.fillStyle = '#111'
        for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (matrix[y][x]) t.fillRect(x0 + x * cell, y0 + y * cell, cell, cell) }
      draw(); setInterval(draw, 100); return (k as any).captureStream(10) } }, { matrix: encodeQR(text, 'raw', { ecc: 'medium' }) })
}
test.use({ viewport: { width: 390, height: 844 } })
test.beforeEach(async ({ request }) => { await request.get('/__reset') })

test('making another card the main one keeps each number and email with its card, adds the card’s own to the contact, and keeps the city', async ({ page, request }) => {
  const p = await add(request, { displayName: 'Ngozi Adeyemi', organisation: 'Harbour Logistics', roleTitle: 'Managing Director', city: 'Lagos', phoneE164: '+2348005550142', email: 'ngozi@harbour.example' })
  await send(request, 'patch', '/people/' + p.id, { otherCards: [
    { organisation: 'Brightfield Farms', roleTitle: 'Founder', phones: ['+2348005550177'], emails: ['ngozi@brightfield.example'] },      // no city on this card
    { organisation: 'Lagos Makers Guild', roleTitle: 'Board Member', phones: ['+2348005550188'] }] }, p.version)
  await open(page); await person(page, 'Ngozi Adeyemi')
  await panel(page).locator('.cw-other').first().getByRole('button', { name: 'Make this the main card' }).click()
  await expect(panel(page).locator('.cw-bcard')).toContainText('Brightfield Farms'); await expect(panel(page).locator('.cw-others')).toContainText('Harbour Logistics')
  const now = by(await people(request), p.id)
  expect([now.organisation, now.roleTitle, now.city]).toEqual(['Brightfield Farms', 'Founder', 'Lagos'])                              // the city is the contact's: not blanked
  expect(values(now.phones)).toEqual(['+2348005550142', '+2348005550177']); expect(now.phoneE164).toBe('+2348005550142')              // the card's number joined the contact's
  expect(values(now.emails)).toEqual(['ngozi@harbour.example', 'ngozi@brightfield.example'])
  expect(now.otherCards.map((c: any) => [c.organisation, c.city, c.phones, c.emails])).toEqual([
    ['Harbour Logistics', 'Lagos', ['+2348005550142'], ['ngozi@harbour.example']],                                                    // what was on the main card stays listed on it
    ['Lagos Makers Guild', '', ['+2348005550188'], []]])
  await expect(panel(page).locator('.cw-other').first()).toContainText('+2348005550142')
  // and back again: each card ends where it began
  await panel(page).locator('.cw-other').first().getByRole('button', { name: 'Make this the main card' }).click()
  await expect(panel(page).locator('.cw-bcard')).toContainText('Harbour Logistics')
  const back = by(await people(request), p.id)
  expect([back.organisation, back.city]).toEqual(['Harbour Logistics', 'Lagos'])
  expect(back.otherCards.map((c: any) => [c.organisation, c.phones, c.emails])).toEqual([['Brightfield Farms', ['+2348005550177'], ['ngozi@brightfield.example']], ['Lagos Makers Guild', ['+2348005550188'], []]])
})

test('a card whose number will not fit on a contact that already has six is not made the main card, and nothing changes', async ({ page, request }) => {
  const p = await add(request, { displayName: 'Full Contact', organisation: 'Six Lines Ltd', phones: [1, 2, 3, 4, 5, 6].map(n => ({ value: '+234800555020' + n, label: 'mobile', main: n === 1 })) })
  await send(request, 'patch', '/people/' + p.id, { otherCards: [{ organisation: 'Seventh Co', phones: ['+2348005550207'] }] }, p.version)
  await open(page); await person(page, 'Full Contact')
  await panel(page).locator('.cw-other').first().getByRole('button', { name: 'Make this the main card' }).click()
  await expect(page.locator('#toast, #error').filter({ hasText: 'six numbers' }).first()).toBeVisible()
  const now = by(await people(request), p.id)
  expect(now.organisation).toBe('Six Lines Ltd'); expect(now.otherCards[0]).toMatchObject({ organisation: 'Seventh Co', phones: ['+2348005550207'] }); expect(now.phones.length).toBe(6)
})

test('after a merge, making the card that came across the main one and then undoing the merge does not send the kept contact’s own details to the other contact', async ({ page, request }) => {
  const keep = await add(request, { displayName: 'Kept Contact', organisation: 'KeepCo', roleTitle: 'Director', phoneE164: '+2348005550301' })
  const gone = await add(request, { displayName: 'Other Contact', organisation: 'GoneMain', phoneE164: '+2348005550302' })
  const g2 = await send(request, 'patch', '/people/' + gone.id, { otherCards: [{ organisation: 'CameAcross Ltd', roleTitle: 'Adviser' }] }, gone.version)
  const m = await send(request, 'post', '/people/' + keep.id + '/merge', { otherId: gone.id, otherVersion: g2.version, phones: [{ value: '+2348005550301', main: true }, { value: '+2348005550302' }], emails: [] }, keep.version)
  await open(page); await person(page, 'Kept Contact')
  await expect(panel(page).locator('.cw-other')).toContainText('CameAcross Ltd')
  await panel(page).locator('.cw-other').first().getByRole('button', { name: 'Make this the main card' }).click()
  await expect(panel(page).locator('.cw-bcard')).toContainText('CameAcross Ltd'); await expect(panel(page).locator('.cw-others')).toContainText('KeepCo')
  await send(request, 'post', '/merges/' + m.mergeId + '/undo', {})
  const all = await people(request), k = by(all, keep.id), g = by(all, gone.id)
  expect(g.displayName).toBe('Other Contact')
  expect(g.otherCards.map((c: any) => c.organisation)).not.toContain('KeepCo')                                                         // the fault: it went to the other contact
  expect([k.organisation, ...k.otherCards.map((c: any) => c.organisation)]).toContain('KeepCo')
})

// A save that reached the service, whose answer never came back. The first matching request is carried out, then dropped.
async function loseFirstAnswer(page: Page, method: string, path: RegExp) {
  let lost = false
  await page.route('**/api/v1/**', async route => {
    const r = route.request()
    if (!lost && r.method() === method && path.test(new URL(r.url()).pathname)) { lost = true; await route.fetch(); return route.abort('connectionreset') }
    return route.fallback()
  })
}
const account = (request: APIRequestContext) => data(request, '/account')

test('a new card of the member’s own is saved once when the answer to the first Save is lost and Save is pressed again', async ({ page, request }) => {
  await loseFirstAnswer(page, 'POST', /\/account\/cards$/)
  await open(page); await page.locator('#platCards').click()
  await panel(page).getByRole('button', { name: 'Add your first card' }).click()
  await panel(page).locator('input[name=mcName]').fill('Ngozi Adeyemi'); await panel(page).locator('input[name=mcOrg]').fill('Harbour Logistics')
  await panel(page).getByRole('button', { name: 'Save card' }).click()
  await expect(panel(page).locator('#error')).toBeVisible()                                // the first Save: no answer
  await expect(panel(page).locator('#error')).not.toContainText('nothing was saved')       // which is not the same as nothing saved
  expect((await account(request)).cards.length).toBe(1)                                    // but the service has it
  for (let i = 0; i < 2 && await panel(page).getByRole('button', { name: 'Save card' }).count(); i++) { await panel(page).getByRole('button', { name: 'Save card' }).click(); await page.waitForTimeout(700) }
  await expect(panel(page).getByRole('button', { name: 'Save card' })).toHaveCount(0)      // the form has closed: saved
  expect((await account(request)).cards.map((c: any) => c.organisation)).toEqual(['Harbour Logistics'])
})

test('"Add as another card" adds the card once when the answer is lost and it is pressed again', async ({ page, request }) => {
  const p = await add(request, { displayName: 'Ngozi Adeyemi', organisation: 'Harbour Logistics', phoneE164: '+2348005550142' })
  await loseFirstAnswer(page, 'PATCH', new RegExp('/people/' + p.id + '$'))
  await camera(page, FARM); await open(page)
  await page.locator('#platCapture').click(); await panel(page).getByRole('button', { name: 'Scan a QR code' }).click()
  await expect(panel(page).locator('#cwDraft [name=org]')).toHaveValue('Brightfield Farms')
  await panel(page).locator('input[name=basis]').check(); await panel(page).getByRole('button', { name: 'Confirm & save' }).click()
  await expect(panel(page).locator('#dialogTitle')).toHaveText('Possible duplicate')
  const offer = panel(page).getByRole('button', { name: 'Add as another card for Ngozi Adeyemi' })
  await offer.click(); await page.waitForTimeout(700)
  expect(by(await people(request), p.id).otherCards.length).toBe(1)                        // the service has it; the screen was not told
  for (let i = 0; i < 2 && await offer.count(); i++) { await offer.click(); await page.waitForTimeout(700) }
  await expect(offer).toHaveCount(0)
  expect(by(await people(request), p.id).otherCards.map((c: any) => c.organisation)).toEqual(['Brightfield Farms'])
})

test('much later, with the earlier attempt forgotten, pressing Save again still does not add the card twice', async ({ page, request }) => {
  await page.clock.install()
  await loseFirstAnswer(page, 'POST', /\/account\/cards$/)
  await open(page); await page.locator('#platCards').click()
  await panel(page).getByRole('button', { name: 'Add your first card' }).click()
  await panel(page).locator('input[name=mcName]').fill('Ngozi Adeyemi'); await panel(page).locator('input[name=mcOrg]').fill('Harbour Logistics')
  await panel(page).getByRole('button', { name: 'Save card' }).click()
  await expect(panel(page).locator('#error')).toBeVisible()
  await page.clock.fastForward('11:00')                                                    // the one-time keys are kept ten minutes
  const settle = async () => { await page.waitForTimeout(300); await page.clock.runFor(2000); await page.waitForTimeout(300) }   // the page's clock is held by the test
  await panel(page).getByRole('button', { name: 'Save card' }).click(); await settle()     // refused as changed elsewhere; everything is read again
  await expect(panel(page).locator('#error')).toContainText('changed')
  await panel(page).getByRole('button', { name: 'Save card' }).click(); await settle()     // the card is there already: nothing is added
  await expect(panel(page).getByRole('button', { name: 'Save card' })).toHaveCount(0)
  expect((await account(request)).cards.map((c: any) => c.organisation)).toEqual(['Harbour Logistics'])
})

const scanFarm = async (page: Page) => {
  await camera(page, FARM); await open(page)
  await page.locator('#platCapture').click(); await panel(page).getByRole('button', { name: 'Scan a QR code' }).click()
  await expect(panel(page).locator('#cwDraft [name=org]')).toHaveValue('Brightfield Farms')
  const met = panel(page).locator('#cwDraft input[name=met]'); if (!(await met.isChecked())) await met.check()
}
test('a meeting name with a health word is caught on the screen before anything is sent: the contact is not left half saved', async ({ page, request }) => {
  await scanFarm(page)
  await panel(page).locator('#cwDraft [name=event]').fill('Diabetes clinic open day')
  await panel(page).locator('input[name=basis]').check(); await panel(page).getByRole('button', { name: 'Confirm & save' }).click()
  await expect(panel(page).locator('#error')).toContainText('health'); await expect(panel(page).locator('#error')).toContainText('Event or occasion')
  expect((await people(request)).length).toBe(0)
})
test('when the second part of a save is refused, the screen says part is saved; pressing again finishes it without a second contact', async ({ page, request }) => {
  let refused = false
  await page.route('**/api/v1/meetings', async route => { if (!refused && route.request().method() === 'POST') { refused = true; return route.fulfill({ status: 422, contentType: 'application/json', body: JSON.stringify({ error: { code: 'E00', message: 'Check the event.', retryable: false }, traceId: 't' }) }) } return route.fallback() })
  await scanFarm(page)
  await panel(page).locator('#cwDraft [name=event]').fill('Ibadan Growers Fair')
  await panel(page).locator('input[name=basis]').check(); await panel(page).getByRole('button', { name: 'Confirm & save' }).click()
  await expect(panel(page).locator('#error')).toContainText('Part of this is saved'); await expect(panel(page).locator('#error')).toContainText('Check the event.')
  await expect(panel(page).locator('#error')).not.toContainText(/nothing was saved|Not saved/)
  expect((await people(request)).map(p => p.displayName)).toEqual(['Ngozi Adeyemi'])                                                    // the contact is on the service
  await panel(page).getByRole('button', { name: 'Confirm & save' }).click()
  await expect(panel(page).locator('.cw-bcard')).toContainText('Ngozi Adeyemi')                                                        // finished: their page
  const all = await people(request); expect(all.length).toBe(1)
  expect((await data(request, '/people/' + all[0].id)).events.filter((e: any) => e.kind === 'met').map((e: any) => e.meeting.event)).toEqual(['Ibadan Growers Fair'])
})
test('when part of a save is refused and the member closes the form, the saved contact is in My network without a reload', async ({ page, request }) => {
  await page.route('**/api/v1/meetings', async route => route.request().method() === 'POST' ? route.fulfill({ status: 422, contentType: 'application/json', body: JSON.stringify({ error: { code: 'E00', message: 'Check the event.', retryable: false }, traceId: 't' }) }) : route.fallback())
  await scanFarm(page)
  await panel(page).locator('#cwDraft [name=event]').fill('Ibadan Growers Fair')
  await panel(page).locator('input[name=basis]').check(); await panel(page).getByRole('button', { name: 'Confirm & save' }).click()
  await expect(panel(page).locator('#error')).toContainText('Part of this is saved')
  await panel(page).getByRole('button', { name: 'Close' }).click()
  const discard = page.getByRole('button', { name: /Discard/ }); if (await discard.count()) await discard.first().click()
  await network(page); await expect(main(page).locator('.person')).toContainText('Ngozi Adeyemi')
})

test('a form opened while a save is still being read back is left alone: what is typed there is not wiped', async ({ page, request }) => {
  const p = await add(request, { displayName: 'Ngozi Adeyemi', organisation: 'Harbour Logistics', roleTitle: 'Managing Director', city: 'Lagos', phoneE164: '+2348005550142' })
  await send(request, 'patch', '/people/' + p.id, { otherCards: [{ organisation: 'Brightfield Farms', roleTitle: 'Founder' }] }, p.version)
  await open(page); await person(page, 'Ngozi Adeyemi')
  let slow = false, released = false
  await page.route('**/api/v1/people/' + p.id, async route => { if (slow && route.request().method() === 'GET') { await new Promise(r => setTimeout(r, 1500)); released = true } return route.fallback() })
  slow = true
  await panel(page).locator('.cw-other').first().getByRole('button', { name: 'Make this the main card' }).click()
  await expect(panel(page).locator('.cw-bcard')).toContainText('Brightfield Farms')                    // saved; the read-back is on its way
  await panel(page).getByRole('button', { name: 'Edit person' }).click()
  await expect(panel(page).locator('#dialogTitle')).not.toHaveText('Ngozi Adeyemi')
  const title = await panel(page).locator('#dialogTitle').textContent()
  await panel(page).locator('input[name=role]').fill('Chair of the board')
  expect(released).toBe(false)                                                                         // typed before the read-back came in
  await expect.poll(() => released).toBe(true); await page.waitForTimeout(400)
  await expect(panel(page).locator('#dialogTitle')).toHaveText(title!)
  await expect(panel(page).locator('input[name=role]')).toHaveValue('Chair of the board')
})
