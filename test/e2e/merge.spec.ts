// Release 2D.2: two saved contacts put together into one, and put back. Signed in as a founder. Invented people.
import { test, expect, type Page, type APIRequestContext } from '@playwright/test'
import * as pic from '../fixtures/pictures.ts'
const A = '00000000-0000-4000-8000-0000000000a1'
const H = { authorization: `Bearer test:${A}:s1` }
const open = async (page: Page) => { await page.goto('/?as=' + A); await expect(page.locator('#app nav')).toBeVisible() }
const panel = (page: Page) => page.locator('#panel'), main = (page: Page) => page.locator('#main')
const data = async (request: APIRequestContext, path: string) => (await (await request.get('/api/v1' + path, { headers: H })).json()).data
const post = async (request: APIRequestContext, path: string, body: unknown) => (await (await request.post('/api/v1' + path, { headers: { ...H, 'idempotency-key': crypto.randomUUID(), 'content-type': 'application/json' }, data: body })).json()).data
const add = async (request: APIRequestContext, body: Record<string, unknown>) => (await post(request, '/people', { noticeRef: 'n', keepSeparate: true, ...body })).id as string
const people = async (request: APIRequestContext) => (await data(request, '/people?limit=500')).items as any[]
const network = async (page: Page) => page.locator('#app nav').getByRole('button', { name: /^My network/ }).first().click()
const person = async (page: Page, name: string) => { await network(page); await main(page).getByRole('button', { name }).first().click(); await expect(panel(page).locator('.cw-bcard')).toContainText(name) }
const writes = (page: Page) => { const sent: { path: string; body: string }[] = []; page.on('request', r => { if (r.url().includes('/api/v1/') && r.method() !== 'GET') sent.push({ path: new URL(r.url()).pathname.replace('/api/v1', ''), body: r.postData() ?? '' }) }); return sent }
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos' }).format(new Date())
const face = Buffer.from(pic.face).toString('base64')

// Two records of the same person, and a third person one of them has a route to.
async function pair(request: APIRequestContext) {
  const keep = await add(request, { displayName: 'Tunde Bakare', organisation: 'Harbour Co', city: 'Lagos', phoneE164: '+2348030000301' })
  const other = await add(request, { displayName: 'Tunde B.', organisation: 'Harbour Lights Ltd', roleTitle: 'Director', phones: [{ value: '+2348030000302', main: true, whatsapp: true }], emails: [{ value: 'tunde@harbourlights.example' }] })
  const third = await add(request, { displayName: 'Ngozi Third' })
  await post(request, '/facts', { personId: other, kind: 'note', body: 'Prefers a call before noon', sourceKind: 'Conversation' })
  await post(request, '/meetings', { personId: other, metOn: today(), event: 'Lagos Port Forum' })
  await post(request, '/capture', { sourceKind: 'typed', personId: other, task: { direction: 'mine', action: 'promise', summary: 'Send the rate card' } })
  await post(request, '/links', { viaId: other, targetId: third, relation: 'can_introduce', sourceNote: 'Offered', observedOn: today() })
  return { keep, other, third }
}

test.use({ viewport: { width: 390, height: 844 } })
test.beforeEach(async ({ request }) => { await request.get('/__reset') })

