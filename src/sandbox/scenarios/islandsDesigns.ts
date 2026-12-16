import App from '../../App.vue'
import { backend } from '../backend'
import { boot, terminals } from '../seed'
import { defineGroup, type Scenario } from '../define'
import { state } from '../../store'
import { showTerminal } from '../../terminal'
import '../islandsDesigns.css'

/**
 * The window as islands, its panes as rounded panels on a frame: the chosen
 * look, which is the app's own, then the two it was chosen over
 * (`islandsDesigns.css`), each shown on the overview and on a terminal. The
 * whole app runs in each; only the stylesheet differs, through a class on
 * the root element.
 */

const WS = '/Users/sandbox/Code'
const HEADER = `${WS}/app-1234-fix-header`

const ESC = '\x1b'
const dim = (s: string) => `${ESC}[2m${s}${ESC}[0m`
const red = (s: string) => `${ESC}[31m${s}${ESC}[0m`
const green = (s: string) => `${ESC}[32m${s}${ESC}[0m`
const bold = (s: string) => `${ESC}[1m${s}${ESC}[0m`
const prompt = `${bold('app-1234-fix-header')} ${dim('%')} `

/** What the shell on `fix/1234-header` has printed so far. */
const SCROLLBACK = [
  `${prompt}git status --short`,
  ` ${red('M')} app/views/layouts/_header.html.erb`,
  ` ${red('M')} app/assets/stylesheets/header.scss`,
  `${prompt}bin/rspec spec/system/header_spec.rb`,
  '',
  `${green('.......')}${red('F')}${green('..')}`,
  '',
  'Failures:',
  '',
  '  1) Header aligns the logo with the navigation',
  `     ${red('Failure/Error: expect(logo.rect.y).to eq(nav.rect.y)')}`,
  '',
  `       ${red('expected: 18')}`,
  `       ${red('     got: 21')}`,
  `     ${dim('# ./spec/system/header_spec.rb:42')}`,
  '',
  `Finished in 4.21 seconds ${dim('(files took 1.9 seconds to load)')}`,
  `${red('10 examples, 1 failure')}`,
  '',
  prompt,
].join('\r\n')

async function islandWindow(design: string | null, terminal: boolean) {
  if (design) document.documentElement.classList.add('islands', `islands-${design}`)
  await boot({ selected: terminal ? 'fix/1234-header' : 'main' })
  state.now = Date.now()
  backend.handle({
    terminal_question: () => 'Should the retry move into the client, or stay in the job?',
    set_create_menu: () => undefined,
    set_close_menu: () => undefined,
    terminal_viewing: () => undefined,
    terminal_resize: () => undefined,
    terminal_write: () => Date.now(),
    terminal_open: ({ channel, path }: { channel: { onmessage: (m: unknown) => void }; path: string }) => {
      setTimeout(() => channel.onmessage(new TextEncoder().encode(SCROLLBACK).buffer), 0)
      return { started: false, terminal: { path, projectId: 'app', branch: 'fix/1234-header', kind: 'worktree' } }
    },
  })
  terminals([
    { path: `${WS}/app-b`, status: 'idle', ready: true, minutesAgo: 30 },
    { path: HEADER, status: 'blocked', message: 'Run bin/rspec spec/system', minutesAgo: 12 },
    { path: `${WS}/app-billing`, status: 'working', message: 'Running the invoice specs', minutesAgo: 3 },
  ])
  if (terminal) showTerminal('app', 'fix/1234-header', HEADER)
}

const DESIGNS: { id: string | null; title: string; note: string }[] = [
  {
    id: null,
    title: '0. Current: frame and two islands',
    note: 'The chosen look. The sidebar is the frame and runs on into the queue, an L of frame around the branch list and the detail pane, which are the islands. Everything is a gap down from the top, the traffic lights and gear included.',
  },
  {
    id: 'b',
    title: '1. Toolbar on the frame, three islands',
    note: 'The top strip is frame across the window, holding the lights, the search field and the detail header, as an IDE toolbar does. Under it every column is an island, the sidebar too, and the queue is the frame again below.',
  },
  {
    id: 'c',
    title: '2. One island for the work',
    note: 'Projects and branches share the frame with a hairline between them, and only the detail pane is raised, with a larger radius and a soft shadow around the overview or the terminal.',
  },
]

export default defineGroup(
  'Islands designs',
  DESIGNS.flatMap(({ id, title, note }): Scenario[] => [
    { id: `${id ?? 'current'}-overview`, title: `${title}: overview`, note, component: App, setup: () => islandWindow(id, false) },
    { id: `${id ?? 'current'}-terminal`, title: `${title}: terminal`, note, component: App, setup: () => islandWindow(id, true) },
  ]),
)
