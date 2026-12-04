import { ref } from 'vue'
import { api } from './api'
import { normalizePath } from './tasks'
import { closeTerminal } from './terminal'

/** The terminal whose × the detail pane shows, which ⌘W closes too. Set by
 *  the pane, so the two can't disagree about what is on screen. */
export const closableTerminal = ref<string | null>(null)

/** A terminal asked to close while a program runs in it, until the user
 *  confirms or cancels. `program` is what `ps` shows for it, or null when
 *  that couldn't be asked. */
export const closeAsk = ref<{ path: string; program: string | null } | null>(null)

/**
 * Close a workspace's terminal, the × and ⌘W alike. A shell with nothing
 * but itself in the foreground goes at once; one running a program (an
 * agent, a dev server) asks first, since closing hangs up on that too and a
 * stray ⌘W is easy to press. Unknown counts as running.
 */
export async function askToCloseTerminal(path: string) {
  const key = normalizePath(path)
  const programs = await api.terminalPrograms().catch(() => null)
  if (programs && !programs[key]) closeTerminal(key)
  else closeAsk.value = { path: key, program: programs?.[key] ?? null }
}

/** ⌘W: the terminal on screen, else the window, as its close button does.
 *  Not over a dialog. */
export function closeFromShortcut() {
  if (document.querySelector('.scrim')) return
  if (closableTerminal.value) void askToCloseTerminal(closableTerminal.value)
  else void api.hideWindow().catch(() => {})
}
