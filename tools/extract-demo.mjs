// One-off tool, run once for release 1A. Lifts demo 1.1's Personal workspace out of the single-file demo:
//   web/src/personal.js   the Personal factory, unchanged, as an ES module
//   web/styles.css        the platform bar styles and the Personal stylesheet (fonts stay embedded)
//   web/shell.html        the demo's top bar markup, for building web/index.html
// The Teams and Enterprise workspaces and the OCR engine (cwReader, cwWasm, cwEng) are not carried over.
// After this runs, edits are made to the output files, not here.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
const html = readFileSync('docs/demo-1.1/CueWho_Platform_Demo.html', 'utf8')
const mainStart = html.indexOf('"use strict";(()=>{\nconst {personalStyle')
if (mainStart < 0) throw new Error('main script not found')
const main = html.slice(mainStart, html.indexOf('</script>', mainStart))
const lines = main.split('\n')

// line 2: const {personalStyle,...}={...json...}
const styleLine = lines[1], styles = JSON.parse(styleLine.slice(styleLine.indexOf('=') + 1))
const head = [...html.slice(0, html.indexOf('</head>')).matchAll(/<style([^>]*)>([\s\S]*?)<\/style>/g)]
// Same cascade order as the demo: base, the Personal sheet (the demo's #modeStyle), then the platform bar.
const baseCss = head[0][2], barCss = head[2][2], headCss = baseCss + barCss
const first = lines.findIndex(l => l.startsWith('const factories={personal(document,platformAccount){'))
const last = lines.findIndex(l => l.startsWith('},enterprise(document,platformAccount){'))
if (first < 0 || last < 0) throw new Error('Personal factory not found')
mkdirSync('web/src', { recursive: true })
writeFileSync('web/src/personal.js',
  `// CueWho Personal workspace. Lifted from demo 1.1 by tools/extract-demo.mjs, then edited for release 1A.\n` +
  `export function personal(document, platformAccount, hooks) {\n${lines.slice(first + 1, last).join('\n')}\n}\n`)
writeFileSync('web/styles.css', `/* Base */\n${baseCss}\n/* Personal workspace */\n${styles.personalStyle}\n/* Platform bar */\n${barCss}\n`)
const body = html.slice(html.indexOf('<body>') + 6, html.indexOf('<div id="platform">'))
const icon = /<link rel="icon" href="([^"]+)">/.exec(html)[1]
writeFileSync('web/shell.html', `<!-- icon -->\n${icon}\n<!-- bar -->\n${body}\n`)
console.log('personal.js', lines.slice(first + 1, last).length, 'lines;', 'styles', headCss.length + styles.personalStyle.length, 'chars; head style ids:', head.map(m => m[1].trim()).join(' | '))
