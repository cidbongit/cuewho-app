// Release 2C: bringing in someone the member already knows, from the phone's contact picker or from a LinkedIn
// connections file read on the phone. Signed in as a founder. Every person, number, company and file is invented.
import { test, expect, type Page, type APIRequestContext } from '@playwright/test'
const A = '00000000-0000-4000-8000-0000000000a1'
const H = { authorization: `Bearer test:${A}:s1` }
const panel = (page: Page) => page.locator('#panel')
const people = async (request: APIRequestContext) => (await (await request.get('/api/v1/people?limit=500', { headers: H })).json()).data.items as any[]
const add = async (request: APIRequestContext, body: Record<string, unknown>) => (await (await request.post('/api/v1/people', { headers: { ...H, 'idempotency-key': crypto.randomUUID(), 'content-type': 'application/json' }, data: { noticeRef: 'n', keepSeparate: true, ...body } })).json()).data
const open = async (page: Page) => { await page.goto('/?as=' + A); await expect(page.locator('#app nav')).toBeVisible() }
const capture = async (page: Page) => { await page.locator('#platCapture').click(); await expect(panel(page)).toContainText('Type a note') }
/** Every write the page sends to the service, as text. */
const writes = (page: Page) => { const seen: string[] = []; page.on('request', r => { if (r.url().includes('/api/v1/') && r.method() !== 'GET' && r.method() !== 'OPTIONS') seen.push(r.method() + ' ' + new URL(r.url()).pathname + ' ' + (r.postData() ?? '')) }); return seen }

const HEAD = 'First Name,Last Name,URL,Email Address,Company,Position,Connected On'
const FILE = ['Notes:', '"When exporting your connection data, you may notice that some of the email addresses are missing."', '', HEAD,
  'Bisi,Lani,https://www.linkedin.example/in/bisi-lani,bisi@example.org,Example Arts,Creative producer,12 Dec 2024',
  'Aisha,Bello,https://www.linkedin.example/in/aisha-bello,,Practice Ventures,"Partner, Programmes",03 Jan 2025',
  'Emeka,Obi,https://www.linkedin.example/in/emeka-obi,,Imaginary Studio,Studio manager,21 Feb 2025',
  '<img src=x onerror="document.title=\'pwned\'">,Marker,,,<b>Bold Co</b>,=1+1,01 Mar 2025',
  ',,https://www.linkedin.example/in/hidden,,,,02 Mar 2025',
  ...Array.from({ length: 80 }, (_, i) => `Guest${i},Okoro,,,Northgate Hub,Member,05 Mar 2025`)].join('\n')
const choose = async (page: Page, name: string, body: string | Buffer, mimeType = 'text/csv') => { await panel(page).locator('input[name=cwConnFile]').setInputFiles({ name, mimeType, buffer: typeof body === 'string' ? Buffer.from(body) : body }) }
const fileScreen = async (page: Page) => { await capture(page); await panel(page).getByRole('button', { name: /Search your connections file/ }).click(); await expect(panel(page).locator('#dialogTitle')).toHaveText('Your connections file') }
const rows = (page: Page) => panel(page).locator('#cwConnList button')

test.use({ viewport: { width: 390, height: 844 } })
test.beforeEach(async ({ request }) => { await request.get('/__reset') })

