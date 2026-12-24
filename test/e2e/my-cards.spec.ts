// Release 2E.2: the member's own cards. A pack that pops up, a QR code to show, a contact file to share.
// Signed in as a founder. Every name, number and organisation here is invented.
import { test, expect, type Page, type APIRequestContext } from '@playwright/test'
import { decodeQR } from 'qr/decode.js'
import { parseCode } from '../../web/src/qr.js'
const A = '00000000-0000-4000-8000-0000000000a1', B = '00000000-0000-4000-8000-0000000000b1'
const H = (who = A) => ({ authorization: `Bearer test:${who}:s1` })
const open = async (page: Page, who = A) => { await page.goto('/?as=' + who); await expect(page.locator('#app nav')).toBeVisible() }
const panel = (page: Page) => page.locator('#panel')
const account = async (request: APIRequestContext, who = A) => (await (await request.get('/api/v1/account', { headers: H(who) })).json()).data
async function seed(request: APIRequestContext, cards: unknown[], who = A) {
  const a = await account(request, who)
  const r = await request.post('/api/v1/account/cards', { headers: { ...H(who), 'idempotency-key': crypto.randomUUID(), 'content-type': 'application/json', 'if-match': `"${a.version}"` }, data: { cards } })
  expect(r.status()).toBe(200)
}
const card = (o: any = {}) => ({ label: '', displayName: 'Ngozi Adeyemi', roleTitle: 'Managing Director', organisation: 'Harbour Logistics', phones: ['+2348005550142'], email: 'ngozi@harbour.example', website: 'harbour.example', city: 'Lagos', colour: 'violet', hidden: [], ...o })
const farm = (o: any = {}) => card({ roleTitle: 'Founder', organisation: 'Brightfield Farms', phones: ['+2348005550177'], email: 'ngozi@brightfield.example', website: 'brightfield.example', city: 'Ibadan', colour: 'green', ...o })
const guild = (o: any = {}) => card({ roleTitle: 'Board Member', organisation: 'Lagos Makers Guild', email: 'ngozi@makersguild.example', website: '', colour: 'coral', ...o })
const myCards = async (page: Page) => { await page.locator('#platCards').click(); await expect(panel(page).locator('#dialogTitle')).toHaveText('My cards') }
const front = (page: Page) => panel(page).locator('.cw-own.front')
/** What a phone camera would read from the code on the screen. */
async function readCode(page: Page) {
  const img = await page.evaluate(async () => {
    const svg = document.querySelector('#cwQr svg')!, text = new XMLSerializer().serializeToString(svg)
    const im = new Image(); im.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(text); await im.decode()
    const c = document.createElement('canvas'); c.width = c.height = 480; const g = c.getContext('2d')!; g.imageSmoothingEnabled = false; g.fillStyle = '#fff'; g.fillRect(0, 0, 480, 480); g.drawImage(im, 0, 0, 480, 480)
    return { width: 480, height: 480, data: Array.from(g.getImageData(0, 0, 480, 480).data) }
  })
  return decodeQR({ width: img.width, height: img.height, data: Uint8ClampedArray.from(img.data) })
}
test.beforeEach(async ({ request }) => { await request.get('/__reset') })

