import { computed, reactive, ref } from 'vue'
import { api, type BranchInfo, type Overview, type Workspace } from './api'
import { basename } from './format'
import { fuzzyMatch, wellPlaced } from './fuzzy'
import { branchesOf, knownOverview, projectId, state } from './store'
import { screenHits, screenMode } from './screenSearch'
import { normalizePath } from './tasks'
import { byTerminalRank, terminalRank, TIER, type TerminalRank, type Tier } from './terminalState'
import type { ScreenHit } from './api'

/**
 * The command palette: every branch of every project, fuzzy-searched.
 *
 * Projects other than the one on screen are read from whatever is already
 * held — the refresh cache — and brought up to date with a peek each: local
 * refs and the workspace list, no fetch and no GitHub, ~0.3s. Nothing here
 * has pull requests, so nothing here searches them.
 */

export const paletteOpen = ref(false)

/**
 * Added to the match score, which runs at roughly a point per well-placed
 * query character. So a bonus decides between comparable matches rather than
 * overruling a better one, and weighs more the shorter the query: two letters
 * lean on context, a whole branch name hardly does.
 *
 * An active terminal outweighs the current project: it is where work is
 * actually going on, in whichever project. One waiting for the user weighs
 * more again — blocked on an answer most of all — so the palette doubles as
 * "go to whatever needs me next". These are the tiers of `terminalRank`,
 * which the branch list sorts by too. With no query the bonuses are the
 * whole score, so it opens on blocked terminals, then ready ones, then the
 * rest of the running ones, then the current project, then everything else
 * by commit. Each tier outweighs the current project on its own, so a
 * blocked terminal elsewhere still beats a ready one here.
 *
 * Within a tier, the terminal active most recently comes first; that is the
 * tie-break after the score, so with a query it never beats a better match.
 * The current project's bonus is left off a branch with a running terminal,
 * or it would split each tier by project before recency had a say.
 */
const CURRENT_PROJECT_BONUS = 1
const TERMINAL_BONUS: Record<Tier, number> = {
  [TIER.none]: 0,
  [TIER.running]: 2,
  [TIER.ready]: 3.25,
  [TIER.blocked]: 4.5,
}

/** A query word found in the project name or a workspace directory, rather
 *  than in the branch name itself, counts for less. */
const SECONDARY_WEIGHT = 0.75

/**
 * What a terminal's screen matching the query is worth, per query character,
 * at full relevance (`ScreenHit.relevance`): like the query found in a
 * workspace's directory name. So a screen that matches outright competes
 * with a branch whose name does, without beating a whole name typed out,
 * and a screen hit lifts a branch whose name matches only loosely.
 */
const SCREEN_WEIGHT = 0.75

/** A peek younger than this is not repeated on reopening. */
const FRESH_MS = 30_000

export interface Entry {
  projectId: string
  projectName: string
  branch: BranchInfo
  workspaces: Workspace[]
  current: boolean
}

export interface Result {
  entry: Entry
  rank: TerminalRank
  score: number
  /** Matched characters, for highlighting. */
  branchHits: number[]
  projectHits: number[]
  /** What one of its terminals shows that matched the query, when screen
   *  search is on. */
  screen: ScreenHit | null
}

const peeked = reactive(new Map<string, { overview: Overview; at: number }>())
const peeking = reactive(new Set<string>())

export const paletteLoading = computed(() => peeking.size > 0)

/** The newer of what the store holds and what the palette peeked. */
function latest(id: string) {
  const known = knownOverview(id)
  const own = peeked.get(id)
  if (!known) return own ?? null
  if (!own) return known
  return own.at > known.at ? own : known
}

/** Peek every project not seen recently. What is already held shows at once
 *  and each project's list is replaced as its peek lands. */
export function refreshPalette() {
  for (const p of state.config?.projects ?? []) {
    if (peeking.has(p.id)) continue
    const known = latest(p.id)
    if (known && Date.now() - known.at < FRESH_MS) continue
    peeking.add(p.id)
    api
      .peek(p.id)
      .then((overview) => void peeked.set(p.id, { overview, at: Date.now() }))
      // Gone from disk, or no longer a repository: it lists what it last had.
      .catch(() => {})
      .finally(() => peeking.delete(p.id))
  }
}

/** Every branch of every project, placed as the branch list places them
 *  (`branchesOf`): for the project on screen, from the very overview the
 *  list shows. A project not looked at yet still has its terminals' rows. */
const entries = computed<Entry[]>(() => {
  const out: Entry[] = []
  for (const p of state.config?.projects ?? []) {
    for (const placed of branchesOf(p.id, latest(p.id)?.overview ?? null)) {
      out.push({
        projectId: p.id,
        projectName: p.name,
        branch: placed.branch,
        // A removed workspace's terminal can still be waiting on the user.
        workspaces: [...placed.workspaces, ...placed.unlisted],
        current: p.id === projectId.value,
      })
    }
  }
  return out
})

/** The branch each workspace is on, by normalised path: where the attention
 *  queue finds a terminal's row, so it finds the one the list shows. */
