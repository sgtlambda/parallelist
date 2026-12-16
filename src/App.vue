<script setup lang="ts">
import { homeDir } from '@tauri-apps/api/path'
import { computed, onMounted, onUnmounted, ref, watchEffect } from 'vue'
import AttentionQueue from './components/AttentionQueue.vue'
import BranchList from './components/BranchList.vue'
import CleanupDialog from './components/CleanupDialog.vue'
import CommandPalette from './components/CommandPalette.vue'
import ConfirmCloseTerminalDialog from './components/ConfirmCloseTerminalDialog.vue'
import ConfirmQuitDialog from './components/ConfirmQuitDialog.vue'
import OutdatedRelayDialog from './components/OutdatedRelayDialog.vue'
import CreateDialog from './components/CreateDialog.vue'
import DetailPane from './components/DetailPane.vue'
import DropTargets from './components/DropTargets.vue'
import Icon from './components/Icon.vue'
import Onboarding from './components/Onboarding.vue'
import ProjectSidebar from './components/ProjectSidebar.vue'
import SettingsDialog from './components/SettingsDialog.vue'
import TaskBox from './components/TaskBox.vue'
import TasksDialog from './components/TasksDialog.vue'
import TerminalsDialog from './components/TerminalsDialog.vue'
import { api, onCloseShortcut, onConfirmQuit, onOpenCreate, onOpenSettings, onOpenTerminals } from './api'
import { closableTerminal, closeFromShortcut } from './closing'
import { goToNextWaiting, snoozeShown } from './attention'
import { setHomeDirectory } from './format'
import { runCreateTargets } from './openIn'
import { paletteOpen } from './palette'
import { startTaskSync } from './tasks'
import { startScreenSearchSync } from './screenSearch'
import { enterTerminal, syncTerminals, terminalShown, zoomTerminals } from './terminal'
import {
  DETAIL_MIN,
  LIST_MIN,
  addProject,
  SIDEBAR_RANGE,
  cleanupBranches,
  cleanupOpen,
  cleanupPaths,
  cleanupTitle,
  listWidth,
  persistPaneWidths,
  setPaneWidths,
  sidebarWidth,
  loadConfig,
  openCleanup,
  projectId,
  refresh,
  selectedBranch,
  settingsOpen,
  startBackgroundSync,
  state,
  stopBackgroundSync,
  terminalsOpen,
} from './store'

/** No project yet: an introduction takes the place of the three columns and
 *  the attention queue under them. */
const onboarding = computed(() => !!state.config && state.config.projects.length === 0)

/** The branch `run.sh` built this from, when that wasn't main. */
const buildBranch = import.meta.env.VITE_PARALLELIST_BRANCH

const createOpen = ref(false)
const createBranch = ref('')

function openCreate(branch: string) {
  createBranch.value = branch
  createOpen.value = true
}

/** ⌘N is the branch list's "+", with the field empty; ⌘⇧N is the selected branch's
 *  "+ New workspace". Both come from the File menu, which shows the keys, and
 *  from `onKey` too, for when the webview gets the key first. Not over a
 *  dialog, which owns the keyboard while it is up. */
function newFromShortcut(forSelected: boolean) {
  if (!projectId.value || document.querySelector('.scrim')) return
  if (!forSelected) openCreate('')
  else if (selectedBranch.value) openCreate(selectedBranch.value)
}

// The menu greys out what the shortcuts would do nothing for.
watchEffect(() => {
  void api
    .setCreateMenu(!onboarding.value && !!projectId.value, !onboarding.value && !!selectedBranch.value)
    .catch(() => {})
})

// The File menu names what ⌘W closes.
watchEffect(() => {
  void api.setCloseMenu(!!closableTerminal.value).catch(() => {})
})

/** Suppress WebKit's page context menu, which is pure web-app tell — except
 *  over editable or selectable text, where Cut/Copy/Paste is the right menu. */
function onContextMenu(event: MouseEvent) {
  const target = event.target as HTMLElement | null
  if (target?.closest('input, textarea, [contenteditable], .selectable')) return
  event.preventDefault()
}

type Edge = 'sidebar' | 'list'
const dragging = ref<Edge | null>(null)

/** Drag a splitter. The detail pane is `1fr`, so it absorbs the difference;
 *  each edge is clamped so the detail pane can never be squeezed out. */
function startDrag(edge: Edge, event: PointerEvent) {
  event.preventDefault()
  dragging.value = edge
  const startX = event.clientX
  const startSidebar = sidebarWidth.value
  // As drawn, not as stored: a window narrower than it was when the width was
  // set squeezes the list (`--list-fit`), and the drag starts from there.
  const startList = Math.max(
    LIST_MIN,
    Math.min(listWidth.value, window.innerWidth - startSidebar - DETAIL_MIN),
  )
  const target = event.currentTarget as HTMLElement
  target.setPointerCapture(event.pointerId)

  const onMove = (move: PointerEvent) => {
    const delta = move.clientX - startX
    if (edge === 'sidebar') {
      const room = window.innerWidth - startList - DETAIL_MIN
      const next = clamp(startSidebar + delta, SIDEBAR_RANGE.min, Math.min(SIDEBAR_RANGE.max, room))
      setPaneWidths(next, startList)
    } else {
      const room = window.innerWidth - startSidebar - DETAIL_MIN
      const next = clamp(startList + delta, LIST_MIN, room)
      setPaneWidths(startSidebar, next)
    }
  }

  const onUp = () => {
    dragging.value = null
    target.releasePointerCapture(event.pointerId)
    target.removeEventListener('pointermove', onMove)
    target.removeEventListener('pointerup', onUp)
    void persistPaneWidths()
  }

  target.addEventListener('pointermove', onMove)
  target.addEventListener('pointerup', onUp)
}

