import { defineConfig } from '@playwright/test'
export default defineConfig({
  testDir: 'test/e2e', timeout: 60_000, workers: 1, reporter: 'line',
  use: { baseURL: 'http://localhost:4173', channel: 'chrome' },
  webServer: { command: 'node tools/build.mjs --dev && node --experimental-strip-types tools/dev-server.ts', url: 'http://localhost:4173', reuseExistingServer: false, timeout: 60_000 },
})
