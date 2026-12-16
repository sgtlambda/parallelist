<script setup lang="ts">
import { openUrl } from '@tauri-apps/plugin-opener'
import { computed, onUnmounted, ref, watch, watchEffect } from 'vue'
import Icon from './Icon.vue'
import TerminalMark from './TerminalMark.vue'
import TerminalPane from './TerminalPane.vue'
import type { Workspace } from '../api'
import { WORKSPACE_LABELS, WORKSPACE_TITLES, ago, basename, shortPath } from '../format'
import {
  createTasksFor,
  dismissTask,
  elapsed,
  hasCard,
  isActive,
  normalizePath,
  openTasks,
  removalOf,
  taskProgress,
  type LiveTask,
} from '../tasks'
import { openTargets, project, projectId, selectedBranch, selectedRow, selectedTerminal, state } from '../store'
import { BRANCH_DELETED_BADGE, REMOVED_BADGE, workspaceBadges } from '../status'
import { openIn as runTarget, openTaskIn, targetBusy, targetTitle } from '../openIn'
import { askToCloseTerminal, closableTerminal } from '../closing'
import {
  FONT_SIZE,
  enterTerminal,
  fontSize,
  showOverview,
  showTerminal,
  zoomPercent,
  zoomTerminals,
} from '../terminal'
import { running, terminalMark } from '../terminalState'
import { arrival, enterWorkspace, shellTarget } from '../enterShell'

const emit = defineEmits<{
  (e: 'create'): void
  (e: 'remove', paths: string[]): void
  (e: 'error', message: string): void
}>()

const showAllTargets = ref(false)
const row = selectedRow

/**
 * One card per directory: the row's real workspaces, then create tasks that
 * have no real card yet — running, failed, or done but not listed until the
 * refresh lands. Keyed by path, so when the refresh swaps a task card for the
 * real one Vue patches the element in place instead of removing and re-adding
 * it. A real workspace carries the removal task it is subject to, if any.
 *
 * The directory is a real worktree as soon as `git worktree add` returns, well
 * before setup steps finish, so a refresh mid-create lists it. Until the task
 * is done its card holds that slot and the real one waits — otherwise the
 * same path shows twice, and the half-installed one offers Open and Remove.
 */
const pending = computed(() => {
  const listed = new Set((row.value?.workspaces ?? []).map((w) => normalizePath(w.path)))
  return createTasksFor(projectId.value, selectedBranch.value).filter(
    (t) => hasCard(t) && !(t.status === 'done' && listed.has(normalizePath(t.path ?? ''))),
  )
})

const removed = computed(() => row.value?.removed ?? [])

const cards = computed(() => {
  const claimed = new Set(
    pending.value.filter((t) => t.status !== 'done').map((t) => normalizePath(t.path ?? '')),
  )
  const real = (row.value?.workspaces ?? []).filter((w) => !claimed.has(normalizePath(w.path)))
  return [
    ...real.map((workspace) => ({
      key: normalizePath(workspace.path),
      workspace,
      job: null,
      gone: null,
      removal: removalOf(projectId.value, workspace.path),
    })),
    // Removed from inside its own terminal, which is still open. Same key as
    // the card it was, so that card is patched in place.
    ...removed.value.map((gone) => ({
      key: normalizePath(gone.path),
      workspace: null,
      job: null,
      gone,
      removal: null,
    })),
    ...pending.value.map((job) => ({
      key: normalizePath(job.path ?? ''),
      workspace: null,
      job,
      gone: null,
      removal: null,
    })),
  ]
})

/** A removal that hasn't failed: the card is on its way out. */
function removing(removal: LiveTask | null): boolean {
  return !!removal && removal.status !== 'failed'
}

/** The pane has something to show: a branch row, or a card for one on its
 *  way. */
const title = computed(
  () => row.value?.branch.name ?? (cards.value.length || terminal.value ? selectedBranch.value : null),
)

