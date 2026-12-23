// Builds web/dist. `node tools/build.mjs` builds for test.cuewho.com; `--dev` builds for the local service.
import { build } from 'esbuild'
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
const dev = process.argv.includes('--dev')
const SUPABASE = 'https://qfzptzointccxkdfodcs.supabase.co'
// The publishable key is public by design (it only identifies the project). It is read from the environment, not stored here.
const KEY = process.env.CUEWHO_PUBLISHABLE_KEY ?? ''
if (!dev && !KEY) { console.error('Set CUEWHO_PUBLISHABLE_KEY to the project\'s publishable key before building for test.cuewho.com.'); process.exit(1) }
rmSync('web/dist', { recursive: true, force: true }); mkdirSync('web/dist', { recursive: true })
await build({ entryPoints: ['web/src/main.js'], bundle: true, format: 'esm', outfile: 'web/dist/app.js', target: 'es2022', legalComments: 'none',
  define: { __DEV__: String(dev), __API_BASE__: JSON.stringify(dev ? '/api/v1' : SUPABASE + '/functions/v1/api/v1'),
    __SUPABASE_URL__: JSON.stringify(SUPABASE), __SUPABASE_KEY__: JSON.stringify(KEY) },
  alias: { '#auth': dev ? './web/src/auth-dev.js' : './web/src/auth.js' }, minifySyntax: true, minify: !dev })
copyFileSync('web/styles.css', 'web/dist/styles.css')
copyFileSync('web/site.htaccess', 'web/dist/.htaccess') // response headers the page cannot set for itself (no framing, no indexing)
writeFileSync('web/dist/index.html', readFileSync('web/index.html', 'utf8').replace('__CONNECT__', dev ? "'self'" : `'self' ${SUPABASE}`))
console.log('built web/dist', dev ? '(dev)' : '')
