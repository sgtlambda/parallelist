import { createApp, nextTick } from 'vue'
import App from '../src/App.vue'
import '../src/styles.css'
import { installThemes } from '../src/themes'
import { backend } from '../src/sandbox/backend'
import { config, overview } from '../src/sandbox/fixtures'
import { currentView } from '../src/resume'
import { nextWaiting, queue, working } from '../src/attention'
import { projectId, selectProject, selectedBranch, selectedTerminal } from '../src/store'
import { running, shown } from '../src/terminalState'

const scenario = location.hash.slice(1)
const late = ['late', 'interrupted'].includes(scenario)
const result = document.getElementById('result')
const check = (condition, message) => { if (!condition) throw new Error(message) }
const pause = () => new Promise((resolve) => setTimeout(resolve, 100))

async function run() {
  installThemes()
  const ov = overview()
  const [, a, b, c] = ov.workspaces.map(({ path, kind, branch }) => ({
    path, kind, branch, projectId: 'app', activeAt: 900, status: null, ready: false,
    waitingSince: null, workingSince: null, message: null,
  }))
  const docs = { ...a, path: '/docs/topic', projectId: 'docs', branch: 'topic' }
  const view = scenario === 'overview'
    ? { terminal: null, overview: { projectId: 'app', path: a.path, branch: a.branch }, shown: [b.path], place: null }
    : { terminal: a.path, overview: null, shown: [b.path, a.path], place: 100 }
  view.background = [docs.path]
  view.shown.unshift(docs.path)
  const terminals = [
    { ...a, branch: 'old-name', status: 'working', workingSince: 400 },
    { ...b, status: 'blocked', waitingSince: 200 },
    { ...c, status: 'working', workingSince: 300 },
    docs,
  ]
  if (scenario === 'ready') {
    terminals[0] = { ...a, status: 'done', ready: true, waitingSince: 100 }
  }
  const opens = []
  const reports = []
  const writes = []
  let quit, refreshes = 0
  backend.handle({
    set_create_menu: () => {}, set_close_menu: () => {},
    get_config: () => config({ selectedProjectId: late ? 'app' : 'docs' }),
    peek: () => scenario === 'switch' ? new Promise(() => {}) : ov,
    refresh: () => {
      refreshes++
      return scenario === 'switch' ? new Promise(() => {}) : ov
    },
    terminal_list: () => {
      if (late) return [null, []]
      backend.emit('terminal-status', { ...b, status: 'done', ready: true, waitingSince: 200 })
      if (scenario === 'exited') backend.emit('terminal-exit', a.path)
      return [view, terminals]
    },
    terminal_viewing: ({ view }) => reports.push(view),
    terminal_open: (args) => {
      opens.push(args)
      // Terminal queries in the replay generate replies without the user typing.
      const modes = scenario === 'scroll' ? '\x1b[?1049h\x1b[?1002h\x1b[?1006h' : ''
      args.channel.onmessage(new TextEncoder().encode(modes + '\x1b[5n\x1b[>q\x1b[?u\x1b[6n\x1bP$qm\x1b\\OK').buffer)
      return { started: false, terminal: terminals.find((t) => t.path === args.path) }
    },
    terminal_resize: () => {},
    terminal_write: (args) => { writes.push(args); return 900 },
    terminal_question: () => null,
    quit_app: (args) => { quit = args },
  })
  createApp(App).mount('#app')
  await pause()
  if (late) {
    if (scenario === 'interrupted') window.dispatchEvent(new KeyboardEvent('keydown', { metaKey: true, key: 'f' }))
    for (const terminal of terminals) backend.emit('terminal-status', terminal)
    backend.emit('terminal-restored', view)
    await pause()
  }
  check(refreshes === 1, 'expected one project refresh, got ' + refreshes)
  if (scenario === 'switch') {
    check(selectedTerminal.value === a.path, 'waited on git')
    void selectProject('docs')
    await nextTick()
    check(selectedTerminal.value === docs.path, 'lost background selection')
    void selectProject('app')
    await nextTick()
    check(selectedTerminal.value === a.path && opens.length === 2, 'lost selection during refresh')
    check(document.activeElement.closest('.xterm'), 'lost keyboard after switching back')
    return
  }
  if (scenario === 'exited') {
    check(!running.has(a.path) && !shown.has(a.path) && !opens.length, 'exited shell resurrected')
    return
  }
  if (scenario === 'interrupted') {
    check(document.activeElement.type === 'search' && !opens.length, 'late restore stole focus')
    check(queue.value.length === 1, 'late statuses missing')
    return
  }
  check(projectId.value === 'app' && selectedBranch.value === a.branch, 'lost workspace after rename')
  check(shown.has(b.path), 'forgot other terminal')
  if (scenario === 'overview') {
    check(!opens.length && currentView.value.overview.path === a.path, 'lost overview')
    return
  }
  check(selectedTerminal.value === a.path && opens.length === 1 && opens[0].attachOnly, 'wrong attachment')
  check(document.activeElement.closest('.xterm'), 'keyboard missing')
  check(writes.length && writes.every((w) => !w.typed), 'replay counted as typing')
  check(reports.at(-1)?.terminal === a.path && (late || reports.every((v) => v.terminal)), 'reported empty pane')
  check(queue.value[0].here && queue.value[0].place === 100, 'lost held place')
  check(nextWaiting.value.path === b.path && nextWaiting.value.kind === (late ? 'blocked' : 'ready'), 'stale wait')
  check(working.value[0].since === 300, 'lost turn age')
  if (scenario === 'scroll') {
    const screen = document.querySelector('.xterm-screen')
    const { left, top } = screen.getBoundingClientRect()
    const wheel = () => {
      writes.length = 0
      screen.dispatchEvent(new WheelEvent('wheel', {
        bubbles: true, cancelable: true, deltaY: -1, deltaMode: WheelEvent.DOM_DELTA_LINE,
        clientX: left + 10, clientY: top + 10,
      }))
      check(writes.every((w) => !w.typed), 'scroll counted as typing')
      return writes.map((w) => w.data).join('')
    }
    check(screen.closest('.alt-screen'), 'lost alternate screen')
    check(/^\x1b\[<64;\d+;\d+M$/.test(wheel()), 'wheel did not reach the TUI as a mouse report')
    const output = (data) => opens[0].channel.onmessage(new TextEncoder().encode(data).buffer)
    output('\x1b[?1002;1006l\x1b[?1h')
    await pause()
    check(wheel() === '\x1bOA', 'wheel did not send an application cursor key')
    output('\x1b[?1;1049l')
    await pause()
    check(!screen.closest('.alt-screen') && !wheel(), 'wheel still sent input after TUI exit')
    return
  }
  if (scenario === 'ready') {
    check(queue.value[0].kind === 'ready', 'looking cleared a turn')
    backend.emit('terminal-status', { ...a, status: 'done' })
    await nextTick()
    check(queue.value[0].kind === 'answered', 'lost card after reply')
    backend.emit('terminal-status', { ...a, status: 'done', ready: true, waitingSince: 500 })
    await nextTick()
    check(queue.value[0].place === 100, 'on-screen card jumped after new turn')
    window.dispatchEvent(new KeyboardEvent('keydown', { metaKey: true, shiftKey: true, key: 'S' }))
    backend.emit('terminal-status', { ...a, status: 'done', ready: true, waitingSince: 600 })
    await nextTick()
    check(queue.value[1].place === 600 && currentView.value.place === 600, 'snooze lost')
    return
  }
  backend.emit('confirm-quit', [3, 1, true])
  await nextTick()
  document.querySelector('#quit-title').closest('dialog').querySelector('[autofocus]').click()
  check(quit.view.terminal === a.path && quit.view.place === 100, 'quit lost the pane')
  document.querySelector('dialog .btn').click()
  await nextTick()
  window.dispatchEvent(new KeyboardEvent('keydown', { metaKey: true, key: 'Enter' }))
  await nextTick()
  check(selectedTerminal.value === b.path && working.value[1].path === a.path, 'wrong next card')
  check(reports.at(-1).terminal === b.path, 'wrong view after switching')
}

run().then(() => { result.textContent = 'ok' }, (error) => { result.textContent = String(error) })
