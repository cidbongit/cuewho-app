// Release 1B in the browser, signed in: ask, confirm, results, change the shortlist, prepare, draft, review.
// Founder A's account holds demo 1.1's practice network; founder B's is empty.
import { test, expect, type Page } from '@playwright/test'
const A = '00000000-0000-4000-8000-0000000000a1', B = '00000000-0000-4000-8000-0000000000b1'
const QUESTION = 'Who can advise on mentoring, EV charging and safeguarding?'

const watch = (page: Page) => { const errors: string[] = []; page.on('pageerror', e => errors.push(e.message)); page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|ERR_EMPTY_RESPONSE|ERR_CONNECTION/.test(m.text())) errors.push(m.text()) }); return errors }
const open = async (page: Page, who: string) => { await page.goto('/?as=' + who); await expect(page.locator('#app nav')).toBeVisible() }
const tab = (page: Page, name: string) => page.locator('#app nav').getByRole('button', { name: new RegExp('^' + name) }).first().click()
const panel = (page: Page) => page.locator('#panel')
const main = (page: Page) => page.locator('#main')
const shut = async (page: Page) => { for (let i = 0; i < 4 && await panel(page).isVisible(); i++) { await page.keyboard.press('Escape'); await page.waitForTimeout(150) } await expect(panel(page)).toBeHidden() }
const calls = (page: Page) => page.locator('ol.callgrid > li')
const names = async (page: Page) => (await calls(page).locator('.bio strong').allInnerTexts()).map(t => t.trim())
async function ask(page: Page, q: string, confirm = true) {
  await page.locator('#brief').fill(q); await page.getByRole('button', { name: 'Find my three' }).click()
  await expect(page.locator('#dialogTitle')).toHaveText('Confirm what you need')
  if (confirm) { await panel(page).getByRole('button', { name: 'Show my calls' }).click(); await expect(main(page).locator('h1')).toHaveText('First Three Calls') }
}

test.beforeEach(async ({ request }) => { await request.get('/__reset'); await request.get('/__seed?who=A') })

test('signed in, Discover, Projects and Saved are open and nothing from practice is offered', async ({ page }) => {
  const errors = watch(page)
  await open(page, A)
  await expect(page.locator('#app nav')).toContainText('Projects'); await expect(page.locator('#app nav')).toContainText('Saved')
  await expect(page.locator('#brief')).toBeVisible()
  await expect(main(page)).not.toContainText('Search opens in the next release')
  await expect(main(page)).not.toContainText('Compare three asks'); await expect(main(page)).not.toContainText('zobo story')
  await expect(page.getByText('Practice mode')).toHaveCount(0)
  expect(errors).toEqual([])
})