test('a connections file is read on the phone: search it, bring in one person, then another; only the people saved reach the service', async ({ page, request }) => {
  await add(request, { displayName: 'Emeka Obi', organisation: 'Imaginary Studio' })
  await open(page); const sent = writes(page); await fileScreen(page)
  await expect(panel(page)).toContainText('It is never sent to CueWho')
  await choose(page, 'Connections.csv', FILE)
  await expect(panel(page).locator('#cwConnCount')).toHaveText('84 people in this file. 1 row had no name and was left out.')
  await expect(rows(page)).toHaveCount(50); await expect(panel(page).locator('#cwConnMore')).toHaveText('And 34 more. Type a name, company or role to narrow it down.')
  await expect(panel(page)).not.toContainText('Connections.csv')                                              // the file's name is not shown
  // a row holding markup is words on the screen and nothing else
  await expect(rows(page).nth(3)).toContainText('<img src=x onerror="document.title=\'pwned\'"> Marker'); await expect(rows(page).nth(3)).toContainText('<b>Bold Co</b>')
  await expect(panel(page).locator('#cwConnList img, #cwConnList b')).toHaveCount(0); expect(await page.title()).not.toBe('pwned')
  // someone who looks already saved is marked, not hidden
  await expect(rows(page).nth(2)).toContainText('Emeka Obi'); await expect(rows(page).nth(2)).toContainText('May already be in your network')
  // search: case and accents ignored, every word needed
  await panel(page).locator('input[name=cq]').fill('partner PRACTICE')
  await expect(rows(page)).toHaveCount(1); await expect(panel(page).locator('#cwConnMore')).toBeHidden()
  expect(sent).toEqual([])                                                                                     // nothing has gone anywhere
  await rows(page).first().click()
  await expect(panel(page).locator('#dialogTitle')).toHaveText('Add person')
  await expect(panel(page).locator('[name=name]')).toHaveValue('Aisha Bello'); await expect(panel(page).locator('[name=org]')).toHaveValue('Practice Ventures'); await expect(panel(page).locator('[name=role]')).toHaveValue('Partner, Programmes')
  expect(sent).toEqual([])                                                                                     // a draft is not a save
  await panel(page).locator('input[name=basis]').check(); await panel(page).getByRole('button', { name: 'Save person' }).click()
  // back on the list, where it was, with that row marked
  await expect(panel(page).locator('#dialogTitle')).toHaveText('Your connections file'); await expect(panel(page).locator('input[name=cq]')).toHaveValue('partner PRACTICE')
  await expect(rows(page).first()).toContainText('Saved')
  await panel(page).locator('input[name=cq]').fill('bisi')
  await rows(page).first().click(); await expect(panel(page).locator('[name=email]')).toHaveValue('bisi@example.org')
  await panel(page).locator('input[name=basis]').check(); await panel(page).getByRole('button', { name: 'Save person' }).click()
  await expect(panel(page).locator('#dialogTitle')).toHaveText('Your connections file')
  const all = await people(request), by = (n: string) => all.find(p => p.displayName === n)
  expect(all.map(p => p.displayName).sort()).toEqual(['Aisha Bello', 'Bisi Lani', 'Emeka Obi'])
  expect([by('Aisha Bello').source, by('Aisha Bello').organisation, by('Aisha Bello').roleTitle]).toEqual(['file', 'Practice Ventures', 'Partner, Programmes'])
  expect([by('Bisi Lani').source, by('Bisi Lani').email]).toEqual(['file', 'bisi@example.org'])
  // what was sent: two saves, each holding its own person and nobody else from the file
  expect(sent.map(s => s.split(' ').slice(0, 2).join(' '))).toEqual(['POST /api/v1/people', 'POST /api/v1/people'])
  expect(sent[0]).toContain('Aisha Bello'); for (const other of ['Bisi', 'Emeka', 'Guest', 'linkedin', 'Marker']) expect(sent[0], other).not.toContain(other)
  // closing drops the file: opening the screen again starts with nothing, and nothing of it is in browser storage
  await panel(page).getByRole('button', { name: 'Done' }).click()
  await panel(page).getByRole('button', { name: /Search your connections file/ }).click()
  await expect(panel(page).locator('#cwConnList')).toHaveCount(0); await expect(panel(page).getByRole('button', { name: 'Choose file' })).toBeVisible()
  expect(await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }]))).not.toMatch(/Aisha|Bisi|Guest|Northgate/)
})

test('a file that is not a connections file is refused in plain words, and nothing is listed', async ({ page }) => {
  await open(page); const sent = writes(page); await fileScreen(page)
  await choose(page, 'Connections.csv', Buffer.from([0x50, 0x4b, 3, 4, 20, 0, 0, 0, 8, 0]))                    // a workbook, renamed
  await expect(panel(page).locator('#error')).toContainText('a zip or an Excel workbook'); await expect(panel(page).locator('#cwConnList')).toHaveCount(0)
  await choose(page, 'Connections.csv', 'Name,Company\nBisi Lani,Example Arts')
  await expect(panel(page).locator('#error')).toContainText('First Name and Last Name')
  await choose(page, 'Connections.csv', Buffer.concat([Buffer.from(HEAD + '\n'), Buffer.alloc(5 * 1024 * 1024, 'a')]))
  await expect(panel(page).locator('#error')).toContainText('5 MB')
  await choose(page, 'Connections.csv', HEAD + '\n,,,,,,')
  await expect(panel(page).locator('#error')).toContainText('No named people')
  expect(sent).toEqual([])
  // and a good file after a bad one is read
  await choose(page, 'anything.txt', FILE, 'text/plain'); await expect(panel(page).locator('#cwConnCount')).toContainText('84 people')
})

