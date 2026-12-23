// Release 1C: dictation. Signed in, speech is turned into words on the device or not at all. The browser's remote
// speech service is never started, and where on-device speech is missing the member is pointed to the keyboard microphone.
import { test, expect, type Page } from '@playwright/test'
const A = '00000000-0000-4000-8000-0000000000a1'
const panel = (page: Page) => page.locator('#panel')
const KEYBOARD = 'Use the microphone on your keyboard to dictate. CueWho receives the words, not the audio.'
/** A stand-in for the browser's speech recognition that records how it was started. */
const fake = (opts: { local: boolean; available?: string }) => `
  window.__speech = [];
  class FakeRecognition {
    constructor() { this.lang = ''; ${opts.local ? 'this.processLocally = false;' : ''} }
    start() { window.__speech.push({ processLocally: this.processLocally, lang: this.lang }); setTimeout(() => { this.onstart && this.onstart(); this.onresult && this.onresult({ results: [[{ transcript: 'I met Sade Bello at the Lagos summit' }]] }) }, 30) }
    stop() { setTimeout(() => this.onend && this.onend(), 10) }
    abort() {}
  }
  ${opts.local ? 'Object.defineProperty(FakeRecognition.prototype, "processLocally", { value: false, writable: true, configurable: true });' : ''}
  ${opts.available ? `FakeRecognition.available = async o => { window.__asked = o; return ${JSON.stringify(opts.available)} };` : ''}
  window.SpeechRecognition = FakeRecognition; window.webkitSpeechRecognition = FakeRecognition;`
const none = 'delete window.SpeechRecognition; delete window.webkitSpeechRecognition; Object.defineProperty(window, "SpeechRecognition", { value: undefined }); Object.defineProperty(window, "webkitSpeechRecognition", { value: undefined });'
const note = async (page: Page, script: string, who: string | null = A) => {
  await page.addInitScript(script)
  if (who) { await page.goto('/?as=' + who); await expect(page.locator('#app nav')).toBeVisible() }
  else { await page.goto('/'); await page.getByRole('button', { name: /practice/i }).click(); await expect(page.locator('#app nav')).toBeVisible() }
  await page.locator('#platCapture').click(); await panel(page).getByText('Type a note').first().click()
  await expect(panel(page).locator('textarea[name=spoken]')).toBeVisible()
}

test.beforeEach(async ({ request }) => { await request.get('/__reset'); await request.get('/__seed?who=A') })

test('where the browser can do it on the device: Start speaking, recognition started with processLocally true, the words land in the note', async ({ page }) => {
  await note(page, fake({ local: true, available: 'available' }))
  await expect(panel(page).getByRole('button', { name: 'Start speaking' })).toBeVisible()
  await expect(panel(page)).toContainText('turned into words on this device'); await expect(panel(page)).toContainText('CueWho receives the words, not the audio')
  await expect(panel(page).locator('select[name=engine]')).toHaveCount(0); await expect(panel(page).getByText(/Browser service|speech service/)).toHaveCount(0)
  await expect(panel(page).locator('select[name=voiceLang]')).toBeVisible()
  await panel(page).getByRole('button', { name: 'Start speaking' }).click()
  await expect(panel(page).locator('textarea[name=spoken]')).toHaveValue('I met Sade Bello at the Lagos summit')
  expect(await page.evaluate(() => (window as any).__speech)).toEqual([{ processLocally: true, lang: 'en-NG' }])
  expect(await page.evaluate(() => (window as any).__asked)).toEqual({ langs: ['en-NG'], processLocally: true })
  await panel(page).getByRole('button', { name: 'Stop' }).click(); await expect(panel(page).getByRole('button', { name: 'Start speaking' })).toBeVisible()
})

for (const [what, script] of [
  ['has speech recognition but cannot keep it on the device', fake({ local: false })],
  ['says on-device speech is unavailable for the language', fake({ local: true, available: 'unavailable' })],
  ['would have to download a language pack first', fake({ local: true, available: 'downloadable' })],
  ['has no speech recognition at all', none],
] as const) test(`where the browser ${what}: no Start speaking, and the keyboard microphone line instead`, async ({ page }) => {
  await note(page, script)
  await expect(panel(page)).toContainText(KEYBOARD)
  await expect(panel(page)).toContainText('How your keyboard handles the audio is set on your phone, not by CueWho.') // design decision 1
  await expect(panel(page).getByRole('button', { name: 'Start speaking' })).toHaveCount(0)
  await expect(panel(page).locator('select[name=engine]')).toHaveCount(0); await expect(panel(page).getByText(/Browser service/)).toHaveCount(0)
  expect(await page.evaluate(() => (window as any).__speech ?? [])).toEqual([]) // recognition was never started
  await panel(page).locator('textarea[name=spoken]').fill('Met Sade Bello at the Lagos summit. I promised to send the deck on Friday.')
  await panel(page).getByRole('button', { name: 'Review details' }).click()
  await expect(page.locator('#dialogTitle')).toHaveText('Review your note'); await expect(panel(page).locator('input[name=vName]')).toHaveValue('Sade Bello') // typing (or the keyboard's own dictation) still works
})