test('a question is confirmed, answered by the service, changed, prepared, drafted and reviewed, and all of it survives a reload', async ({ page }) => {
  const errors = watch(page)
  await open(page, A)
  await ask(page, QUESTION)
  expect(await names(page)).toEqual(['Hadiza Lawal', 'Chidi Okeke', 'Tunde Afolayan'])
  await expect(main(page)).toContainText('Revision 1')
  // Why this person: the evidence the service recorded
  await calls(page).nth(1).getByRole('button', { name: 'Why this person?' }).click()
  await expect(panel(page)).toContainText('Chidi Okeke'); await panel(page).getByRole('button', { name: 'Close' }).click()
  // Replace the third call with the one other eligible person
  await calls(page).nth(2).getByRole('button', { name: 'Replace' }).click()
  await panel(page).locator('.rowbtn', { hasText: 'Ifeoma Eze' }).click()
  await expect(calls(page).nth(2)).toContainText('Ifeoma Eze')
  // Dismiss the first call, then undo
  await calls(page).nth(0).getByRole('button', { name: /Rate|Review suggestion|Feedback/ }).click()
  await panel(page).getByRole('button', { name: 'Dismiss call' }).click()
  await expect(calls(page)).toHaveCount(2)
  await main(page).getByRole('button', { name: 'Undo' }).click()
  await expect(calls(page)).toHaveCount(3)
  expect(await names(page)).toEqual(['Hadiza Lawal', 'Chidi Okeke', 'Ifeoma Eze'])
  // Save a call, open its brief, write a WhatsApp draft
  await calls(page).nth(1).getByRole('button', { name: 'Save call' }).click()
  await calls(page).nth(1).getByRole('button', { name: 'View call brief' }).click()
  await expect(page.locator('#dialogTitle')).toHaveText('Call brief')
  await panel(page).getByRole('button', { name: 'WhatsApp' }).click()
  await expect(page.locator('#dialogTitle')).toHaveText('Draft message')
  await panel(page).locator('textarea[name=body]').fill('Hi Chidi,\n\nCould we talk about depot charging on Friday?')
  await panel(page).getByRole('button', { name: 'Save draft' }).click()
  await expect(page.locator('#toast')).toContainText(/saved/i)
  await shut(page)
  // The two review answers
  await main(page).locator('.rate').first().getByRole('button', { name: 'Yes' }).click()
  await expect(main(page)).toContainText('Did it name someone useful you had missed?')
  await main(page).locator('.rate').nth(1).getByRole('button', { name: 'No' }).click()
  // Reload: everything is still there, from the service
  await page.reload(); await expect(page.locator('#app nav')).toBeVisible()
  await expect(main(page).locator('h1')).toHaveText('First Three Calls') // a reload returns to the page the member was on
  await tab(page, 'Discover'); await expect(main(page)).toContainText('Recent call plans')
  await main(page).locator('.history').first().click()
  await expect(main(page).locator('h1')).toHaveText('First Three Calls')
  expect(await names(page)).toEqual(['Hadiza Lawal', 'Chidi Okeke', 'Ifeoma Eze'])
  await expect(main(page).locator('.rate').first().locator('.chip.selected')).toHaveText('Yes')
  await expect(main(page).locator('.rate').nth(1).locator('.chip.selected')).toHaveText('No')
  await calls(page).nth(1).getByRole('button', { name: 'View call brief' }).click()
  await panel(page).getByRole('button', { name: 'WhatsApp' }).click()
  await expect(panel(page).locator('textarea[name=body]')).toHaveValue('Hi Chidi,\n\nCould we talk about depot charging on Friday?')
  await shut(page)
  await tab(page, 'Saved'); await expect(main(page)).toContainText('Chidi Okeke'); await expect(main(page)).not.toContainText('Hadiza Lawal')
  expect(errors).toEqual([])
})

test('the other founder sees none of it', async ({ page, browser }) => {
  await open(page, A); await ask(page, QUESTION)
  const other = await browser.newPage(); await open(other, B)
  await expect(main(other)).toContainText('Ready for your first question'); await expect(main(other)).not.toContainText('mentoring')
  await tab(other, 'Projects'); await expect(main(other)).not.toContainText('SheCode.ai')
  await tab(other, 'Saved'); await expect(main(other)).toContainText('No saved calls')
  await other.close()
})

test('a question the rules cannot read asks for clarification and stores nothing', async ({ page }) => {
  await open(page, A)
  await page.locator('#brief').fill('Who do I know in retail?'); await page.getByRole('button', { name: 'Find my three' }).click()
  await expect(page.locator('#dialogTitle')).not.toHaveText('Confirm what you need')
  await page.keyboard.press('Escape'); await page.reload(); await expect(page.locator('#app nav')).toBeVisible()
  await expect(main(page)).toContainText('Ready for your first question')
})

test('funding is searched on its own and a mentor is never offered as a funder', async ({ page }) => {
  await open(page, A)
  await ask(page, 'Who could sponsor our next SheCode.ai pilot?')
  await expect(calls(page)).toHaveCount(0)
  await expect(main(page)).toContainText('No supported match for Confirmed funding')
})

test('a health topic is allowed in a question; a phrase about a person’s faith is not', async ({ page }) => {
  await open(page, A)
  await ask(page, 'Who can advise on mentoring for our sickle cell awareness campaign?')
  await expect(main(page).locator('.quote').first()).toContainText('sickle cell')
  await tab(page, 'Discover')
  await ask(page, 'Who can advise on mentoring? Tunde is a Muslim.', false)
  await panel(page).getByRole('button', { name: 'Show my calls' }).click()
  await expect(panel(page).locator('#error')).toContainText(/faith detail about a person/)
})

