<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import Icon from './Icon.vue'
import TerminalMark from './TerminalMark.vue'
import { WORKSPACE_LABELS, basename, relativeTime } from '../format'
import { highlight } from '../fuzzy'
import { paletteLoading, paletteOpen, refreshPalette, searchPalette, type Result } from '../palette'
import { goToEntry } from '../attention'
import { arrival, enterShellOf } from '../enterShell'
import {
  MIN_SCREEN_QUERY,
  SCREEN_MODES,
  cycleScreenMode,
  modelNote,
  screenMode,
  screenSearching,
  screenStatus,
  searchScreens,
  stopScreenSearch,
  markPositions,
} from '../screenSearch'
import { state } from '../store'
import { enterTerminal } from '../terminal'
import { useEscape } from '../useEscape'

/** Rendered at most; the query narrows it long before anyone scrolls that
 *  far. */
const LIMIT = 60

/** Typing pauses this long before the screens are searched. Branch names
 *  are matched on every key; a screen search costs the model a moment. In
 *  `auto` it waits until the query looks finished, since terminals found
 *  for half a word were noise in front of the branch being typed. */
const SCREEN_DEBOUNCE_MS = { on: 150, auto: 500, off: 0 }

const modeDetail = computed(() => SCREEN_MODES.find((m) => m.id === screenMode.value)?.detail)

const query = ref('')
const index = ref(0)
const input = ref<HTMLInputElement | null>(null)
const list = ref<HTMLElement | null>(null)

const search = computed(() =>
  paletteOpen.value ? searchPalette(query.value, LIMIT) : { results: [], screens: false },
)
const results = computed(() => search.value.results)

/** Whatever had the keyboard before, so dismissing hands it back — typically
 *  a terminal. Not after going to a branch: that is somewhere else. */
let returnFocus: HTMLElement | null = null

let screenTimer: ReturnType<typeof setTimeout> | undefined

watch(paletteOpen, (open) => {
  if (!open) {
    clearTimeout(screenTimer)
    stopScreenSearch()
    returnFocus?.focus()
    returnFocus = null
    return
  }
  returnFocus = document.activeElement as HTMLElement | null
  query.value = ''
  index.value = 0
  refreshPalette()
  void nextTick(() => input.value?.focus())
})

/** Search the screens for the query once it has been left alone for the
 *  mode's pause, if the mode wants them for it then. */
function scheduleScreens(delay: number) {
  clearTimeout(screenTimer)
  if (screenMode.value === 'off') return stopScreenSearch()
  screenTimer = setTimeout(() => {
    if (search.value.screens) searchScreens(query.value)
    else stopScreenSearch()
  }, delay)
}

watch(query, () => {
  index.value = 0
  list.value?.scrollTo({ top: 0 })
  scheduleScreens(SCREEN_DEBOUNCE_MS[screenMode.value])
})

// Switched with ⌘T: the query as it stands, at once.
watch(screenMode, () => paletteOpen.value && scheduleScreens(0))

const screensOn = computed(() => !!state.config?.screenSearch)

/** Whether terminals are searched for this query: by the mode, long enough,
 *  and the model ready. Until then the footer says where the model is. */
const screensWanted = computed(
  () => search.value.screens && screenMode.value !== 'off' && query.value.trim().length >= MIN_SCREEN_QUERY,
)

const screensSearched = computed(() => screensWanted.value && screenStatus.value.state === 'ready')

const note = computed(() => (screensWanted.value ? modelNote(screenStatus.value) : null))

const busy = computed(
  () =>
    paletteLoading.value ||
    (screensWanted.value && (screenSearching.value || screenStatus.value.state === 'loading')),
)

const busyTitle = computed(() => {
  if (paletteLoading.value) return 'Reading branches'
  return note.value?.text ?? 'Searching terminals'
})

function close() {
  paletteOpen.value = false
}

useEscape(() => paletteOpen.value, close)

async function choose(result: Result | undefined) {
  if (!result) return
  returnFocus = null
  paletteOpen.value = false
  // Once the palette is gone: a terminal shown while its scrim is up
  // doesn't take the keyboard (`mayTakeFocus`).
  await nextTick()
  // Found for what a terminal shows: to that terminal.
  if (result.screen) {
    enterTerminal(result.entry.projectId, result.entry.branch.name, result.screen.path)
  } else {
    goToEntry(result.entry)
    arrival.value = { projectId: result.entry.projectId, branch: result.entry.branch.name }
  }
}

/** Straight into the branch's shell, as double-clicking it in the list does. */
function enter(result: Result | undefined) {
  if (!result) return
  returnFocus = null
  paletteOpen.value = false
  // Found for what a terminal shows: that terminal is the shell.
  if (result.screen) {
    void nextTick(() =>
      enterTerminal(result.entry.projectId, result.entry.branch.name, result.screen!.path),
    )
    return
  }
  void enterShellOf(result.entry.projectId, result.entry.branch.name)
}

