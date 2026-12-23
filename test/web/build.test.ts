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
  expect(files).toEqual(['.htaccess', script, 'index.html', sheet].sort())
  expect(script).toBe(`app.${digest(script!)}.js`); expect(sheet).toBe(`styles.${digest(sheet!)}.css`)
  expect(page).toContain(`<script type="module" src="${script}"></script>`); expect(page).toContain(`<link rel="stylesheet" href="${sheet}">`)
  expect(page).not.toMatch(/(?:src|href)="(?:app\.js|styles\.css)"/)
})
test('the page itself is never kept by a browser or a CDN; the content-named files may be kept for good', () => {
  const rules = readFileSync(join(out, '.htaccess'), 'utf8')
  expect(rules).toMatch(/<FilesMatch "\\\.html\$">\s*Header always set Cache-Control "no-cache, must-revalidate"/)
  expect(rules).toMatch(/<FilesMatch "\\\.\[0-9a-f\]\{16\}\\\.\(js\|css\)\$">\s*Header always set Cache-Control "public, max-age=31536000, immutable"/)
})
