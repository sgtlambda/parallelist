import { Channel } from '@tauri-apps/api/core'
import { FitAddon } from '@xterm/addon-fit'
import { ImageAddon } from '@xterm/addon-image'
import { WebLinksAddon } from '@xterm/addon-web-links'
import { Terminal, type ITheme } from '@xterm/xterm'
import '@xterm/xterm/css/xterm.css'
import { computed, nextTick, watch } from 'vue'
import { api, onTerminalExit, onTerminalStatus, type TerminalMessage } from './api'
import { goToWorkspace, saveConfig, state } from './store'
import { normalizePath } from './tasks'
import { shownGamma, shownTheme } from './themes'
import { activeAt, homeOf, running, setStatus, shown, statuses } from './terminalState'

/**
 * Terminals in the detail pane: a shell per workspace, in the backend
 * (`src-tauri/src/terminal.rs`), drawn here by xterm.
 *
 * Two pieces of state, kept apart because they are keyed differently:
 *
 * - **What each workspace shows**: its overview, or its terminal (`shown`).
 *   Per directory, so switching branches or projects and back lands where it
 *   was left, whatever became of the branch in it. In memory only.
 * - **The sessions**, one per workspace directory. A session owns its own
 *   DOM: the xterm is `open()`ed into an element once, and that element is
 *   moved between hosts rather than rebuilt, so scrollback, scroll position
 *   and selection survive any amount of switching.
 *
 * The shells themselves outlive the webview: after a reload `syncTerminals`
 * marks the running ones, and the first time one is shown its session
 * attaches to it and gets its recent output replayed.
 */

/** Where each workspace's terminal was last asked for, which is where its
 *  shell is at home when it starts (`TerminalInfo`). One already running
 *  keeps the home it has. */
const startOn = new Map<string, { projectId: string; branch: string }>()

/** Go to a workspace and show its terminal rather than its overview. `branch`
 *  is only where it is thought to be: the name it has if a shell starts now. */
export function showTerminal(projectId: string | null, branch: string | null, path: string) {
  if (!projectId || !branch) return
  const key = normalizePath(path)
  shown.delete(key)
  shown.add(key)
  startOn.set(key, { projectId, branch })
  goToWorkspace(projectId, key, branch)
}

export function showOverview(path: string) {
  shown.delete(normalizePath(path))
}

interface Session {
  path: string
  el: HTMLDivElement
  term: Terminal
  fit: FitAddon
  /** `new` until first shown; `exited` waits for Enter to start another. */
  state: 'new' | 'starting' | 'running' | 'exited'
  /** Typed but not yet sent: while the shell starts, or while the previous
   *  write is still in flight. */
  pending: string
  /** Whether anything in `pending` was typed. */
  pendingTyped: boolean
  /** A wheel event is being handled: what xterm sends for it isn't typing. */
  wheeling: boolean
  writing: boolean
  disposed: boolean
}

/**
 * xterm answers queries even when replaying a backlog. Forward those
 * answers without clearing a waiting turn. A wheel in the alternate screen
 * can send real arrow keys, which only the wheel handler can tell apart.
 */
