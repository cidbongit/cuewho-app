// After the independent review of release 2C (25 December 2026). Each test is a fault the review named, written to
// fail on the code as it was reviewed. Signed in as a founder. Every person, company and file is invented.
import { test, expect, type Page } from '@playwright/test'
const A = '00000000-0000-4000-8000-0000000000a1'
const panel = (page: Page) => page.locator('#panel')
const bar = (page: Page) => page.locator('#newVersion')
const open = async (page: Page) => { await page.goto('/?as=' + A); await expect(page.locator('#app nav')).toBeVisible() }
const capture = async (page: Page) => { await page.locator('#platCapture').click(); await expect(panel(page)).toContainText('Type a note') }
const choose = async (page: Page, name: string, body: string) => { await panel(page).locator('input[name=cwConnFile]').setInputFiles({ name, mimeType: 'text/csv', buffer: Buffer.from(body) }) }
const fileScreen = async (page: Page) => { await capture(page); await panel(page).getByRole('button', { name: /Search your connections file/ }).click(); await expect(panel(page).locator('#dialogTitle')).toHaveText('Your connections file') }
const addPerson = async (page: Page) => { await page.goto('/?as=' + A + '#network'); await expect(page.locator('#main h1')).toHaveText('My network'); await page.locator('#main').getByRole('button', { name: 'Add person' }).first().click(); await expect(panel(page).locator('input[name=name]')).toBeVisible() }
const rows = (page: Page) => panel(page).locator('#cwConnList button')
const held = (page: Page) => page.evaluate(() => (window as any).__cwConnRows?.())
const publish = (page: Page, name: string) => page.route(u => u.pathname === '/' && !u.search, async route => {
  if (route.request().resourceType() !== 'fetch') return route.continue()
  const real = await (await route.fetch()).text()
  await route.fulfill({ status: 200, contentType: 'text/html', body: real.replace(/app\.[0-9a-f]{16}\.js/, name) })
})
const newer = async (page: Page) => { await publish(page, 'app.0123456789abcdef.js'); await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await expect(bar(page)).toBeVisible() }
const NAMES = ['First Name,Last Name,URL,Connected On', 'Ada,Obi,https://www.linkedin.example/in/ada-obi,12 Mar 2024', 'Bola,Sani,https://www.linkedin.example/in/bola-sani,03 Jan 2023',
  ...Array.from({ length: 70 }, (_, i) => `Guest${i},Okoro,https://www.linkedin.example/in/g${i},05 Mar 2025`)].join('\n')
const FULL = ['First Name,Last Name,URL,Email Address,Company,Position,Connected On', 'Ngozi,Eze,,,Cancer Research Example,Mental Health Nurse,12 Dec 2024', 'Aisha,Bello,,,Practice Ventures,Partner,03 Jan 2025'].join('\n')

test.use({ viewport: { width: 390, height: 844 } })
test.beforeEach(async ({ request }) => { await request.get('/__reset') })

test('a names-only connections file: the screen says so and does not promise a search by company or role', async ({ page }) => {
  await open(page); await fileScreen(page)
  await expect(panel(page)).toContainText('It arrives as a ZIP: open the ZIP and choose Connections.csv'); await expect(panel(page)).not.toContainText('tick Connections')
  await choose(page, 'Connections.csv', NAMES)
  await expect(panel(page).locator('#cwConnCount')).toContainText('72 people in this file.')
  await expect(panel(page).locator('#cwConnCount')).toContainText('This file holds names only, so you can search by name.')
  await expect(panel(page).locator('input[name=cq]')).toHaveAttribute('placeholder', 'Name')
  await expect(panel(page)).not.toContainText('No company or role in the file'); await expect(panel(page)).not.toContainText('job title')
  await expect(panel(page).locator('#cwConnMore')).toContainText('Type a name to narrow it down.')
  await expect(panel(page)).toContainText('A name is not evidence that someone can help.')
  await panel(page).locator('input[name=cq]').fill('bola'); await expect(rows(page)).toHaveCount(1); await rows(page).first().click()
  await expect(panel(page).locator('input[name=name]')).toHaveValue('Bola Sani')
})
test('a file with companies and roles keeps the fuller wording', async ({ page }) => {
  await open(page); await fileScreen(page); await choose(page, 'Connections.csv', FULL)
  await expect(panel(page).locator('input[name=cq]')).toHaveAttribute('placeholder', 'Name, company or role')
  await expect(panel(page).locator('#cwConnCount')).not.toContainText('names only')
  await expect(panel(page)).toContainText('A name and a job title are not evidence that someone can help.')
})

test('a zip is refused with what to do about it: open it and choose Connections.csv inside', async ({ page }) => {
  await open(page); await fileScreen(page)
  await panel(page).locator('input[name=cwConnFile]').setInputFiles({ name: 'Basic_LinkedInDataExport.zip', mimeType: 'application/zip', buffer: Buffer.from([0x50, 0x4b, 3, 4, 20, 0, 0, 0, 8, 0]) })
  await expect(panel(page).locator('#error')).toContainText('This is the ZIP that LinkedIn sends. Open the ZIP and choose the file called Connections.csv inside it.')
})