test('the first card: added from the top bar, shown on its own with no pack, and still there after a reload', async ({ page, request }) => {
  const errors: string[] = []; page.on('pageerror', e => errors.push(e.message))
  await open(page); await myCards(page)
  await expect(panel(page)).toContainText('Nobody sees a card until you show or send it')
  await panel(page).getByRole('button', { name: 'Add your first card' }).click()
  await expect(panel(page).locator('input[name=mcName]')).toHaveValue((await account(request)).displayName)   // starts from the member's name
  await panel(page).locator('input[name=mcName]').fill('')
  await panel(page).getByRole('button', { name: 'Save card' }).click()
  expect((await account(request)).cards).toEqual([])                                      // a card needs a name
  await panel(page).locator('input[name=mcName]').fill('Ngozi Adeyemi')
  await panel(page).locator('input[name=mcRole]').fill('Managing Director'); await panel(page).locator('input[name=mcOrg]').fill('Harbour Logistics')
  await panel(page).locator('input[name=mcPhone1]').fill('555 0142')
  await panel(page).getByRole('button', { name: 'Save card' }).click()
  await expect(panel(page).locator('#error')).toContainText('country code'); expect((await account(request)).cards).toEqual([])
  await panel(page).locator('input[name=mcPhone1]').fill('+234 800 555 0142'); await panel(page).locator('input[name=mcEmail]').fill('Ngozi@Harbour.example')
  await panel(page).locator('input[name=mcWebsite]').fill('harbour.example'); await panel(page).locator('input[name=mcCity]').fill('Lagos')
  await panel(page).locator('input[name=on_city]').uncheck()                              // the city stays with the card but goes on no code
  await panel(page).getByRole('button', { name: 'Save card' }).click()
  await expect(front(page)).toContainText('Ngozi Adeyemi'); await expect(front(page)).toContainText('Harbour Logistics'); await expect(front(page)).toContainText('+2348005550142')
  await expect(front(page)).not.toContainText('Lagos')
  await expect(panel(page).locator('.cw-own')).toHaveCount(1); await expect(panel(page).getByRole('button', { name: 'Next card' })).toHaveCount(0)
  expect((await account(request)).cards).toMatchObject([{ displayName: 'Ngozi Adeyemi', roleTitle: 'Managing Director', organisation: 'Harbour Logistics', phones: ['+2348005550142'], email: 'ngozi@harbour.example', website: 'harbour.example', city: 'Lagos', hidden: ['city'] }])
  await page.reload(); await expect(page.locator('#app nav')).toBeVisible(); await myCards(page)
  await expect(front(page)).toContainText('Harbour Logistics')
  expect(errors).toEqual([])
})

test('several cards make a pack of three with the rest behind; buttons, arrow keys and a tap bring the next forward', async ({ page, request }) => {
  await seed(request, [card(), farm(), guild(), card({ organisation: 'Adeyemi Advisory', colour: 'ink' })])
  await open(page); await myCards(page)
  await expect(panel(page).locator('.cw-own')).toHaveCount(3); await expect(panel(page).locator('.cw-own-more')).toHaveCount(1)   // three in view, the fourth tucked behind
  await expect(front(page)).toContainText('Harbour Logistics'); await expect(panel(page).locator('#cwDeckCap')).toContainText('Harbour Logistics · card 1 of 4')
  await expect(panel(page).locator('.cw-dots i')).toHaveCount(4); await expect(panel(page).locator('.cw-dots i.on')).toHaveCount(1)
  await panel(page).getByRole('button', { name: 'Next card' }).click()
  await expect(front(page)).toContainText('Brightfield Farms'); await expect(panel(page).locator('#cwDeckCap')).toContainText('card 2 of 4')
  await expect(front(page)).toHaveClass(/k-green/)
  await panel(page).locator('.cw-deck').focus(); await page.keyboard.press('ArrowRight')
  await expect(front(page)).toContainText('Lagos Makers Guild')
  await page.keyboard.press('ArrowLeft'); await expect(front(page)).toContainText('Brightfield Farms')
  await panel(page).getByRole('button', { name: 'Previous card' }).click(); await expect(front(page)).toContainText('Harbour Logistics')
  await panel(page).getByRole('button', { name: 'Previous card' }).click(); await expect(front(page)).toContainText('Adeyemi Advisory')            // round the pack
  await panel(page).getByRole('button', { name: 'Bring Brightfield Farms forward' }).click({ position: { x: 24, y: 5 } }); await expect(front(page)).toContainText('Brightfield Farms')   // the strip of it that shows
  // make it the main card: it moves to the front of the list and opens first from now on
  await panel(page).getByRole('button', { name: 'Make this my main card' }).click()
  await expect(panel(page).locator('#cwDeckCap')).toContainText('Brightfield Farms · card 1 of 4')
  expect((await account(request)).cards.map((c: any) => c.organisation)).toEqual(['Brightfield Farms', 'Harbour Logistics', 'Lagos Makers Guild', 'Adeyemi Advisory'])
  await expect(panel(page).getByRole('button', { name: 'Make this my main card' })).toHaveCount(0)
  // remove a card, after being asked
  await panel(page).getByRole('button', { name: 'Edit this card' }).click()
  await panel(page).getByRole('button', { name: 'Remove this card' }).click()
  await expect(panel(page)).toContainText('Remove this card?'); expect((await account(request)).cards.length).toBe(4)
  await panel(page).getByRole('button', { name: 'Remove card' }).click()
  await expect(front(page)).toContainText('Harbour Logistics'); await expect(panel(page).locator('#cwDeckCap')).toContainText('card 1 of 3')
  expect((await account(request)).cards.map((c: any) => c.organisation)).toEqual(['Harbour Logistics', 'Lagos Makers Guild', 'Adeyemi Advisory'])
})

