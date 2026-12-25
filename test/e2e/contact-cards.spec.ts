// Release 2E.3: a contact with more than one card, and a contact handed to the phone's own contacts.
// Signed in as a founder. Every person, number and code here is invented.
import { test, expect, type Page, type APIRequestContext } from '@playwright/test'
import encodeQR from 'qr'
const A = '00000000-0000-4000-8000-0000000000a1'
const H = { authorization: `Bearer test:${A}:s1` }
const panel = (page: Page) => page.locator('#panel'), main = (page: Page) => page.locator('#main')
const data = async (request: APIRequestContext, path: string) => (await (await request.get('/api/v1' + path, { headers: H })).json()).data
const people = async (request: APIRequestContext) => (await data(request, '/people?limit=500')).items as any[]
const send = async (request: APIRequestContext, method: 'post' | 'patch', path: string, body: unknown, version?: number) => (await (await request[method]('/api/v1' + path, { headers: { ...H, 'idempotency-key': crypto.randomUUID(), 'content-type': 'application/json', ...(version ? { 'if-match': `"${version}"` } : {}) }, data: body })).json()).data
const add = async (request: APIRequestContext, body: Record<string, unknown>) => (await send(request, 'post', '/people', { noticeRef: 'n', keepSeparate: true, ...body })).id as string
const open = async (page: Page) => { await page.goto('/?as=' + A); await expect(page.locator('#app nav')).toBeVisible() }
const network = async (page: Page) => page.locator('#app nav').getByRole('button', { name: /^My network/ }).first().click()
const person = async (page: Page, name: string) => { await network(page); await main(page).getByRole('button', { name }).first().click(); await expect(panel(page).locator('.cw-bcard')).toContainText(name) }
const FARM = ['BEGIN:VCARD', 'VERSION:3.0', 'N:;Ngozi Adeyemi;;;', 'FN:Ngozi Adeyemi', 'ORG:Brightfield Farms', 'TITLE:Founder', 'TEL;TYPE=CELL:+2348005550177', 'EMAIL;TYPE=WORK:ngozi@brightfield.example', 'URL:brightfield.example', 'ADR;TYPE=WORK:;;;Ibadan;;;', 'END:VCARD'].join('\r\n')
/** A camera for the page that shows a QR code holding `text`. */
async function camera(page: Page, text: string) {
  await page.addInitScript(({ matrix }) => { const w = window as any; delete w.BarcodeDetector
    navigator.mediaDevices.getUserMedia = async () => { const k = document.createElement('canvas'); k.width = 960; k.height = 720; const t = k.getContext('2d')!; let tick = 0
      const draw = () => { t.fillStyle = tick++ % 2 ? '#f4f4f4' : '#f6f6f6'; t.fillRect(0, 0, 960, 720); const n = matrix.length, cell = Math.floor(520 / n), x0 = Math.round((960 - cell * n) / 2), y0 = Math.round((720 - cell * n) / 2); t.fillStyle = '#fff'; t.fillRect(x0 - 24, y0 - 24, cell * n + 48, cell * n + 48); t.fillStyle = '#111'
        for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (matrix[y][x]) t.fillRect(x0 + x * cell, y0 + y * cell, cell, cell) }
      draw(); setInterval(draw, 100); return (k as any).captureStream(10) } }, { matrix: encodeQR(text, 'raw', { ecc: 'medium' }) })
}
const harbour = (request: APIRequestContext) => add(request, { displayName: 'Ngozi Adeyemi', organisation: 'Harbour Logistics', roleTitle: 'Managing Director', city: 'Lagos', phoneE164: '+2348005550142', email: 'ngozi@harbour.example' })
const farmCard = { roleTitle: 'Founder', organisation: 'Brightfield Farms', website: 'brightfield.example', workAddress: '', city: 'Ibadan', phones: ['+2348005550177'], emails: ['ngozi@brightfield.example'] }

test.use({ viewport: { width: 390, height: 844 } })
test.beforeEach(async ({ request }) => { await request.get('/__reset') })