test('a row whose company or role holds a word the sensitive-details rule watches for can still be opened as a draft', async ({ page }) => {
  await open(page); await fileScreen(page); await choose(page, 'Connections.csv', FULL)
  await rows(page).filter({ hasText: 'Ngozi Eze' }).click()
  await expect(panel(page).locator('#dialogTitle')).toHaveText('Add person'); await expect(panel(page).locator('input[name=name]')).toHaveValue('Ngozi Eze')
  await expect(panel(page).locator('input[name=org]')).toHaveValue('Cancer Research Example')                        // there to be edited; Save still runs the rule
})

test('the file is dropped on every way out of the screen: Done, the X on a draft, and signing out', async ({ page }) => {
  await open(page)
  await fileScreen(page); await choose(page, 'Connections.csv', NAMES); await expect(rows(page).first()).toBeVisible(); expect(await held(page)).toBe(72)
  await panel(page).getByRole('button', { name: 'Done' }).click(); await expect(panel(page).locator('#cwConnList')).toHaveCount(0); expect(await held(page)).toBe(0)
  await panel(page).getByRole('button', { name: /Search your connections file/ }).click(); await choose(page, 'Connections.csv', NAMES); await expect(rows(page).first()).toBeVisible(); expect(await held(page)).toBe(72)
  await rows(page).first().click(); await expect(panel(page).locator('#dialogTitle')).toHaveText('Add person')
  await panel(page).getByRole('button', { name: 'Close' }).click()                                                    // nothing typed in the draft: every form closes
  await expect(panel(page)).toBeHidden(); expect(await held(page)).toBe(0)
  await fileScreen(page); await choose(page, 'Connections.csv', NAMES); await expect(rows(page).first()).toBeVisible(); expect(await held(page)).toBe(72)
  await page.evaluate(() => (window as any).__cwLock?.()); await expect(panel(page)).toBeHidden(); expect(await held(page)).toBe(0)   // as signing out or the idle lock does
  expect(await page.evaluate(async () => [Object.keys(localStorage).length + Object.keys(sessionStorage).length, (await indexedDB.databases?.() ?? []).length, (await caches.keys()).length])).toEqual([0, 0, 0])
})

test('the new-version bar does not sit on a form’s Save and Cancel', async ({ page }) => {
  await addPerson(page)
  await expect(panel(page).locator('input[name=name]')).toBeVisible()
  await newer(page)
  await panel(page).evaluate(el => { el.scrollTop = el.scrollHeight })
  const save = panel(page).locator('.actions button').last(); await expect(save).toBeVisible()
  if (process.env.SHOTS) await page.screenshot({ path: '/tmp/shot-bar-form.png' })
  const b = (await bar(page).boundingBox())!, s = (await save.boundingBox())!, c = (await panel(page).locator('.actions button').first().boundingBox())!
  const clear = (x: typeof s) => x.y + x.height <= b.y + 1 || x.y >= b.y + b.height - 1
  expect([clear(s), clear(c)]).toEqual([true, true])
  await save.click({ trial: true })                                                                                   // and can be pressed
})

test('Reload from the bar asks first when a form holds typing, and goes straight ahead when nothing would be lost', async ({ page }) => {
  await addPerson(page)
  await panel(page).locator('input[name=name]').fill('Half Typed'); await newer(page); await page.unrouteAll()
  let loads = 0; page.on('load', () => { loads++ })
  await bar(page).getByRole('button', { name: 'Reload' }).click()
  await expect(bar(page)).toContainText('What you have typed will be lost.'); expect(loads).toBe(0)
  if (process.env.SHOTS) await page.screenshot({ path: '/tmp/shot-bar-ask.png' })
  const ask = (await bar(page).boundingBox())!; expect(ask.x).toBeGreaterThanOrEqual(0); expect(ask.x + ask.width).toBeLessThanOrEqual(390)
  for (const name of ['Not now', 'Reload anyway']) expect((await bar(page).getByRole('button', { name }).boundingBox())!.height).toBeGreaterThanOrEqual(36)
  await expect(panel(page).locator('input[name=name]')).toHaveValue('Half Typed')
  await bar(page).getByRole('button', { name: 'Not now' }).click()
  await expect(bar(page)).toContainText('A new version of CueWho is available.'); await expect(panel(page).locator('input[name=name]')).toHaveValue('Half Typed')
  await bar(page).getByRole('button', { name: 'Reload' }).click()
  await Promise.all([page.waitForEvent('load'), bar(page).getByRole('button', { name: 'Reload anyway' }).click()])
  await expect(page.locator('#app nav')).toBeVisible()
})
test('with a connections file loaded, Reload from the bar asks first', async ({ page }) => {
  await open(page); await fileScreen(page); await choose(page, 'Connections.csv', NAMES); await expect(rows(page).first()).toBeVisible()
  await newer(page); await page.unrouteAll()
  await bar(page).getByRole('button', { name: 'Reload' }).click()
  await expect(bar(page)).toContainText('The file you chose will have to be chosen again.')
})