test('two contacts are merged from a contact\'s page: the member chooses, sees what moves, confirms once, and gets a receipt', async ({ page, request }) => {
  const { keep, other } = await pair(request), sent = writes(page)
  await open(page); await person(page, 'Tunde Bakare')
  await panel(page).getByRole('button', { name: 'Merge with another contact' }).click()
  await expect(panel(page)).toContainText('Choose the other record of this person')
  await panel(page).getByRole('button', { name: /Tunde B\./ }).click()
  await expect(panel(page)).toContainText('Merge contacts')
  await expect(panel(page).locator('[name=keep]')).toHaveValue(keep)
  // what moves across, in words; and that it can be undone
  await expect(panel(page).locator('.cw-moves')).toContainText('1 note or detail'); await expect(panel(page).locator('.cw-moves')).toContainText('1 meeting')
  await expect(panel(page).locator('.cw-moves')).toContainText('1 follow-up'); await expect(panel(page).locator('.cw-moves')).toContainText('1 route')
  await expect(panel(page)).toContainText('You can undo this for 30 days')
  // details: the role is added, the organisation differs and is chosen, both numbers are kept by default
  await expect(panel(page).locator('[name=fill_role]')).toBeChecked()
  await panel(page).locator('[name=pick_org]').selectOption('other')
  await expect(panel(page).locator('.cw-mergepoints input[type=checkbox]')).toHaveCount(3)
  for (const box of await panel(page).locator('.cw-mergepoints input[type=checkbox]').all()) await expect(box).toBeChecked()
  expect(sent).toEqual([])
  await panel(page).getByRole('button', { name: 'Merge contacts' }).click()
  await expect(panel(page)).toContainText(/Receipt [0-9A-F]{4}-[0-9A-F]{4}/); await expect(panel(page)).toContainText('Tunde B. is now part of Tunde Bakare')
  expect(sent.map(s => s.path)).toEqual([`/people/${keep}/merge`]) // one request did all of it
  const all = await people(request), kept = (await data(request, '/people/' + keep))
  expect(all.map(p => p.id)).not.toContain(other); expect(all).toHaveLength(2)
  expect(kept.person).toMatchObject({ displayName: 'Tunde Bakare', organisation: 'Harbour Lights Ltd', roleTitle: 'Director', city: 'Lagos', phoneE164: '+2348030000301', email: 'tunde@harbourlights.example' })
  expect(kept.person.phones).toEqual([{ value: '+2348030000301', label: 'mobile', whatsapp: false, main: true }, { value: '+2348030000302', label: 'mobile', whatsapp: true, main: false }])
  expect(kept.facts.map((f: any) => f.body)).toEqual(['Prefers a call before noon']); expect(kept.tasks.map((t: any) => t.summary)).toEqual(['Send the rate card'])
  expect(kept.links).toHaveLength(1); expect(kept.person.merges).toHaveLength(1)
  // the kept contact's page says so, with the way back
  await panel(page).getByRole('button', { name: 'Done' }).click()
  await expect(panel(page).locator('.cw-bcard')).toContainText('Harbour Lights Ltd')
  await expect(panel(page).locator('.cw-merged')).toContainText(/Merged with Tunde B\. on \d/); await expect(panel(page)).toContainText('Prefers a call before noon')
})

test('a merge is undone from the kept contact\'s page: the other contact is back with what came from it', async ({ page, request }) => {
  const { keep, other } = await pair(request)
  const v = async (id: string) => (await data(request, '/people/' + id)).person.version
  await (await request.post(`/api/v1/people/${keep}/merge`, { headers: { ...H, 'idempotency-key': crypto.randomUUID(), 'content-type': 'application/json', 'if-match': `"${await v(keep)}"` },
    data: { otherId: other, otherVersion: await v(other), organisation: 'Harbour Lights Ltd', phones: [{ value: '+2348030000301', main: true }, { value: '+2348030000302', whatsapp: true }], emails: [] } })).json()
  const sent = writes(page)
  await open(page); await person(page, 'Tunde Bakare')
  await panel(page).locator('.cw-merged').getByRole('button', { name: 'Undo' }).click()
  await expect(panel(page)).toContainText('Undo this merge?'); await expect(panel(page)).toContainText('Tunde B. will come back as a separate contact')
  await panel(page).getByRole('button', { name: 'Undo merge' }).click()
  await expect(panel(page)).toContainText('Tunde B. is back in your network')
  expect(sent.map(s => s.path)).toEqual([expect.stringMatching(/^\/merges\/[0-9a-f-]{36}\/undo$/)])
  const back = await data(request, '/people/' + other), kept = await data(request, '/people/' + keep)
  expect(back.person).toMatchObject({ displayName: 'Tunde B.', organisation: 'Harbour Lights Ltd', phoneE164: '+2348030000302' }); expect(back.facts).toHaveLength(1); expect(back.tasks).toHaveLength(1)
  expect(kept.person).toMatchObject({ organisation: 'Harbour Co', merges: [] }); expect(kept.person.phones.map((p: any) => p.value)).toEqual(['+2348030000301'])
  await panel(page).getByRole('button', { name: 'Done' }).click(); await network(page)
  await expect(main(page).locator('.person')).toHaveCount(3)
})

