import { test, expect } from '@playwright/test'
const A = '00000000-0000-4000-8000-0000000000a1'
test('nothing private is left in the browser after saving', async ({ page, request }) => {
  await request.get('/__reset')
  const cacheable: string[] = []
  page.on('response', r => { if (r.url().includes('/api/') && r.headers()['cache-control'] !== 'no-store') cacheable.push(r.url()) })
  await page.goto('/?as=' + A); await expect(page.locator('#app nav')).toBeVisible()
  await page.locator('#platCapture').click()
  await page.locator('#panel select[name=pid]').selectOption('new'); await page.locator('#panel input[name=name]').fill('Zainab Secret')
  await page.locator('#panel input[name=basis]').check(); await page.locator('#panel textarea[name=summary]').fill('Send the confidential term sheet')
  await page.locator('#panel select[name=side]').selectOption('I owe them'); await page.locator('#panel').getByRole('button', { name: 'Save capture' }).click()
  await expect(page.locator('#dialogTitle')).toHaveText('Commitment')
  const kept = await page.evaluate(async () => ({
    local: Object.keys(localStorage).filter(k => !/^sb-.*-auth-token$/.test(k)), session: JSON.stringify({ ...sessionStorage }),
    dbs: (await indexedDB.databases()).map(d => d.name), caches: await caches.keys() }))
  expect(kept.local).toEqual([]); expect(kept.session).not.toContain('Zainab'); expect(kept.session).not.toContain('term sheet')
  expect(kept.dbs).toEqual([]); expect(kept.caches).toEqual([]); expect(cacheable).toEqual([])
})
