// Repair 5, third batch (after the Stage 2 review): the screens' minor faults. Signed in as a founder.
// Every person, number and organisation is invented.
import { test, expect, type Page, type APIRequestContext } from '@playwright/test'
import { readFileSync } from 'node:fs'
const A = '00000000-0000-4000-8000-0000000000a1'
const H = { authorization: `Bearer test:${A}:s1` }
const panel = (page: Page) => page.locator('#panel'), main = (page: Page) => page.locator('#main')
const data = async (request: APIRequestContext, path: string) => (await (await request.get('/api/v1' + path, { headers: H })).json()).data
const people = async (request: APIRequestContext) => (await data(request, '/people?limit=500')).items as any[]
const send = async (request: APIRequestContext, method: 'post' | 'patch', path: string, body: unknown, version?: number) => { const r = await request[method]('/api/v1' + path, { headers: { ...H, 'idempotency-key': crypto.randomUUID(), 'content-type': 'application/json', ...(version ? { 'if-match': `"${version}"` } : {}) }, data: body }); const j = await r.json(); if (!r.ok()) throw new Error(`${r.status()} ${JSON.stringify(j)}`); return j.data }
const add = async (request: APIRequestContext, body: Record<string, unknown>) => (await send(request, 'post', '/people', { noticeRef: 'n', keepSeparate: true, ...body })) as { id: string; version: number }
const open = async (page: Page) => { await page.goto('/?as=' + A); await expect(page.locator('#app nav')).toBeVisible() }
const network = async (page: Page) => page.locator('#app nav').getByRole('button', { name: /^My network/ }).first().click()
const person = async (page: Page, name: string) => { await network(page); await main(page).getByRole('button', { name }).first().click(); await expect(panel(page).locator('.cw-bcard')).toContainText(name) }
const by = (list: any[], id: string) => list.find(p => p.id === id)
const values = (list: any[]) => list.map(n => n.value)
/** Where the keyboard is: the focused element's tag, with its name or its words. */
const focus = (page: Page) => page.evaluate(() => { const a = document.activeElement as HTMLElement | null; return !a || a === document.body ? 'nowhere' : (a.getAttribute('name') || a.getAttribute('aria-label') || a.innerText || a.id || a.tagName).trim() })

test.use({ viewport: { width: 390, height: 844 } })
test.beforeEach(async ({ request, page }) => { await request.get('/__reset'); page.on('filechooser', () => {}) })

test('a member can put a health word in their own role, organisation and label; an identity number is still stopped', async ({ page, request }) => {
  await open(page); await page.locator('#platCards').click(); await expect(panel(page).locator('#dialogTitle')).toHaveText('My cards')
  await panel(page).getByRole('button', { name: 'Add your first card' }).click()
  await panel(page).locator('input[name=mcName]').fill('Ngozi Adeyemi')
  await panel(page).locator('input[name=mcRole]').fill('Mental health counsellor'); await panel(page).locator('input[name=mcOrg]').fill('Abuja Cancer Support Foundation')
  await panel(page).locator('input[name=mcLabel]').fill('NIN 12345678901')
  await panel(page).getByRole('button', { name: 'Save card' }).click()
  await expect(panel(page).locator('#error')).toContainText('Label looks like an identity number'); expect((await data(request, '/account')).cards).toEqual([])
  await panel(page).locator('input[name=mcLabel]').fill('Diabetes clinic')
  await panel(page).getByRole('button', { name: 'Save card' }).click()
  await expect(page.locator('#toast')).toContainText('Card added')
  expect((await data(request, '/account')).cards.map((c: any) => [c.roleTitle, c.organisation, c.label])).toEqual([['Mental health counsellor', 'Abuja Cancer Support Foundation', 'Diabetes clinic']])
})

test('each "On the card" switch in the card editor says which line it is for', async ({ page }) => {
  await open(page); await page.locator('#platCards').click(); await panel(page).getByRole('button', { name: 'Add your first card' }).click()
  const boxes = panel(page).getByRole('checkbox')
  await expect(boxes).toHaveCount(7)
  const names = await boxes.evaluateAll(list => list.map(b => (b as HTMLElement).getAttribute('aria-label') || (b.closest('label') as HTMLElement)?.innerText.trim()))
  expect(names).toEqual(['Role: on the card', 'Organisation: on the card', 'Phone: on the card', 'Second phone: on the card', 'Email: on the card', 'Website: on the card', 'City: on the card'])
  await expect(panel(page).locator('.cw-ownline .check span').first()).toHaveText('On the card')          // what is seen is unchanged
})

