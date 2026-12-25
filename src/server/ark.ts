// Read a single local, private export. Never send it to a CLI, log, storage or remote host.
import { constants } from 'node:fs'
import { lstat, open } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { ARK_MAX_AGE, dayAt, type ArkState, type ArkSummary, type Usage } from '../overview.ts'

type BotUsage = Usage & { botId: string; directTokens: number | null; workerTokens: number | null }
export type WorkerUsage = Usage & {
  botId: string
  dispatchId: string
  session: string | null
  workspace: string | null
  workerId: string | null
  originDispatchId: string | null
}
export type ArkData = {
  state: ArkState
  summary: ArkSummary | null
  bots: BotUsage[]
  workers: WorkerUsage[]
}
const unavailable = (state: ArkState): ArkData => ({ state, summary: null, bots: [], workers: [] })
const MAX_BYTES = 1024 * 1024
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const opaque = /^[a-z0-9:_-]{1,160}$/i
function check(value: unknown): asserts value {
  if (!value) throw new Error('Invalid summary')
}
function object(value: unknown) {
  check(value && typeof value === 'object' && !Array.isArray(value))
  return value as Record<string, unknown>
}
function value(n: unknown, integer = false) {
  if (n == null) return null
  check(
    typeof n === 'number' &&
      Number.isFinite(n) &&
      n >= 0 &&
      n <= Number.MAX_SAFE_INTEGER &&
      (!integer || Number.isSafeInteger(n))
  )
  return n
}
function id(v: unknown, pattern: RegExp) {
  check(typeof v === 'string' && pattern.test(v))
  return v
}
// The mail address adds "dispatch:" to the actual dispatch id. Keep ctx_ intact.
export function dispatchId(value: string) {
  return value.replace(/^dispatch:(?=ctx_[0-9a-f]{12}$)/, '')
}

function usage(input: unknown): Usage {
  const u = object(input ?? {})
  const tokens = value(u.tokens, true)
  const rounds = value(u.rounds, true)
  const cost = value(u.costUsd)
  const kind = u.costKind ?? null
  check(kind === null || kind === 'actual' || kind === 'estimate')
  const coverage = u.coverage ?? ((tokens ?? 0) > 0 ? 'partial' : 'unavailable')
  check(coverage === 'complete' || coverage === 'partial' || coverage === 'unavailable')
  const known = coverage !== 'unavailable'
  const priced = known && cost !== null && kind !== null
  return {
    tokens: known ? tokens : null,
    rounds: known ? rounds : null,
    costUsd: priced ? cost : null,
    costKind: priced ? kind : null,
    coverage
  }
}