test('Show QR code: a camera reads that card’s details from it, the screen names the business, and a line switched off is not in it', async ({ page, request }) => {
  await seed(request, [card(), farm({ hidden: ['email'] })])
  await open(page); await myCards(page)
  await panel(page).getByRole('button', { name: 'Next card' }).click()
  await panel(page).getByRole('button', { name: 'Show QR code' }).click()
  await expect(panel(page).locator('#cwQr svg')).toBeVisible(); await expect(panel(page).locator('.cw-qr-who')).toContainText('Brightfield Farms'); await expect(panel(page).locator('.cw-qr-who')).toContainText('Founder')
  const text = await readCode(page), read = parseCode(text)
  expect(read.values).toMatchObject({ name: 'Ngozi Adeyemi', org: 'Brightfield Farms', role: 'Founder', phone: '+2348005550177', website: 'brightfield.example', city: 'Ibadan' })
  expect(text).not.toContain('ngozi@brightfield.example'); expect(text).not.toMatch(/CueWho|Harbour/)
  // the next card's code, without leaving the screen
  await panel(page).getByRole('button', { name: 'Next card' }).click()
  await expect(panel(page).locator('.cw-qr-who')).toContainText('Harbour Logistics')
  expect(parseCode(await readCode(page)).values).toMatchObject({ org: 'Harbour Logistics', email: 'ngozi@harbour.example' })
})

test('a card too long for a code that reads easily shows no code and names the line to shorten', async ({ page, request }) => {
  await seed(request, [card({ website: 'harbour.example/' + 'a'.repeat(200), roleTitle: 'Managing Director and ' + 'x'.repeat(120), organisation: 'Harbour ' + 'y'.repeat(140) })])
  await open(page); await myCards(page)
  await panel(page).getByRole('button', { name: 'Show QR code' }).click()
  await expect(panel(page).locator('#cwQr svg')).toHaveCount(0)
  await expect(panel(page)).toContainText('too long for a code that reads easily'); await expect(panel(page)).toContainText('Shorten Website')
  await panel(page).getByRole('button', { name: 'Edit this card' }).click()
  await panel(page).locator('input[name=on_website]').uncheck(); await panel(page).locator('input[name=on_role]').uncheck()
  await panel(page).getByRole('button', { name: 'Save card' }).click()
  await expect(panel(page).locator('#cwQr svg')).toBeVisible()
})