const targets = computed(() =>
  showAllTargets.value ? openTargets.value : openTargets.value.filter((t) => t.primary),
)

const hiddenCount = computed(() => openTargets.value.filter((t) => !t.primary).length)

/** The workspace whose terminal the pane shows instead of the overview. Only
 *  while its shell runs, or that workspace is listed on the row, or is a
 *  finished create still holding its card: a running shell needs no overview
 *  to agree, and once a workspace has been removed the overview shows — but
 *  it keeps asking for the terminal, so it comes back when the workspace does. Without the create, a terminal target ticked in
 *  the New workspace dialog sat unstarted until the refresh listed it.
 *  Not while a create is still setting the workspace up, though a refresh
 *  can list it by then: a double-click asks for its shell straight away,
 *  and it would start before the setup steps had run. */
const terminal = computed((): Pick<Workspace, 'path' | 'kind'> | null => {
  const path = selectedTerminal.value
  if (!path) return null
  const creates = createTasksFor(projectId.value, selectedBranch.value)
  if (creates.some((t) => isActive(t) && normalizePath(t.path ?? '') === path)) return null
  const listed = [...(row.value?.workspaces ?? []), ...(row.value?.unlisted ?? [])]
  const workspace = listed.find((w) => normalizePath(w.path) === path)
  if (workspace) return workspace
  const home = running.get(path)
  if (home) return { path, kind: home.kind }
  const created = creates.find(
    (t) => t.status === 'done' && hasCard(t) && normalizePath(t.path ?? '') === path,
  )
  return created ? { path: created.path ?? path, kind: created.mode ?? 'worktree' } : null
})

// ⌘W closes what the × does.
watchEffect(() => {
  closableTerminal.value = terminal.value ? normalizePath(terminal.value.path) : null
})
onUnmounted(() => {
  closableTerminal.value = null
})

/** The terminal on screen outlived its workspace: it closes once you leave
 *  it, unless its program is still working or waiting on you. */
const terminalOrphaned = computed(
  () => !!terminal.value && removed.value.some((w) => w === terminal.value),
)

/** A card was clicked. A create opens its log; a workspace opens its
 *  terminal. Buttons on the card stop their clicks, so they never get here. */
function activate(item: (typeof cards.value)[number], event: Event) {
  if (item.job) return openTasks(item.job.id)
  if (item.gone) return showTerminal(projectId.value, selectedBranch.value, item.gone.path)
  if (!item.workspace || removing(item.removal)) return
  // Drag-selecting the path ends in a click on the card; that was a copy, not
  // a request for a terminal.
  const selection = window.getSelection()
  if (
    selection &&
    !selection.isCollapsed &&
    (event.currentTarget as Node).contains(selection.anchorNode)
  ) {
    return
  }
  showTerminal(projectId.value, selectedBranch.value, item.workspace.path)
}

/** ↵ on a card: into its shell, as ⌘↵ in the palette goes into the
 *  branch's, the built-in terminal target ticked by default typed into a new
 *  one (`enterWorkspace`). A create's card goes into its terminal once it is
 *  set up; a failed one, like a click, opens the log. */
function enter(item: (typeof cards.value)[number], event: Event) {
  // Its keydown has its default prevented in the template: the terminal
  // takes the keyboard before the key's keypress, which would otherwise
  // reach the shell as a Return, typed into whatever the target starts.
  const r = row.value
  const id = projectId.value
  if (item.workspace && r && !removing(item.removal)) return void enterWorkspace(r, item.workspace)
  const branch = selectedBranch.value
  if (item.job?.path && id && branch && item.job.status !== 'failed') {
    return enterTerminal(id, branch, item.job.path)
  }
  activate(item, event)
}

const body = ref<HTMLElement | null>(null)

/** The card ⌘↵ would go into on this branch, by key, or `create` for the
 *  New workspace button when there is no workspace to go into. */
