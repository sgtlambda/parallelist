import assert from 'node:assert/strict'
import test from 'node:test'
import { build } from 'vite'

async function bundle(input) {
  // Importing xterm directly skips the minifier that broke requestMode.
  const { output } = await build({
    logLevel: 'error',
    build: {
      write: false,
      rollupOptions: { input, preserveEntrySignatures: 'strict' },
    },
  })
  const code = output.find((chunk) => chunk.isEntry).code + '\n//# sourceURL=' + input + '.mjs'
  return import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'))
}

test('the production terminal keeps parsing after Codex queries its modes', async (t) => {
  const { Terminal } = await bundle('@xterm/xterm')
  const term = new Terminal()
  t.after(() => term.dispose())
  const replies = []
  term.onData((data) => replies.push(data))
  await new Promise((done) => term.write('\x1b[8$p\x1b[?1007$pOK', done))
  assert.match(replies.join(''), /^\x1b\[8;[0-4]\$y\x1b\[\?1007;[0-4]\$y$/)
  assert.equal(term.buffer.active.getLine(0).translateToString(true), 'OK')
})

test('Codex can move a Kitty preview without resending the PNG', async (t) => {
  const { Terminal } = await bundle('@xterm/xterm')
  const { ImageAddon } = await bundle('@xterm/addon-image')
  // Node has no PNG decoder. Exercise the real parser, cache and buffer cells.
  globalThis.createImageBitmap = async () => ({ width: 1, height: 1, close() {} })
  globalThis.window = { createImageBitmap }
  t.after(() => {
    delete globalThis.createImageBitmap
    delete globalThis.window
  })
  const term = new Terminal()
  const images = new ImageAddon({ sixelSupport: false, iipSupport: false, showPlaceholder: false })
  term.loadAddon(images)
  t.after(() => term.dispose())
  const write = (data) => new Promise((done) => term.write(data, done))
  const graphics = (command) => '\x1b_G' + command + '\x1b\\'
  const place = graphics('a=p,i=49408,c=1,r=1,C=1,q=2;')
  const at = (row) => !!images.getImageAtBufferCell(0, row)
  await write('\x1b[?1049h')
  for (const [remove, free] of [['i,i=49408', 'I,i=49408'], ['a', 'A']]) {
    await write('\x1b[H' + graphics('a=T,t=d,f=100,c=1,r=1,q=2,i=49408,C=1;AAAA'))
    assert.ok(at(0))
    await write('\x1b[4;1H' + graphics('a=d,d=' + remove + ',q=2;') + place)
    assert.ok(!at(0), 'old placement remains')
    assert.ok(at(3), 'lost image after d=' + remove)
    await write(graphics('a=d,d=' + free + ',q=2;') + place)
    assert.ok(!at(3), 'full delete kept the image')
  }
})