/** Where the pointer is along a splitter, for its line to be lit there.
 *  Hovering and dragging alike: a drag captures the pointer, so the
 *  splitter keeps getting moves wherever the pointer goes. */
function followPointer(event: PointerEvent) {
  const el = event.currentTarget as HTMLElement
  el.style.setProperty('--pointer-y', `${event.clientY - el.getBoundingClientRect().top}px`)
}

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(value, Math.max(min, max)))
}

/** Typing with nothing editable focused goes to the search field, so a query
 *  can be started from anywhere without reaching for ⌘F first. */
function typeToSearch(event: KeyboardEvent) {
  if (event.defaultPrevented || event.isComposing) return
  if (event.ctrlKey || event.altKey) return
  // Printable characters only; a leading space would also click a focused button.
  if (event.key.length !== 1 || event.key === ' ') return
  if (document.activeElement?.closest('input, textarea, select, [contenteditable]')) return
  // Dialogs and menus own the keyboard while they are up.
  if (document.querySelector('.scrim, .menu-backdrop')) return

  const input = document.querySelector<HTMLInputElement>('input[type="search"]')
  if (!input) return
  // Inserted by hand rather than left to the browser: whether a keypress
  // follows focus that moved during its keydown differs between engines.
  event.preventDefault()
  input.focus()
  input.value += event.key
  input.dispatchEvent(new Event('input'))
}

function onKey(event: KeyboardEvent) {
  if (!event.metaKey) return typeToSearch(event)
  switch (event.key) {
    // ⌘P as in VS Code's Go to File, rather than ⌘K: in a terminal ⌘K
    // conventionally clears the screen.
    case 'p':
      event.preventDefault()
      paletteOpen.value = !paletteOpen.value
      break
    // Zoom, while a terminal is on screen: all of them, as one.
    case '=':
    case '+':
    case '-':
    case '0':
      if (!terminalShown()) break
      event.preventDefault()
      zoomTerminals(event.key === '0' ? 0 : event.key === '-' ? -1 : 1)
      break
    // ⌘↵: whatever has waited longest for the user, as ⌘P ↵ goes to
    // whatever needs them. Not over a dialog, where it conventionally
    // submits. In a terminal xterm lets it through to here rather than
    // typing it as a plain Return (`term.attachCustomKeyEventHandler`).
    case 'Enter':
      if (document.querySelector('.scrim')) break
      event.preventDefault()
      goToNextWaiting()
      break
    case 'f':
      event.preventDefault()
      document.querySelector<HTMLInputElement>('input[type="search"]')?.focus()
      break
    case 'r':
      event.preventDefault()
      void refresh({ fetch: true })
      break
    // ⌘W: the terminal on screen, as its × does, else the window. From
    // the File menu too, for when the menu gets the key first.
    case 'w':
      event.preventDefault()
      closeFromShortcut()
      break
    case 'n':
    case 'N':
      event.preventDefault()
      newFromShortcut(event.shiftKey)
      break
    // ⌘⇧S: snooze the terminal on screen, sending its card to the back of
    // the attention queue. Passed through by xterm, as ⌘↵ is.
    case 's':
    case 'S':
      if (!event.shiftKey || document.querySelector('.scrim')) break
      event.preventDefault()
      snoozeShown()
      break
  }
}

let stopTaskSync: (() => void) | null = null
let stopTerminalSync: (() => void) | null = null
let stopSettingsMenu: (() => void) | null = null
let stopCreateMenu: (() => void) | null = null
let stopTerminalsMenu: (() => void) | null = null
let stopCloseMenu: (() => void) | null = null
let stopConfirmQuit: (() => void) | null = null
let stopScreenSearchSync: (() => void) | null = null
const quitAsk = ref<{ running: number; waiting: number; persistent: boolean } | null>(null)
/** The build whose older relay holds this build's terminals, if any. */
const outdatedRelay = ref<string | null>(null)

