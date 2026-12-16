// Real-time workspace and worker health parsing from `orca worktree ps --since 24h --json`.
import type { ActiveWorker, IdleWorktree, WorkspaceHealth } from './protocol'

export type RawWorktreeAgent = {
  paneKey?: unknown
  orcaSessionId?: unknown
  state?: unknown
  agentType?: unknown
  taskTitle?: unknown
  displayName?: unknown
  conversationName?: unknown
  stateStartedAt?: unknown
  updatedAt?: unknown
}

export type RawWorktreeRow = {
  workspaceKind?: unknown
  worktreeId?: unknown
  hostId?: unknown
  repo?: unknown
  path?: unknown
  branch?: unknown
  displayName?: unknown
  bot?: unknown
  isArchived?: unknown
  isMainWorktree?: unknown
  lastActivityAt?: unknown
  createdAt?: unknown
  status?: unknown
  agents?: unknown
}

export type RawWorktreePs = {
  worktrees?: unknown
  hostScope?: {
    hostIds?: unknown
    omittedHostIds?: unknown
  } | null
}

const str = (value: unknown): string | null => (typeof value === 'string' && value.trim() ? value.trim() : null)
const num = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null)

/** True when a worktree row represents a bot's home folder workspace rather than a project worktree. */
export function isBotHomeWorktree(row: RawWorktreeRow): boolean {
  const kind = str(row.workspaceKind)
  const id = str(row.worktreeId)
  if (kind === 'folder-workspace' || kind === 'folder') return true
  if (id?.startsWith('folder:')) return true
  return false
}

function worktreeLabel(row: RawWorktreeRow): string {
  return str(row.displayName) ?? str(row.branch) ?? str(row.repo) ?? str(row.worktreeId) ?? 'worktree'
}

function repoName(row: RawWorktreeRow): string {
  const raw = str(row.repo)
  if (raw) return raw
  const p = str(row.path)
  if (p) {
    const parts = p.split(/[\\/]/).filter(Boolean)
    return parts.at(-1) ?? 'repo'
  }
  return 'workspace'
}

/**
 * Parses one or more `orca worktree ps --since 24h --json` responses (local + optional paired
 * servers) into concise PMO health metrics, deduplicating worktrees across host scopes.
 */
export function parseWorktreeHealth(
  payloads: readonly { environment: string | null; result: RawWorktreePs }[],
  needsYouCount: number,
  now = Date.now(),
  error: string | null = null
): WorkspaceHealth {
  const seenWorktrees = new Set<string>()
  const seenWorkers = new Set<string>()
  const workers: ActiveWorker[] = []
  const idleList: IdleWorktree[] = []

  for (const { environment, result } of payloads) {
    const rows = Array.isArray(result.worktrees) ? (result.worktrees as RawWorktreeRow[]) : []
    for (const row of rows) {
      if (!row || typeof row !== 'object') continue
      if (row.isArchived === true) continue

      const worktreeId = str(row.worktreeId)
      if (!worktreeId) continue
      const rawHost = str(row.hostId)
      const host = rawHost && rawHost !== 'local' ? rawHost : (environment ?? rawHost ?? 'local')
      const dedupeKey = `${host}::${worktreeId}`
      if (seenWorktrees.has(dedupeKey)) continue
      seenWorktrees.add(dedupeKey)

      const repo = repoName(row)
      const branch = str(row.branch)
      const name = worktreeLabel(row)
      const bot = str(row.bot)
      const path = str(row.path)
      const agents = Array.isArray(row.agents) ? (row.agents as RawWorktreeAgent[]) : []

      let hasWorkingAgent = false
      for (let i = 0; i < agents.length; i++) {
        const agent = agents[i]
        if (!agent || typeof agent !== 'object') continue
        if (agent.state !== 'working') continue
        hasWorkingAgent = true
        const workerId = str(agent.orcaSessionId) ?? str(agent.paneKey) ?? `${dedupeKey}:agent:${i}`
        if (seenWorkers.has(workerId)) continue
        seenWorkers.add(workerId)
        workers.push({
          id: workerId,
          worktreeId,
          repo,
          branch,
          name,
          agent: str(agent.agentType),
          bot,
          task: str(agent.taskTitle) ?? str(agent.displayName) ?? str(agent.conversationName),
          host: host === 'local' ? null : host,
          startedAt: num(agent.stateStartedAt) ?? num(agent.updatedAt) ?? num(row.lastActivityAt)
        })
      }

      if (!hasWorkingAgent && row.status === 'working') {
        hasWorkingAgent = true
        const fallbackId = `${dedupeKey}:working`
        if (!seenWorkers.has(fallbackId)) {
          seenWorkers.add(fallbackId)
          workers.push({
            id: fallbackId,
            worktreeId,
            repo,
            branch,
            name,
            agent: null,
            bot,
            task: null,
            host: host === 'local' ? null : host,
            startedAt: num(row.lastActivityAt) ?? num(row.createdAt)
          })
        }
      }

      if (!hasWorkingAgent && !isBotHomeWorktree(row) && row.isMainWorktree !== true) {
        idleList.push({
          worktreeId,
          repo,
          branch,
          name,
          path,
          host: host === 'local' ? null : host,
          bot,
          lastActivityAt: num(row.lastActivityAt) ?? num(row.createdAt)
        })
      }
    }
  }

  // Longest-running workers first; oldest idle worktrees first so stale branches stand out.
  workers.sort((a, b) => (a.startedAt ?? now) - (b.startedAt ?? now) || a.name.localeCompare(b.name))
  idleList.sort((a, b) => (a.lastActivityAt ?? now) - (b.lastActivityAt ?? now) || a.name.localeCompare(b.name))

  return {
    activeWorkers: workers.length,
    idleWorktrees: idleList.length,
    needsYouCount,
    workers,
    idleList,
    loadedAt: now,
    error
  }
}

export function emptyHealth(needsYouCount: number, now = Date.now(), error: string | null = null): WorkspaceHealth {
  return {
    activeWorkers: 0,
    idleWorktrees: 0,
    needsYouCount,
    workers: [],
    idleList: [],
    loadedAt: now,
    error
  }
}