test('Share with no share sheet: the contact file can be downloaded and the details copied', async ({ page, request }) => {
  await page.addInitScript(() => { Object.defineProperty(Navigator.prototype, 'share', { value: undefined, configurable: true }); Object.defineProperty(Navigator.prototype, 'canShare', { value: undefined, configurable: true })
    ;(window as any).__copied = []; Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (t: string) => { (window as any).__copied.push(t) } }, configurable: true }) })
  await seed(request, [card({ hidden: ['city'] })])
  await open(page); await myCards(page)
  await panel(page).getByRole('button', { name: 'Share', exact: true }).click()
  const link = panel(page).getByRole('link', { name: 'Download contact file' })
  await expect(link).toHaveAttribute('download', 'Ngozi Adeyemi - Harbour Logistics.vcf')
  const [download] = await Promise.all([page.waitForEvent('download'), link.click()])
  const file = (await (await import('node:fs/promises')).readFile(await download.path())).toString()
  expect(file).toContain('BEGIN:VCARD'); expect(file).toContain('ORG:Harbour Logistics'); expect(file).toContain('TEL;TYPE=CELL:+2348005550142'); expect(file).not.toMatch(/Lagos|CueWho/)
  await panel(page).getByRole('button', { name: 'Copy details' }).click()
  expect(await page.evaluate(() => (window as any).__copied)).toEqual(['Ngozi Adeyemi\nManaging Director\nHarbour Logistics\n+2348005550142\nngozi@harbour.example\nharbour.example'])
})

test('Share with a share sheet: the contact file is handed to it, and nothing else', async ({ page, request }) => {
  await page.addInitScript(() => { Object.defineProperty(Navigator.prototype, 'canShare', { value: () => true, configurable: true })
    Object.defineProperty(Navigator.prototype, 'share', { value: async (d: any) => { (window as any).__shared = { keys: Object.keys(d).sort(), title: d.title, names: d.files.map((f: File) => f.name), types: d.files.map((f: File) => f.type), text: await d.files[0].text() } }, configurable: true }) })
  await seed(request, [card(), farm()])
  await open(page); await myCards(page)
  await panel(page).getByRole('button', { name: 'Next card' }).click()
  await panel(page).getByRole('button', { name: 'Share', exact: true }).click()
  await expect.poll(() => page.evaluate(() => (window as any).__shared?.names)).toEqual(['Ngozi Adeyemi - Brightfield Farms.vcf'])
  const shared = await page.evaluate(() => (window as any).__shared)
  expect(shared.keys).toEqual(['files', 'title']); expect(shared.types).toEqual(['text/vcard']); expect(shared.title).toBe('Ngozi Adeyemi · Brightfield Farms')
  expect(shared.text).toContain('ORG:Brightfield Farms'); expect(shared.text).not.toContain('Harbour')
})

test('six cards is the most; the other founder sees none of them', async ({ page, request }) => {
  await seed(request, Array.from({ length: 6 }, (_, i) => card({ organisation: 'Business ' + (i + 1) })))
  await open(page); await myCards(page)
  await expect(panel(page).locator('#cwDeckCap')).toContainText('card 1 of 6'); await expect(panel(page).getByRole('button', { name: 'Add a card' })).toHaveCount(0)
  await expect(panel(page)).toContainText('the most CueWho keeps')
  await open(page, B); await myCards(page)
  await expect(panel(page).getByRole('button', { name: 'Add your first card' })).toBeVisible(); await expect(panel(page)).not.toContainText('Business')
  expect((await account(request, B)).cards).toEqual([])
})

test('a member on the earlier notice is told what changed and accepts before going in; a card cannot be saved around that', async ({ page, request }) => {
  await request.get('/__old-notice?who=A&v=02'); await page.goto('/?as=' + A)       // from before release 2E.2: told about their own cards as well as what is newest
  await expect(panel(page)).toContainText('The privacy notice has changed'); await expect(panel(page)).toContainText('your own cards')
  await expect(panel(page)).toContainText('hands those details to whoever receives it')
  await expect(panel(page)).not.toContainText(/a photo of a contact/i)                    // coming from the notice just before this one: only what is new
  const a = await account(request)
  const around = await request.post('/api/v1/account/cards', { headers: { ...H(), 'idempotency-key': crypto.randomUUID(), 'content-type': 'application/json', 'if-match': `"${a.version}"` }, data: { cards: [card()] } })
  expect([around.status(), (await around.json()).error.code]).toEqual([409, 'E19'])
  await panel(page).getByRole('button', { name: 'Read the privacy notice' }).click()
  await expect(panel(page)).toContainText('founder-test-2027-04'); await expect(panel(page)).toContainText('Your own cards')
  await panel(page).getByRole('button', { name: 'Done' }).click()
  await panel(page).locator('input[name=accept]').check(); await panel(page).getByRole('button', { name: 'Accept and continue' }).click()
  await expect(page.locator('#app nav')).toBeVisible()
  expect(await account(request)).toMatchObject({ noticeCurrent: true, noticeVersion: 'founder-test-2027-04' })
})