onMounted(async () => {
  // Before anything awaited: the first refresh waits on a fetch, and the
  // keyboard shouldn't wait with it, or stay dead if a step throws.
  window.addEventListener('keydown', onKey)
  window.addEventListener('contextmenu', onContextMenu)

  // Purely cosmetic: without it paths render absolute rather than under `~`.
  try {
    setHomeDirectory(await homeDir())
  } catch {
    /* leave paths absolute */
  }

  // Before the first refresh, so its task is in the box from the start.
  stopTaskSync = await startTaskSync((task) => void runCreateTargets(task))
  stopTerminalSync = await syncTerminals()
  stopSettingsMenu = await onOpenSettings(() => {
    settingsOpen.value = true
  })
  stopCreateMenu = await onOpenCreate(newFromShortcut)
  stopTerminalsMenu = await onOpenTerminals(() => {
    terminalsOpen.value = true
  })
  stopCloseMenu = await onCloseShortcut(closeFromShortcut)
  stopConfirmQuit = await onConfirmQuit((running, waiting, persistent) => {
    quitAsk.value = { running, waiting, persistent }
  })
  outdatedRelay.value = await api.relayOutdated().catch(() => null)
  stopScreenSearchSync = await startScreenSearchSync()
  await loadConfig()
  // Open on the terminal that was on screen when the last app quit and left
  // it running. In another project, switching there refreshes it.
  const view = await api.terminalRestoredView().catch(() => null)
  const known = view && state.config?.projects.some((p) => p.id === view.projectId)
  if (view && known) enterTerminal(view.projectId, view.branch, view.path)
  if (!view || !known || view.projectId === projectId.value) await refresh({ fetch: true })
  startBackgroundSync()
})

onUnmounted(() => {
  stopTaskSync?.()
  stopTerminalSync?.()
  stopSettingsMenu?.()
  stopCreateMenu?.()
  stopTerminalsMenu?.()
  stopCloseMenu?.()
  stopConfirmQuit?.()
  stopScreenSearchSync?.()
  stopBackgroundSync()
  window.removeEventListener('keydown', onKey)
  window.removeEventListener('contextmenu', onContextMenu)
})
</script>

<template>
  <!-- The frame drags the window where it shows: the gaps around the
       islands. Not deep, so nothing on it takes part. -->
  <div
    class="app"
    data-tauri-drag-region
    :style="{
      '--sidebar-w': `${sidebarWidth}px`,
      '--list-w': `${listWidth}px`,
      '--list-min': `${LIST_MIN}px`,
      '--detail-min': `${DETAIL_MIN}px`,
      // Nothing to queue, and the strip would only say so.
      ...(onboarding ? { '--queue-h': '0px' } : {}),
      ...(buildBranch ? { '--build-h': '22px' } : {}),
    }"
  >
    <!-- The sidebar's strip under the overlay title bar: clears the traffic
         lights and gives the window somewhere to be dragged from. "Add
         project" and the gear sit at its far end, level with the lights;
         being buttons, they never start a drag. A build from a branch other than main names it under
         them, in a panel that is a drag region of its own, since the strip's
         isn't deep. -->
    <div class="titlebar" :class="{ wide: onboarding }" data-tauri-drag-region>
      <div v-if="buildBranch" class="build-branch" :title="buildBranch" data-tauri-drag-region>
        <span data-tauri-drag-region>{{ buildBranch }}</span>
      </div>
      <!-- Not on the onboarding screen, whose own button adds the first
           project once its first step is done. -->
      <button v-if="!onboarding" class="btn ghost small icon" title="Add project…" @click="addProject">
        <Icon name="add" />
      </button>
      <button class="btn ghost small icon" title="Settings (⌘,)" @click="settingsOpen = true">
        <Icon name="settings" />
      </button>
    </div>

    <Onboarding v-if="onboarding" />
    <template v-else>
      <ProjectSidebar />
      <BranchList @create="openCreate('')" />
      <DetailPane
        @create="openCreate(selectedBranch ?? '')"
        @remove="openCleanup($event, [], 'Remove workspace')"
        @error="state.error = $event"
      />
    </template>

    <AttentionQueue v-if="!onboarding" />

    <div
      v-if="!onboarding"
      class="splitter"
      :class="{ dragging: dragging === 'sidebar' }"
      :style="{ left: `${sidebarWidth}px` }"
      @pointerdown="startDrag('sidebar', $event)"
      @pointermove="followPointer"
    />
    <div
      v-if="!onboarding"
      class="splitter"
      :class="{ dragging: dragging === 'list' }"
      :style="{ left: 'calc(var(--sidebar-w) + var(--list-fit))' }"
      @pointerdown="startDrag('list', $event)"
      @pointermove="followPointer"
    />

    <CreateDialog :open="createOpen" :initial-branch="createBranch" @close="createOpen = false" />
    <CleanupDialog
      :open="cleanupOpen"
      :paths="cleanupPaths"
      :branches="cleanupBranches"
      :title="cleanupTitle"
      @close="cleanupOpen = false"
    />
    <SettingsDialog :open="settingsOpen" @close="settingsOpen = false" />
    <TerminalsDialog :open="terminalsOpen" @close="terminalsOpen = false" />
    <ConfirmCloseTerminalDialog />
    <ConfirmQuitDialog :ask="quitAsk" @close="quitAsk = null" />
    <OutdatedRelayDialog :build="outdatedRelay" @close="outdatedRelay = null" />
    <TasksDialog @error="state.error = $event" />
    <CommandPalette />

    <TaskBox @error="state.error = $event" />

    <div v-if="state.toast" class="toast">{{ state.toast }}</div>
    <DropTargets />
  </div>
</template>