function move(by: number) {
  const count = results.value.length
  if (!count) return
  index.value = (index.value + by + count) % count
  void nextTick(() =>
    list.value?.querySelector('.palette-item.active')?.scrollIntoView({ block: 'nearest' }),
  )
}

function onKey(event: KeyboardEvent) {
  if (event.isComposing) return
  const ctrl = event.ctrlKey && !event.metaKey && !event.altKey
  if (event.key === 'ArrowDown' || (ctrl && (event.key === 'n' || event.key === 'j'))) {
    event.preventDefault()
    move(1)
  } else if (event.key === 'ArrowUp' || (ctrl && (event.key === 'p' || event.key === 'k'))) {
    event.preventDefault()
    move(-1)
  } else if (event.key === 'Enter' && event.metaKey) {
    event.preventDefault()
    // The palette is gone by the time this reaches the window, whose ⌘↵
    // would then go to whatever has waited longest as well.
    event.stopPropagation()
    enter(results.value[index.value])
  } else if (event.key === 'Enter') {
    event.preventDefault()
    choose(results.value[index.value])
  } else if (event.metaKey && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 't') {
    event.preventDefault()
    void cycleScreenMode()
  }
}

/** On movement, not on enter: a list scrolled under a resting pointer would
 *  otherwise steal the selection from the keyboard. */
function hover(i: number) {
  index.value = i
}
</script>

<template>
  <div v-if="paletteOpen" class="scrim palette-scrim" @click.self="close">
    <div class="modal palette">
      <div class="palette-search">
        <Icon name="search" />
        <input
          ref="input"
          v-model="query"
          :placeholder="
            screenMode !== 'off'
              ? 'Go to a branch, or find what a terminal shows…'
              : 'Go to a branch in any project…'
          "
          spellcheck="false"
          autocomplete="off"
          @keydown="onKey"
        />
        <span v-if="busy" class="spin tiny" :title="busyTitle" />
      </div>

      <div ref="list" class="palette-list">
        <p v-if="!results.length" class="empty">
          {{ paletteLoading ? 'Reading branches…' : screensSearched ? 'No branch or terminal matches.' : 'No branch matches.' }}
        </p>
        <button
          v-for="(result, i) in results"
          :key="`${result.entry.projectId}\0${result.entry.branch.name}`"
          class="palette-item"
          :class="{ active: i === index, 'with-screen': result.screen }"
          @mousemove="hover(i)"
          @click="choose(result)"
        >
          <span class="branch-name truncate">
            <span
              v-for="(part, j) in highlight(result.entry.branch.name, result.branchHits)"
              :key="j"
              :class="{ hit: part.hit }"
              >{{ part.text }}</span
            >
          </span>
          <span v-if="result.entry.workspaces.length" class="folder">
            <span
              v-for="w in result.entry.workspaces"
              :key="w.path"
              class="folder-entry"
              :title="`${WORKSPACE_LABELS[w.kind]}\n${w.path}`"
            >
              <Icon :name="w.kind" :size="12" />
              <span class="truncate">{{ basename(w.path) }}</span>
            </span>
          </span>
          <span class="spacer" />
          <TerminalMark :paths="result.entry.workspaces.map((w) => w.path)" />
          <span class="palette-project truncate" :class="{ current: result.entry.current }">
            <span
              v-for="(part, j) in highlight(result.entry.projectName, result.projectHits)"
              :key="j"
              :class="{ hit: part.hit }"
              >{{ part.text }}</span
            >
          </span>
          <span class="palette-age faint">{{ relativeTime(result.entry.branch.committedAt) }}</span>
          <span
            v-if="result.screen"
            class="palette-screen truncate"
            :title="`${basename(result.screen.path)} shows:\n${result.screen.snippet}`"
          >
            <Icon name="terminal" :size="11" />
            <span class="truncate">
              <span
                v-for="(part, j) in highlight(result.screen.snippet, markPositions(result.screen.marks))"
                :key="j"
                :class="{ hit: part.hit }"
                >{{ part.text }}</span
              >
            </span>
          </span>
        </button>
      </div>

      <div class="palette-footer faint">
        <span><kbd>⌘↵</kbd> open shell</span>
        <span v-if="note" class="palette-note truncate" :class="{ err: note.error }" :title="note.text">
          {{ note.text }}
        </span>
        <button
          v-if="screensOn"
          class="palette-mode"
          :title="modeDetail"
          @mousedown.prevent
          @click="cycleScreenMode"
        >
          <kbd>⌘T</kbd> search terminals: <span class="palette-mode-value">{{ screenMode }}</span>
        </button>
      </div>
    </div>
  </div>
</template>
