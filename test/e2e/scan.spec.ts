// Release 2A: scan a business card. The card is read on the device; the service never receives a picture or the
// text read from it, only the fields the member confirms. Each test failed before the screens were changed.
import { test, expect, type Page, type APIRequestContext } from '@playwright/test'
const A = '00000000-0000-4000-8000-0000000000a1'
// "Choose photo" opens the device's file picker; the tests give the file straight to the input, so the picker is only acknowledged.
const open = async (page: Page, who = A) => { page.on('filechooser', () => {}); await page.goto('/?as=' + who); await expect(page.locator('#app nav')).toBeVisible() }
const panel = (page: Page) => page.locator('#panel')
const list = async (request: APIRequestContext, path: string) => (await (await request.get('/api/v1' + path + '?limit=500', { headers: { authorization: `Bearer test:${A}:s1` } })).json()).data.items as any[]
const field = (page: Page, name: string) => panel(page).locator(`#cwDraft [name=${name}]`)
const CARD = ['Ngozi Adeyemi', 'Head of Partnerships', 'Harbour Lights Media', '+234 803 555 0142', 'ngozi@harbourlights.example', 'www.harbourlights.example', 'Stories that travel further'].join('\n')

// Photos are switched off for this account, as for every account by default: the scan offers no selfie and keeps no picture.
test.beforeEach(async ({ request }) => { await request.get('/__reset'); await request.get('/__photos?who=A&off=1') })

test('in practice, the sample card is read by the reader shipped with the site', async ({ page }) => {
  const asked: string[] = []
  page.on('request', r => { if (/reader/.test(r.url())) asked.push(new URL(r.url()).pathname) })
  await page.goto('/'); await page.getByRole('button', { name: /practice/i }).click()
  expect(asked).toEqual([]) // nothing of the reader is fetched until Scan is used
  await page.locator('#platCapture').click()
  await panel(page).getByRole('button', { name: 'Try sample card' }).click()
  await expect(field(page, 'name')).toHaveValue('Teni Adebayo', { timeout: 50_000 })
  await expect(field(page, 'email')).toHaveValue('teni@amara.example')
  await expect(field(page, 'phone')).toHaveValue(/\+?234 ?800 ?000 ?0147/)
  expect(asked.filter(p => /^\/reader\.[0-9a-f]{16}\.js$/.test(p))).toHaveLength(1)
  expect(asked.filter(p => /^\/reader-(core|eng)\.[0-9a-f]{16}\.bin$/.test(p))).toHaveLength(2)
})

test('signed in, a card becomes a reviewed contact with how you met; no picture and no card text is sent', async ({ page, request }) => {
  const sent: string[] = []
  page.on('request', r => { if (r.url().includes('/api/v1/') && r.method() !== 'GET') sent.push(r.method() + ' ' + new URL(r.url()).pathname + ' ' + (r.postData() ?? '')) })
  await open(page); await page.locator('#platCapture').click()
  await expect(panel(page)).toContainText('Scan business card')
  await expect(panel(page).getByText(/sample|fictional|this demo|selfie/i)).toHaveCount(0)
  await panel(page).getByRole('button', { name: 'Choose photo' }).first().click()
  await expect(panel(page)).toContainText('CueWho reads the card on this device')
  await expect(panel(page).getByText(/sample|fictional|this demo|selfie|only this browser/i)).toHaveCount(0)
  await panel(page).getByRole('button', { name: 'Paste text' }).click()
  await panel(page).locator('textarea[name=printed]').fill(CARD)
  await panel(page).getByRole('button', { name: 'Fill draft' }).click()
  await expect(field(page, 'name')).toHaveValue('Ngozi Adeyemi')
  await expect(field(page, 'email')).toHaveValue('ngozi@harbourlights.example')
  await expect(field(page, 'website')).toHaveValue(/harbourlights\.example/)
  await expect(panel(page).getByText(/selfie/i)).toHaveCount(0)
  await field(page, 'address').fill('14 Marina Road, Lagos')
  await field(page, 'event').fill('Lagos Creative Forum'); await field(page, 'venue').fill('Eko Hotel'); await field(page, 'conversation').fill('Wants to see the pilot film.')
  await panel(page).locator('#cwDraft input[name=basis]').check()
  await panel(page).getByRole('button', { name: 'Confirm & save' }).click()
  await expect(panel(page)).toContainText('Ngozi Adeyemi'); await expect(panel(page)).toContainText('From a business card')
  await expect(panel(page)).toContainText('How you met'); await expect(panel(page)).toContainText('Lagos Creative Forum'); await expect(panel(page)).toContainText('Wants to see the pilot film.')
  await expect(panel(page)).toContainText('14 Marina Road, Lagos')
  const people = await list(request, '/people'), ngozi = people.find(p => p.displayName === 'Ngozi Adeyemi')
  expect(ngozi).toMatchObject({ source: 'card', email: 'ngozi@harbourlights.example', phoneE164: '+2348035550142', workAddress: '14 Marina Road, Lagos' }); expect(ngozi.website).toContain('harbourlights.example')
  const lines = (await list(request, '/events')).filter(e => e.personId === ngozi.id)
  expect(lines).toHaveLength(1); expect(lines[0]).toMatchObject({ kind: 'met', meeting: { event: 'Lagos Creative Forum', venue: 'Eko Hotel', note: 'Wants to see the pilot film.' } })
  expect((await list(request, '/facts')).filter(f => f.personId === ngozi.id)).toEqual([]) // the meeting note did not become a detail
  expect(sent.length).toBeGreaterThan(0)
  for (const s of sent) { expect(s).not.toMatch(/data:image|base64/); expect(s).not.toContain('Stories that travel further') }
  await page.reload(); await page.locator('#app nav').getByRole('button', { name: /^My network/ }).first().click()
  await page.locator('#main').getByRole('button', { name: /Ngozi Adeyemi/ }).first().click()
  await expect(panel(page)).toContainText('Lagos Creative Forum'); await expect(panel(page)).toContainText('From a business card')
})

