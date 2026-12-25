import { createHash } from 'node:crypto'
import { type Overview, type OverviewBot, type OverviewWorker, type WorkerState } from '../overview.ts'
import { MAX_RPC_BYTES } from '../payload.ts'
import { counters, dispatchId, readArk, type ArkData, type WorkerUsage } from './ark.ts'

type Read = <T>(args: string[], timeout: number) => Promise<T>
type Bot = { id: string; name: string; agent?: string; self?: boolean; server?: { on: string } }
type Roster = { bots: Bot[]; unreachable?: { name: string }[] }
type Agent = {
  paneKey?: string
  parentPaneKey?: string
  orcaSessionId?: string
  agentType?: string
  state?: string
  stateStartedAt?: number
  taskTitle?: string
  conversationName?: string
  displayName?: string
  activity?: { childOf?: string; status?: string }
  mainAgent?: { outcome?: string }
  interrupted?: boolean
  restoredUnconfirmed?: boolean
}
type Row = {
  botHome?: boolean
  botOwner?: { botId?: string }
  bot?: string
  worktreeId: string
  worktreeInstanceId?: string
  identity?: { key: string; instanceId: string; executionHostId: string }
  hostId?: string
  agents: Agent[]
  isArchived?: boolean
}
type Page = { worktrees: Row[]; truncated?: boolean; hostScope?: { omittedHostIds?: string[]; hostIds?: string[] } }
type Item = {
  id?: string
  dispatchId: string
  agent?: string
  title?: string
  state?: string
  startedAt?: number
  idle?: boolean
  server?: string
  progressNote?: string
  progressUpdatedAt?: number
}
type Show = {
  dispatch?: {
    id: string
    assigneePaneKey?: string
    followUpOf?: string
    retryOfDispatchId?: string
    completedAt?: string
    dispatchedAt?: string
    progressNote?: string
    progressUpdatedAt?: string
  }
  worker?: { dispatchId: string; worktreeId?: string }
  projection?: { dispatchId: string; host?: { id?: string }; provider?: { model?: string } }
  terminalResource?: { ownerDispatchId?: string; originDispatchId?: string; priorOwnerDispatchIds?: string[] }
  observation?: { agentWait?: unknown }
}
type Environment = { id: string; name: string }
type Target = { workspace: string; host: string; identity?: string }
type Detail = {
  target: Target | null
  pane: string | null
  session: string | null
  model: string | null
  finishedAt: number | null
  startedAt: number | null
  progress: string | null
  progressAt: number | null
  waiting: boolean
  origin: string | null
  predecessors: string[]
  conflict: boolean
}
type Live = { row: Row; agent: Agent; host: string; session: string | null }
type Workspace = { id: string; hostId?: string | null }

const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null)
const timestamp = (v: unknown) => {
  const n = typeof v === 'string' ? Date.parse(v) : v
  return typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : null
}
const unique = <T>(rows: T[]) => (rows.length === 1 ? rows[0]! : null)
const opaqueKey = (...ids: string[]) => createHash('sha256').update(JSON.stringify(ids)).digest('hex').slice(0, 32)
const on = (args: string[], env?: string) => (env ? [...args, '--environment', env] : args)
const sessionId = (v: unknown) => str(v)?.replace(/^orca_session_id:/, '') ?? null
const paneSession = (v: unknown) => str(v)?.match(/^structured-agent-session-([0-9a-f-]{36}):/i)?.[1] ?? null
const child = (a: Agent) => Boolean(str(a.parentPaneKey) || str(a.activity?.childOf))
const isLive = (i: Item) => i.state !== 'completed' && i.state !== 'stopped' && i.state !== 'failed'

function agentState(a: Agent): WorkerState {
  if (a.restoredUnconfirmed) return 'unknown'
  if (a.interrupted || a.mainAgent?.outcome === 'failure' || a.activity?.status === 'failed' || a.state === 'failed')
    return 'failed'
  if (a.state === 'working') return 'running'
  if (['permission', 'waiting', 'blocked'].includes(a.state ?? '')) return 'waiting'
  if (a.state === 'done') return 'done'
  return 'unknown'
}
function dispatchState(i: Item, detail: Detail | null, match: Live | null): WorkerState {
  if (i.state === 'failed') return 'failed'
  if (i.state === 'completed' || i.state === 'stopped') return 'done'
  if (i.state !== 'working') return 'unknown'
  if (detail?.waiting || (match && agentState(match.agent) === 'waiting')) return 'waiting'
  if (match && agentState(match.agent) === 'failed') return 'failed'
  // idle may mean the worker waits on its coordinator, not a decision from this user.
  if (i.idle || (match && agentState(match.agent) !== 'running')) return 'unknown'
  return 'running'
}

