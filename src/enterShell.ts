import { ref, watch } from 'vue'
import type { Workspace } from './api'
import { createWithDefaults, defaultTargets, rowFor } from './newWorkspace'
import { openIn } from './openIn'
import { goToBranch, openTargetsFor, project, projectId, selectedBranch, state, type Row } from './store'
import { createTasksFor, isActive, normalizePath, removalOf } from './tasks'
import { enterTerminal } from './terminal'
import { byTerminalRank, latestShown, terminalActive, terminalRank } from './terminalState'

/**
 * Where getting into a shell on a row goes, as `enterShell` does it:
 *
 * - `live`: a shell already running there, on screen or not: the one the
 *   branch shows, else the one that asks most of the user, else the one
 *   active most recently.
 * - `workspace`: otherwise a workspace of the branch, whose shell is started:
 *   the one the branch showed last, else the first listed.
 * - `creating`: with no workspace, one already being made, whose shell
 *   opens once it is set up.
 * - `create`: with none being made, one is to be made.
 * - `none`: every workspace is on its way out.
 *
 * The detail pane focuses the card this names, so that ↵ there does what
 * ⌘↵ in the palette would have done.
 */
export type ShellTarget =
  | { kind: 'live' | 'workspace' | 'creating'; path: string }
  | { kind: 'create' | 'none' }

export function shellTarget(id: string, row: Row): ShellTarget {
  const paths = [...row.workspaces, ...row.unlisted].map((w) => w.path)
  const shown = latestShown(paths)

  const live = paths.filter(terminalActive)
  if (live.length) {
    const path =
      live.find((p) => normalizePath(p) === shown) ??
      live.map((p) => ({ p, rank: terminalRank([p]) })).sort((a, b) => byTerminalRank(a.rank, b.rank))[0].p
    return { kind: 'live', path }
  }

  // A workspace on its way out is no place to start a shell.
  const usable = row.workspaces.filter((w) => {
    const removal = removalOf(id, w.path)
    return !removal || removal.status === 'failed'
  })
  if (usable.length) {
    const workspace = usable.find((w) => normalizePath(w.path) === shown) ?? usable[0]
    return { kind: 'workspace', path: workspace.path }
  }
  if (row.workspaces.length) return { kind: 'none' }

  const creating = createTasksFor(id, row.branch.name).find((t) => isActive(t) && t.path)
  if (creating) return { kind: 'creating', path: creating.path! }
  return { kind: 'create' }
}

/**
 * Double-clicking a branch: into a shell on it, whatever it takes
 * (`shellTarget` says where). A workspace whose shell isn't running gets the
 * built-in terminal target a create would run (ticked by default), if there
 * is one. With no workspace, one is made as the New workspace dialog would
 * make it with nothing changed (`createWithDefaults`), and its shell opens
 * once it is set up, the target running in it then, as after any create.
 */
export async function enterShell(row: Row) {
  const id = projectId.value
  if (!id) return
  const branch = row.branch.name
  const target = shellTarget(id, row)
  switch (target.kind) {
    case 'none':
      return
    // The pane shows a create's terminal once the create is done.
    case 'live':
    case 'creating':
      return enterTerminal(id, branch, target.path)
    case 'workspace': {
      const workspace = row.workspaces.find((w) => w.path === target.path)
      if (workspace) await enterWorkspace(row, workspace)
      return
    }
  }
  const key = `${id}\0${branch}`
  if (starting.has(key)) return
  starting.add(key)
  try {
    const request = await createWithDefaults(id, branch)
    if (request) enterTerminal(id, branch, request.path)
  } finally {
    starting.delete(key)
  }
}

/**
 * Into one workspace's shell: the running one takes the keyboard, else one
 * is started with the built-in terminal target ticked by default typed into
 * it, if there is one. ↵ on a workspace card, and `enterShell`.
 */
export async function enterWorkspace(row: Row, workspace: Workspace) {
  const id = projectId.value
  if (!id) return
  const live = terminalActive(workspace.path)
  enterTerminal(id, row.branch.name, workspace.path)
  if (live) return
  const target = openTargetsFor(id).find(
    (t) => t.kind === 'terminal' && defaultTargets(id).includes(t.id),
  )
  if (!target) return
  try {
    await openIn(id, target.id, {
      path: workspace.path,
      branch: workspace.branch ?? row.branch.name,
      primary: project.value?.path ?? '',
      prUrl: row.pr?.url ?? '',
    })
  } catch (e) {
    state.error = `${target.label}: ${String(e)}`
  }
}

/**
 * The same from the command palette, for a branch of any project. In another
 * project what is held may be old, so a workspace it lists is gone to at
 * once, but "no workspace" isn't believed until a refresh asked for now has
 * landed: making one on the word of a stale list would duplicate one. Nothing
 * happens if the user has moved on by then, or the refresh failed.
 */
export async function enterShellOf(id: string, branch: string) {
  const elsewhere = id !== projectId.value
  const since = Date.now()
  goToBranch(id, branch)
  const here = () => projectId.value === id && selectedBranch.value === branch
  if (elsewhere) {
    const settled = () => {
      const row = rowFor(branch)
      return (
        !here() ||
        !!state.error ||
        state.overviewAt >= since ||
        !!row?.workspaces.length ||
        !!row?.unlisted.length
      )
    }
    if (!settled()) {
      await new Promise<void>((resolve) => {
        const stop = watch(settled, (done) => {
          if (!done) return
          stop()
          resolve()
        })
      })
    }
    if (!here() || state.error) return
  }
  const row = rowFor(branch)
  if (row) await enterShell(row)
}

/** Branches whose create is being planned or started, before its task
 *  exists: another double-click meanwhile would ask for a second. */
const starting = new Set<string>()

/**
 * A branch just gone to with ↵ in the palette. If its overview is what the
 * pane shows, the card `shellTarget` names takes the keyboard there, so that
 * a second ↵ does what ⌘↵ in the palette would have done. Cleared by the
 * pane once it has been dealt with.
 */
export const arrival = ref<{ projectId: string; branch: string } | null>(null)