test('the unaided list is optional, private to the question, and marks who was new', async ({ page }) => {
  await open(page, A)
  await ask(page, QUESTION, false)
  await panel(page).locator('summary', { hasText: 'Who would you have called anyway?' }).click()
  await panel(page).getByRole('checkbox', { name: 'Chidi Okeke' }).check()
  await panel(page).getByRole('button', { name: 'Show my calls' }).click()
  await expect(main(page).locator('h1')).toHaveText('First Three Calls')
  await expect(calls(page).nth(1)).not.toContainText('Not on your list')
  await expect(calls(page).nth(0)).toContainText('Not on your list')
  await page.reload(); await expect(page.locator('#app nav')).toBeVisible(); await tab(page, 'Discover'); await main(page).locator('.history').first().click()
  await expect(calls(page).nth(0)).toContainText('Not on your list'); await expect(calls(page).nth(1)).not.toContainText('Not on your list')
})

test('a project is created from Discover, the question sits under it, and it can be archived', async ({ page }) => {
  await open(page, A)
  await main(page).getByRole('button', { name: /Choose project/ }).click()
  await panel(page).getByRole('button', { name: 'New project' }).click()
  await panel(page).locator('input[name=name]').fill('Depot pilot'); await panel(page).getByRole('button', { name: 'Save project' }).click()
  await expect(main(page).locator('.choose')).toContainText('Depot pilot')
  await ask(page, QUESTION)
  await expect(main(page).locator('.resulthead')).toContainText('Depot pilot')
  await page.reload(); await expect(page.locator('#app nav')).toBeVisible()
  await tab(page, 'Projects'); await expect(main(page)).toContainText('Depot pilot')
})

test('when evidence behind a shortlist is edited it reads as out of date and offers a rerun', async ({ page, request }) => {
  await open(page, A); await ask(page, QUESTION)
  await tab(page, 'My network'); await main(page).getByText('Chidi Okeke').first().click()
  await panel(page).locator('.box', { hasText: /charging/i }).first().getByRole('button', { name: 'Edit', exact: true }).click()
  await expect(page.locator('#dialogTitle')).toHaveText('Edit detail')
  const body = panel(page).locator('textarea[name=body]'); await body.fill((await body.inputValue()) + ' Updated.')
  await panel(page).getByRole('button', { name: 'Save detail' }).click()
  await expect(page.locator('#dialogTitle')).not.toHaveText('Edit detail')
  await page.reload(); await expect(page.locator('#app nav')).toBeVisible()
  await tab(page, 'Discover'); await main(page).locator('.history').first().click()
  await expect(main(page)).toContainText('Evidence changed'); await expect(main(page).getByRole('button', { name: 'Review and rerun' })).toBeVisible()
})

test('a shortlist changed on another device is not silently overwritten', async ({ page, browser }) => {
  await open(page, A); await ask(page, QUESTION)
  const other = await browser.newPage(); await open(other, A); await main(other).locator('.history').first().click()
  await calls(other).nth(0).getByRole('button', { name: 'Save call' }).click(); await expect(other.locator('#toast')).toContainText(/Saved/)
  await calls(page).nth(1).getByRole('button', { name: 'Save call' }).click()
  await expect(page.locator('#toast')).toContainText(/changed/i)
  await other.close()
})

test('an introduction card drafts a message to the person who can introduce, with no permission steps', async ({ page }) => {
  const errors = watch(page)
  await open(page, A)
  await ask(page, 'Who can introduce me to someone in EV charging?')
  await expect(calls(page)).toHaveCount(1); expect(await names(page)).toEqual(['Kemi Adebiyi'])
  await expect(calls(page).first()).toContainText('The introduction is theirs to offer.')
  await calls(page).first().getByRole('button', { name: 'Review introduction' }).click()
  await expect(page.locator('#dialogTitle')).toHaveText('Call brief')
  await expect(panel(page)).not.toContainText('Review permissions'); await expect(panel(page)).toContainText('Chidi Okeke')
  await panel(page).getByRole('button', { name: 'WhatsApp' }).click()
  await expect(page.locator('#dialogTitle')).toHaveText('Draft message')
  await expect(panel(page).locator('textarea[name=body]')).toHaveValue(/^Hi Kemi,/)
  await panel(page).getByRole('button', { name: 'Save draft' }).click(); await expect(page.locator('#toast')).toContainText('Draft saved')
  await shut(page); await page.reload(); await expect(page.locator('#app nav')).toBeVisible(); await tab(page, 'Discover'); await main(page).locator('.history').first().click()
  await calls(page).first().getByRole('button', { name: 'Review introduction' }).click(); await panel(page).getByRole('button', { name: 'WhatsApp' }).click()
  await expect(panel(page).locator('textarea[name=body]')).toHaveValue(/^Hi Kemi,/)
  await expect(panel(page).getByRole('button', { name: 'Reload saved' })).toBeVisible()
  expect(errors).toEqual([])
})

