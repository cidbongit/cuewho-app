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
  // release 1B opened Discover, Projects and Saved to signed-in members (test/e2e/discover.spec.ts)
  await expect(page.locator('#main')).not.toContainText('Search opens in the next release')
  await quickCapture(page, { name: 'Ada Obi', summary: 'Send the rate card', due: '2027-06-25' }); await save(page)
  await expect(panel(page)).toContainText('Send the rate card'); await expect(page.locator('#dialogTitle')).toHaveText('Commitment')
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
  await expect(page.locator('#dialogTitle')).toHaveText('Commitment')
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
  const kinds: string[] = []; page.on('request', r => { if (r.url().endsWith('/api/v1/capture') && r.method() === 'POST') kinds.push(JSON.parse(r.postData() ?? '{}').sourceKind) })
  await page.locator('#platCapture').click()
  // One entry for a note, however it arrives: typed, dictated or pasted. There is no separate "Paste a message".
  await expect(panel(page).getByText('Paste a message', { exact: true })).toHaveCount(0)
  await expect(panel(page).locator('.vQuick')).toHaveCount(1); await expect(panel(page).locator('.vQuick')).toContainText('Type it, dictate it or paste a message')
  await panel(page).getByText('Type a note').first().click()
  await expect(panel(page)).toContainText('paste one message you chose'); await expect(panel(page)).toContainText('CueWho never opens the conversation')
  const note = panel(page).locator('textarea[name=spoken]'), text = 'Met Sade Bello at the Lagos summit. I promised to send the deck on Friday.'
  await expect(panel(page).locator('#vPasted')).toBeHidden()
  // a paste, as the phone does it: the clipboard's text arrives in the box
  const paste = (t: string) => note.evaluate((el: HTMLTextAreaElement, t) => { const d = new DataTransfer(); d.setData('text/plain', t); el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true })); el.value += t; el.dispatchEvent(new Event('input', { bubbles: true })) }, t)
  await paste(text)
  await expect(panel(page).locator('#vPasted')).toContainText('check who made each promise')
  await panel(page).getByRole('button', { name: 'Review details' }).click()
  await expect(panel(page).locator('input[name=vName]')).toHaveValue('Sade Bello')
  await expect(panel(page).locator('input[name=vTaskText]')).toHaveValue('Send the deck')
  await expect(panel(page).locator('input[name=vDue]')).not.toHaveValue('')
  await panel(page).locator('input[name=basis]').check()
  await panel(page).getByRole('button', { name: 'Confirm & save' }).click()
  await expect(panel(page)).toContainText('Saved')
  expect(kinds).toEqual(['pasted']) // recorded as pasted because it was pasted, not because of which button was pressed
  await page.reload(); await expect(page.locator('#app nav')).toBeVisible()
  await tab(page, 'Follow-ups'); await expect(page.locator('#main')).toContainText('Send the deck')
  // the same entry, typed: recorded as typed. A pasted phrase inside a longer typed note does not make it a pasted message.
  await page.locator('#platCapture').click(); await panel(page).getByText('Type a note').first().click()
  await paste('at the Abuja forum today')
  await note.fill('Met Kemi Ade at the Abuja forum today. I promised to share the price list on Monday.')
  await expect(panel(page).locator('#vPasted')).toBeHidden()
  await panel(page).getByRole('button', { name: 'Review details' }).click()
  await panel(page).locator('input[name=basis]').check(); await panel(page).getByRole('button', { name: 'Confirm & save' }).click()
  await expect(panel(page)).toContainText('Saved'); expect(kinds).toEqual(['pasted', 'typed'])
  await page.reload(); await expect(page.locator('#app nav')).toBeVisible()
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

