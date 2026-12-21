import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import test from 'node:test'
import { build } from 'vite'

// Use the same backend stubs as the component sandbox, but mount the whole
// window. A store test can't tell whether xterm actually got the keyboard.
const chrome = process.env.CHROME_BIN ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'

test('resuming a window with kept terminals', { skip: !existsSync(chrome) && 'set CHROME_BIN' }, async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'parallelist-resume-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const { output } = await build({
    mode: 'sandbox',
    logLevel: 'error',
    build: {
      write: false, cssCodeSplit: false,
      rollupOptions: { input: 'tests/resume.browser.js', output: { format: 'iife', inlineDynamicImports: true } },
    },
  })
  const file = join(dir, 'index.html')
  writeFileSync(join(dir, 'window.js'), output.find((c) => c.isEntry).code)
  writeFileSync(file, `<!doctype html><style>${output.find((c) => c.fileName.endsWith('.css')).source}</style>
    <div id="app"></div><pre id="result">did not finish</pre><script src="window.js"></script>`)

  for (const scenario of ['terminal', 'overview', 'late', 'interrupted', 'exited', 'switch', 'ready', 'scroll']) {
    await t.test(scenario, () => {
      const html = execFileSync(chrome, [
        '--headless=new', '--disable-background-networking', '--no-first-run',
        `--user-data-dir=${dir}/profile`, '--window-size=1280,800',
        '--virtual-time-budget=3000', '--dump-dom', pathToFileURL(file).href + '#' + scenario,
      ], { encoding: 'utf8', timeout: 20000, stdio: ['ignore', 'pipe', 'pipe'] })
      assert.equal(html.match(/<pre id="result">([^<]*)<\/pre>/)?.[1], 'ok')
    })
  }
})