test('a second card from someone already saved is added as another card: one contact, both businesses, found by either', async ({ page, request }) => {
  const errors: string[] = []; page.on('pageerror', e => errors.push(e.message))
  const id = await harbour(request)
  await camera(page, FARM); await open(page)
  await page.locator('#platCapture').click(); await panel(page).getByRole('button', { name: 'Scan a QR code' }).click()
  await expect(panel(page).locator('#cwDraft [name=org]')).toHaveValue('Brightfield Farms')
  await panel(page).locator('input[name=basis]').check(); await panel(page).getByRole('button', { name: 'Confirm & save' }).click()
  await expect(panel(page).locator('#dialogTitle')).toHaveText('Possible duplicate')
  const offers = panel(page).getByRole('button', { name: /Ngozi Adeyemi$/ })
  await expect(offers.first()).toHaveText('Add as another card for Ngozi Adeyemi'); await expect(panel(page).getByRole('button', { name: 'Merge into Ngozi Adeyemi' })).toBeVisible()
  await offers.first().click()
  await expect(panel(page).locator('.cw-bcard')).toContainText('Harbour Logistics')                    // their page, the main card unchanged
  await expect(panel(page).locator('.cw-others')).toContainText('Brightfield Farms'); await expect(panel(page).locator('.cw-others')).toContainText('Founder'); await expect(panel(page).locator('.cw-others')).toContainText('+2348005550177')
  const all = await people(request); expect(all.length).toBe(1)
  expect(all[0]).toMatchObject({ id, organisation: 'Harbour Logistics', roleTitle: 'Managing Director', phoneE164: '+2348005550142' })
  expect(all[0].otherCards.map((c: any) => ({ ...c, id: '' }))).toEqual([{ id: '', ...farmCard, workAddress: 'Ibadan' }])   // a code with only a city gives it as the address too, as since release 2E.1
  expect(all[0].phones.map((n: any) => n.value)).toEqual(['+2348005550142', '+2348005550177']); expect(all[0].emails.map((n: any) => n.value)).toEqual(['ngozi@harbour.example', 'ngozi@brightfield.example'])
  await panel(page).getByRole('button', { name: 'Close' }).click(); await network(page)
  await expect(main(page).locator('.person')).toContainText('2 cards')
  await main(page).locator('input[name=q]').fill('brightfield'); await expect(main(page).locator('.person')).toHaveCount(1); await expect(main(page).locator('.person')).toContainText('Ngozi Adeyemi')
  await main(page).locator('input[name=q]').fill('no such business'); await expect(main(page).locator('.person')).toHaveCount(0)
  expect(errors).toEqual([])
})

test('on a contact’s page another card can be made the main one, and removed after being asked', async ({ page, request }) => {
  const id = await harbour(request); await send(request, 'patch', '/people/' + id, { otherCards: [farmCard, { organisation: 'Lagos Makers Guild', roleTitle: 'Board Member' }] }, 1)
  await open(page); await person(page, 'Ngozi Adeyemi')
  await expect(panel(page).locator('.cw-others .cw-other')).toHaveCount(2); await expect(panel(page).locator('.cw-others')).toContainText('2 more cards')
  await panel(page).locator('.cw-other').first().getByRole('button', { name: 'Make this the main card' }).click()
  await expect(panel(page).locator('.cw-bcard')).toContainText('Brightfield Farms'); await expect(panel(page).locator('.cw-others')).toContainText('Harbour Logistics')
  let p = (await people(request))[0]
  expect([p.organisation, p.roleTitle, p.website, p.city]).toEqual(['Brightfield Farms', 'Founder', 'brightfield.example', 'Ibadan'])
  expect(p.otherCards.map((c: any) => [c.organisation, c.roleTitle, c.city])).toEqual([['Harbour Logistics', 'Managing Director', 'Lagos'], ['Lagos Makers Guild', 'Board Member', '']])
  await panel(page).locator('.cw-other').nth(1).getByRole('button', { name: 'Remove this card' }).click()
  await expect(panel(page)).toContainText('Remove this card?'); expect((await people(request))[0].otherCards.length).toBe(2)
  await panel(page).getByRole('button', { name: 'Remove card' }).click()
  await expect(panel(page).locator('.cw-others .cw-other')).toHaveCount(1)
  p = (await people(request))[0]; expect(p.otherCards.map((c: any) => c.organisation)).toEqual(['Harbour Logistics'])
})