test('an invisible control character pasted into a note is left out, and the note is saved', async ({ page, request }) => {
  const p = await add(request, { displayName: 'Ngozi Adeyemi', organisation: 'Harbour Logistics' })
  await open(page); await person(page, 'Ngozi Adeyemi')
  await panel(page).getByRole('button', { name: 'Add detail' }).click()
  await panel(page).locator('select[name=kind]').selectOption('Private note')
  await panel(page).locator('textarea[name=body]').fill('Offered studio\u0007 time on Fridays\u0000')
  await panel(page).getByRole('button', { name: 'Save detail' }).click()
  await expect(page.locator('#toast')).toContainText('saved')
  const notes = (await data(request, '/facts?limit=500')).items.filter((f: any) => f.personId === p.id)
  expect(notes.map((f: any) => f.body)).toEqual(['Offered studio time on Fridays'])
})

test('saving a typed note to someone already saved: choosing the note’s name changes the name, and the screen speaks of a note, not a card', async ({ page, request }) => {
  const p = await add(request, { displayName: 'Ngozi Adeyemi', organisation: 'Harbour Logistics' })
  await open(page); await page.locator('#platCapture').click(); await panel(page).getByText('Type a note').first().click()
  await panel(page).locator('textarea[name=spoken]').fill('Met Ngozi Adeyemi-Cole at the Lagos summit. I promised to send the deck on Friday.')
  await panel(page).getByRole('button', { name: 'Review details' }).click()
  await panel(page).locator('input[name=vName]').fill('Ngozi Adeyemi-Cole')
  await panel(page).locator('input[name=basis]').check(); await panel(page).getByRole('button', { name: 'Confirm & save' }).click()
  await expect(panel(page).locator('#dialogTitle')).toHaveText('Possible duplicate')
  await expect(panel(page)).toContainText('In your note'); await expect(panel(page)).not.toContainText(/the card/i)
  await panel(page).getByRole('button', { name: 'Merge into Ngozi Adeyemi', exact: true }).click()
  await expect(panel(page).locator('select[name=pick_name] option')).toHaveText(['Keep saved · Ngozi Adeyemi', 'Use the note’s · Ngozi Adeyemi-Cole'])
  await expect(panel(page)).not.toContainText(/the card/i)
  await panel(page).locator('select[name=pick_name]').selectOption('card')
  await panel(page).getByRole('button', { name: 'Merge', exact: true }).click()
  await expect(panel(page)).toContainText('Saved')
  const all = await people(request); expect(all).toHaveLength(1)
  expect([all[0].id, all[0].displayName]).toEqual([p.id, 'Ngozi Adeyemi-Cole'])
})

test('a number ticked for someone who already has six is not dropped without a word: the merge is stopped and says why', async ({ page, request }) => {
  const p = await add(request, { displayName: 'Justice Okoro', organisation: 'Northgate Hub', phones: [1, 2, 3, 4, 5, 6].map(n => ({ value: '+234803000016' + n, label: 'mobile', main: n === 1 })) })
  await open(page); await page.locator('#platCapture').click(); await panel(page).getByRole('button', { name: 'Choose photo' }).first().click()
  await panel(page).getByRole('button', { name: 'Paste text' }).click()
  await panel(page).locator('textarea[name=printed]').fill(['Justice Okoro', 'Northgate Hub', '0803 000 0171'].join('\n'))
  await panel(page).getByRole('button', { name: 'Fill draft' }).click(); await expect(panel(page).locator('#cwDraft [name=phone]')).toHaveValue('+2348030000171')
  await panel(page).locator('#cwDraft [name=met]').uncheck(); await panel(page).locator('#cwDraft input[name=basis]').check()
  await panel(page).getByRole('button', { name: 'Confirm & save' }).click()
  await panel(page).getByRole('button', { name: 'Merge into Justice Okoro', exact: true }).click()
  await panel(page).locator('select[name=pick_phone]').selectOption('both')
  await panel(page).getByRole('button', { name: 'Merge', exact: true }).click()
  await expect(panel(page).locator('#error')).toContainText('up to six phone numbers')
  await expect(panel(page).locator('#dialogTitle')).toHaveText('Merge into Justice Okoro')                    // still on the screen where it can be put right
  expect(values(by(await people(request), p.id).phones)).toHaveLength(6)
  // put right: the card's number takes the place of the saved main one
  await panel(page).locator('select[name=pick_phone]').selectOption('card')
  await panel(page).getByRole('button', { name: 'Merge', exact: true }).click()
  await expect(panel(page).locator('.cw-bcard')).toContainText('Justice Okoro')
  const now = values(by(await people(request), p.id).phones); expect(now).toHaveLength(6); expect(now[0]).toBe('+2348030000171')
})

