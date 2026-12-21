import { computed, nextTick, watch } from 'vue'
import { api, onTerminalExit, onTerminalRestored, onTerminalStatus, type TerminalView } from './api'
import { kept } from './attention'
import { closableTerminal } from './closing'
import {
  backgroundSelections,
  goToBranch,
  goToWorkspace,
  loadConfig,
  projectId,
  refresh,
  restoreBackgroundSelections,
  selectedBranch,
  showToast,
  state,
} from './store'
import { normalizePath } from './tasks'
import { showTerminal, terminalExited } from './terminal'
import { homeOf, running, setStatus, shown } from './terminalState'

/** What the pane actually shows, including a branch with no workspace.
 *  Taken after Vue has swapped hosts, so going from one terminal to
 *  another never reports the empty pane in between. */
export const currentView = computed<TerminalView>(() => {
  const terminal = closableTerminal.value
  const id = projectId.value
  const branch = selectedBranch.value
  return {
    terminal,
    overview: !terminal && id && branch ? { projectId: id, path: state.selection?.path ?? null, branch } : null,
    place: terminal && kept.value?.path === terminal ? kept.value.since : null,
    shown: [...shown],
    background: backgroundSelections(),
  }
})

/** Restore only live shells in configured projects. Their current homes
 *  and statuses win over anything the previous window saw. */
function restore(view: TerminalView) {
  const known = (id: string) => state.config?.projects.some((p) => p.id === id)
  for (const path of view.shown) {
    const home = running.get(path)
    if (home && known(home.projectId)) shown.add(path)
  }
  const path = view.terminal
  const home = path && running.get(path)
  if (path && home && known(home.projectId)) {
    // attach() will focus it unless a dialog or input has the keyboard.
    showTerminal(home.projectId, home.branch, path)
    if (view.place) kept.value = { path, since: view.place }
  } else if (view.overview && known(view.overview.projectId)) {
    const { projectId, path, branch } = view.overview
    if (path) goToWorkspace(projectId, path, branch)
    else goToBranch(projectId, branch)
  }
  restoreBackgroundSelections(view.background)
}

/** Subscribe before listing. A change delivered while the list is in
 *  flight supersedes that path in the list, including a shell exiting.
 *  Don't report an empty pane while loading: that can hang up the very
 *  terminal we're about to show if its workspace was removed. */
export async function syncTerminals() {
  const touched = new Set<string>()
  let loading = true
  let pending: TerminalView | null = null
  let interacted = false
  const interact = () => { interacted = true }
  window.addEventListener('keydown', interact, true)
  window.addEventListener('pointerdown', interact, true)
  const report = () => void api.terminalViewing(currentView.value).catch(() => {})
  const unlisten = await Promise.all([
    onTerminalExit((path) => {
      const key = normalizePath(path)
      if (loading) touched.add(key)
      terminalExited(key)
    }),
    onTerminalStatus((t) => {
      const key = normalizePath(t.path)
      if (loading) touched.add(key)
      if (!running.has(key)) running.set(key, homeOf(t))
      setStatus(t)
    }),
    onTerminalRestored((view) => {
      if (loading) pending = view
      // A late first handshake can still return us to the saved pane.
      // Once the user has taken over, their navigation wins.
      else if (interacted) report()
      else restore(view)
    }),
  ])
  // A failed listing shouldn't leave the entire project window blank.
  const [view, terminals] = await api.terminalList().catch((error) => {
    showToast(`Could not list terminals: ${error}`)
    return [null, []] as const
  })
  for (const t of terminals) {
    const key = normalizePath(t.path)
    if (touched.has(key)) continue
    running.set(key, homeOf(t))
    setStatus(t)
  }
  await loadConfig()
  loading = false
  touched.clear()
  const initial = projectId.value
  const saved = pending ?? view
  if (saved && !interacted) restore(saved)
  // Switching projects already starts its own refresh.
  if (initial === projectId.value) void refresh({ fetch: true })
  await nextTick()
  report()
  const stop = watch(currentView, report, { flush: 'post' })
  return () => {
    stop()
    window.removeEventListener('keydown', interact, true)
    window.removeEventListener('pointerdown', interact, true)
    unlisten.forEach((f) => f())
  }
}