test('signed in, the note screen offers no sample notes and no invented-details wording', async ({ page }) => {
  await note(page, fake({ local: true, available: 'available' }))
  await expect(panel(page).getByText('Try a sample note')).toBeHidden()
  await expect(panel(page).getByRole('button', { name: 'SheCode.ai' })).toBeHidden()
  await expect(panel(page).getByText(/fictional|invented/i)).toHaveCount(0)
})

test('practice is as it was: sample notes, and no speech controls', async ({ page }) => {
  await note(page, fake({ local: true, available: 'available' }), null)
  await expect(panel(page).getByText('Try a sample note')).toBeVisible()
  await expect(panel(page).getByRole('button', { name: 'Start speaking' })).toBeHidden()
  await expect(panel(page).getByText(KEYBOARD)).toHaveCount(0)
})

// 23 December 2026, after release 1C went live: on Felix's phone (Samsung Internet on Android) opening "Type a note"
// crashed the tab. The only new thing that screen did was ask the browser, through SpeechRecognition.available(),
// whether on-device speech was ready. On a phone or tablet that question must never be asked.
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; SAMSUNG SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/29.0 Chrome/136.0.0.0 Mobile Safari/537.36'
const asked = (page: Page) => page.evaluate(() => (window as any).__asked ?? null)

test('on a phone the browser is never asked about on-device speech: the keyboard line shows straight away', async ({ browser }) => {
  const context = await browser.newContext({ userAgent: ANDROID, viewport: { width: 360, height: 760 }, hasTouch: true, isMobile: true })
  const page = await context.newPage()
  await note(page, fake({ local: true, available: 'available' })) // even a browser that claims it can
  await expect(panel(page)).toContainText(KEYBOARD); await expect(panel(page).getByRole('button', { name: 'Start speaking' })).toHaveCount(0)
  await page.waitForTimeout(300)
  expect(await asked(page)).toBeNull()
  await panel(page).locator('textarea[name=spoken]').fill('Met Sade Bello at the Lagos summit. I promised to send the deck on Friday.')
  await panel(page).getByRole('button', { name: 'Review details' }).click(); await expect(page.locator('#dialogTitle')).toHaveText('Review your note')
  await context.close()
})

test('a phone showing the "desktop site" (a desktop name, but a finger for a pointer) is not asked either', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 980, height: 1800 }, hasTouch: true, isMobile: true }) // default desktop user agent
  const page = await context.newPage()
  await note(page, fake({ local: true, available: 'available' }))
  await expect(panel(page)).toContainText(KEYBOARD); await page.waitForTimeout(300)
  expect(await asked(page)).toBeNull()
  await context.close()
})

test('if asking ever fails to come back (the tab died), this browser is not asked again: the note screen opens with the keyboard line', async ({ page }) => {
  // a desktop browser whose answer never arrives
  await note(page, fake({ local: true, available: 'available' }).replace('return "available"', 'return new Promise(() => {})'))
  await expect.poll(() => asked(page)).not.toBeNull()
  expect(await page.evaluate(() => localStorage.getItem('cuewho.speech'))).toBe('asking')
  await page.reload(); await expect(page.locator('#app nav')).toBeVisible()
  await page.evaluate(() => { (window as any).__asked = undefined })
  await page.locator('#platCapture').click(); await panel(page).getByText('Type a note').first().click()
  await expect(panel(page)).toContainText(KEYBOARD); await page.waitForTimeout(300)
  expect(await asked(page)).toBeNull()
})

test('on a desktop where asking works, the answer is remembered as fine and Start speaking is offered each time', async ({ page }) => {
  await note(page, fake({ local: true, available: 'available' }))
  await expect(panel(page).getByRole('button', { name: 'Start speaking' })).toBeVisible()
  expect(await page.evaluate(() => localStorage.getItem('cuewho.speech'))).toBe('ok')
  await page.reload(); await expect(page.locator('#app nav')).toBeVisible()
  await page.locator('#platCapture').click(); await panel(page).getByText('Type a note').first().click()
  await expect(panel(page).getByRole('button', { name: 'Start speaking' })).toBeVisible()
})