test('if the reader cannot be fetched, the member is told and can still type and save', async ({ page, request }) => {
  await page.route(/reader-(core|eng)\./, r => r.abort())
  await open(page); await page.locator('#platCapture').click()
  await panel(page).getByRole('button', { name: 'Choose photo' }).first().click()
  const png = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 900; c.height = 500; const t = c.getContext('2d')!; t.fillStyle = '#fff'; t.fillRect(0, 0, 900, 500); t.fillStyle = '#000'; t.font = '60px sans-serif'; t.fillText('Bola Card', 60, 200); return c.toDataURL('image/png').split(',')[1] })
  await panel(page).locator('#cardFile').setInputFiles({ name: 'card.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') })
  await expect(panel(page)).toContainText('The scanner could not run here', { timeout: 40_000 })
  await field(page, 'name').fill('Bola Typed'); await panel(page).locator('#cwDraft input[name=basis]').check()
  await panel(page).locator('#cwDraft input[name=met]').uncheck()
  await panel(page).getByRole('button', { name: 'Confirm & save' }).click()
  await expect(panel(page)).toContainText('Bola Typed')
  const bola = (await list(request, '/people')).find(p => p.displayName === 'Bola Typed')
  expect(bola.source).toBe('typed') // nothing was read from a card
})

test('a refused file is explained and the next one opens: SVG and a file that is not a picture', async ({ page }) => {
  await open(page); await page.locator('#platCapture').click()
  await panel(page).getByRole('button', { name: 'Choose photo' }).first().click()
  await panel(page).locator('#cardFile').setInputFiles({ name: 'card.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="900" height="500"><script>alert(1)</script></svg>') })
  await expect(panel(page).locator('#cwMessage')).toContainText(/JPG|PNG|photo|image/i)
  await panel(page).locator('#cardFile').setInputFiles({ name: 'card.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('this is not a picture at all') })
  await expect(panel(page).locator('#cwMessage')).toContainText(/JPG|PNG|photo|image|read/i)
  await expect(panel(page).getByRole('button', { name: 'Paste text' })).toBeVisible()
})

test('with no camera, Scan says so and the other ways stay open; no camera stays running', async ({ page }) => {
  await open(page); await page.locator('#platCapture').click()
  await panel(page).getByRole('button', { name: /Scan business card/ }).click()
  await expect(panel(page)).toContainText('Camera unavailable', { timeout: 15_000 })
  await expect(panel(page).getByRole('button', { name: 'Choose photo' })).toBeVisible()
  expect(await page.evaluate(() => Array.from(document.querySelectorAll('video')).filter(v => v.srcObject).length)).toBe(0)
})

test('the first scan says it is fetching the reader (about 3 MB), then reads the card', async ({ page }) => {
  await page.route(/reader-eng\./, async r => { await new Promise(x => setTimeout(x, 2500)); await r.continue() })
  await page.goto('/'); await page.getByRole('button', { name: /practice/i }).click()
  await page.locator('#platCapture').click()
  await panel(page).getByRole('button', { name: 'Try sample card' }).click()
  await expect(panel(page)).toContainText('Getting the card reader')
  await expect(panel(page)).toContainText('about 3 MB')
  await expect(field(page, 'name')).toHaveValue('Teni Adebayo', { timeout: 50_000 })
})