test('the words match what happens: merging, deleting a contact, and the export list', async ({ page, request }) => {
  await add(request, { displayName: 'Ngozi Adeyemi', organisation: 'Harbour Logistics', phoneE164: '+2348005550142' })
  await add(request, { displayName: 'N. Adeyemi', organisation: 'Brightfield Farms', phoneE164: '+2348005550177' })
  await open(page); await person(page, 'Ngozi Adeyemi')
  // merging: the screen lists what moves and what does not; it no longer says nothing is lost
  await panel(page).getByRole('button', { name: 'Merge with another contact' }).click()
  await panel(page).getByRole('button', { name: /N\. Adeyemi/ }).first().click()
  await expect(panel(page).locator('#dialogTitle')).toHaveText('Merge contacts')
  await expect(panel(page)).not.toContainText('Nothing is lost'); await expect(panel(page)).toContainText('What moves across')
  await expect(panel(page)).toContainText('N. Adeyemi becomes part of Ngozi Adeyemi. What moves, and what is left out, is listed here.')
  // choosing the other one to keep redraws the screen; the keyboard stays on that choice
  await panel(page).locator('select[name=keep]').focus(); await panel(page).locator('select[name=keep]').selectOption({ index: 1 })
  await expect(panel(page)).toContainText('Ngozi Adeyemi becomes part of N. Adeyemi.'); expect(await focus(page)).toBe('keep')
  await panel(page).getByRole('button', { name: 'Cancel' }).click(); await panel(page).getByRole('button', { name: 'Back' }).click()
  // deleting: in the words the signed-in screens use, and naming what goes
  await panel(page).getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(panel(page)).toContainText('Ngozi Adeyemi will be deleted, with everything saved on them: their notes, meetings, 0 follow-ups, routes, history, pictures and other cards.')
  await expect(panel(page)).not.toContainText(/commitments|plans are affected|free text/)
  await panel(page).getByRole('button', { name: 'Cancel' }).click(); await panel(page).getByRole('button', { name: 'Close' }).click()
  // the export: the list names what the workbook holds, and says photos are not in it
  await page.getByRole('button', { name: 'Profile and settings' }).click(); await panel(page).getByRole('button', { name: /Profile and preferences/ }).click()
  await main(page).getByRole('button', { name: 'Export your records' }).click(); await expect(panel(page)).toContainText('Your records are ready')
  await expect(panel(page)).toContainText('people, notes, meetings, follow-ups, history, routes, projects, questions, drafts, your own cards, contacts’ other cards and merges you can still undo')
  await expect(panel(page)).toContainText('Photos are not in any of these files')
})

test('in practice, the note step of a card draft says what it does: it adds a note, typed', async ({ page }) => {
  await page.goto('/'); await page.getByRole('button', { name: /practice/i }).click()
  await expect(page.locator('#app nav')).toBeVisible()
  await page.locator('#platCapture').click(); await panel(page).getByRole('button', { name: 'Choose photo' }).first().click()
  await panel(page).getByRole('button', { name: 'Paste text' }).click()
  await panel(page).locator('textarea[name=printed]').fill(['Justice Okoro', 'Northgate Hub', '0803 000 0171'].join('\n'))
  await panel(page).getByRole('button', { name: 'Fill draft' }).click(); await expect(panel(page).locator('#cwDraft [name=phone]')).toHaveValue('+2348030000171')
  await expect(panel(page)).not.toContainText(/voice note/i)
  await expect(panel(page).locator('#cwVoice')).toContainText('Add a note'); await expect(panel(page).locator('#cwVoice')).toContainText('Write what they offered and what you promised.')
  await panel(page).locator('#cwVoice button, #cwVoice [data-go]').first().click()
  await expect(panel(page).locator('#dialogTitle')).toHaveText('Type a note')                              // and that is what opens
})