export const entryOf = computed(() => {
  const byPath = new Map<string, Entry>()
  for (const entry of entries.value) {
    for (const w of entry.workspaces) byPath.set(normalizePath(w.path), entry)
  }
  return byPath
})

function weighted(score: number): number {
  return score > 0 ? score * SECONDARY_WEIGHT : score
}

export interface Search {
  results: Result[]
  /** Whether terminals are searched for this query, by the mode: always
   *  while `on`; while `auto`, only when no branch matches it well. */
  screens: boolean
}

/**
 * The best `limit` branches for `query`. Each space-separated word must
 * match the branch name, the project name or a workspace directory, so
 * `app header` narrows to project `app`; or else one of its terminals must
 * show something that matches the query (`screenSearch.ts`). Ties go to the
 * terminal active most recently, then the newer commit.
 *
 * In `auto` the terminals count only when no branch matches every word as
 * meant: with each run of it at the start of a word (`wellPlaced`), as
 * `header` is in `fix-header`, and `fh` too, but `test` isn't in
 * `latest-stats`. A query a branch name answers is looking for that branch,
 * and terminals found by it pushed the branch down the list.
 */
export function searchPalette(query: string, limit: number): Search {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  // The same for every branch of a project, so worked out once per search.
  const projectMatches = new Map<string, ReturnType<typeof fuzzyMatch>>()

  interface Named {
    entry: Entry
    rank: TerminalRank
    bonus: number
    /** Null when some word matched nowhere. */
    score: number | null
    branchHits: number[]
    projectHits: number[]
  }
  const named: Named[] = []
  let answered = false
  for (const entry of entries.value) {
    // Here rather than in `entries`, which is cached: activity is read as
    // it stands, so it has to be read on every search.
    const rank = terminalRank(entry.workspaces.map((w) => w.path))
    const bonus =
      rank.tier !== TIER.none
        ? TERMINAL_BONUS[rank.tier]
        : entry.current
          ? CURRENT_PROJECT_BONUS
          : 0
    let score: number | null = bonus
    const branchHits: number[] = []
    const projectHits: number[] = []
    let allMeant = true

    for (const word of words) {
      const inBranch = fuzzyMatch(word, entry.branch.name)
      const key = `${entry.projectId}\0${word}`
      if (!projectMatches.has(key)) projectMatches.set(key, fuzzyMatch(word, entry.projectName))
      const inProject = projectMatches.get(key)!
      let inFolder: { score: number; meant: boolean } | null = null
      for (const w of entry.workspaces) {
        const name = basename(w.path)
        const m = fuzzyMatch(word, name)
        if (m && (inFolder === null || m.score > inFolder.score)) {
          inFolder = { score: m.score, meant: wellPlaced(name, m.positions) }
        }
      }

      const candidates = [
        inBranch && {
          score: inBranch.score,
          hits: branchHits,
          positions: inBranch.positions,
          meant: wellPlaced(entry.branch.name, inBranch.positions),
        },
        inProject && {
          score: weighted(inProject.score),
          hits: projectHits,
          positions: inProject.positions,
          meant: wellPlaced(entry.projectName, inProject.positions),
        },
        inFolder && { score: weighted(inFolder.score), hits: null, positions: [], meant: inFolder.meant },
      ].filter((c) => !!c)
      if (!candidates.length) {
        score = null
        break
      }
      const best = candidates.reduce((a, b) => (b.score > a.score ? b : a))
      score += best.score
      best.hits?.push(...best.positions)
      if (!candidates.some((c) => c.meant)) allMeant = false
    }
    if (score !== null && words.length && allMeant) answered = true
    named.push({ entry, rank, bonus, score, branchHits, projectHits })
  }

  const mode = screenMode.value
  const screens = mode === 'on' || (mode === 'auto' && !answered)
  const hits = screens ? screenHits(query) : new Map<string, ScreenHit>()
  const screenWorth = SCREEN_WEIGHT * words.join('').length

  const results: Result[] = []
  for (const { entry, rank, bonus, score, branchHits, projectHits } of named) {
    let screen: ScreenHit | null = null
    for (const w of entry.workspaces) {
      const hit = hits.get(normalizePath(w.path))
      if (hit && (!screen || hit.relevance > screen.relevance)) screen = hit
    }
    if (score === null) {
      if (!screen) continue
      // Found by its screen alone: the name's partial match counts for
      // nothing, and highlights nothing.
      results.push({
        entry,
        rank,
        score: bonus + screen.relevance * screenWorth,
        branchHits: [],
        projectHits: [],
        screen,
      })
      continue
    }
    results.push({
      entry,
      rank,
      score: score + (screen ? screen.relevance * screenWorth : 0),
      branchHits,
      projectHits,
      screen,
    })
  }

  results.sort(
    (a, b) =>
      b.score - a.score ||
      byTerminalRank(a.rank, b.rank) ||
      b.entry.branch.committedAt - a.entry.branch.committedAt,
  )
  return { results: results.slice(0, limit), screens }
}
