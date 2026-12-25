// Release 1C: deleting one record, and deleting the whole account. Each test failed before the screens were changed.
import { test, expect, type Page, type APIRequestContext } from '@playwright/test'
const A = '00000000-0000-4000-8000-0000000000a1', B = '00000000-0000-4000-8000-0000000000b1'
const open = async (page: Page, who = A, session = 's1') => { await page.goto(`/?as=${who}&session=${session}`); await expect(page.locator('#app nav')).toBeVisible() }
const tab = (page: Page, name: string) => page.locator('#app nav').getByRole('button', { name: new RegExp('^' + name) }).first().click()
const panel = (page: Page) => page.locator('#panel')
const main = (page: Page) => page.locator('#main')
const api = async (request: APIRequestContext, path: string, who = A) => (await (await request.get('/api/v1' + path, { headers: { authorization: `Bearer test:${who}:s1` } })).json())
const list = async (request: APIRequestContext, path: string, who = A) => (await api(request, path + '?limit=500', who)).data.items as any[]
const person = async (page: Page, name: string) => { await tab(page, 'My network'); await main(page).getByRole('button', { name: new RegExp(name) }).first().click(); await expect(panel(page)).toContainText(name) }
const RECEIPT = /Receipt ([0-9A-F]{4}-[0-9A-F]{4})/
/** Confirm the open delete dialog and return the receipt the service gave. */
const confirm = async (page: Page, button: string) => {
  await expect(panel(page)).toContainText('This cannot be undone'); await expect(panel(page)).toContainText('up to seven days')
  await panel(page).getByRole('button', { name: button, exact: true }).last().click()
  await expect(panel(page)).toContainText(RECEIPT)
  const code = (await panel(page).innerText()).match(RECEIPT)![1]
  await panel(page).getByRole('button', { name: 'Done' }).click(); await expect(panel(page)).toBeHidden()
  return code
}
const QUESTION = 'Who can advise on mentoring, EV charging and safeguarding?'
const ask = async (page: Page) => {
  await tab(page, 'Discover'); await page.locator('#brief').fill(QUESTION); await page.getByRole('button', { name: 'Find my three' }).click()
  await panel(page).getByRole('button', { name: 'Show my calls' }).click(); await expect(main(page).locator('h1')).toHaveText('First Three Calls')
}

test.beforeEach(async ({ request }) => { await request.get('/__reset'); await request.get('/__seed?who=A'); await request.get('/__seed?who=B') })

test('deleting a person removes them, their notes, follow-ups, history and routes, shows the service’s receipt, and survives a reload', async ({ page, request }) => {
  const before = { people: await list(request, '/people'), facts: await list(request, '/facts'), tasks: await list(request, '/tasks'), events: await list(request, '/events'), links: await list(request, '/links') }
  const tunde = before.people.find(p => p.displayName === 'Tunde Afolayan').id
  await open(page); await person(page, 'Tunde Afolayan')
  await panel(page).getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(panel(page)).toContainText('Tunde Afolayan will be deleted, with everything saved on them: their notes, meetings, 1 follow-up, routes, history, pictures and other cards.')
  const code = await confirm(page, 'Delete contact')
  expect(code).toMatch(/^[0-9A-F]{4}-[0-9A-F]{4}$/)
  await expect(main(page)).not.toContainText('Tunde Afolayan')
  await page.reload(); await tab(page, 'My network'); await expect(main(page)).toContainText('Amaka Nwosu'); await expect(main(page)).not.toContainText('Tunde Afolayan')
  expect((await list(request, '/people')).length).toBe(before.people.length - 1)
  for (const [path, key] of [['/facts', 'personId'], ['/tasks', 'personId'], ['/events', 'personId']] as const) expect((await list(request, path)).filter(r => r[key] === tunde)).toEqual([])
  expect((await list(request, '/links')).filter(l => l.viaId === tunde || l.targetId === tunde)).toEqual([])
  expect((await list(request, '/facts')).length).toBe(before.facts.filter(f => f.personId !== tunde).length) // nobody else's notes went
  expect((await list(request, '/people', B)).some(p => p.displayName === 'Tunde Afolayan')).toBe(true)        // the other founder's Tunde is untouched
})

