// Patch 2B.1: the contact shown as a card with live lines, the list as compact cards, and merge on a possible duplicate.
import { test, expect, type Page, type APIRequestContext } from '@playwright/test'
const A = '00000000-0000-4000-8000-0000000000a1'
const H = { authorization: `Bearer test:${A}:s1` }
const open = async (page: Page) => { await page.goto('/?as=' + A); await expect(page.locator('#app nav')).toBeVisible() }
const panel = (page: Page) => page.locator('#panel'), main = (page: Page) => page.locator('#main')
const field = (page: Page, name: string) => panel(page).locator(`#cwDraft [name=${name}]`)
const add = async (request: APIRequestContext, body: Record<string, unknown>) => (await (await request.post('/api/v1/people', { headers: { ...H, 'idempotency-key': crypto.randomUUID(), 'content-type': 'application/json' }, data: { noticeRef: 'n', ...body } })).json()).data
const people = async (request: APIRequestContext) => (await (await request.get('/api/v1/people?limit=500', { headers: H })).json()).data.items as any[]
const LONG = 'Mezzanine Floor 1, Marina Tower, 14 Marina Road, Off Admiralty Way, Lekki Phase 1, Eti-Osa Local Government Area, Lagos State, Nigeria'
const network = async (page: Page) => page.locator('#app nav').getByRole('button', { name: /^My network/ }).first().click()

test.use({ viewport: { width: 390, height: 844 } }) // a phone, where these screens are used
test.beforeEach(async ({ request, page }) => { await request.get('/__reset'); page.on('filechooser', () => {}) })

const one = (el: Element) => el.clientHeight < parseFloat(getComputedStyle(el).lineHeight) * 1.5
const all = (el: Element) => el.scrollHeight <= el.clientHeight + 1
// The mark that opens a long line is an arrow: it points down, and is turned up while the line is open.
const turned = (el: Element) => { const m = getComputedStyle(el.querySelector('svg')!).transform; return m !== 'none' && m !== 'matrix(1, 0, 0, 1, 0, 0)' }