/** A phone that offers its contact picker, and hands back what the test says. */
const picker = (page: Page, result: unknown, fail = '') => page.addInitScript(({ result, fail }) => { const w = window as any; w.ContactsManager = function () {}; w.__asked = []
  Object.defineProperty(navigator, 'contacts', { configurable: true, value: { getProperties: async () => ['name', 'email', 'tel', 'address', 'icon'],
    select: async (props: string[], opts: any) => { w.__asked.push({ props, opts }); if (fail) throw new TypeError(fail); return result } } }) }, { result, fail })

test('one contact picked on the phone opens as a draft: name, numbers and emails only, with a word about any left out; it is saved as a phone contact', async ({ page, request }) => {
  await picker(page, [{ name: ['Tunde Okafor', 'T. Okafor'], tel: ['0803 000 0181', '+234 803 000 0181', '+44 20 7946 0181', '+2348030000182', '+2348030000183', '+2348030000184', '+2348030000185', '+2348030000186'], email: ['Tunde@Okafor.example', 'not-an-address', 'tunde@work.example'] }])
  await open(page); const sent = writes(page); await capture(page)
  await panel(page).getByRole('button', { name: /Pick from phone contacts/ }).click()
  await expect(panel(page).locator('#dialogTitle')).toHaveText('Add person')
  expect(await page.evaluate(() => (window as any).__asked)).toEqual([{ props: ['name', 'tel', 'email'], opts: { multiple: false } }])   // one contact; no address, no photo
  await expect(panel(page).locator('[name=name]')).toHaveValue('Tunde Okafor'); await expect(panel(page).locator('[name=phone]')).toHaveValue('+2348030000181')
  await expect(panel(page).locator('[name=email]')).toHaveValue('tunde@okafor.example')
  await expect(panel(page).locator('[name=op_0]')).toHaveValue('+442079460181'); await expect(panel(page).locator('[name=op_4]')).toHaveValue('+2348030000185')
  await expect(panel(page).locator('.cw-brought')).toHaveText('From your phone’s contacts. 1 number and 1 email on this contact did not fit or could not be read, and were left out. Check the draft before saving.')
  expect(sent).toEqual([])
  await panel(page).locator('input[name=basis]').check(); await panel(page).getByRole('button', { name: 'Save person' }).click()
  await expect(panel(page).locator('.cw-bcard')).toContainText('Tunde Okafor')
  const p = (await people(request))[0]
  expect([p.displayName, p.source, p.phoneE164, p.email]).toEqual(['Tunde Okafor', 'phone', '+2348030000181', 'tunde@okafor.example'])
  expect(p.phones.map((x: any) => x.value)).toEqual(['+2348030000181', '+442079460181', '+2348030000182', '+2348030000183', '+2348030000184', '+2348030000185'])
  expect(p.emails.map((x: any) => x.value)).toEqual(['tunde@okafor.example', 'tunde@work.example'])
})

test('choosing nobody changes nothing; a phone that will not open its picker says so and typing is still there', async ({ page }) => {
  await picker(page, [])
  await open(page); await capture(page)
  await panel(page).getByRole('button', { name: /Pick from phone contacts/ }).click()
  await expect(panel(page).locator('#dialogTitle')).not.toHaveText('Add person'); await expect(panel(page)).toContainText('Type a note')
  await page.evaluate(() => { (navigator as any).contacts.select = async () => { throw new TypeError('Unable to open a contact selector') } })
  await panel(page).getByRole('button', { name: /Pick from phone contacts/ }).click()
  await expect(panel(page).locator('#error')).toContainText('Your phone did not open its contacts')
  await expect(panel(page).locator('select[name=pid]')).toBeVisible()
})

test('where the browser has no contact picker the button is not there; the connections file still is', async ({ page }) => {
  await open(page); await capture(page)
  await expect(panel(page).getByRole('button', { name: /Pick from phone contacts/ })).toHaveCount(0)
  await expect(panel(page).getByRole('button', { name: /Search your connections file/ })).toBeVisible()
})

