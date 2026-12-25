// Only these allow-listed fields may reach either frame. Dispatch and workspace addresses
// stay in the worker, never in the .pmoboard file or the persistent board cache.
export type Usage = {
  tokens: number | null
  rounds: number | null
  costUsd: number | null
  costKind: 'actual' | 'estimate' | null
  coverage: 'complete' | 'partial' | 'unavailable'
}

export type ArkSummary = {
  at: number
  day: string
  timeZone: string
  remainingUsd: number | null
  totalUsd: number | null
  total: Usage
  local: Usage
  devbox: Usage
  unattributed: Usage
}

export type ArkState = 'ready' | 'missing' | 'stale' | 'invalid'

export type WorkerState = 'running' | 'waiting' | 'failed' | 'done' | 'unknown'
export type OverviewWorker = {
  key: string
  title: string | null
  progress: string | null
  progressAt: number | null
  agent: string | null
  model: string | null
  state: WorkerState
  host: string | null
  startedAt: number | null
  finishedAt: number | null
  stateClock: boolean
  // Across resumed dispatches, the amount belongs to the worker, not this task.
  usage: (Usage & { scope?: 'worker' }) | null
}

export type OverviewBot = {
  key: string
  name: string
  host: string
  defaultAgent: string | null
  actualAgents: string[]
  main: WorkerState
  partial: boolean
  workers: OverviewWorker[]
  usage: (Usage & { directTokens: number | null; workerTokens: number | null }) | null
}

export type Overview = {
  loadedAt: number
  bots: OverviewBot[]
  partial: boolean
  unreachable: string[]
  ark: ArkSummary | null
  arkState: ArkState
}

export function running(bot: OverviewBot) {
  return bot.workers.filter((w) => w.state === 'running').length
}

export function idle(bot: OverviewBot) {
  return !bot.partial && bot.main === 'done' && bot.workers.every((w) => w.state === 'done')
}

export function byCost(a: { usage: Usage | null }, b: { usage: Usage | null }) {
  return (b.usage?.costUsd ?? -1) - (a.usage?.costUsd ?? -1)
}

export const ARK_MAX_AGE = 15 * 60_000
export function dayAt(at: number, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(at)
  return ['year', 'month', 'day'].map((key) => parts.find((p) => p.type === key)?.value).join('-')
}