async function pool<T>(jobs: T[], run: (job: T) => Promise<void>) {
  let next = 0
  await Promise.all(
    Array.from({ length: Math.min(4, jobs.length) }, async () => {
      while (next < jobs.length) await run(jobs[next++]!)
    })
  )
}

// --environment selectors can be names, while workspace.list uses runtime:<environment id>.
// Never collapse a remote execution host to local when the selector cannot be resolved.
function hosts(envs: Environment[]) {
  function resolve(selector?: string) {
    if (!selector || selector === 'local') return 'local'
    if (/^(runtime|ssh):/.test(selector)) return selector
    const env = envs.find((e) => e.id === selector) ?? unique(envs.filter((e) => e.name === selector))
    return env ? 'runtime:' + env.id : null
  }
  function label(host: string) {
    const env = envs.find((e) => 'runtime:' + e.id === host)
    return env && unique(envs.filter((e) => e.name === env.name)) ? env.name : host
  }
  return { resolve, label }
}
type Hosts = ReturnType<typeof hosts>

async function readDetail(read: Read, i: Item, bot: Bot, fleet: Hosts): Promise<Detail | null> {
  const data = await read<Show>(
    on(['orchestration', 'worker-show', '--dispatch', i.dispatchId, '--full'], bot.server?.on),
    3500
  ).catch(() => null)
  const d = data?.dispatch,
    w = data?.worker,
    p = data?.projection
  if (!data || !d || d.id !== i.dispatchId || w?.dispatchId !== i.dispatchId || (p && p.dispatchId !== i.dispatchId))
    return null
  const owner = fleet.resolve(bot.server?.on)
  const origin = str(p?.host?.id)
  const host = origin === 'local' ? owner : !bot.server && origin ? fleet.resolve(origin) : null
  const conflict = i.server && host !== fleet.resolve(i.server)
  const workspace = str(w.worktreeId)
  const pane = str(d.assigneePaneKey)
  // Orca changes the pane suffix between worker-show and ps; the session UUID stays fixed.
  const session = paneSession(pane)
  const resource = data.terminalResource
  const prior = Array.isArray(resource?.priorOwnerDispatchIds) ? resource.priorOwnerDispatchIds : []
  return {
    // A replacement terminal may report the current dispatch as its origin.
    // Use only references already present in this authorized response.
    origin: str(resource?.originDispatchId),
    predecessors: [...prior, d.followUpOf].flatMap((value) => str(value) ?? []),
    conflict: Boolean(
      conflict || d.retryOfDispatchId || (resource?.ownerDispatchId && resource.ownerDispatchId !== i.dispatchId)
    ),
    target: host && !conflict && workspace ? { host, workspace } : null,
    pane,
    session,
    model: str(p?.provider?.model),
    finishedAt: timestamp(d.completedAt),
    startedAt: timestamp(d.dispatchedAt),
    progress: str(d.progressNote),
    progressAt: timestamp(d.progressUpdatedAt),
    waiting: Boolean(data.observation?.agentWait)
  }
}

// Orca's pluginWorkspaceId uses identity:<canonicalWorktreeIdentity> on newer Git
// workspaces. A paired server describes itself as local, so re-scope its instance
// to the desktop's runtime id. Never substitute a different checkout at the same path.
function liveTarget({ row, host }: Live): Target {
  const workspace = row.worktreeId
  if (!workspace.startsWith('folder:') && row.identity) {
    const { key, instanceId, executionHostId } = row.identity
    if (str(instanceId) && (!row.worktreeInstanceId || row.worktreeInstanceId === instanceId)) {
      const canonical =
        executionHostId === host
          ? str(key)
          : executionHostId === 'local' && host.startsWith('runtime:')
            ? `wt2:${encodeURIComponent(host)}:${encodeURIComponent(instanceId)}`
            : null
      if (canonical) return { workspace, host, identity: 'identity:' + canonical }
    }
  }
  return { workspace, host }
}