// Release 1C brought the delete controls back; they are tested in erase.spec.ts.

test('when the question cannot be saved it stays on screen, and sending it again makes one shortlist', async ({ page }) => {
  await open(page, A); await ask(page, QUESTION, false)
  // the service receives and stores the question, but no answer comes back, however often the screen retries
  await page.route('**/api/v1/requests', async route => { if (route.request().method() !== 'POST') return route.continue(); await route.fetch(); await route.abort() })
  await panel(page).getByRole('button', { name: 'Show my calls' }).click()
  await expect(panel(page).locator('#error')).toBeVisible(); await expect(page.locator('#dialogTitle')).toHaveText('Confirm what you need')
  await page.unroute('**/api/v1/requests')
  await shut(page); await expect(page.locator('#brief')).toHaveValue(QUESTION) // closing the form does not lose the question
  await page.getByRole('button', { name: 'Find my three' }).click(); await expect(page.locator('#dialogTitle')).toHaveText('Confirm what you need')
  await expect(panel(page).locator('.quote').first()).toContainText('mentoring, EV charging and safeguarding')
  await panel(page).getByRole('button', { name: 'Show my calls' }).click()
  await expect(main(page).locator('h1')).toHaveText('First Three Calls'); expect(await names(page)).toEqual(['Hadiza Lawal', 'Chidi Okeke', 'Tunde Afolayan'])
  await tab(page, 'Projects'); await main(page).getByRole('button', { name: 'History' }).click()
  await expect(main(page).locator('.history')).toHaveCount(1)
})

test('marking a call prepared and rating it are kept', async ({ page }) => {
  await open(page, A); await ask(page, QUESTION)
  await calls(page).nth(0).getByRole('button', { name: 'View call brief' }).click()
  await panel(page).getByRole('button', { name: 'Mark prepared' }).click(); await expect(panel(page).getByRole('button', { name: 'Prepared' })).toBeVisible()
  await panel(page).getByRole('button', { name: 'Rate call' }).click(); await panel(page).getByRole('button', { name: 'Not sure' }).click()
  await shut(page); await page.reload(); await expect(page.locator('#app nav')).toBeVisible(); await tab(page, 'Discover'); await main(page).locator('.history').first().click()
  await expect(calls(page).nth(0)).toContainText('Prepared')
  await calls(page).nth(0).getByRole('button', { name: /Rate or dismiss/ }).click(); await expect(panel(page).locator('.chip.selected')).toHaveText('Not sure')
})

test('a rerun makes revision 2 of the same question', async ({ page }) => {
  await open(page, A); await ask(page, QUESTION)
  await main(page).getByRole('button', { name: 'Rerun' }).click(); await panel(page).getByRole('button', { name: 'Show my calls' }).click()
  await expect(main(page)).toContainText('Revision 2')
  await page.reload(); await expect(page.locator('#app nav')).toBeVisible()
  await tab(page, 'Projects'); await main(page).getByRole('button', { name: 'History' }).click()
  await expect(main(page).locator('.history')).toHaveCount(2); await expect(main(page)).toContainText('v2'); await expect(main(page)).toContainText('v1')
})

// From the independent review of release 1B.
test('a device still showing a shortlist learns it is out of date when it tries a change, and a saved call can still be removed', async ({ page, browser }) => {
  await open(page, A); await ask(page, QUESTION)
  await calls(page).nth(1).getByRole('button', { name: 'Save call' }).click(); await expect(page.locator('#toast')).toContainText(/Saved/)
  // the evidence is corrected on another device
  const other = await browser.newPage(); await open(other, A)
  await tab(other, 'My network'); await main(other).getByText('Chidi Okeke').first().click()
  await panel(other).locator('.box', { hasText: /charging/i }).first().getByRole('button', { name: 'Edit', exact: true }).click()
  const body = panel(other).locator('textarea[name=body]'); await body.fill((await body.inputValue()) + ' Corrected.')
  await panel(other).getByRole('button', { name: 'Save detail' }).click(); await expect(other.locator('#dialogTitle')).not.toHaveText('Edit detail'); await other.close()
  // this device has not reloaded
  await expect(calls(page)).toHaveCount(3)
  await calls(page).nth(0).getByRole('button', { name: 'Save call' }).click()
  await expect(page.locator('#toast')).toContainText('The evidence has changed. Run the question again.')
  await expect(main(page)).toContainText('Evidence changed'); await expect(calls(page)).toHaveCount(0)
  await expect(main(page).getByRole('button', { name: 'Review and rerun' })).toBeVisible()
  await tab(page, 'Saved'); await expect(main(page)).toContainText('Chidi Okeke'); await expect(main(page)).toContainText('Evidence changed. Rerun this brief.')
  await main(page).getByRole('button', { name: 'Remove from saved' }).click()
  await expect(main(page)).toContainText('No saved calls')
  await page.reload(); await expect(page.locator('#app nav')).toBeVisible(); await tab(page, 'Saved'); await expect(main(page)).toContainText('No saved calls')
})