const shellCard = computed(() => {
  if (!row.value || !projectId.value) return null
  const target = shellTarget(projectId.value, row.value)
  if ('path' in target) return normalizePath(target.path)
  return target.kind === 'create' ? 'create' : null
})

/**
 * Arrived from the palette with ↵ (`arrival`): the card ⌘↵ would have gone
 * into takes the keyboard, so ↵ again goes there too. A palette ↵ that is
 * meant as ⌘↵ costs one more key instead of a trip back. Waits for the row
 * when the project is still loading; let go of if the pane shows a terminal
 * instead, which takes the keyboard itself, or the user has moved on.
 */
watch(
  [arrival, shellCard, terminal, () => cards.value.length],
  () => {
    const asked = arrival.value
    if (!asked) return
    if (asked.projectId !== projectId.value || asked.branch !== selectedBranch.value || terminal.value) {
      arrival.value = null
      return
    }
    const key = shellCard.value
    if (!key) return
    const el =
      key === 'create'
        ? body.value?.querySelector<HTMLElement>('.new-workspace')
        : [...(body.value?.querySelectorAll<HTMLElement>('.workspace[data-key]') ?? [])].find(
            (card) => card.dataset.key === key,
          )
    if (!el) return
    arrival.value = null
    // Not while the keyboard is busy elsewhere: a dialog, or a search typed.
    if (document.querySelector('.scrim')) return
    if (document.activeElement?.closest('input, textarea, select, [contenteditable]')) return
    el.focus({ focusVisible: true } as FocusOptions)
  },
  { flush: 'post' },
)

const reviewLabel: Record<string, string> = {
  APPROVED: 'approved',
  CHANGES_REQUESTED: 'changes requested',
  REVIEW_REQUIRED: 'review required',
}

async function openIn(targetId: string, workspace: Workspace) {
  if (!projectId.value) return
  try {
    await runTarget(projectId.value, targetId, {
      path: workspace.path,
      branch: workspace.branch ?? '',
      primary: project.value?.path ?? '',
      prUrl: row.value?.pr?.url ?? '',
    })
  } catch (e) {
    emit('error', String(e))
  }
}

/** A finished create's directory is usable before the list has caught up. */
async function openJob(targetId: string, job: LiveTask) {
  try {
    await openTaskIn(targetId, job)
  } catch (e) {
    emit('error', String(e))
  }
}

/** Which clone a worktree hangs off, when it isn't the main workspace. With
 *  two clones of the same repo around, that distinction is the whole story. */
function ownerLabel(workspace: Workspace): string | null {
  if (!workspace.owner || workspace.owner === project.value?.path) return null
  return basename(workspace.owner)
}

/**
 * How this branch stands with origin, as one label.
 *
 * The raw flags read backwards on their own: "not on origin" sounds like
 * unpushed work, when the usual cause is the opposite — the branch was merged
 * and GitHub deleted it afterwards.
 */
const originState = computed(() => {
  const branch = row.value?.branch
  if (!branch) return null
  const base = state.overview?.baseBranch ?? 'the base branch'

  // On no ref: a row only for a terminal (`branchesOf`). With its workspace
  // removed, the branch went too; otherwise it is being created.
  if (!branch.hasLocal && !branch.hasRemote && removed.value.length) {
    return { text: BRANCH_DELETED_BADGE.text, cls: '', title: BRANCH_DELETED_BADGE.title }
  }

  if (!branch.hasRemote && branch.merged) {
    return {
      text: 'merged · gone from origin',
      cls: 'merged',
      title: `Merged into ${base}, then deleted on origin. The workspace can be removed.`,
    }
  }
  if (!branch.hasRemote && branch.wasPushed) {
    return {
      text: 'gone from origin',
      cls: '',
      title: `Pushed at some point, then deleted on origin, and not merged into ${base}.`,
    }
  }
  if (!branch.hasRemote) {
    return {
      text: 'local only · never pushed',
      cls: 'warn',
      title: 'This branch has never existed on origin.',
    }
  }
  if (branch.merged) {
    return { text: `merged into ${base}`, cls: 'merged', title: '' }
  }
  return null
})