export function parseArk(input: unknown, now = Date.now()): ArkData {
  try {
    const raw = object(input)
    const { day, timeZone, generatedAt } = raw
    check(raw.schemaVersion === 1 && typeof day === 'string' && typeof timeZone === 'string' && timeZone.length <= 80)
    check(/^(?:UTC|[A-Za-z][A-Za-z0-9_+-]*(?:\/[A-Za-z0-9_+-]+)+)$/.test(timeZone))
    check(typeof generatedAt === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,9})?Z$/.test(generatedAt))
    const at = Date.parse(generatedAt)
    check(
      Number.isFinite(at) && new Date(at).toISOString().slice(0, 19) === generatedAt.slice(0, 19) && at <= now + 60_000
    )
    check(dayAt(at, timeZone) === day)
    if (now - at > ARK_MAX_AGE || dayAt(now, timeZone) !== day) return unavailable('stale')
    const plan = object(raw.plan ?? {})
    const remainingUsd = value(plan.remainingUsd),
      totalUsd = value(plan.totalUsd)
    const total = usage(raw.total),
      local = usage(raw.local),
      devbox = usage(raw.devbox)
    if ([total, local, devbox].every((u) => u.coverage === 'complete' && u.tokens !== null)) {
      check(total.tokens === local.tokens! + devbox.tokens!)
    }
    check(Array.isArray(raw.bots) && Array.isArray(raw.workers))
    const bots = raw.bots.map((entry) => {
      const b = object(entry)
      const u = usage(b)
      const direct = value(b.directTokens, true),
        worker = value(b.workerTokens, true)
      if (u.tokens !== null && direct !== null && worker !== null) check(u.tokens === direct + worker)
      const known = u.coverage !== 'unavailable'
      return {
        ...u,
        botId: id(b.botId, uuid),
        directTokens: known ? direct : null,
        workerTokens: known ? worker : null
      }
    })
    const workers = raw.workers.flatMap((entry): WorkerUsage[] => {
      const w = object(entry)
      // Unknown scopes and incomplete worker identities are never interpreted as
      // legacy dispatches. Other verified counters, including the bot, stay usable.
      const cumulative = w.scope === 'worker'
      if (cumulative) {
        if (typeof w.workerId !== 'string' || !uuid.test(w.workerId)) return []
        if (w.originDispatchId != null && (typeof w.originDispatchId !== 'string' || !opaque.test(w.originDispatchId)))
          return []
      } else if (w.scope !== undefined || w.workerId != null || w.originDispatchId != null) return []
      return [
        {
          ...usage(w),
          workerId: cumulative ? id(w.workerId, uuid) : null,
          originDispatchId: w.originDispatchId == null ? null : dispatchId(id(w.originDispatchId, opaque)),
          botId: id(w.botId, uuid),
          dispatchId: dispatchId(id(w.dispatchId, opaque)),
          session: w.orcaSessionId == null ? null : id(w.orcaSessionId, opaque).replace(/^orca_session_id:/, ''),
          workspace: w.worktreeId == null ? null : id(w.worktreeId, opaque)
        }
      ]
    })
    return {
      state: 'ready',
      summary: {
        at,
        day,
        timeZone,
        total,
        local,
        devbox,
        remainingUsd,
        totalUsd,
        unattributed: usage(raw.unattributed)
      },
      bots,
      workers
    }
  } catch {
    return unavailable('invalid')
  }
}

// The UI sees the counters, never raw identifiers, even if a future export adds fields.
export function counters(u: Usage): Usage {
  const { tokens, costUsd, costKind, coverage, rounds } = u
  return { tokens, costUsd, costKind, coverage, rounds }
}

export async function readArk(home = homedir(), now = Date.now()): Promise<ArkData> {
  const dir = join(home, '.cache', 'orca-ark-quota')
  const file = join(dir, 'overview-v1.json')
  const uid = process.getuid?.()
  try {
    check((await lstat(join(home, '.cache'))).isDirectory())
    const parent = await lstat(dir)
    check(parent.isDirectory() && (uid === undefined || (parent.uid === uid && (parent.mode & 0o077) === 0)))
    const initial = await lstat(file)
    check(initial.isFile() && initial.size <= MAX_BYTES)
    const handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
    try {
      const stat = await handle.stat()
      const after = await lstat(dir)
      check(parent.dev === after.dev && parent.ino === after.ino && after.isDirectory())
      check(
        stat.isFile() &&
          stat.nlink === 1 &&
          stat.ino === initial.ino &&
          stat.dev === initial.dev &&
          stat.size <= MAX_BYTES
      )
      check(uid === undefined || (stat.uid === uid && (stat.mode & 0o777) === 0o600))
      const buf = Buffer.alloc(stat.size + 1)
      const { bytesRead } = await handle.read(buf, 0, buf.length, 0)
      check(bytesRead === stat.size)
      return parseArk(JSON.parse(buf.toString('utf8', 0, bytesRead)), now)
    } finally {
      await handle.close()
    }
  } catch (err) {
    return unavailable((err as NodeJS.ErrnoException).code === 'ENOENT' ? 'missing' : 'invalid')
  }
}
