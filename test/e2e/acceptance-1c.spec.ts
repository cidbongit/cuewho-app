// The acceptance cases release 1B left part-run, run signed in: A06 (same question twice), A07 (map view, keyboard,
// second device), A08 with E18 (drafts, copy, clipboard refused; nothing is recorded as sent).
import { test, expect, type Page, type APIRequestContext } from '@playwright/test'
const A = '00000000-0000-4000-8000-0000000000a1'
const QUESTION = 'Who can advise on mentoring, EV charging and safeguarding?'
const open = async (page: Page, session = 's1') => { await page.goto(`/?as=${A}&session=${session}`); await expect(page.locator('#app nav')).toBeVisible() }
const tab = (page: Page, name: string) => page.locator('#app nav').getByRole('button', { name: new RegExp('^' + name) }).first().click()
const panel = (page: Page) => page.locator('#panel')
const main = (page: Page) => page.locator('#main')
const calls = (page: Page) => page.locator('ol.callgrid > li')
const names = async (page: Page) => (await calls(page).locator('.bio strong').allInnerTexts()).map(t => t.trim())
const ask = async (page: Page) => {
  await tab(page, 'Discover'); await page.locator('#brief').fill(QUESTION); await page.getByRole('button', { name: 'Find my three' }).click()
  await panel(page).getByRole('button', { name: 'Show my calls' }).click(); await expect(main(page).locator('h1')).toHaveText('First Three Calls')
}
const list = async (request: APIRequestContext, path: string) => (await (await request.get('/api/v1' + path + '?limit=500', { headers: { authorization: `Bearer test:${A}:s1` } })).json()).data.items as any[]
const mapNames = async (page: Page) => (await main(page).locator('.routeMap ol > li').allInnerTexts()).map(t => t.replace(/\s+/g, ' ').trim().replace(/^(\d\. [^·]+?)(?: [A-Z].*)?$/, '$1'))

test.beforeEach(async ({ request }) => { await request.get('/__reset'); await request.get('/__seed?who=A') })

test('A06 the same confirmed question asked twice gives the same people in the same order, for the same reasons', async ({ page, request }) => {
  await open(page); await ask(page)
  const first = await names(page), why1 = await calls(page).locator('.bio').allInnerTexts()
  expect(first.length).toBe(3); await expect(main(page).locator('ol.callgrid > li:empty')).toHaveCount(0)
  await ask(page)
  expect(await names(page)).toEqual(first); expect(await calls(page).locator('.bio').allInnerTexts()).toEqual(why1)
  const stored = await list(request, '/requests')
  expect(stored.length).toBe(2)
  const order = (r: any) => r.cards.filter((c: any) => c.slot).sort((x: any, y: any) => x.slot - y.slot).map((c: any) => [c.personId, c.basis.refs])
  const full = await Promise.all(stored.map(async r => (await (await request.get('/api/v1/requests/' + r.id, { headers: { authorization: `Bearer test:${A}:s1` } })).json()).data))
  expect(order(full[0])).toEqual(order(full[1])) // the same people, in the same order, citing the same evidence
})

test('A07 the map shows the same three in the same order, works from the keyboard alone, and is the same on another device after a replacement', async ({ page, browser }) => {
  await open(page); await ask(page)
  await calls(page).nth(2).getByRole('button', { name: 'Replace' }).click(); await panel(page).locator('.rowbtn', { hasText: 'Ifeoma Eze' }).click()
  await expect(calls(page).nth(2)).toContainText('Ifeoma Eze'); await expect(calls(page)).toHaveCount(3) // slot three replaced, no fourth card
  const order = await names(page); expect(order.slice(0, 2)).toEqual(['Hadiza Lawal', 'Chidi Okeke'])   // the other two did not move
  // keyboard only: reach the Map chip, open it, reach the first entry and open it
  await main(page).getByRole('button', { name: 'Cards' }).focus(); await page.keyboard.press('Tab')
  await expect(main(page).getByRole('button', { name: 'Map' })).toBeFocused(); await page.keyboard.press('Enter')
  await expect(main(page).locator('.routeMap')).toBeVisible()
  const entries = main(page).locator('.routeMap ol > li'); await expect(entries).toHaveCount(3)
  for (let i = 0; i < 3; i++) await expect(entries.nth(i)).toContainText(`${i + 1}. ${order[i]}`)
  const firstEntry = entries.nth(0).getByRole('button').first(); await firstEntry.focus(); await page.keyboard.press('Enter')
  await expect(panel(page)).toBeVisible(); await expect(panel(page)).toContainText(order[0])
  await page.keyboard.press('Escape'); await expect(panel(page)).toBeHidden()
  // another device shows the last saved order, and identical map entries
  const here = await entries.allInnerTexts()
  const other = await browser.newPage(); await open(other, 's2'); await main(other).locator('.history').first().click()
  expect(await names(other)).toEqual(order)
  await main(other).getByRole('button', { name: 'Map' }).click()
  expect(await main(other).locator('.routeMap ol > li').allInnerTexts()).toEqual(here)
  await other.close()
})

