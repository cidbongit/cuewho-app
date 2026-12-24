// From Christiana's phone (Samsung Galaxy A07), 24 December 2026: on Follow-ups the Project filter was squeezed to a
// sliver, so its label broke into "Pro / jec / t" and its choice could not be read. A filter field must stay wide
// enough to read at every phone width, and with the phone's text size turned up.
import { test, expect } from '@playwright/test'
for (const [width, text] of [[320, 100], [360, 100], [360, 130], [384, 100], [390, 100], [412, 100], [412, 130], [480, 115], [600, 100]] as const)
  test(`filter fields stay readable at ${width}px wide with text at ${text}%`, async ({ page }) => {
    await page.setViewportSize({ width, height: 820 })
    await page.goto('/'); await page.getByRole('button', { name: /practice/i }).click()
    await page.evaluate(s => { document.documentElement.style.fontSize = s + '%' }, text)
    for (const tab of ['Follow-ups', 'My network']) {
      await page.locator('#app nav').getByRole('button', { name: new RegExp('^' + tab) }).first().click(); await expect(page.locator('.filters')).toBeVisible()
      const fields = await page.locator('.filters .field').evaluateAll(els => els.map(el => { const label = el.querySelector('label'), s = label ? getComputedStyle(label) : null
        return { name: label?.textContent?.trim(), width: Math.round(el.getBoundingClientRect().width), labelLines: label && s ? Math.round(label.getBoundingClientRect().height / parseFloat(s.lineHeight)) : 1 } }))
      expect(fields.length).toBeGreaterThan(1)
      for (const f of fields) { expect([tab, f.name, f.width >= 120]).toEqual([tab, f.name, true]); expect([tab, f.name, f.labelLines]).toEqual([tab, f.name, 1]) }
      // nothing in the row runs off the side of the screen
      expect(await page.locator('.filters').evaluate(el => Array.from(el.children).every(c => c.getBoundingClientRect().right <= document.documentElement.clientWidth + 1))).toBe(true)
    }
  })