test('the keyboard is not lost: after a page tab is pressed it is still on that tab, and after a number is removed it is in the editor', async ({ page, request }) => {
  await add(request, { displayName: 'Ngozi Adeyemi', phones: [{ value: '+2348005550142', main: true }, { value: '+2348005550143' }, { value: '+2348005550144' }] })
  await open(page)
  await page.locator('#app nav').getByRole('button', { name: /^Follow-ups/ }).first().click()
  const tabs = main(page).locator('button.chip')
  const second = tabs.nth(1), words = (await second.innerText()).trim()
  await second.focus(); await page.keyboard.press('Enter')
  expect(await focus(page)).toBe(words)
  // the contact editor: removing the first other number leaves the keyboard on the next one's Remove
  await person(page, 'Ngozi Adeyemi'); await panel(page).locator('.cw-bcard').getByRole('button', { name: 'Edit person' }).click()
  await panel(page).getByRole('button', { name: 'Remove number 1' }).focus(); await page.keyboard.press('Enter')
  expect(await focus(page)).toBe('Remove number 1')
  await page.keyboard.press('Enter')                                                                         // the last one goes: the keyboard moves to "Add another number"
  expect(await focus(page)).toBe('Add another number')
})

test('the live scan reuses one picture surface while it looks: it does not make new ones several times a second', async ({ page }) => {
  // As on an iPhone: no reader of the phone's own, so the built-in one looks at each frame. A camera that shows no code.
  await page.addInitScript(() => { const w = window as any; delete w.BarcodeDetector; w.__made = 0
    const make = Document.prototype.createElement
    Document.prototype.createElement = function (this: Document, name: string, ...rest: any[]) { if (String(name).toLowerCase() === 'canvas') w.__made++; return (make as any).call(this, name, ...rest) } as any
    navigator.mediaDevices.getUserMedia = async () => { const k = document.createElement('canvas'); k.width = 960; k.height = 720; const t = k.getContext('2d')!; let tick = 0
      const draw = () => { t.fillStyle = tick++ % 2 ? '#f4f4f4' : '#f6f6f6'; t.fillRect(0, 0, 960, 720) }
      draw(); setInterval(draw, 100); return (k as any).captureStream(10) } })
  await open(page); await page.locator('#platCapture').click()
  await panel(page).getByRole('button', { name: 'Scan a QR code' }).click()
  await expect(panel(page).locator('#cwScan')).toBeVisible()
  await expect.poll(() => page.evaluate(() => (document.querySelector('#cwScan') as HTMLVideoElement)?.videoWidth || 0)).toBeGreaterThan(0)
  const start = await page.evaluate(() => (window as any).__made)
  await page.waitForTimeout(3000)                                                       // about ten looks
  const made = (await page.evaluate(() => (window as any).__made)) - start
  expect(made).toBeLessThanOrEqual(1)
  await expect(panel(page).locator('#cwScan')).toBeVisible()                            // still looking
})

test('the Excel copy shows a merge that can still be undone, as the service really gives it, and the account lines', async ({ page, request }) => {
  const keep = await add(request, { displayName: 'Ngozi Adeyemi', organisation: 'Harbour Logistics', phones: [{ value: '+2348005550142', label: 'office', main: true }] })
  const other = await add(request, { displayName: 'N. Adeyemi', organisation: 'Brightfield Farms', roleTitle: 'Founder', city: 'Ibadan', phones: [{ value: '+2348005550177', label: 'mobile', whatsapp: true, main: true }], emails: [{ value: 'ngozi@brightfield.example', main: true }] })
  await send(request, 'post', `/people/${keep.id}/merge`, { otherId: other.id, otherVersion: other.version, phones: [{ value: '+2348005550142', label: 'office', whatsapp: false, main: true }], emails: [{ value: 'ngozi@brightfield.example', main: true }] }, keep.version)
  await open(page); await page.getByRole('button', { name: 'Profile and settings' }).click(); await panel(page).getByRole('button', { name: /Profile and preferences/ }).click()
  await main(page).getByRole('button', { name: 'Export your records' }).click(); await expect(panel(page)).toContainText('Your records are ready')
  const [d] = await Promise.all([page.waitForEvent('download'), panel(page).getByRole('button', { name: /Everything, to read/ }).click()])
  const text = readFileSync(await d.path()).toString('utf8')                              // the parts are stored uncompressed, so they can be read here
  const cell = (v: string) => `<t xml:space="preserve">${v}</t>`
  expect(text).toContain('<sheet name="Merges"')
  for (const v of ['N. Adeyemi', 'Founder · Brightfield Farms · Ibadan', '+2348005550177 (Mobile, main, on WhatsApp); ngozi@brightfield.example (main)', 'Ngozi Adeyemi · Harbour Logistics', '+2348005550142 (Office, main)'])
    expect(text, v).toContain(cell(v))
  for (const v of ['Card colour', 'Violet', 'Photo keeping', 'Privacy notice accepted']) expect(text, v).toContain(cell(v))
  expect(text).toMatch(/founder-test-2027-04, on \d{4}-\d\d-\d\d \d\d:\d\d \(Lagos time\)/)
})