test('A08 and E18 save, prepare, edit both drafts and copy: the text is kept, and nothing is recorded as sent, done or said', async ({ page, request, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await open(page); await ask(page)
  const before = { events: (await list(request, '/events')).length, tasks: (await list(request, '/tasks')).map(t => [t.id, t.status]).sort() }
  await calls(page).nth(1).getByRole('button', { name: 'Save call' }).click(); await expect(page.locator('#toast')).toContainText(/Saved/)
  await calls(page).nth(1).getByRole('button', { name: 'View call brief' }).click()
  await panel(page).getByRole('button', { name: 'WhatsApp' }).click(); await expect(page.locator('#dialogTitle')).toHaveText('Draft message')
  await expect(panel(page).getByRole('button', { name: /^Send/ })).toHaveCount(0) // there is no send action anywhere on the draft
  const wa = 'Hi Chidi,\n\nCould we talk about depot charging on Friday?'
  await panel(page).locator('textarea[name=body]').fill(wa)
  await panel(page).getByRole('button', { name: 'Email', exact: true }).click()
  await panel(page).locator('input[name=subject]').fill('Depot charging'); await panel(page).locator('textarea[name=body]').fill('Dear Chidi,\n\nMay I ask your advice on depot charging?')
  await panel(page).getByRole('button', { name: 'WhatsApp', exact: true }).click()
  await expect(panel(page).locator('textarea[name=body]')).toHaveValue(wa) // switching channels loses nothing
  await panel(page).getByRole('button', { name: 'Preview' }).click()
  await expect(panel(page)).toContainText('No message will be sent'); await expect(panel(page).locator('textarea[name=preview]')).toHaveValue(wa)
  await panel(page).getByRole('button', { name: 'Copy message' }).click()
  await expect(page.locator('#toast')).toContainText('Copied · Nothing sent')
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(wa)
  // the clipboard refused (E18): a selectable preview and a manual copy, and nothing else changes
  await page.evaluate(() => { navigator.clipboard.writeText = () => Promise.reject(new Error('denied')) })
  await panel(page).getByRole('button', { name: 'Preview' }).click(); await panel(page).getByRole('button', { name: 'Copy message' }).click()
  await expect(panel(page).locator('#error')).toContainText('Select the text and use your device’s Copy command')
  expect(await page.evaluate(() => { const t = document.querySelector('textarea[name=preview]') as HTMLTextAreaElement; return t.value.slice(t.selectionStart, t.selectionEnd) })).toBe(wa)
  expect(page.url()).not.toMatch(/Chidi|depot|charging/i) // nothing private in the address
  // after a reload both drafts and the bookmark are still there; no interaction, no promise change
  await page.reload(); await expect(main(page).locator('h1')).toHaveText('First Three Calls')
  await calls(page).nth(1).getByRole('button', { name: 'View call brief' }).click(); await panel(page).getByRole('button', { name: 'WhatsApp' }).click()
  await expect(panel(page).locator('textarea[name=body]')).toHaveValue(wa)
  await panel(page).getByRole('button', { name: 'Email', exact: true }).click(); await expect(panel(page).locator('input[name=subject]')).toHaveValue('Depot charging')
  expect((await list(request, '/events')).length).toBe(before.events)
  expect((await list(request, '/tasks')).map(t => [t.id, t.status]).sort()).toEqual(before.tasks)
  const stored = (await (await request.get('/api/v1/requests/' + (await list(request, '/requests'))[0].id, { headers: { authorization: `Bearer test:${A}:s1` } })).json()).data
  expect(stored.cards.filter((c: any) => c.saved).length).toBe(1)
})