const NOT_TYPED = [
  /^(?:\x1b\[[IO]|\x1b\[<\d+;\d+;\d+[Mm])+$/, // focus and mouse
  /^\x1b_Gi=\d+(?:,p=\d+)?;[^\x1b]*\x1b\\$/, // Kitty graphics
  /^\x1b\[(?:[468];\d+;\d+t|\?\d+;\d+;[\d;]+S)$/, // window, cell and graphics sizes
  /^\x1b\[(?:\??\d+;\d+\$y|[?>][\d;]+c|\??\d+;\d+R)$/, // mode, device and cursor reports
  /^\x1b\]1[012];rgb:[\da-f/]+\x1b\\$/i, // terminal colours
]

const sessions = new Map<string, Session>()

const dark = window.matchMedia('(prefers-color-scheme: dark)')

/** `#rrggbb` at an opacity, for xterm, which can't take `color-mix`. */
function withAlpha(hex: string, alpha: number): string | undefined {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex)
  if (!m) return undefined
  const [r, g, b] = m.slice(1).map((h) => parseInt(h, 16))
  return `rgba(${r}, ${g}, ${b}, ${alpha})`
}

/** The pane's own colours, read from the stylesheet so the terminal sits in
 *  it rather than on it, in whichever theme is shown. ANSI colours are VS
 *  Code's: its light palette is one of few where yellow and white stay
 *  readable on white. */
function theme(): ITheme {
  const css = getComputedStyle(document.documentElement)
  const v = (name: string) => css.getPropertyValue(name).trim()
  const base: ITheme = {
    // The island's own colour, so the terminal is the island rather than a
    // panel set into it.
    background: v('--bg'),
    foreground: v('--text'),
    cursor: v('--text'),
    cursorAccent: v('--bg'),
  }
  return dark.matches
    ? {
        ...base,
        selectionBackground: withAlpha(v('--accent'), 0.35) ?? 'rgba(75, 139, 255, 0.35)',
        black: '#000000', red: '#cd3131', green: '#0dbc79', yellow: '#e5e510',
        blue: '#2472c8', magenta: '#bc3fbc', cyan: '#11a8cd', white: '#e5e5e5',
        brightBlack: '#666666', brightRed: '#f14c4c', brightGreen: '#23d18b',
        brightYellow: '#f5f543', brightBlue: '#3b8eea', brightMagenta: '#d670d6',
        brightCyan: '#29b8db', brightWhite: '#e5e5e5',
      }
    : {
        ...base,
        selectionBackground: withAlpha(v('--accent'), 0.25) ?? 'rgba(47, 111, 237, 0.25)',
        black: '#000000', red: '#cd3131', green: '#00bc00', yellow: '#949800',
        blue: '#0451a5', magenta: '#bc05bc', cyan: '#0598bc', white: '#555555',
        brightBlack: '#666666', brightRed: '#cd3131', brightGreen: '#14ce14',
        brightYellow: '#b5ba00', brightBlue: '#0451a5', brightMagenta: '#bc05bc',
        brightCyan: '#0598bc', brightWhite: '#a5a5a5',
      }
}

/** Zoom is the font size, one for every terminal. 12 is 100%. */
export const FONT_SIZE = { min: 8, base: 12, max: 24 }

export const fontSize = computed(() => state.config?.terminalFontSize ?? FONT_SIZE.base)
export const zoomPercent = computed(() => Math.round((fontSize.value / FONT_SIZE.base) * 100))

let saveTimer = 0

/** A point bigger or smaller, or back to 100% with `0`. Written to the config
 *  once the presses stop, rather than once per press. */
export function zoomTerminals(step: 1 | -1 | 0) {
  const config = state.config
  if (!config) return
  const next = step === 0 ? FONT_SIZE.base : fontSize.value + step
  config.terminalFontSize = Math.min(FONT_SIZE.max, Math.max(FONT_SIZE.min, next))
  window.clearTimeout(saveTimer)
  saveTimer = window.setTimeout(() => {
    if (state.config) void saveConfig(JSON.parse(JSON.stringify(state.config)))
  }, 500)
}

/** Whether a terminal is on screen, which is when zoom keys mean it. */
export function terminalShown(): boolean {
  for (const s of sessions.values()) if (s.el.isConnected) return true
  return false
}

// Every session, shown or not. The one on screen refits at once; the others
// refit when next attached, as their element measures zero until then.
watch(fontSize, (size) => {
  for (const s of sessions.values()) {
    s.term.options.fontSize = size
    if (s.el.isConnected && s.el.clientWidth) s.fit.fit()
  }
})

function retheme() {
  for (const s of sessions.values()) s.term.options.theme = theme()
}

dark.addEventListener('change', retheme)
// `showTheme` sets the root's `data-theme` and rewrites the stylesheet for
// a new gamma before this runs, so it already answers with the new colours.
watch([shownTheme, shownGamma], retheme)

/**
 * ⌘-clicking a link follows it: an OSC 8 one (Claude Code's `[Image #1]`,
 * once `FORCE_HYPERLINK` tells it to link) or a bare URL in the text. A plain
 * click is left to focusing and selecting, as in iTerm and VS Code. The
 * backend decides what following means, and refuses what it shouldn't
 * follow. Hovering shows where it goes, since an OSC 8 link's text needn't
 * say.
 */
function links(el: HTMLElement) {
  return {
    activate: (event: MouseEvent, url: string) => {
      if (event.metaKey) void api.openLink(url).catch(() => {})
    },
    hover: (_event: MouseEvent, url: string) => void (el.title = `${url}\n⌘-click to open`),
    leave: () => void el.removeAttribute('title'),
  }
}

function session(path: string): Session {
  const key = normalizePath(path)
  const found = sessions.get(key)
  if (found) return found

  const el = document.createElement('div')
  el.className = 'terminal-surface'
  const link = links(el)
  const term = new Terminal({
    fontFamily: "'SF Mono', ui-monospace, Menlo, monospace",
    fontSize: fontSize.value,
    lineHeight: 1.15,
    scrollback: 5000,
    cursorBlink: true,
    // ⌥ types the characters macOS puts on it (€, #, |) instead of acting
    // as Meta, as in Terminal.app by default.
    macOptionIsMeta: false,
    theme: theme(),
    linkHandler: { ...link, allowNonHttpProtocols: true },
  })
  // ⌘↵ is the app's (the attention queue). xterm would send it as a plain
  // Return, so in a Claude Code prompt it would also submit what was typed.
  // ⌘⇧S (snooze) is the app's too.
  term.attachCustomKeyEventHandler(
    (event) =>
      !(event.metaKey && (event.key === 'Enter' || (event.shiftKey && event.key.toLowerCase() === 's'))),
  )
  const fit = new FitAddon()
  term.loadAddon(fit)
  // Codex sends pasted previews as Kitty graphics. Keep the image cache
  // with the session across workspace switches, bounded per running shell.
  term.loadAddon(new ImageAddon({
    storageLimit: 16,
    showPlaceholder: false,
    sixelSupport: false,
    iipSupport: false,
  }))
  term.loadAddon(new WebLinksAddon(link.activate, link))
  const s: Session = {
    path: key,
    el,
    term,
    fit,
    state: 'new',
    pending: '',
    pendingTyped: false,
    wheeling: false,
    writing: false,
    disposed: false,
  }

  // xterm sends what a wheel event makes right after asking this, in the
  // same task, so the flag is down again before anything else can be typed.
  term.attachCustomWheelEventHandler(() => {
    s.wheeling = true
    queueMicrotask(() => (s.wheeling = false))
    return true
  })
  // A full-screen program (Claude Code's fullscreen mode, vim, less) runs in
  // the alternate screen, which has no scrollback: the scrollbar there is
  // the normal screen's history beneath it, and the wheel goes to the program.
  const syncScreen = () => el.classList.toggle('alt-screen', term.buffer.active.type === 'alternate')
  term.buffer.onBufferChange(syncScreen)
  syncScreen()
  // Modified F3 and a cursor report can send identical bytes. A real key
  // gets an onKey event immediately before its data.
  let pressed: string | undefined
  term.onKey(({ key }) => (pressed = key))
  term.onData((data) => {
    const fromKey = pressed === data
    pressed = undefined
    if (s.state === 'running' || s.state === 'starting') {
      send(s, data, fromKey || (!s.wheeling && !NOT_TYPED.some((report) => report.test(data))))
    } else if (s.state === 'exited' && data === '\r') void start(s)
  })
  term.onResize(({ cols, rows }) => {
    if (s.state === 'running') void api.terminalResize(key, cols, rows).catch(() => {})
  })
  // The element moves between hosts and the pane is resizable; whenever it
  // has a size, the terminal follows it. A detached element measures zero.
  new ResizeObserver(() => {
    if (s.disposed || !el.isConnected || !el.clientWidth || !el.clientHeight) return
    s.fit.fit()
  }).observe(el)

  sessions.set(key, s)
  return s
}

/**
 * One write in flight per terminal; whatever is typed meanwhile goes out as
 * the next one. Separate invokes are not guaranteed to arrive in order, and
 * fast typing over a write-per-keystroke came out scrambled (`$TERM` arrived
 * as `$TREM`).
 */
function send(s: Session, data: string, typed: boolean) {
  s.pending += data
  s.pendingTyped ||= typed
  if (s.writing || s.state !== 'running') return
  s.writing = true
  void (async () => {
    while (s.pending && s.state === 'running') {
      const chunk = s.pending
      const chunkTyped = s.pendingTyped
      s.pending = ''
      s.pendingTyped = false
      await api
        .terminalWrite(s.path, chunk, chunkTyped)
        .then((at) => void activeAt.set(s.path, at))
        .catch(() => {})
    }
    s.writing = false
  })()
}

async function start(s: Session) {
  s.state = 'starting'
  const channel = new Channel<TerminalMessage>()
  channel.onmessage = (message) => {
    if (s.disposed) return
    if (message instanceof ArrayBuffer) s.term.write(new Uint8Array(message))
    else if ('exit' in message) ended(s, message.exit)
    else ended(s, null, message.ended)
  }
  const at = startOn.get(s.path) ?? running.get(s.path)
  let opened
  try {
    if (!at) throw new Error('No branch to open a terminal on')
    opened = await api.terminalOpen(at.projectId, at.branch, s.path, s.term.cols, s.term.rows, channel)
    // One already running, after a reload, keeps the time it was listed with.
    if (opened.started) activeAt.set(s.path, Date.now())
  } catch (e) {
    if (s.disposed) return
    s.term.write(`\r\n\x1b[31m${String(e)}\x1b[0m\r\n`)
    ended(s, null)
    return
  }
  // A shell can be gone before its open even returns.
  if (s.disposed || s.state !== 'starting') return
  s.state = 'running'
  running.set(s.path, homeOf(opened.terminal))
  send(s, '', false)
}

/** The shell is gone: with `code`, or, without one, with the relay or to
 *  another window of this build, which keeps it from here on. */
function ended(s: Session, code: number | null, how?: 'relay' | 'moved') {
  s.state = 'exited'
  s.pending = ''
  running.delete(s.path)
  statuses.delete(s.path)
  const why =
    how === 'moved'
      ? 'This terminal is open in another parallelist window'
      : how === 'relay'
        ? 'The terminal relay stopped, and this shell with it'
        : code === null
          ? 'No shell'
          : `Shell exited${code ? ` with ${code}` : ''}`
  const next = how === 'moved' ? '' : ' Press Return to start a new one.'
  s.term.write(`\r\n\x1b[2m${why}.${next}\x1b[0m\r\n`)
}

/** Put a workspace's terminal into `host`, starting its shell the first time,
 *  and give it the keyboard when nothing else is using it. */
export function attach(path: string, host: HTMLElement) {
  const s = session(path)
  host.appendChild(s.el)
  if (!s.term.element) s.term.open(s.el)
  // Sized before the shell starts, so it begins at the right width rather
  // than at 80 columns and then reflows.
  if (s.el.clientWidth && s.el.clientHeight) s.fit.fit()
  if (s.state === 'new') void start(s)
  if (mayTakeFocus()) s.term.focus()
  reportViewing()
}

let viewingSent: string | null | undefined

/** Tell the backend which terminal is on screen. Nothing about its status
 *  follows from that — a turn that ended there stays `ready` until typed
 *  into, looked at or not — but leaving one whose workspace was removed
 *  lets it close. */
function reportViewing() {
  let viewing: string | null = null
  for (const s of sessions.values()) if (s.el.isConnected) viewing = s.path
  if (viewing === viewingSent) return
  viewingSent = viewing
  void api.terminalViewing(viewing).catch(() => {})
}

/**
 * Showing a terminal — asked for, or come back to by selecting its branch —
 * means carrying on typing in it, without clicking into it first. Not while
 * the keyboard is busy elsewhere: a search being typed, or a dialog up.
 * Typing with nothing focused goes to the branch search instead, so with
 * the terminal focused, ⌘F is the way there.
 */
function mayTakeFocus(): boolean {
  if (document.querySelector('.scrim')) return false
  const active = document.activeElement
  if (!active || active.closest('.xterm')) return true
  return !active.closest('input, textarea, select, [contenteditable]')
}

/**
 * Type `command` into a workspace's terminal and show it, going to its
 * branch first if that isn't on screen. A shell not yet started gets it as
 * typeahead, sent the moment it is; one that exited is started again for it.
 *
 * With `reveal` off the shell starts unseen instead, and the terminal waits
 * to be opened from its card: a create finishing while the user is elsewhere
 * must not pull them over, nor take the keyboard from what they are typing.
 */
export function runInTerminal(
  projectId: string,
  branch: string,
  path: string,
  command: string,
  reveal = true,
) {
  const s = session(path)
  startOn.set(s.path, { projectId, branch })
  if (s.state === 'running') send(s, `${command}\r`, true)
  else s.pending += `${command}\r`
  // A new one is otherwise started by being shown.
  if (s.state === 'exited' || (!reveal && s.state === 'new')) void start(s)
  if (reveal) showTerminal(projectId, branch, path)
}

/**
 * Show a workspace's terminal on its branch and give it the keyboard, as
 * asked for outright: ⌘↵, or double-clicking a branch. Even one already on
 * screen takes it back, and a search field that had it lets go. A terminal
 * whose workspace isn't ready yet takes it once the pane shows it (`attach`).
 */
export function enterTerminal(projectId: string, branch: string, path: string) {
  const focused = document.activeElement
  if (focused instanceof HTMLElement && focused.closest('input, textarea')) focused.blur()
  showTerminal(projectId, branch, path)
  void nextTick(() => {
    const s = sessions.get(normalizePath(path))
    if (s?.el.isConnected && mayTakeFocus()) s.term.focus()
  })
}

/** Give a terminal still on screen the keyboard back, as a dialog over it
 *  closes. */
export function refocusTerminal(path: string) {
  void nextTick(() => {
    const s = sessions.get(normalizePath(path))
    if (s?.el.isConnected && mayTakeFocus()) s.term.focus()
  })
}

/** The terminal on screen, if any, and the pane it is shown in: what a
 *  path dragged over the window can be pasted into. */
export function shownTerminal(): { path: string; pane: DOMRect } | null {
  for (const s of sessions.values()) {
    if (!s.el.isConnected) continue
    const pane = s.el.closest('.pane') ?? s.el
    return { path: s.path, pane: pane.getBoundingClientRect() }
  }
  return null
}

/**
 * Paste paths dropped on a terminal, as Terminal.app types them: each
 * backslash-escaped for the shell, separated by spaces, with one after the
 * last. A paste rather than keystrokes, so a program that asked for bracketed
 * paste — Claude Code turns a pasted image path into an attachment — sees it
 * as one. It counts as typing, so a turn waiting there is answered.
 */
export function pastePaths(path: string, paths: string[]) {
  const s = sessions.get(normalizePath(path))
  if (!s?.el.isConnected) return
  const escape = (p: string) => p.replace(/[^\w\-./:@%+,=\u0080-￿]/g, '\\$&')
  s.term.paste(paths.map(escape).join(' ') + ' ')
  s.term.focus()
}

/** Take a workspace's terminal out of the document, keeping it for later. */
export function detach(path: string) {
  sessions.get(normalizePath(path))?.el.remove()
  reportViewing()
}

/** Hang up on the workspace's shell and forget its session. The workspace
 *  goes back to its overview. */
export function closeTerminal(path: string) {
  const key = normalizePath(path)
  void api.terminalClose(key).catch(() => {})
  const s = sessions.get(key)
  if (s) {
    s.disposed = true
    s.term.dispose()
    s.el.remove()
    sessions.delete(key)
  }
  running.delete(key)
  statuses.delete(key)
  shown.delete(key)
  reportViewing()
}

/** Mark the shells that are already running — after a webview reload, all of
 *  them — and follow the ones that exit with nothing attached, and what the
 *  programs in all of them report. */
export async function syncTerminals(): Promise<() => void> {
  const unlisteners = await Promise.all([
    onTerminalExit((path) => {
      const key = normalizePath(path)
      statuses.delete(key)
      // An attached session hears it on its own channel, with the exit code.
      if (!sessions.has(key)) running.delete(key)
    }),
    onTerminalStatus((t) => {
      // One taken in from the relay after a reconnect is heard of this way
      // first.
      const key = normalizePath(t.path)
      if (!running.has(key)) running.set(key, homeOf(t))
      setStatus(t)
    }),
  ])
  // What a previous webview reported viewing is gone with it.
  viewingSent = undefined
  reportViewing()
  try {
    for (const t of await api.terminalList()) {
      running.set(normalizePath(t.path), homeOf(t))
      setStatus(t)
    }
  } catch {
    /* nothing to mark */
  }
  return () => unlisteners.forEach((u) => u())
}
