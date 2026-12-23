import { test, expect, type Page } from '@playwright/test'
const A = '00000000-0000-4000-8000-0000000000a1', B = '00000000-0000-4000-8000-0000000000b1'

const watch = (page: Page) => { const errors: string[] = []; page.on('pageerror', e => errors.push(e.message)); page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|ERR_EMPTY_RESPONSE|ERR_CONNECTION/.test(m.text())) errors.push(m.text()) }); return errors }
const open = async (page: Page, who: string) => { await page.goto('/?as=' + who); await expect(page.locator('#app nav')).toBeVisible() }
const tab = (page: Page, name: string) => page.locator('#app nav').getByRole('button', { name: new RegExp('^' + name) }).first().click()
const panel = (page: Page) => page.locator('#panel')
async function quickCapture(page: Page, o: { person?: string; name?: string; summary: string; side?: string; due?: string }) {
  await page.locator('#platCapture').click()
  if (o.name) { await panel(page).locator('select[name=pid]').selectOption('new'); await panel(page).locator('input[name=name]').fill(o.name); await panel(page).locator('input[name=basis]').check() }
  else await panel(page).locator('select[name=pid]').selectOption({ label: o.person! })
  await panel(page).locator('textarea[name=summary]').fill(o.summary)
  await panel(page).locator('select[name=side]').selectOption(o.side ?? 'I owe them')
  if (o.due) await panel(page).locator('input[name=due]').fill(o.due)
}
const save = (page: Page) => panel(page).getByRole('button', { name: 'Save capture' }).click()

test.beforeEach(async ({ request }) => { await request.get('/__reset') })

test('a promise saved by one founder survives a reload and is invisible to the other', async ({ page, browser }) => {
  const errors = watch(page)
  await open(page, A)
  await expect(page.getByText('Practice mode')).toHaveCount(0)
  await expect(page.locator('#app nav')).not.toContainText('Projects'); await expect(page.locator('#app nav')).not.toContainText('Saved')
  await expect(page.locator('#main')).toContainText('Search opens in the next release'); await expect(page.locator('#main textarea')).toHaveCount(0)
  await quickCapture(page, { name: 'Ada Obi', summary: 'Send the rate card', due: '2027-06-25' }); await save(page)
  await expect(panel(page)).toContainText('Send the rate card'); await expect(panel(page)).toContainText('I owe them')
  await page.reload(); await expect(page.locator('#app nav')).toBeVisible()
  await tab(page, 'My network'); await expect(page.locator('#main')).toContainText('Ada Obi')
  await tab(page, 'Follow-ups'); await expect(page.locator('#main')).toContainText('Send the rate card')

  const other = await browser.newPage(); await open(other, B)
  await tab(other, 'My network'); await expect(other.locator('#main')).not.toContainText('Ada Obi')
  await tab(other, 'Follow-ups'); await expect(other.locator('#main')).not.toContainText('Send the rate card')
  await other.close()

  // mark it done with an outcome: it leaves the open list
  await page.locator('#main').getByText('Send the rate card').first().click()
  await panel(page).getByRole('button', { name: 'Done', exact: true }).click()
  await panel(page).locator('textarea[name=reason]').fill('Sent by email')
  await panel(page).getByRole('button', { name: 'Confirm done' }).click()
  await expect(panel(page)).toContainText('Completed')
  await page.reload(); await expect(page.locator('#app nav')).toBeVisible(); await tab(page, 'Follow-ups')
  await expect(page.locator('#queue')).not.toContainText('Send the rate card')
  expect(errors).toEqual([])
})

test('a save that gets no answer keeps the typed text, and trying again saves once', async ({ page }) => {
  await open(page, A)
  await quickCapture(page, { name: 'Bola Ige', summary: 'Share the tender list' })
  // The service receives and saves the capture, but its answer never reaches the phone.
  const posts: string[] = []; page.on('request', r => { if (r.method() === 'POST') posts.push(new URL(r.url()).pathname) })
  await page.route('**/api/v1/capture', async route => { await route.fetch(); await route.abort() }, { times: 1 })
  await save(page)
  await expect(panel(page).locator('#error')).toContainText('Your text is still here')
  await expect(panel(page).locator('textarea[name=summary]')).toHaveValue('Share the tender list')
  await expect(panel(page).locator('input[name=name]')).toHaveValue('Bola Ige')
  await save(page)
  await expect(panel(page)).toContainText('I owe them')
  expect(posts).toEqual(['/api/v1/capture', '/api/v1/capture'])
  await page.reload(); await expect(page.locator('#app nav')).toBeVisible(); await tab(page, 'Follow-ups')
  await expect(page.locator('#main').getByText('Share the tender list')).toHaveCount(1)
  await tab(page, 'My network'); await expect(page.locator('#main').getByText('Bola Ige')).toHaveCount(1)
})

