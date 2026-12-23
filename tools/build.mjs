// Builds web/dist. `node tools/build.mjs` builds for test.cuewho.com; `--dev` builds for the local service.
import { build } from 'esbuild'
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
const dev = process.argv.includes('--dev')
const SUPABASE = 'https://qfzptzointccxkdfodcs.supabase.co'
rmSync('web/dist', { recursive: true, force: true }); mkdirSync('web/dist', { recursive: true })
await build({ entryPoints: ['web/src/main.js'], bundle: true, format: 'esm', outfile: 'web/dist/app.js', target: 'es2022', legalComments: 'none',
  define: { __DEV__: String(dev), __API_BASE__: JSON.stringify(dev ? '/api/v1' : SUPABASE + '/functions/v1/api/v1') }, minifySyntax: true })
copyFileSync('web/styles.css', 'web/dist/styles.css')
writeFileSync('web/dist/index.html', readFileSync('web/index.html', 'utf8').replace('__CONNECT__', dev ? "'self'" : `'self' ${SUPABASE}`))
console.log('built web/dist', dev ? '(dev)' : '')