test('Save to my phone’s contacts hands the phone a contact file with no notes; with no share sheet the file downloads', async ({ page, request }) => {
  const id = await harbour(request); await send(request, 'patch', '/people/' + id, { otherCards: [farmCard] }, 1)
  await send(request, 'post', '/facts', { personId: id, kind: 'note', body: 'Prefers calls after six. Private.', sourceKind: 'Conversation' })
  await page.addInitScript(() => { Object.defineProperty(Navigator.prototype, 'canShare', { value: () => true, configurable: true })
    Object.defineProperty(Navigator.prototype, 'share', { value: async (d: any) => { (window as any).__shared = { keys: Object.keys(d).sort(), names: d.files.map((f: File) => f.name), types: d.files.map((f: File) => f.type), text: await d.files[0].text() } }, configurable: true }) })
  await open(page); await person(page, 'Ngozi Adeyemi')
  await panel(page).getByRole('button', { name: 'Save to my phone’s contacts' }).click()
  await expect.poll(() => page.evaluate(() => (window as any).__shared?.names)).toEqual(['Ngozi Adeyemi.vcf'])
  const shared = await page.evaluate(() => (window as any).__shared)
  expect(shared.keys).toEqual(['files', 'title']); expect(shared.types).toEqual(['text/vcard'])
  for (const line of ['FN:Ngozi Adeyemi', 'ORG:Harbour Logistics', 'TEL;TYPE=CELL:+2348005550142', 'TEL;TYPE=CELL:+2348005550177', 'EMAIL;TYPE=WORK:ngozi@brightfield.example', 'NOTE:Also: Founder\\, Brightfield Farms']) expect(shared.text).toContain(line)
  expect(shared.text).not.toMatch(/Prefers calls|Private|CueWho|PHOTO/)
  // no share sheet: the same file, downloaded
  await page.addInitScript(() => { Object.defineProperty(Navigator.prototype, 'share', { value: undefined, configurable: true }); Object.defineProperty(Navigator.prototype, 'canShare', { value: undefined, configurable: true }) })
  await open(page); await person(page, 'Ngozi Adeyemi')
  await panel(page).getByRole('button', { name: 'Save to my phone’s contacts' }).click()
  const link = panel(page).getByRole('link', { name: 'Download contact file' }); await expect(link).toHaveAttribute('download', 'Ngozi Adeyemi.vcf')
  await expect(panel(page)).toContainText('your phone may copy them to Google or Apple')
})

test('a name typed in Quick capture that matches someone is not offered as another card; a member on the notice before this one is told what is new', async ({ page, request }) => {
  await harbour(request); await open(page)
  await page.locator('#platCapture').click()
  await panel(page).locator('select[name=pid]').selectOption('new'); await panel(page).locator('input[name=name]').fill('Ngozi Adeyemi')
  await panel(page).locator('textarea[name=summary]').fill('Send the rate card'); await panel(page).locator('input[name=basis]').check()
  await panel(page).getByRole('button', { name: /^Save/ }).first().click()
  await expect(panel(page)).toContainText(/similar name|Possible duplicate/); await expect(panel(page).getByRole('button', { name: /Add as another card/ })).toHaveCount(0)
  await request.get('/__old-notice?who=A'); await page.goto('/?as=' + A)
  await expect(panel(page)).toContainText('The privacy notice has changed'); await expect(panel(page)).toContainText('Save to my phone’s contacts'); await expect(panel(page)).toContainText('more than one card')
  await expect(panel(page)).not.toContainText('CueWho can now keep your own cards')            // that was the notice before; this member has accepted it
  await panel(page).getByRole('button', { name: 'Read the privacy notice' }).click()
  await expect(panel(page)).toContainText('founder-test-2027-05'); await expect(panel(page)).toContainText('Your phone’s contacts')
})