// workspace.open accepts an id only. Reject ambiguous copies, even if one has the desired host.
export function targetWorkspace(target: Target, list: Workspace[]): string | null {
  const hits = list.filter(
    (w) =>
      (w.hostId ?? (w.id.startsWith('folder:') ? 'local' : null)) === target.host &&
      w.id === (target.identity ?? target.workspace)
  )
  const row = unique(hits)
  return row && list.filter((w) => w.id === row.id).length === 1 ? row.id : null
}

function botUsage(ark: ArkData, id: string) {
  const b = unique(ark.bots.filter((u) => u.botId === id))
  return b ? { ...counters(b), directTokens: b.directTokens, workerTokens: b.workerTokens } : null
}

function dispatchUsage(
  records: WorkerUsage[],
  dispatch: string | null,
  session: string | null,
  listed?: ReadonlySet<string>
) {
  const u = unique(records.filter((u) => (dispatch ? u.dispatchId === dispatch : session && u.session === session)))
  // A session may outlive its dispatch. Never give a listed dispatch's tokens to
  // an additional ps row, even if the detailed dispatch lookup failed or conflicted.
  if (!u || listed?.has(u.dispatchId) || (session && u.session && session !== u.session)) return null
  if (records.filter((v) => v.dispatchId === u.dispatchId).length !== 1) return null
  return counters(u)
}

type Group = { ref: Bot; bot: OverviewBot; live: Live[]; items: Item[]; canAttribute: boolean }

// A work-list entity survives multiple dispatches. Its scoped daily total may
// appear only on the unique current worker, never on a historical or ps-only row.
function groupUsage(g: Group, ark: ArkData, details: Map<Item, Detail>) {
  const rows = g.canAttribute ? ark.workers.filter((r) => r.botId === g.ref.id) : []
  const totals = rows.filter((r) => r.workerId !== null)
  const covered = new Set<string>()
  const sessions = new Set<string>()
  for (const t of totals) {
    covered.add(t.dispatchId)
    if (t.originDispatchId) covered.add(t.originDispatchId)
    if (t.session) sessions.add(t.session)
  }
  for (const i of g.items) {
    if (i.id && totals.some((t) => t.workerId === i.id)) covered.add(i.dispatchId)
  }
  // An overlapping old record must not be added beside a cumulative record.
  const singles = rows.filter(
    (r) => !r.workerId && !covered.has(r.dispatchId) && !(r.session && sessions.has(r.session))
  )
  function forItem(item: Item, session: string | null): OverviewWorker['usage'] {
    const matches = item.id ? totals.filter((r) => r.workerId === item.id) : []
    if (!matches.length) {
      if (covered.has(item.dispatchId) || (session && sessions.has(session))) return null
      return dispatchUsage(singles, item.dispatchId, session)
    }
    const u = unique(matches)
    const detail = details.get(item)
    if (!u || item.state !== 'working' || detail?.conflict) return null
    if (g.items.some((i) => i !== item && i.id === item.id && isLive(i))) return null
    if (u.session && session && u.session !== session) return null
    const sid = u.session ?? session
    if (
      totals.some(
        (r) =>
          r !== u &&
          (r.dispatchId === u.dispatchId ||
            (sid && r.session === sid) ||
            (u.originDispatchId && r.originDispatchId === u.originDispatchId))
      )
    )
      return null
    if (
      g.items.some(
        (i) =>
          i !== item &&
          i.id !== item.id &&
          (i.dispatchId === u.dispatchId ||
            i.dispatchId === u.originDispatchId ||
            (sid && details.get(i)?.session === sid))
      )
    )
      return null
    if (
      detail?.origin &&
      u.originDispatchId &&
      detail.origin !== u.originDispatchId &&
      !detail.predecessors.includes(u.originDispatchId) &&
      !detail.predecessors.includes(u.dispatchId)
    )
      return null
    return { ...counters(u), scope: 'worker' }
  }
  return { singles, forItem }
}

