// Found on live, 23 December 2026: release 1B was uploaded, but Hostinger's CDN and the founders' browsers kept serving
// release 1A's app.js for up to seven days, because both releases used the same file name.
import { test, expect, beforeAll, afterAll } from 'vitest'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

let out = ''
beforeAll(() => { out = mkdtempSync(join(tmpdir(), 'cue-build-')); execFileSync('node', ['tools/build.mjs', '--dev'], { env: { ...process.env, CUEWHO_OUT: out }, stdio: 'pipe' }) }, 60_000)
afterAll(() => rmSync(out, { recursive: true, force: true }))
const digest = (file: string) => createHash('sha256').update(readFileSync(join(out, file))).digest('hex').slice(0, 16)

test('the script and the stylesheet are named by their content, and the page points at exactly those files', () => {
  const files = readdirSync(out).sort(), page = readFileSync(join(out, 'index.html'), 'utf8')
  const script = files.find(f => /^app\.[0-9a-f]{16}\.js$/.test(f)), sheet = files.find(f => /^styles\.[0-9a-f]{16}\.css$/.test(f))
  const reader = files.filter(f => f.startsWith('reader'))
  expect(files).toEqual(['.htaccess', script, 'index.html', sheet, ...reader].sort())
  expect(script).toBe(`app.${digest(script!)}.js`); expect(sheet).toBe(`styles.${digest(sheet!)}.css`)
  expect(page).toContain(`<script type="module" src="${script}"></script>`); expect(page).toContain(`<link rel="stylesheet" href="${sheet}">`)
  expect(page).not.toMatch(/(?:src|href)="(?:app\.js|styles\.css)"/)
})
test('the page itself is never kept by a browser or a CDN; the content-named files may be kept for good', () => {
  const rules = readFileSync(join(out, '.htaccess'), 'utf8')
  expect(rules).toMatch(/<FilesMatch "\\\.html\$">\s*Header always set Cache-Control "no-cache, must-revalidate"/)
  expect(rules).toMatch(/<FilesMatch "\\\.\[0-9a-f\]\{16\}\\\.\(js\|css\|bin\)\$">\s*Header always set Cache-Control "public, max-age=31536000, immutable"/)
})

// Release 2A: the card reader ships as three files of the site, named by their content and fetched only when Scan is opened.
test('the card reader is three content-named files, the script names exactly those, and nothing of it is in the page', () => {
  const files = readdirSync(out), page = readFileSync(join(out, 'index.html'), 'utf8')
  const worker = files.find(f => /^reader\.[0-9a-f]{16}\.js$/.test(f))!, core = files.find(f => /^reader-core\.[0-9a-f]{16}\.bin$/.test(f))!, eng = files.find(f => /^reader-eng\.[0-9a-f]{16}\.bin$/.test(f))!
  expect(files.filter(f => f.startsWith('reader')).sort()).toEqual([worker, core, eng].sort())
  expect(worker).toBe(`reader.${digest(worker)}.js`); expect(core).toBe(`reader-core.${digest(core)}.bin`); expect(eng).toBe(`reader-eng.${digest(eng)}.bin`)
  const app = readFileSync(join(out, files.find(f => /^app\./.test(f))!), 'utf8')
  for (const f of [worker, core, eng]) { expect(app).toContain(f); expect(page).not.toContain(f) }
  expect(app.length).toBeLessThan(1_500_000) // the reader is not bundled into the app
  // both data files are gzip streams (1f 8b), as the worker expects; the worker carries its licence notice
  for (const f of [core, eng]) expect([...readFileSync(join(out, f)).subarray(0, 2)]).toEqual([0x1f, 0x8b])
  expect(readFileSync(join(out, core)).length).toBeGreaterThan(500_000); expect(readFileSync(join(out, eng)).length).toBeGreaterThan(1_000_000)
  expect(readFileSync(join(out, worker), 'utf8').slice(0, 600)).toMatch(/Apache License, Version 2\.0/)
})
test('the camera and microphone are allowed for this site only, and location for nobody', () => {
  expect(readFileSync(join(out, '.htaccess'), 'utf8')).toContain('Header always set Permissions-Policy "camera=(self), microphone=(self), geolocation=()"')
})
