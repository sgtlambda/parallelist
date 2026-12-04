import { nextTick } from 'vue'
import CommandPalette from '../../components/CommandPalette.vue'
import type { ScreenFound, ScreenSearchStatus } from '../../api'
import { paletteOpen } from '../../palette'
import { backend } from '../backend'
import { boot, terminals } from '../seed'
import { defineGroup } from '../define'
import { config } from '../fixtures'

const WS = '/Users/sandbox/Code'
const header = `${WS}/app-1234-fix-header`
const billing = `${WS}/app-billing`
const search = `${WS}/app-search`

/** Open the palette and type `query`, as the user would. */
async function open(
  query: string,
  found: (query: string) => ScreenFound['hits'],
  {
    screenSearch = true,
    screenSearchMode = 'auto',
    status = { state: 'ready', model: 'minilm-l6' },
  }: { screenSearch?: boolean; screenSearchMode?: string; status?: ScreenSearchStatus } = {},
) {
  await boot({ config: config({ screenSearch, screenSearchMode }) })
  backend.handle({
    screen_search: ({ query }: { query: string }): ScreenFound => ({
      query: query.trim(),
      status,
      hits: found(query),
    }),
  })
  terminals([
    { path: header, status: 'working', message: 'Running the tests' },
    { path: billing, status: 'idle', ready: true },
    { path: search, status: 'idle' },
  ])
  paletteOpen.value = true
  await nextTick()
  setTimeout(() => {
    const input = document.querySelector<HTMLInputElement>('.palette-search input')
    if (!input) return
    input.value = query
    input.dispatchEvent(new Event('input'))
  }, 100)
}

export default defineGroup('Palette', [
  {
    id: 'screens',
    title: 'Found by what terminals show',
    note: 'No branch is called anything like "stripe webhook"; two terminals show it, one by its words and one by meaning, each highlighting what matched.',
    component: CommandPalette,
    setup: () =>
      open('stripe webhook', () => [
        {
          path: billing,
          relevance: 1,
          matchedBy: 'text',
          snippet: 'The controller calls Webhook::constructEvent before checking the Stripe-Signature header · Should I return a 400 early instead?',
          marks: [
            [21, 28],
            [65, 71],
          ],
        },
        {
          path: search,
          relevance: 0.42,
          matchedBy: 'meaning',
          snippet: 'POST /payments/events 500 in 31ms · signature verification failed for event evt_1Q…',
          marks: [[36, 58]],
        },
      ]),
  },
  {
    id: 'mixed',
    title: 'Names and screens together',
    note: 'Mode on: "header" matches a branch name and what another terminal shows; the name match keeps its highlight.',
    component: CommandPalette,
    setup: () =>
      open(
        'header',
        () => [
          {
            path: search,
            relevance: 1,
            matchedBy: 'text',
            snippet: '5:12:01 PM [vite] hmr update /src/components/Header.vue',
            marks: [[45, 51]],
          },
        ],
        { screenSearchMode: 'on' },
      ),
  },
  {
    id: 'auto-answered',
    title: 'Auto, a branch name answers it',
    note: '"header" is a word of fix-header, so the terminals are not searched. ⌘T switches to on.',
    component: CommandPalette,
    setup: () =>
      open('header', () => {
        throw new Error('screen_search must not be called when a branch name answers the query')
      }),
  },
  {
    id: 'auto-loose',
    title: 'Auto, a branch name matches only loosely',
    note: '"eader" is in fix-header only mid-word, so the terminals are searched once typing pauses.',
    component: CommandPalette,
    setup: () =>
      open('eader', () => [
        {
          path: search,
          relevance: 0.8,
          matchedBy: 'text',
          snippet: '5:12:01 PM [vite] hmr update /src/components/Header.vue',
          marks: [[46, 51]],
        },
      ]),
  },
  {
    id: 'mode-off',
    title: 'Mode off',
    note: 'Screen search is set up, but ⌘T has turned it off: the footer says so and the backend is never asked.',
    component: CommandPalette,
    setup: () =>
      open(
        'stripe webhook',
        () => {
          throw new Error('screen_search must not be called while off')
        },
        { screenSearchMode: 'off' },
      ),
  },
  {
    id: 'synonym',
    title: 'A word close to the query',
    note: '"engineer" is on no screen; "developer" is, and is what lights up.',
    component: CommandPalette,
    setup: () =>
      open('engineer', () => [
        {
          path: billing,
          relevance: 0.19,
          matchedBy: 'word',
          snippet: '3. Why did the developer trust the "clean" badge? Because "unknown" defaulted to',
          marks: [[15, 24]],
        },
      ]),
  },
  {
    id: 'downloading',
    title: 'Its model still downloading',
    note: 'No terminal is searched until the model is ready; the footer says how far it has got.',
    component: CommandPalette,
    setup: () =>
      open('stripe webhook', () => [], {
        status: { state: 'loading', model: 'minilm-l6', downloaded: 38_000_000, size: 90_000_000 },
      }),
  },
  {
    id: 'failed',
    title: 'Its model failed to start',
    component: CommandPalette,
    setup: () =>
      open('stripe webhook', () => [], {
        status: {
          state: 'failed',
          model: 'minilm-l6',
          error: 'Failed to retrieve model.onnx: network unreachable',
        },
      }),
  },
  {
    id: 'off',
    title: 'Screen search off in Settings',
    note: 'As before: branch names only, and the backend is never asked.',
    component: CommandPalette,
    setup: () =>
      open('stripe webhook', () => {
        throw new Error('screen_search must not be called while off')
      }, { screenSearch: false }),
  },
])