function assignAgents(groups: Group[], rows: Row[], fleet: Hosts) {
  const sessions = new Map<string, Group | null>()
  const homes = new Map<Row, Group>()
  const ownerOf = (row: Row) => unique(groups.filter((g) => g.ref.id === row.botOwner?.botId))
  // botHome is Orca's explicit per-host bot address. Main chats must never count as workers.
  for (const row of rows) {
    if (!row.botHome || !row.hostId || !row.bot) continue
    const g = unique(groups.filter((g) => g.ref.name === row.bot && fleet.resolve(g.ref.server?.on) === row.hostId))
    if (!g) continue
    const main = row.agents.filter((a) => !child(a))
    homes.set(row, g)
    for (const agent of main) {
      for (const id of [agent.paneKey, sessionId(agent.orcaSessionId)]) {
        if (!id) continue
        const key = row.hostId + '|' + id
        sessions.set(key, sessions.has(key) && sessions.get(key) !== g ? null : g)
      }
    }
    const states = main.map(agentState)
    g.bot.main =
      (['waiting', 'running', 'failed', 'unknown', 'done'] as const).find((s) => states.includes(s)) ?? 'unknown'
    g.bot.actualAgents = [
      ...new Set(main.filter((a) => agentState(a) === 'running').flatMap((a) => str(a.agentType) ?? []))
    ]
  }
  let incomplete = false
  for (const row of rows) {
    for (const a of row.agents) {
      if (!child(a)) continue
      const host = str(row.hostId)
      const owner = ownerOf(row)
      const pane = a.parentPaneKey ?? a.activity?.childOf
      const parent = host
        ? (sessions.get(host + '|' + pane) ?? sessions.get(host + '|' + paneSession(pane)))
        : undefined
      const home = homes.get(row)
      const group = owner ?? parent ?? home
      if (!group || !host || (owner && parent && parent !== owner) || (row.botOwner?.botId && !owner)) {
        if (row.bot || row.botOwner || parent) incomplete = true
        continue
      }
      group.live.push({ row, agent: a, host, session: sessionId(a.orcaSessionId) })
    }
  }
  return incomplete
}

function buildWorkers(g: Group, details: Map<Item, Detail>, fleet: Hosts, ark: ArkData, targets: Map<string, Target>) {
  const { bot, live, items } = g
  const usage = groupUsage(g, ark, details)
  const listed = new Set(items.map((i) => i.dispatchId))
  const used = new Set<Live>()
  let missingLive = false
  for (const i of items) {
    const detail = details.get(i) ?? null
    const target = detail?.target
    const sameSession =
      target && detail
        ? unique(
            live.filter(
              (a) =>
                a.host === target.host &&
                a.row.worktreeId === target.workspace &&
                ((detail.session && detail.session === a.session) || (detail.pane && detail.pane === a.agent.paneKey))
            )
          )
        : null
    // A new turn can run on the same pane after the original dispatch has
    // finished. Keep that live child visible without borrowing its title or agent.
    const resumed = sameSession && !isLive(i) && ['running', 'waiting'].includes(agentState(sameSession.agent))
    const match = resumed ? null : sameSession
    if (match) used.add(match)
    else if (isLive(i)) missingLive = true
    const key = opaqueKey(bot.key, 'dispatch', i.dispatchId)
    if (target && !resumed) targets.set(key, match ? liveTarget(match) : target)
    const state = dispatchState(i, detail, match)
    bot.workers.push({
      key,
      state,
      title: str(i.title) ?? str(match?.agent.taskTitle),
      agent: str(match?.agent.agentType) ?? str(i.agent),
      model: detail?.model ?? null,
      progress: str(i.progressNote) ?? detail?.progress ?? null,
      progressAt: timestamp(i.progressUpdatedAt) ?? detail?.progressAt ?? null,
      host: target ? fleet.label(target.host) : (str(i.server) ?? null),
      startedAt: timestamp(i.startedAt) ?? detail?.startedAt ?? null,
      finishedAt: detail?.finishedAt ?? null,
      stateClock: false,
      usage: usage.forItem(i, detail?.session ?? match?.session ?? null)
    })
  }

  for (const entry of live) {
    if (used.has(entry)) continue
    const { row, agent, host, session } = entry
    const state = agentState(agent)
    // Without a stable join, avoid double-counting an unresolved dispatch as a second worker.
    if ((missingLive && state !== 'done') || (items.length && state === 'done' && items.some((i) => !details.has(i)))) {
      bot.partial = true
      continue
    }
    const identity = session ?? str(agent.paneKey)
    if (!identity) {
      bot.partial = true
      continue
    }
    const key = opaqueKey(bot.key, host, identity)
    if (bot.workers.some((w) => w.key === key)) continue
    targets.set(key, liveTarget(entry))
    // A snapshot from before this state began cannot verify the current dispatch.
    // The clock can disqualify a match, never establish one.
    const newerState = (timestamp(agent.stateStartedAt) ?? 0) > (ark.summary?.at ?? 0)
    bot.workers.push({
      key,
      state,
      host: fleet.label(host),
      title: str(agent.taskTitle) ?? str(agent.displayName) ?? str(agent.conversationName),
      progress: null,
      progressAt: null,
      agent: str(agent.agentType),
      model: null,
      startedAt: state === 'running' ? timestamp(agent.stateStartedAt) : null,
      finishedAt: null,
      stateClock: true,
      usage:
        !newerState && session && live.filter((a) => a.session === session).length === 1
          ? dispatchUsage(usage.singles, null, session, listed)
          : null
    })
  }
  const order = { waiting: 0, running: 1, failed: 2, unknown: 3, done: 4 }
  bot.workers.sort((a, b) => order[a.state] - order[b.state] || (b.startedAt ?? 0) - (a.startedAt ?? 0))
  if (bot.workers.some((w) => w.state === 'unknown')) bot.partial = true
}

