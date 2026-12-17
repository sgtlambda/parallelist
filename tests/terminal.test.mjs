import assert from 'node:assert/strict'
import test from 'node:test'
import { build } from 'vite'

test('the production terminal keeps parsing after Codex queries its modes', async (t) => {
  // Importing xterm directly skips the minifier that broke requestMode.
  const { output } = await build({
    logLevel: 'error',
    build: {
      write: false,
      rollupOptions: { input: '@xterm/xterm', preserveEntrySignatures: 'strict' },
    },
  })
  const code = output.find((chunk) => chunk.isEntry).code + '\n//# sourceURL=xterm-bundle.mjs'
  const { Terminal } = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'))
  const term = new Terminal()
  t.after(() => term.dispose())
  const replies = []
  term.onData((data) => replies.push(data))
  await new Promise((done) => term.write('\x1b[8$p\x1b[?1007$pOK', done))
  assert.match(replies.join(''), /^\x1b\[8;[0-4]\$y\x1b\[\?1007;[0-4]\$y$/)
  assert.equal(term.buffer.active.getLine(0).translateToString(true), 'OK')
})