test('a contact is shown as a card: name, role, organisation, and each detail as a live line, with the chips beneath', async ({ page, request }) => {
  await add(request, { displayName: 'Ngozi Adeyemi', roleTitle: 'Chairman & Chief Executive Officer', organisation: 'Harbour Lights Warehouse and Transfer Hub, Limited', phoneE164: '+2348030000142',
    email: 'ngozi@harbourlights.example', website: 'www.harbourlights.example', workAddress: LONG, city: 'Lagos', tie: 1 })
  await open(page); await network(page); await main(page).getByRole('button', { name: /Ngozi Adeyemi/ }).click()
  const card = panel(page).locator('.cw-bcard'), row = (cls: string) => card.locator(`.cw-brow:has(.${cls})`)
  await expect(card).toContainText('Ngozi Adeyemi'); await expect(card).toContainText('Chairman & Chief Executive Officer'); await expect(card).toContainText('Harbour Lights Warehouse and Transfer Hub, Limited')
  await expect(card.locator('a[href="tel:+2348030000142"]')).toContainText('+2348030000142')
  await expect(card.locator('a[href="mailto:ngozi@harbourlights.example"]')).toContainText('ngozi@harbourlights.example')
  const web = card.locator('a[href="https://www.harbourlights.example"]')
  await expect(web).toHaveAttribute('target', '_blank'); await expect(web).toHaveAttribute('rel', /noopener/)
  await expect(web.locator('svg')).toHaveCount(1) // the website has its own line and icon
  // Anything longer than one line is cut to one line with an arrow at its end, so the card stays small.
  // Here the role, the organisation and the address are long; the name, phone, email and website fit.
  for (const cls of ['cw-brole', 'cw-borg', 'cw-baddr']) {
    await expect(row(cls)).toHaveClass(/long/); await expect(row(cls).locator('.cw-bmore')).toBeVisible(); await expect(row(cls).locator('.cw-bmore').locator('svg')).toHaveCount(1); await expect.poll(() => row(cls).locator('.cw-bmore').evaluate(turned)).toBe(false)
    await expect(row(cls).locator('.cw-bmore')).toHaveAttribute('aria-expanded', 'false'); expect(await row(cls).locator('.cw-bclamp').evaluate(one)).toBe(true)
  }
  for (const cls of ['cw-bname']) { await expect(row(cls)).not.toHaveClass(/long/); await expect(row(cls).locator('.cw-bmore')).toBeHidden() }
  for (const href of ['tel:', 'mailto:', 'https:']) await expect(card.locator(`.cw-brow:has(a[href^="${href}"]) .cw-bmore`)).toBeHidden()
  const small = await card.evaluate(el => el.getBoundingClientRect().height)
  // the arrow opens that one line and closes it again; the card goes back to its size
  for (const cls of ['cw-brole', 'cw-borg']) {
    await row(cls).locator('.cw-bmore').click()
    await expect(row(cls).locator('.cw-bmore')).toHaveAttribute('aria-expanded', 'true'); await expect.poll(() => row(cls).locator('.cw-bmore').evaluate(turned)).toBe(true)
    expect(await row(cls).locator('.cw-bclamp').evaluate(el => el.scrollHeight <= el.clientHeight + 1 && el.clientHeight > parseFloat(getComputedStyle(el).lineHeight) * 1.5)).toBe(true)
    await row(cls).locator('.cw-bmore').click(); await expect(row(cls).locator('.cw-bmore')).toHaveAttribute('aria-expanded', 'false'); expect(await row(cls).locator('.cw-bclamp').evaluate(one)).toBe(true)
  }
  expect(await card.evaluate(el => el.getBoundingClientRect().height)).toBe(small)
  // the address: its own line and icon; a tap on it or on its arrow opens the whole address, with a way to open it in maps
  const addr = card.locator('.cw-baddr')
  await expect(addr.locator('svg')).toHaveCount(1); await expect(addr).toContainText('Mezzanine Floor 1, Marina Tower')
  await expect(addr).toHaveAttribute('aria-expanded', 'false'); await expect(card.locator('.cw-bmap')).toHaveCount(0)
  await addr.click()
  await expect(addr).toHaveAttribute('aria-expanded', 'true'); await expect.poll(() => row('cw-baddr').locator('.cw-bmore').evaluate(turned)).toBe(true)
  expect(await addr.locator('.cw-bclamp').evaluate(all)).toBe(true); await expect(addr).toContainText(LONG)
  const map = card.locator('a.cw-bmap')
  await expect(map).toHaveText(/Open in maps/); await expect(map).toHaveAttribute('target', '_blank'); await expect(map).toHaveAttribute('rel', /noopener/)
  expect(decodeURIComponent((await map.getAttribute('href'))!)).toBe('https://www.google.com/maps/search/?api=1&query=' + LONG)
  await row('cw-baddr').locator('.cw-bmore').click(); await expect(addr).toHaveAttribute('aria-expanded', 'false'); await expect(card.locator('.cw-bmap')).toHaveCount(0)
  // nothing spills out of the card
  expect(await card.locator('.cw-bin').evaluate(el => el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1)).toBe(true)
  const chips = panel(page).locator('.cw-bchips')
  await expect(chips).toContainText('Active'); await expect(chips).toContainText('Met directly'); await expect(chips).toContainText('last exchange')
  await card.getByRole('button', { name: 'Edit person' }).click(); await expect(panel(page).locator('input[name=name]')).toHaveValue('Ngozi Adeyemi')
})