for (const [width, text] of [[320, 100], [360, 130], [412, 100]] as const)
  test(`the pack, the code and the editor stay inside a ${width}px screen with text at ${text}%`, async ({ page, request }) => {
    await page.setViewportSize({ width, height: 780 })
    await seed(request, [card({ organisation: 'Harbour Logistics and Marine Services International Limited', roleTitle: 'Group Managing Director and Chief Executive Officer', email: 'ngozi.adeyemi.office@harbourlogisticsinternational.example' }), farm(), guild()])
    await open(page); await page.evaluate(s => { document.documentElement.style.fontSize = s + '%' }, text)
    const inside = async (what: string) => {
      const over = await page.evaluate(() => { const p = document.querySelector('#panel')!.getBoundingClientRect(); return Array.from(document.querySelectorAll('#panel .cw-own, #panel .cw-deck, #panel #cwQr, #panel input, #panel button, #panel .cw-qr-who')).filter(el => { const r = el.getBoundingClientRect(); return r.width > 0 && (r.left < p.left - 1 || r.right > p.right + 1) }).map(el => el.className || el.getAttribute('name') || el.textContent) })
      expect([what, over]).toEqual([what, []]); expect([what, await page.evaluate(() => document.querySelector('#panel')!.scrollWidth <= document.querySelector('#panel')!.clientWidth + 1)]).toEqual([what, true])
    }
    await myCards(page); await inside('pack')
    await expect(page.locator('#platCards')).toBeVisible()
    expect(await page.evaluate(() => { const r = document.querySelector('#platformBar')!.getBoundingClientRect(); return Array.from(document.querySelectorAll('#platEnd > button:not([hidden])')).every(b => b.getBoundingClientRect().right <= r.right + 1) && document.documentElement.scrollWidth <= innerWidth + 1 })).toBe(true)
    await panel(page).getByRole('button', { name: 'Show QR code' }).click(); await expect(panel(page).locator('#cwQr svg')).toBeVisible(); await inside('code')
    const box = await panel(page).locator('#cwQr').boundingBox(); expect(box!.width).toBeGreaterThanOrEqual(220); expect(Math.abs(box!.width - box!.height)).toBeLessThan(2)
    await panel(page).getByRole('button', { name: 'Back' }).click()
    await panel(page).getByRole('button', { name: 'Edit this card' }).click(); await inside('editor')
  })

test('cards changed in another tab: the stale save is refused and says so, and nothing is overwritten', async ({ page, request }) => {
  await seed(request, [card()])
  await open(page); await myCards(page)
  await panel(page).getByRole('button', { name: 'Edit this card' }).click()
  await panel(page).locator('input[name=mcOrg]').fill('Typed In A Stale Tab')
  await seed(request, [card({ organisation: 'Changed Elsewhere' }), farm()])               // the other tab saves first
  await panel(page).getByRole('button', { name: 'Save card' }).click()
  await expect(panel(page).locator('#error')).toContainText(/changed/i)
  await expect(panel(page).locator('input[name=mcOrg]')).toHaveValue('Typed In A Stale Tab')  // what was typed is still there
  expect((await account(request)).cards.map((c: any) => c.organisation)).toEqual(['Changed Elsewhere', 'Brightfield Farms'])
})