// Felix, 23 December 2026: the review section under a shortlist was too loud.
test('the two review questions sit quietly under the shortlist: plain text, small Yes and No, no icons or helper lines', async ({ page }) => {
  await open(page, A); await ask(page, QUESTION)
  const review = main(page).locator('.review'), lines = review.locator('.rate')
  await expect(lines).toHaveCount(2)
  await expect(lines.nth(0)).toContainText('Was this shortlist useful?'); await expect(lines.nth(1)).toContainText('Did it name someone useful you had missed?')
  await expect(review.locator('svg')).toHaveCount(0)
  await expect(review).not.toContainText('Think about whether'); await expect(review).not.toContainText('would not have thought to call')
  const look = await lines.nth(0).evaluate(el => { const q = el.querySelector('.ask')!, b = el.querySelector('button')!, s = getComputedStyle(q)
    return { weight: Number(s.fontWeight), size: parseFloat(s.fontSize), button: b.getBoundingClientRect().height, rule: getComputedStyle(el.parentElement!).borderTopWidth } })
  expect(look.weight).toBeLessThanOrEqual(400); expect(look.size).toBeLessThan(15.5); expect(look.button).toBeLessThanOrEqual(34); expect(look.rule).toBe('1px')
  await lines.nth(0).getByRole('button', { name: 'Yes' }).click()
  await expect(lines.nth(0).locator('.chip.selected')).toHaveText('Yes'); await expect(review).not.toContainText('You chose')
})

// Release 1C, from the 1B review.
test('a shortlist left open is read again when the member comes back to the tab: out of date shows without a reload', async ({ page, request }) => {
  await open(page, A); await ask(page, QUESTION); await expect(main(page)).not.toContainText('Evidence changed')
  // on another device, a detail the shortlist used is corrected
  const auth = { authorization: `Bearer test:${A}:s2` }
  const facts = (await (await request.get('/api/v1/facts?limit=500', { headers: auth })).json()).data.items
  const used = facts.find((f: any) => /charging/i.test(f.body))
  const r = await request.patch('/api/v1/facts/' + used.id, { headers: { ...auth, 'if-match': `"${used.version}"`, 'idempotency-key': crypto.randomUUID(), 'content-type': 'application/json' }, data: { body: used.body + ' Updated.' } })
  expect(r.status()).toBe(200)
  await expect(main(page)).not.toContainText('Evidence changed') // nothing has told this tab yet
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await expect(main(page)).toContainText('Evidence changed'); await expect(main(page).getByRole('button', { name: 'Review and rerun' })).toBeVisible()
})
test('a shortlist deleted on another device is gone when the member comes back to the tab', async ({ page, request }) => {
  await open(page, A); await ask(page, QUESTION)
  const auth = { authorization: `Bearer test:${A}:s2` }
  const id = (await (await request.get('/api/v1/requests?limit=500', { headers: auth })).json()).data.items[0].id
  expect((await request.post('/api/v1/erase', { headers: { ...auth, 'idempotency-key': crypto.randomUUID(), 'content-type': 'application/json' }, data: { kind: 'request', id } })).status()).toBe(200)
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await expect(page.locator('#brief')).toBeVisible(); await expect(main(page).locator('.history')).toHaveCount(0)
})
test('a project name takes at most 100 characters, the same as the service', async ({ page }) => {
  await open(page, A); await tab(page, 'Projects'); await main(page).locator('.project').first().click()
  await panel(page).getByRole('button', { name: 'Edit' }).click()
  await expect(panel(page).locator('input[name=name]')).toHaveAttribute('maxlength', '100')
})