test('My network points out likely duplicates, and the merge screen says what is set aside and what cannot be undone later', async ({ page, request }) => {
  const a = await add(request, { displayName: 'Halima Sani', phoneE164: '+2348030000311' }), b = await add(request, { displayName: 'H. Sani', phoneE164: '+2348030000311' })
  await add(request, { displayName: 'Someone Else', phoneE164: '+2348030000399' })
  for (const p of [a, b]) await post(request, `/people/${p}/photo`, { jpeg: face, consent: true })
  await post(request, '/people/' + b + '/cards', { side: 1, jpeg: Buffer.from(pic.card).toString('base64'), keep: true })
  await open(page); await network(page)
  await main(page).getByRole('button', { name: '1 possible duplicate' }).click()
  await expect(panel(page)).toContainText('Halima Sani'); await expect(panel(page)).toContainText('H. Sani'); await expect(panel(page)).not.toContainText('Someone Else')
  await panel(page).getByRole('button', { name: 'Review' }).click()
  await expect(panel(page)).toContainText('Merge contacts')
  // both have a contact photo: the kept contact's stays, the other's is set aside; the card picture moves across
  // (the pair comes in no fixed order, so the one to keep is chosen here)
  const keepBox = panel(page).locator('[name=keep]')
  await keepBox.selectOption(a); await expect(keepBox).toHaveValue(a)
  await expect(panel(page).locator('.cw-aside')).toContainText('H. Sani’s photo will be set aside, because Halima Sani already has one')
  await expect(panel(page).locator('.cw-moves')).toContainText('1 card picture')
  // keeping the other one instead swaps the two sides of the screen
  await keepBox.selectOption(b); await expect(keepBox).toHaveValue(b)
  await expect(panel(page).locator('.cw-aside')).toContainText('Halima Sani’s photo will be set aside')
  await expect(panel(page).locator('.cw-moves')).not.toContainText('1 card picture')
  await panel(page).getByRole('button', { name: 'Merge contacts' }).click()
  await expect(panel(page)).toContainText(/Receipt/)
  await panel(page).getByRole('button', { name: 'Undo' }).click(); await panel(page).getByRole('button', { name: 'Undo merge' }).click()
  await expect(panel(page)).toContainText('is back in your network')
  const both = (await people(request)).filter(p => [a, b].includes(p.id))
  expect(both.map(p => !!p.photoId)).toEqual([true, true]) // the photo set aside came back
})

test('merging is not offered on a service from before this release, or in practice', async ({ page, request }) => {
  await add(request, { displayName: 'Halima Sani', phoneE164: '+2348030000311' }); await add(request, { displayName: 'H. Sani', phoneE164: '+2348030000311' })
  await page.route('**/api/v1/account', async route => { const r = await route.fetch(); const j = await r.json(); if (j.data) delete j.data.undoDays; await route.fulfill({ response: r, json: j }) })
  await open(page); await network(page)
  await expect(main(page).locator('.person')).toHaveCount(2); await expect(main(page).getByRole('button', { name: /possible duplicate/ })).toHaveCount(0)
  await main(page).getByRole('button', { name: 'Halima Sani' }).first().click()
  await expect(panel(page).locator('.cw-bcard')).toBeVisible(); await expect(panel(page).getByRole('button', { name: /Merge with/ })).toHaveCount(0)
  await page.unroute('**/api/v1/account')
  await page.goto('/'); await page.getByRole('button', { name: /practice/i }).click()
  await page.locator('#app nav').getByRole('button', { name: /^My network/ }).first().click()
  await expect(main(page).getByRole('button', { name: /possible duplicate/ })).toHaveCount(0)
  await main(page).locator('.person').first().click()
  await expect(panel(page).locator('.cw-bcard')).toBeVisible(); await expect(panel(page).getByRole('button', { name: /Merge with/ })).toHaveCount(0)
})