function bounded(payload: Overview) {
  let budget = MAX_RPC_BYTES - 256
  const size = (v: unknown) => Buffer.byteLength(JSON.stringify(v)) + 2
  budget -= size({ ...payload, bots: [] })
  const kept: OverviewBot[] = []
  for (const bot of payload.bots) {
    const bytes = size({ ...bot, workers: [] })
    if (budget < bytes) {
      payload.partial = true
      continue
    }
    budget -= bytes
    kept.push(bot)
  }
  // Prefer current work when a large history or very long notes would overflow the RPC.
  for (const history of [false, true]) {
    for (const bot of kept) {
      bot.workers = bot.workers.filter((w) => {
        if ((w.state === 'done') !== history) return true
        const bytes = size(w)
        if (bytes > budget) {
          bot.partial = payload.partial = true
          return false
        }
        budget -= bytes
        return true
      })
    }
  }
  payload.bots = kept
  return payload
}

export function createOverview(read: Read, usage = () => readArk(), now = Date.now) {
  const history = new Map<string, Detail>()
  let targets = new Map<string, Target>()
  let last: Overview | null = null
  let pending: Promise<Overview> | null = null
  async function collect(): Promise<Overview> {
    const started = now()
    const [roster, local, ark] = await Promise.all([
      read<Roster>(['bot', 'list'], 8000),
      read<Page>(['worktree', 'ps', '--limit', '500'], 6000).catch(() => null),
      usage()
    ])
    if (!Array.isArray(roster?.bots)) throw new Error('Roster unavailable')
    const unreachable = (roster.unreachable ?? [])
      .flatMap((s) => str(s.name) ?? [])
      .slice(0, 60)
      .map((s) => s.slice(0, 120))
    const self = roster.bots.some((b) => b.self)
    const paired = roster.bots.flatMap((b) => b.server?.on ?? [])
    const omitted = local?.hostScope?.omittedHostIds ?? []
    const envs =
      paired.length || omitted.length
        ? await read<{ environments: Environment[] }>(['environment', 'list'], 3000).catch(() => null)
        : null
    const fleet = hosts(envs?.environments ?? [])
    let partial = unreachable.length > 0
    const rows: Row[] = []
    function add(page: Page | null, host: string | null) {
      if (!page || !Array.isArray(page.worktrees)) {
        partial = true
        return
      }
      if (page.truncated) partial = true
      for (const row of page.worktrees) {
        if (row?.isArchived) continue
        if (!row || !str(row.worktreeId) || !Array.isArray(row.agents)) {
          partial = true
          continue
        }
        const id = host === 'local' ? str(row.hostId) : row.hostId === 'local' ? host : null
        if (!id) {
          partial = true
          continue
        }
        if (!rows.some((r) => r.hostId === id && r.worktreeId === row.worktreeId)) rows.push({ ...row, hostId: id })
      }
    }
    add(local, 'local')
    const remote = new Map<string, string>()
    for (const selector of paired) {
      const host = fleet.resolve(selector)
      if (!host) {
        partial = true
        continue
      }
      if (!local?.hostScope?.hostIds?.includes(host)) remote.set(host, selector)
    }
    for (const host of omitted) {
      if (!host.startsWith('runtime:')) {
        partial = true
        continue
      }
      if (!remote.has(host)) remote.set(host, host.slice(8))
    }
    await pool([...remote], async ([host, selector]) => {
      if (now() - started > 12_000) {
        partial = true
        return
      }
      const page = await read<Page>(on(['worktree', 'ps', '--limit', '500'], selector), 6000).catch(() => null)
      if (!page) unreachable.push(fleet.label(host))
      add(page, host)
    })

    const groups: Group[] = []
    for (const ref of roster.bots) {
      if (!str(ref?.id) || !str(ref.name)) {
        partial = true
        continue
      }
      const key = opaqueKey(ref.server?.on ?? 'local', ref.id)
      if (groups.some((g) => g.bot.key === key)) {
        partial = true
        continue
      }
      const canAttribute = roster.bots.filter((b) => b?.id === ref.id).length === 1
      groups.push({
        ref,
        live: [],
        items: [],
        canAttribute,
        bot: {
          key,
          name: ref.name,
          host: ref.server?.on ?? 'local',
          defaultAgent: str(ref.agent),
          actualAgents: [],
          main: 'unknown',
          partial,
          workers: [],
          usage: canAttribute ? botUsage(ark, ref.id) : null
        }
      })
    }
    if (assignAgents(groups, rows, fleet)) {
      partial = true
      for (const g of groups) g.bot.partial = true
    }
    // A bot identity may only ask for its own work. Never retry a denied request under a
    // different identity or read Orca's private database. ps remains an independent source.
    await pool(groups, async (g) => {
      if ((self && !g.ref.self) || now() - started > 12_000) {
        g.bot.partial = true
        return
      }
      const result = await read<{ botName: string; items: Item[] }>(
        on(['bot', 'work', 'list', '--bot', g.ref.id], g.ref.server?.on),
        4500
      ).catch(() => null)
      if (result?.botName !== g.ref.name || !Array.isArray(result.items)) {
        g.bot.partial = true
        return
      }
      const seen = new Map<string, Item>()
      for (const i of result.items) {
        const raw = str(i?.dispatchId)
        const id = raw && dispatchId(raw)
        if (!id) {
          g.bot.partial = true
          continue
        }
        const existing = seen.get(id)
        if (existing) {
          g.bot.partial = true
          // Two entities claim one dispatch. Keep the task visible but do not
          // let the first row claim a worker total merely because it came first.
          if (existing.id !== i.id) existing.id = undefined
          continue
        }
        const item = { ...i, dispatchId: id }
        seen.set(id, item)
        g.items.push(item)
      }
    })
    const details = new Map<Item, Detail>()
    const jobs = groups
      .flatMap((g) => g.items.map((item) => ({ g, item })))
      .sort(
        (a, b) =>
          Number(isLive(b.item)) - Number(isLive(a.item)) ||
          (timestamp(b.item.startedAt) ?? 0) - (timestamp(a.item.startedAt) ?? 0)
      )
    let remaining = 32
    await pool(jobs, async ({ g, item }) => {
      const key = opaqueKey(g.bot.key, item.dispatchId)
      const cached = !isLive(item) && history.get(key)
      if (cached) {
        details.set(item, cached)
        return
      }
      if (now() - started > 17_000 || remaining-- <= 0) return
      const detail = await readDetail(read, item, g.ref, fleet)
      if (!detail) return
      details.set(item, detail)
      if (!isLive(item)) {
        if (history.size >= 200) history.delete(history.keys().next().value!)
        history.set(key, detail)
      }
    })
    const next = new Map<string, Target>()
    for (const g of groups) buildWorkers(g, details, fleet, ark, next)
    const data = bounded({
      loadedAt: now(),
      bots: groups.map((g) => g.bot),
      partial,
      unreachable: [...new Set(unreachable)].slice(0, 60).map((name) => name.slice(0, 120)),
      ark: ark.summary,
      arkState: ark.state
    })
    targets = next
    last = data
    return data
  }
  return {
    load(force = false) {
      if (pending) return pending
      if (!force && last && now() - last.loadedAt < 20_000) return Promise.resolve(last)
      pending = collect().finally(() => {
        pending = null
      })
      return pending
    },
    async open(key: string, list: () => Promise<Workspace[]>, open: (id: string) => Promise<{ opened: boolean }>) {
      try {
        const target = targets.get(key)
        if (!target) return { opened: false }
        const id = targetWorkspace(target, await list())
        if (id) return { opened: (await open(id)).opened === true }
      } catch {
        /* Keep internal errors and paths out of the frame. */
      }
      return { opened: false }
    }
  }
}