test('a detail, a route and a follow-up can each be deleted on their own, and the person stays', async ({ page, request }) => {
  const count = async () => ({ facts: (await list(request, '/facts')).length, links: (await list(request, '/links')).filter(l => l.active).length, tasks: (await list(request, '/tasks')).length, people: (await list(request, '/people')).length })
  const start = await count()
  await open(page); await person(page, 'Tunde Afolayan')
  await panel(page).getByRole('button', { name: 'Remove detail' }).first().click(); await confirm(page, 'Remove detail')
  expect(await count()).toEqual({ ...start, facts: start.facts - 1 })
  await person(page, 'Tunde Afolayan')
  await panel(page).getByRole('button', { name: /Amaka Nwosu can introduce me to Tunde Afolayan/ }).click()
  await panel(page).getByRole('button', { name: 'Delete', exact: true }).click(); await confirm(page, 'Remove relationship')
  expect(await count()).toEqual({ ...start, facts: start.facts - 1, links: start.links - 1 })
  await person(page, 'Tunde Afolayan'); await panel(page).getByRole('button', { name: /Confirm a date for office hours/ }).click()
  await panel(page).getByRole('button', { name: 'Delete commitment' }).click(); await confirm(page, 'Delete commitment')
  expect(await count()).toEqual({ ...start, facts: start.facts - 1, links: start.links - 1, tasks: start.tasks - 1 })
  await page.reload(); await person(page, 'Tunde Afolayan'); await expect(panel(page)).toContainText('Evidence and notes'); await expect(panel(page)).not.toContainText('Confirm a date for office hours')
  await expect(panel(page)).not.toContainText('can introduce me to Tunde Afolayan')
})

test('Delete brief and Delete project are back: a shortlist and a project can be deleted, and the project’s questions stay', async ({ page, request }) => {
  await open(page); await ask(page)
  await tab(page, 'Projects'); await main(page).locator('.project').first().click()
  const title = (await panel(page).locator('h2, h3').first().innerText()).trim()
  await panel(page).getByRole('button', { name: 'Delete project' }).click(); await confirm(page, 'Delete project')
  expect((await list(request, '/projects')).map(p => p.title)).not.toContain(title)
  expect((await list(request, '/requests')).length).toBe(1)
  await tab(page, 'Discover'); await main(page).locator('.history').first().click(); await expect(main(page).locator('h1')).toHaveText('First Three Calls')
  await main(page).getByRole('button', { name: 'Delete brief' }).click(); await confirm(page, 'Delete revision')
  expect(await list(request, '/requests')).toEqual([])
  await page.reload(); await tab(page, 'Discover'); await expect(page.locator('#brief')).toBeVisible(); await expect(main(page).locator('.history')).toHaveCount(0)
})

test('a record deleted on one device while open on another: the second device is told it no longer exists and shows what is left', async ({ page, browser, request }) => {
  await open(page); await person(page, 'Tunde Afolayan')
  const other = await browser.newPage(); await open(other, A, 's2'); await person(other, 'Tunde Afolayan')
  await other.getByRole('dialog').getByRole('button', { name: 'Delete', exact: true }).click(); await confirm(other, 'Delete contact'); await other.close()
  // the first device still shows Tunde and tries to change him
  await panel(page).getByRole('button', { name: 'Archive' }).click(); await panel(page).getByRole('button', { name: 'Archive', exact: true }).last().click()
  await expect(page.locator('#toast')).toContainText('This record no longer exists.')
  await expect(panel(page)).toBeHidden(); await expect(main(page)).not.toContainText('Tunde Afolayan'); await expect(main(page)).toContainText('Amaka Nwosu')
  // and deleting something already deleted elsewhere is answered the same way, with no second receipt
  const second = await browser.newPage(); await open(second, A, 's3'); await person(second, 'Amaka Nwosu'); await person(page, 'Amaka Nwosu')
  await panel(second).getByRole('button', { name: 'Delete', exact: true }).click(); await confirm(second, 'Delete contact'); await second.close()
  await panel(page).getByRole('button', { name: 'Delete', exact: true }).click(); await panel(page).getByRole('button', { name: 'Delete contact', exact: true }).last().click()
  await expect(page.locator('#toast')).toContainText('This record no longer exists.'); await expect(panel(page)).not.toContainText(RECEIPT)
  expect((await list(request, '/people')).map(p => p.displayName)).not.toContain('Amaka Nwosu')
})