test('practice mode has neither', async ({ page }) => {
  await picker(page, [])
  await page.goto('/'); await page.getByRole('button', { name: /practice/i }).click(); await expect(page.locator('#app nav')).toBeVisible()
  await page.locator('#platCapture').click(); await expect(panel(page)).toContainText('Type a note')
  await expect(panel(page).getByText(/connections|phone contacts/i)).toHaveCount(0)
})

test('a member on the notice before this one is told what is new and accepts before going on', async ({ page, request }) => {
  await request.get('/__old-notice?who=A&v=04'); await page.goto('/?as=' + A)
  await expect(panel(page).locator('#dialogTitle')).toHaveText('The privacy notice has changed')
  await expect(panel(page)).toContainText('You can now bring in someone you already know')
  await expect(panel(page)).toContainText('the file is never sent to CueWho'); await expect(panel(page)).toContainText('Everything else in the notice is as before.')
  await expect(panel(page)).not.toContainText('more than one card')                                              // already accepted with the notice before
  await panel(page).getByRole('button', { name: 'Read the privacy notice' }).click()
  await expect(panel(page)).toContainText('read on your phone so that you can search it'); await expect(panel(page)).not.toContainText('any file of your connections in bulk')
  await panel(page).getByRole('button', { name: 'Back' }).click()
  await panel(page).locator('input[name=accept]').check(); await panel(page).getByRole('button', { name: 'Accept and continue' }).click()
  await expect(page.locator('#app nav')).toBeVisible()
  expect((await (await request.get('/api/v1/account', { headers: H })).json()).data.noticeVersion).toBe('founder-test-2027-05')
})

test('someone in the file who looks already saved can still be brought in as a second contact, and the list stays open', async ({ page, request }) => {
  await add(request, { displayName: 'Emeka Obi', organisation: 'Another Company' })
  await open(page); await fileScreen(page); await choose(page, 'Connections.csv', FILE)
  await panel(page).locator('input[name=cq]').fill('emeka'); await rows(page).first().click()
  await panel(page).locator('input[name=basis]').check(); await panel(page).getByRole('button', { name: 'Save person' }).click()
  await expect(panel(page).locator('#dialogTitle')).toHaveText('Possible duplicate')
  await panel(page).getByRole('button', { name: 'Keep both' }).click()
  await expect(panel(page).locator('#dialogTitle')).toHaveText('Your connections file'); await expect(rows(page).first()).toContainText('Saved')
  expect((await people(request)).map(p => [p.displayName, p.organisation, p.source]).sort()).toEqual([['Emeka Obi', 'Another Company', 'typed'], ['Emeka Obi', 'Imaginary Studio', 'file']])
  if (process.env.SHOTS) { await page.screenshot({ path: '/tmp/shot-file.png' }); await panel(page).getByRole('button', { name: 'Done' }).click(); await page.screenshot({ path: '/tmp/shot-capture.png', fullPage: false })
    await panel(page).locator('.cw-bring').scrollIntoViewIfNeeded(); await page.screenshot({ path: '/tmp/shot-capture2.png' }) }
})

// 25 December 2026: Samsung Internet has no contact picker (seen on a founder's phone). The row is rightly absent
// there; a line now says where the picker is.
const SAMSUNG = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/31.0 Chrome/148.0.0.0 Mobile Safari/537.36'
const CHROME_ANDROID = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/148.0.0.0 Mobile Safari/537.36'
const hint = (page: Page) => panel(page).locator('.cw-bring-hint')
for (const [name, userAgent, withPicker, says] of [
  ['an Android browser with no picker (Samsung Internet) says to open CueWho in Chrome', SAMSUNG, false, true],
  ['Chrome on Android with its picker shows the row and no such line', CHROME_ANDROID, true, false],
  ['Chrome on Android without a picker is not told to open Chrome', CHROME_ANDROID, false, false],
  ['a computer or an iPhone is not told to open Chrome', '', false, false]] as const) {
  test('where the picker is: ' + name, async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, ...(userAgent ? { userAgent } : {}) }), page = await context.newPage()
    if (withPicker) await picker(page, [])
    await open(page); await capture(page)
    await expect(panel(page).getByRole('button', { name: /Search your connections file/ })).toBeVisible()
    await expect(panel(page).getByRole('button', { name: /Pick from phone contacts/ })).toHaveCount(withPicker ? 1 : 0)
    if (says) await expect(hint(page)).toHaveText('To pick from your phone’s contacts, open CueWho in Chrome.'); else await expect(hint(page)).toHaveCount(0)
    await context.close()
  })
}