test('a second person with the same name is never merged silently', async ({ page }) => {
  await open(page, A)
  await quickCapture(page, { name: 'Ada Obi', summary: 'First promise' }); await save(page); await expect(panel(page)).toContainText('First promise')
  await page.keyboard.press('Escape')
  await quickCapture(page, { name: 'Ada Obi', summary: 'Second promise' }); await save(page)
  await expect(panel(page)).toContainText('A similar name exists')
  await panel(page).getByRole('button', { name: 'Keep both' }).click()
  await expect(panel(page)).toContainText('Second promise')
  await page.reload(); await expect(page.locator('#app nav')).toBeVisible(); await tab(page, 'My network')
  await expect(page.locator('#main').getByText('Ada Obi', { exact: true })).toHaveCount(2)
})

test('a pasted message is read into fields the member reviews, then saved private', async ({ page }) => {
  const errors = watch(page)
  await open(page, A)
  await page.locator('#platCapture').click()
  await panel(page).getByText('Paste a message').click()
  await panel(page).locator('textarea[name=spoken]').fill('Met Sade Bello at the Lagos summit. I promised to send the deck on Friday.')
  await panel(page).getByRole('button', { name: 'Review details' }).click()
  await expect(panel(page).locator('input[name=vName]')).toHaveValue('Sade Bello')
  await expect(panel(page).locator('input[name=vTaskText]')).toHaveValue('Send the deck')
  await expect(panel(page).locator('input[name=vDue]')).not.toHaveValue('')
  await panel(page).locator('input[name=basis]').check()
  await panel(page).getByRole('button', { name: 'Confirm & save' }).click()
  await expect(panel(page)).toContainText('Saved')
  await page.reload(); await expect(page.locator('#app nav')).toBeVisible()
  await tab(page, 'Follow-ups'); await expect(page.locator('#main')).toContainText('Send the deck')
  await tab(page, 'My network'); await expect(page.locator('#main')).toContainText('Sade Bello')
  expect(errors).toEqual([])
})

test('the same promise changed in two tabs: the second is told it changed', async ({ page, context }) => {
  await open(page, A)
  await quickCapture(page, { name: 'Chidi Eze', summary: 'Send the invoice' }); await save(page); await expect(panel(page)).toContainText('Send the invoice')
  const two = await context.newPage(); await open(two, A); await tab(two, 'Follow-ups')
  await two.locator('#main').getByText('Send the invoice').first().click()
  // tab one snoozes it
  await panel(page).getByRole('button', { name: 'Snooze' }).click(); await panel(page).getByRole('button', { name: 'Seven days' }).click()
  await panel(page).getByRole('button', { name: 'Confirm snooze' }).click(); await expect(panel(page)).toContainText('Next prompt')
  // tab two, still holding the old version, marks it done
  await panel(two).getByRole('button', { name: 'Done', exact: true }).click(); await panel(two).locator('textarea[name=reason]').fill('Paid')
  await panel(two).getByRole('button', { name: 'Confirm done' }).click()
  await expect(panel(two).locator('#error')).toContainText('has changed')
  await expect(panel(two).locator('textarea[name=reason]')).toHaveValue('Paid')
})

test('a sensitive detail is stopped in the form before anything is sent', async ({ page }) => {
  await open(page, A)
  const sent: string[] = []; page.on('request', r => { if (r.method() !== 'GET' && r.url().includes('/api/')) sent.push(r.url()) })
  await quickCapture(page, { name: 'Uche Obi', summary: 'He is a member of the APC and wants the deck' }); await save(page)
  await expect(panel(page).locator('#error')).toContainText(/politics|sensitive/i)
  expect(sent).toEqual([])
})