test('a deletion that gets no answer deletes nothing twice: trying again shows one receipt and the record is gone', async ({ page, request }) => {
  await open(page); await person(page, 'Tunde Afolayan')
  await panel(page).getByRole('button', { name: 'Delete', exact: true }).click()
  // The service receives the request and deletes the person, but its answer never reaches the phone.
  const answers: string[] = []
  await page.route('**/api/v1/erase', async route => { const r = await route.fetch(); answers.push((await r.json()).data.code); await route.abort() }, { times: 1 })
  await panel(page).getByRole('button', { name: 'Delete contact', exact: true }).last().click()
  await expect(panel(page).locator('#error')).toContainText('Could not reach CueWho. Try again to finish deleting.'); await expect(panel(page)).not.toContainText(RECEIPT)
  const code = await confirm(page, 'Delete contact')
  expect(answers).toEqual([code]) // the second try was answered with the first try's receipt, not a refusal and not a new one
  expect((await list(request, '/people')).map(p => p.displayName)).not.toContain('Tunde Afolayan')
})

test('deleting the account: the word DELETE and a recent sign-in are needed; then everything of this member is gone and the other founder is untouched', async ({ page, request }) => {
  const theirs = { people: (await list(request, '/people', B)).length, tasks: (await list(request, '/tasks', B)).length }
  await open(page); await page.getByRole('button', { name: 'Profile and settings' }).click(); await panel(page).getByRole('button', { name: /Profile and preferences/ }).click(); await expect(main(page).locator('h1')).toHaveText('Settings')
  await main(page).getByRole('button', { name: 'Delete account' }).click()
  await expect(panel(page)).toContainText('16 contacts'); await expect(panel(page)).toContainText('your sign-in'); await expect(panel(page)).toContainText('up to seven days')
  const go = () => panel(page).getByRole('button', { name: 'Delete account', exact: true }).last().click()
  await panel(page).locator('input[name=confirm]').fill('delete'); await go()
  await expect(panel(page)).toContainText('Type DELETE exactly'); expect((await api(request, '/account')).data.id).toBe(A)
  // a sign-in older than ten minutes is asked to sign in again, and nothing is deleted
  await request.get('/__stale?who=A')
  await panel(page).locator('input[name=confirm]').fill('DELETE'); await go()
  await expect(panel(page)).toContainText('Sign in again'); await expect(panel(page)).toContainText('last ten minutes')
  expect((await list(request, '/people')).length).toBe(16)
  await panel(page).getByRole('button', { name: 'Cancel' }).click()
  await request.get('/__stale?who=A&off=1')
  await panel(page).locator('input[name=confirm]').fill('DELETE'); await go()
  await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible()
  await expect(page.locator('#app')).toContainText(/Account deleted · Receipt [0-9A-F]{4}-[0-9A-F]{4}/); await expect(page.locator('#app')).toContainText('up to seven days')
  expect((await api(request, '/account')).error.code).toBe('E01')
  expect({ people: (await list(request, '/people', B)).length, tasks: (await list(request, '/tasks', B)).length }).toEqual(theirs)
})

// From the 1C review: when the answer to "Delete account" is lost, the member must not be told nothing happened.
test('deleting the account when the answer is lost: the member is told it may already be gone, and a second try confirms it', async ({ page, request }) => {
  await open(page); await page.getByRole('button', { name: 'Profile and settings' }).click(); await panel(page).getByRole('button', { name: /Profile and preferences/ }).click()
  await main(page).getByRole('button', { name: 'Delete account' }).click()
  await expect(panel(page)).toContainText('log of sign-in events') // what deleting does not reach is said before the member confirms
  await page.route('**/api/v1/account/erase', async route => { await route.fetch(); await route.abort() }, { times: 1 })
  await panel(page).locator('input[name=confirm]').fill('DELETE'); await panel(page).getByRole('button', { name: 'Delete account', exact: true }).last().click()
  await expect(panel(page).locator('#error')).toContainText('Your account may already be deleted'); await expect(panel(page).locator('#error')).not.toContainText('nothing was saved')
  expect((await api(request, '/account')).error.code).toBe('E01') // it is in fact gone
  await panel(page).getByRole('button', { name: 'Delete account', exact: true }).last().click()
  await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible()
  await expect(page.locator('#app')).toContainText('Your account has been deleted'); await expect(page.locator('#app')).toContainText('receipt could not be shown')
})