test('a long name, email or website is cut to one line too, and stays a live link', async ({ page, request }) => {
  await add(request, { displayName: 'Major General Babatunde Oluwaseun Adebayo-Williams (Rtd)', email: 'babatunde.adebayo-williams@northgate-holdings-international.example', website: 'www.northgate-holdings-international.example/people/babatunde-adebayo-williams' })
  await open(page); await network(page); await main(page).getByRole('button', { name: /Babatunde/ }).click()
  const card = panel(page).locator('.cw-bcard')
  for (const sel of ['.cw-bname', 'a[href^="mailto:"]', 'a[href^="https:"]']) {
    const r = card.locator(`.cw-brow:has(${sel})`)
    await expect(r).toHaveClass(/long/); expect(await r.locator('.cw-bclamp').evaluate(one)).toBe(true)
    await r.locator('.cw-bmore').click(); expect(await r.locator('.cw-bclamp').evaluate(all)).toBe(true); await expect.poll(() => r.locator('.cw-bmore').evaluate(turned)).toBe(true)
  }
  await expect(card.locator('a[href="mailto:babatunde.adebayo-williams@northgate-holdings-international.example"]')).toHaveCount(1)
  expect(await card.locator('.cw-bin').evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
})

test('a card with little on it shows no empty lines, and a website that is not a web address is never a link', async ({ page, request }) => {
  await add(request, { displayName: 'Tunde Bakare' })
  await add(request, { displayName: 'Short Address', organisation: 'Bakare Stores', workAddress: '12 Marina Road, Lagos' })
  expect((await add(request, { displayName: 'Odd Website', website: 'ftp://files.example/list' })).id).toBeTruthy() // the service already refuses javascript: and the like
  await open(page); await network(page); await main(page).getByRole('button', { name: /Tunde Bakare/ }).click()
  const card = panel(page).locator('.cw-bcard')
  await expect(card).toContainText('Tunde Bakare'); await expect(card.locator('a')).toHaveCount(0); await expect(card.locator('.cw-bline')).toHaveCount(0)
  await expect(card.locator('.cw-bmore:visible')).toHaveCount(0)
  await page.keyboard.press('Escape'); await main(page).getByRole('button', { name: /Odd Website/ }).click()
  await expect(panel(page).locator('.cw-bcard')).toContainText('ftp://files.example/list'); await expect(panel(page).locator('.cw-bcard a')).toHaveCount(0)
  // what fits on one line carries no arrow; a tap on a short address still offers maps
  await page.keyboard.press('Escape'); await main(page).getByRole('button', { name: /Short Address/ }).click()
  const short = panel(page).locator('.cw-baddr'); await expect(short).toContainText('12 Marina Road, Lagos')
  await expect(panel(page).locator('.cw-borg')).toHaveText('Bakare Stores'); await expect(panel(page).locator('.cw-bcard .cw-bmore:visible')).toHaveCount(0)
  await short.click(); await expect(panel(page).locator('a.cw-bmap')).toHaveText(/Open in maps/)
})

test('my network lists people as compact cards with role, organisation and small chips', async ({ page, request }) => {
  await add(request, { displayName: 'Ngozi Adeyemi', roleTitle: 'Chairman', organisation: 'Harbour Lights', city: 'Lagos', tie: 1 })
  await add(request, { displayName: 'Tunde Bakare' })
  await open(page); await network(page)
  const row = main(page).locator('.person', { hasText: 'Ngozi Adeyemi' })
  await expect(row).toContainText('Chairman · Harbour Lights')
  await expect(row.locator('.cw-pchips')).toContainText('Active'); await expect(row.locator('.cw-pchips')).toContainText('Met directly'); await expect(row.locator('.cw-pchips')).toContainText('Lagos')
  await expect(main(page).locator('.person', { hasText: 'Tunde Bakare' }).locator('.cw-pchips')).toContainText('Active')
  await main(page).locator('input[name=q]').fill('harbour'); await expect(main(page).locator('.person')).toHaveCount(1)
})

test('a possible duplicate can be merged: empty details are filled, and where the two differ the member chooses', async ({ page, request }) => {
  const saved = await add(request, { displayName: 'Justice Okoro', roleTitle: 'Chairman', organisation: 'Northgate Hub', phoneE164: '+2348030000150' })
  await open(page); await page.locator('#platCapture').click(); await panel(page).getByRole('button', { name: 'Choose photo' }).first().click()
  await panel(page).getByRole('button', { name: 'Paste text' }).click()
  await panel(page).locator('textarea[name=printed]').fill(['Justice Okoro', 'Chairman & Chief Executive Officer', 'Northgate Hub', '0803 000 0151', 'justice@northgate.example'].join('\n'))
  await panel(page).getByRole('button', { name: 'Fill draft' }).click()
  await expect(field(page, 'name')).toHaveValue('Justice Okoro')
  await panel(page).locator('#cwDraft [name=met]').uncheck(); await panel(page).locator('#cwDraft input[name=basis]').check()
  await panel(page).getByRole('button', { name: 'Confirm & save' }).click()
  await expect(panel(page)).toContainText('Possible duplicate')
  await expect(panel(page).getByRole('button', { name: 'Keep both' })).toBeVisible()
  await panel(page).getByRole('button', { name: 'Merge into Justice Okoro' }).click()
  await expect(panel(page)).toContainText('Merge into Justice Okoro')
  await expect(panel(page).locator('[name=fill_email]')).toBeChecked()
  await expect(panel(page).locator('select[name=pick_role]')).toHaveValue('saved'); await expect(panel(page).locator('select[name=pick_phone]')).toHaveValue('saved')
  await expect(panel(page).locator('select[name=pick_role] option')).toHaveText(['Keep saved · Chairman', 'Use the card’s · Chairman & Chief Executive Officer'])
  await panel(page).locator('select[name=pick_role]').selectOption('card')
  await panel(page).getByRole('button', { name: 'Merge', exact: true }).click()
  await expect(panel(page).locator('.cw-bcard')).toContainText('Chairman & Chief Executive Officer')
  const all = await people(request)
  expect(all).toHaveLength(1)
  expect(all[0]).toMatchObject({ id: saved.id, displayName: 'Justice Okoro', roleTitle: 'Chairman & Chief Executive Officer', email: 'justice@northgate.example', phoneE164: '+2348030000150', organisation: 'Northgate Hub' })
})

test('the list alternates through the brand colours by position, so neighbours never look the same', async ({ page, request }) => {
  for (const n of ['Ada Obi', 'Bola Ade', 'Chidi Eze', 'Dayo Bello', 'Efe Okoro', 'Femi Kuti', 'Gbenga Ojo']) await add(request, { displayName: n, roleTitle: 'Director', organisation: 'Northgate' })
  await open(page); await network(page)
  const rows = main(page).locator('.person'); await expect(rows).toHaveCount(7)
  const look = await rows.evaluateAll(els => els.map(el => { const s = getComputedStyle(el); return { c: Array.from(el.classList).find(x => /^c\d$/.test(x)), bg: s.backgroundColor, ink: s.color, edge: getComputedStyle(el, '::before').backgroundColor } }))
  expect(look.map(l => l.c)).toEqual(['c0', 'c1', 'c2', 'c3', 'c4', 'c0', 'c1'])
  for (let i = 1; i < look.length; i++) expect(look[i].bg).not.toBe(look[i - 1].bg)
  expect(new Set(look.slice(0, 5).map(l => l.bg)).size).toBe(5)
  // the colours are the pastel versions of the brand colours (Felix, 15:40): every card is light, with dark words on it,
  // and a strip of the full colour down its edge
  for (const l of look) { const rgb = l.bg.match(/\d+/g)!.slice(0, 3).map(Number); expect(Math.min(...rgb)).toBeGreaterThanOrEqual(205); expect(l.ink).toBe('rgb(29, 25, 48)') }
  expect(new Set(look.slice(0, 5).map(l => l.edge)).size).toBe(5)
  expect(await rows.first().locator('.text small').evaluate(el => getComputedStyle(el).color)).toBe('rgb(29, 25, 48)')
  // a search keeps the alternation from the top
  await main(page).locator('input[name=q]').fill('o'); const some = await rows.evaluateAll(els => els.map(el => Array.from(el.classList).find(x => /^c\d$/.test(x))))
  expect(some.slice(0, 3)).toEqual(['c0', 'c1', 'c2'].slice(0, some.length))
})