async function openPullRequest() {
  const pr = row.value?.pr
  if (!pr) return
  try {
    await openUrl(pr.url)
  } catch (e) {
    emit('error', String(e))
  }
}


</script>

<template>
  <section class="pane island">
    <div class="pane-header" data-tauri-drag-region="deep">
      <button
        v-if="terminal"
        class="btn ghost small icon"
        title="Back to the overview"
        @click="showOverview(terminal.path)"
      >
        <Icon name="back" />
      </button>
      <span class="truncate" style="font-weight: 600; flex: 0 1 auto">
        {{ title }}
      </span>
      <span
        v-if="terminal"
        class="terminal-where"
        :title="`${WORKSPACE_LABELS[terminal.kind]}\n${terminal.path}`"
      >
        <Icon :name="terminal.kind" :size="12" />
        <span class="truncate">{{ basename(terminal.path) }}</span>
      </span>
      <span v-if="terminalOrphaned" class="badge" :title="REMOVED_BADGE.title">
        {{ REMOVED_BADGE.text }}
      </span>
      <span class="spacer" />
      <span v-if="terminal" class="zoom">
        <button
          class="btn ghost small icon"
          title="Smaller text in every terminal (⌘−)"
          :disabled="fontSize <= FONT_SIZE.min"
          @click="zoomTerminals(-1)"
        >
          <Icon name="zoom-out" />
        </button>
        <button
          class="btn ghost small zoom-level"
          title="Back to 100% (⌘0)"
          @click="zoomTerminals(0)"
        >
          {{ zoomPercent }}%
        </button>
        <button
          class="btn ghost small icon"
          title="Larger text in every terminal (⌘+)"
          :disabled="fontSize >= FONT_SIZE.max"
          @click="zoomTerminals(1)"
        >
          <Icon name="zoom-in" />
        </button>
      </span>
      <button
        v-if="terminal"
        class="btn ghost small icon"
        title="Close the terminal — hangs up on its shell (⌘W)"
        @click="askToCloseTerminal(terminal.path)"
      >
        <Icon name="close" />
      </button>
    </div>

    <div v-if="terminal" class="pane-body terminal-body">
      <TerminalPane :path="terminal.path" />
    </div>

    <div v-else-if="!title" class="pane-body" />

    <div v-else ref="body" class="pane-body detail">
      <div v-if="row" class="card">
        <div class="card-title">Commit</div>
        <div>{{ row.branch.subject || '—' }}</div>
        <!-- No commit for a branch on no ref (`branchesOf`). -->
        <div v-if="row.branch.sha" class="muted" style="font-size: 11.5px">
          {{ row.branch.author }} · {{ ago(row.branch.committedAt) }} ·
          <code class="selectable">{{ row.branch.sha.slice(0, 8) }}</code>
        </div>
        <div class="row" style="flex-wrap: wrap">
          <span
            v-if="originState"
            class="badge"
            :class="originState.cls"
            :title="originState.title"
          >
            {{ originState.text }}
          </span>
          <span v-if="!row.branch.hasLocal && row.branch.hasRemote" class="badge">remote only</span>
          <span v-if="row.aheadBehind" class="badge">
            ↑{{ row.aheadBehind.ahead }} ahead · ↓{{ row.aheadBehind.behind }} behind
          </span>
        </div>
      </div>

      <button
        v-if="row?.pr"
        class="card pr-card"
        :title="row.pr.url"
        @click="openPullRequest"
      >
        <div class="row">
          <span class="card-title">Pull request</span>
          <span class="spacer" />
          <span class="open-hint" aria-hidden="true">↗</span>
        </div>
        <div class="row">
          <span class="badge" :class="row.pr.isDraft && row.pr.state === 'open' ? 'draft' : row.pr.state">
            #{{ row.pr.number }} {{ row.pr.isDraft && row.pr.state === 'open' ? 'draft' : row.pr.state }}
          </span>
          <span v-if="row.pr.state === 'open' && row.pr.checks !== 'none'" class="badge">
            <span
              class="dot"
              :class="{
                green: row.pr.checks === 'passing',
                red: row.pr.checks === 'failing',
                amber: row.pr.checks === 'pending',
              }"
            />
            checks {{ row.pr.checks }}
          </span>
          <span v-if="reviewLabel[row.pr.reviewDecision]" class="badge">
            {{ reviewLabel[row.pr.reviewDecision] }}
          </span>
        </div>
        <div>{{ row.pr.title }}</div>
        <div class="muted" style="font-size: 11.5px">by {{ row.pr.author }}</div>
      </button>

      <div>
        <div style="display: flex; flex-direction: column; gap: 14px">
          <div
            v-for="item in cards"
            :key="item.key"
            :data-key="item.key"
            class="card workspace"
            :class="{
              stale: item.workspace && row?.stale && item.workspace.kind !== 'primary',
              removing: removing(item.removal) || item.gone,
              pending: item.job,
              ready: item.job?.status === 'done',
              failed: item.job?.status === 'failed',
            }"
            :role="removing(item.removal) ? undefined : 'button'"
            :tabindex="removing(item.removal) ? undefined : 0"
            :title="item.job ? 'Show the full log' : undefined"
            @click="activate(item, $event)"
            @keydown.enter.self.prevent="enter(item, $event)"
          >
            <template v-if="item.workspace">
              <div class="row card-head">
                <span class="card-title">{{ WORKSPACE_TITLES[item.workspace.kind] }}</span>
                <span class="spacer" />
                <!-- Greyed while it goes; the badge opens the removal's log. -->
                <button
                  v-if="item.removal"
                  class="badge removal"
                  :class="{ closed: item.removal.status === 'failed' }"
                  title="Show the log"
                  @click.stop="openTasks(item.removal.id)"
                >
                  <template v-if="item.removal.status === 'queued'">queued for removal</template>
                  <template v-else-if="item.removal.status === 'failed'">removal failed</template>
                  <template v-else><span class="spin tiny" /> removing</template>
                </button>
                <template v-if="!removing(item.removal)">
                  <TerminalMark
                    v-if="terminalMark([item.workspace.path])"
                    class="terminal-hint live"
                    :paths="[item.workspace.path]"
                    :size="13"
                  />
                  <span v-else class="terminal-hint" title="Open a terminal here">
                    <Icon name="terminal" />
                  </span>
                </template>
              </div>
              <div v-if="workspaceBadges(item.workspace).length" class="row" style="flex-wrap: wrap">
                <span
                  v-for="badge in workspaceBadges(item.workspace)"
                  :key="badge.key"
                  class="badge"
                  :class="{ warn: badge.warn }"
                  :title="badge.title"
                >
                  {{ badge.text }}
                </span>
              </div>
              <div class="path-row">
                <span class="kind-icon" :title="WORKSPACE_LABELS[item.workspace.kind]">
                  <Icon :name="item.workspace.kind" />
                </span>
                <code class="truncate selectable" :title="item.workspace.path">
                  {{ shortPath(item.workspace.path) }}
                </code>
              </div>
              <div v-if="ownerLabel(item.workspace)" class="faint" style="font-size: 11px">
                worktree of {{ ownerLabel(item.workspace) }}
              </div>

              <div class="actions">
                <button
                  v-for="target in targets"
                  :key="target.id"
                  class="btn small"
                  :disabled="removing(item.removal) || targetBusy(target, item.workspace.path)"
                  :title="targetTitle(target, item.workspace.path)"
                  @click.stop="openIn(target.id, item.workspace)"
                >
                  {{ target.icon }} {{ target.label }}
                </button>
                <button
                  v-if="hiddenCount && !showAllTargets"
                  class="btn ghost small"
                  @click.stop="showAllTargets = true"
                >
                  +{{ hiddenCount }} more
                </button>
                <span class="spacer" />
                <button
                  v-if="item.removal?.status === 'failed'"
                  class="btn ghost small"
                  @click.stop="dismissTask(item.removal.id)"
                >
                  Dismiss
                </button>
                <button
                  v-if="item.workspace.kind !== 'primary'"
                  class="btn ghost small danger"
                  :disabled="removing(item.removal)"
                  @click.stop="emit('remove', [item.workspace.path])"
                >
                  Remove
                </button>
              </div>
            </template>

            <!-- Removed from inside its own terminal, which is still open.
                 Greyed like a removal in progress; clicking it opens the
                 terminal, which closes once nothing in it needs you. -->
            <template v-else-if="item.gone">
              <div class="row card-head">
                <span class="card-title">{{ WORKSPACE_TITLES[item.gone.kind] }}</span>
                <span class="spacer" />
                <span class="badge" :title="REMOVED_BADGE.title">{{ REMOVED_BADGE.text }}</span>
                <TerminalMark class="terminal-hint live" :paths="[item.gone.path]" :size="13" />
              </div>
              <div class="path-row">
                <span class="kind-icon" :title="WORKSPACE_LABELS[item.gone.kind]">
                  <Icon :name="item.gone.kind" />
                </span>
                <code class="truncate selectable" :title="item.gone.path">
                  {{ shortPath(item.gone.path) }}
                </code>
              </div>
            </template>

            <!-- A workspace on its way, or just arrived. The card is the
                 create task's progress line; clicking it opens the full log.
                 Once the task is done it stays, marked ready, until the
                 refreshed list carries the real card for the same path. -->
            <template v-else-if="item.job">
              <div class="row">
                <span class="card-title">{{ WORKSPACE_TITLES[item.job.mode ?? 'worktree'] }}</span>
                <span class="spacer" />
                <span v-if="item.job.status === 'running'" class="badge">
                  <span class="spin tiny" />
                  creating · {{ elapsed(item.job) }}
                </span>
                <span v-else-if="item.job.status === 'queued'" class="badge">queued</span>
                <span v-else-if="item.job.status === 'done'" class="badge open">ready</span>
                <span v-else class="badge closed">failed</span>
              </div>
              <div class="path-row">
                <span class="kind-icon" :title="WORKSPACE_LABELS[item.job.mode ?? 'worktree']">
                  <Icon :name="item.job.mode ?? 'worktree'" />
                </span>
                <code class="truncate selectable" :title="item.job.path ?? ''">
                  {{ shortPath(item.job.path ?? '') }}
                </code>
              </div>
              <div v-if="item.job.status !== 'done'" class="job-progress">
                <div class="truncate job-step">{{ taskProgress(item.job).step || 'Starting' }}</div>
                <code class="truncate job-line" :class="{ err: item.job.status === 'failed' }">
                  {{ taskProgress(item.job).line }}
                </code>
              </div>
              <div v-if="item.job.status === 'done'" class="actions">
                <button
                  v-for="target in targets"
                  :key="target.id"
                  class="btn small"
                  :disabled="targetBusy(target, item.job.path ?? '')"
                  :title="targetTitle(target, item.job.path ?? '')"
                  @click.stop="openJob(target.id, item.job)"
                >
                  {{ target.icon }} {{ target.label }}
                </button>
              </div>
              <div v-if="item.job.status === 'failed'" class="actions">
                <button class="btn small" @click.stop="openTasks(item.job.id)">Show log</button>
                <span class="spacer" />
                <button class="btn ghost small" @click.stop="dismissTask(item.job.id)">Dismiss</button>
              </div>
            </template>
          </div>

          <button class="new-workspace" title="New workspace (⌘⇧N)" @click="emit('create')">
            + New workspace
          </button>
        </div>
      </div>
    </div>
  </section>
</template>