test('my network: add a person, correct them, add evidence and a route, log a conversation, block', async ({ page, request }) => {
  const errors = watch(page)
  const api = async (path: string) => (await (await request.get('/api/v1' + path, { headers: { authorization: `Bearer test:${A}:s1` } })).json()).data
  await open(page, A); await tab(page, 'My network')
  const addPerson = async (name: string, role: string, detail: string) => {
    await page.locator('#main').getByRole('button', { name: 'Add person' }).first().click()
    await panel(page).locator('input[name=name]').fill(name); await panel(page).locator('input[name=role]').fill(role)
    await panel(page).locator('textarea[name=detail]').fill(detail); await panel(page).locator('input[name=basis]').check()
    await panel(page).getByRole('button', { name: 'Save person' }).click()
    await expect(panel(page)).toContainText(name); await expect(panel(page).getByRole('button', { name: 'Add detail' })).toBeVisible()
  }
  await addPerson('Tunde Bakare', 'Engineer', 'Met at the hub')
  // evidence, approved for matching
  await panel(page).getByRole('button', { name: 'Add detail' }).click()
  await panel(page).locator('select[name=kind]').selectOption('Experience')
  await panel(page).locator('textarea[name=body]').fill('Ran EV shuttle pilots in Abuja')
  await panel(page).locator('input[name=tags]').fill('EV charging'); await panel(page).locator('input[name=match]').check()
  await panel(page).getByRole('button', { name: 'Save detail' }).click()
  await expect(panel(page)).toContainText('Ran EV shuttle pilots in Abuja')
  // a correction
  await panel(page).getByRole('button', { name: 'Edit person' }).click()
  await panel(page).locator('input[name=role]').fill('Fleet engineer'); await panel(page).getByRole('button', { name: 'Save person' }).click()
  await expect(panel(page)).toContainText('Fleet engineer')
  await page.keyboard.press('Escape')
  await addPerson('Kemi Ade', 'Buyer', 'Buys for two supermarkets')
  // who can introduce whom
  await panel(page).getByRole('button', { name: 'Add relationship' }).click()
  await panel(page).locator('select[name=type]').selectOption('Can introduce'); await panel(page).locator('select[name=target]').selectOption({ label: 'Tunde Bakare' })
  await panel(page).locator('textarea[name=source]').fill('Kemi offered to introduce Tunde'); await panel(page).getByRole('button', { name: 'Save relationship' }).click()
  await expect(panel(page)).toContainText('can introduce me to')
  await panel(page).getByRole('button', { name: 'We talked today' }).click(); await panel(page).getByRole('button', { name: 'Record conversation' }).click()
  await expect(panel(page).getByRole('button', { name: 'Add detail' })).toBeVisible()
  await panel(page).getByRole('button', { name: 'Do not contact' }).click(); await panel(page).getByRole('button', { name: 'Block contact' }).click()

  await expect.poll(async () => (await api('/people')).items.map((p: any) => `${p.displayName}|${p.roleTitle}|${p.state}`).sort()).toEqual(['Kemi Ade|Buyer|blocked', 'Tunde Bakare|Fleet engineer|active'])
  const facts = (await api('/facts')).items
  expect(facts.map((f: any) => `${f.kind}|${f.searchable}|${f.body}`).sort()).toEqual(['experience|true|Ran EV shuttle pilots in Abuja', 'note|false|Buys for two supermarkets', 'note|false|Met at the hub'])
  expect(facts.find((f: any) => f.kind === 'experience').tags).toEqual(['ev charging'])
  expect((await api('/links')).items.map((l: any) => l.relation)).toEqual(['can_introduce'])
  expect((await api('/events')).items.map((e: any) => e.kind)).toEqual(['spoke'])
  // and it all comes back after a reload
  await page.reload(); await expect(page.locator('#app nav')).toBeVisible(); await tab(page, 'My network')
  await expect(page.locator('#main')).toContainText('Tunde Bakare'); await expect(page.locator('#main')).toContainText('Fleet engineer')
  expect(errors).toEqual([])
})

// Release 1C, from the 1B review: a save that went in must never read as "not saved" because reading it back failed.
test('when the save goes in but reading it back fails, the member is told it is saved', async ({ page, request }) => {
  await open(page, A)
  await quickCapture(page, { name: 'Bola Ige', summary: 'Share the tender list' })
  await page.route('**/api/v1/people/*', route => route.request().method() === 'GET' ? route.abort() : route.continue())
  await save(page)
  await expect(page.locator('#toast')).toContainText('Saved. Reload to see it.')
  await expect(panel(page).locator('#error')).toBeHidden()
  const tasks = (await (await request.get('/api/v1/tasks?limit=500', { headers: { authorization: `Bearer test:${A}:s1` } })).json()).data.items
  expect(tasks.filter((t: any) => t.summary === 'Share the tender list').length).toBe(1)
})
