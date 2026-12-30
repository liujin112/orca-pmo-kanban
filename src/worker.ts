// The plugin's worker: reads every bot's open items fast in Phase A (never blocked by Done,
// Worktree health, or PMO proposals), enriches Done, workspace health, and PMO proposals
// asynchronously in Phase B with TTL caching and strict UTF-8 byte budgets (<= 512 KiB RPC /
// <= 240 KiB push / <= 128 KiB proposals), persists a compact cache for instant first paint, and
// relays owner replies and PMO dispatches cleanly via waking `--type handoff` bot mail.
import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { OrcaWorkerApi } from 'orca/worker'
import {
  compareDoneItems,
  DEFAULT_DONE_WINDOW_DAYS,
  isSnoozed,
  itemKey,
  normalizeDoneWindowDays,
  toBotItem,
  toDoneBotItem,
  type RawItem
} from './items.ts'
import { toItemDetail, type RawShow } from './detail.ts'
import { emptyHealth, parseWorktreeHealth, type RawWorktreePs } from './health.ts'
import { resolveLanguage, setLanguage, t } from './i18n.ts'
import {
  enforceBoardBudget,
  enforceDetailBudget,
  enforceDoneBudget,
  enforceHealthBudget,
  enforceProposalsBudget,
  MAX_POST_BYTES,
  MAX_PROPOSALS_BYTES,
  MAX_RPC_BYTES,
  toCachedBoardSnapshot
} from './payload.ts'
import { buildBotSendArgs, loadPmoFeed, MAX_FEED_FILE_BYTES, type RawItemShowForPmo } from './proposals.ts'
import type {
  Board,
  BotGroup,
  BotItem,
  DonePayload,
  HealthPayload,
  ItemDetail,
  PmoDispatchedRecord,
  ProposalsPayload,
  WorkspaceHealth
} from './protocol.ts'
import { createOverview } from './server/overview.ts'
import { botAvatars } from './server/avatars.ts'
import { run } from './server/exec.ts'
import { storedGroups, type StoredGroup } from './server/groups.ts'
import { orcaCommand } from './server/orca-cli.ts'

/** Pages of 100, the CLI's maximum; a bot past this many open items is cut short. */
const PAGE = 100
const MAX_PAGES = 5
/** Single bounded page for Done items (`--status done --limit 30`) so enrichment stays lightweight. */
export const DONE_LIMIT = 30
/** Parallel worker pool sizes: open items run fast in one wave; background Done stays bounded. */
const OPEN_PARALLEL = 8
const DONE_PARALLEL = 6
const DAY_MS = 86_400_000

export const BOT_LIST_TIMEOUT_MS = 10_000
export const OPEN_TIMEOUT_MS = 12_000
export const DONE_TIMEOUT_MS = 10_000
export const HEALTH_TIMEOUT_MS = 8_000
export const PROPOSALS_TIMEOUT_MS = 8_000
const SHOW_TIMEOUT_MS = 12_000
const ACTION_TIMEOUT_MS = 15_000

export type RunnerOptions = { timeoutMs?: number }
export type Runner = (args: string[], options?: RunnerOptions) => Promise<string>

// where the CLI is does not change while Orca runs: looked up once, on the first call
let orcaPath: string | undefined
const orcaCli: Runner = (args, options) => run((orcaPath ??= orcaCommand()), args, undefined, options?.timeoutMs)

type Envelope<T> = { ok?: boolean; result?: T; error?: { message?: string } }

async function cli<T>(runner: Runner, args: string[], timeoutMs?: number): Promise<T> {
  const raw =
    timeoutMs !== undefined ? await runner([...args, '--json'], { timeoutMs }) : await runner([...args, '--json'])
  const parsed = JSON.parse(raw) as Envelope<T>
  if (parsed.ok === false || parsed.result === undefined) throw new Error(parsed.error?.message ?? 'no result')
  return parsed.result
}

/** Runs `fn` across `items` with bounded concurrency, preserving original index order. */
async function runPool<T, R>(
  items: readonly T[],
  concurrency: number,
  fn: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  if (!items.length) return []
  const results = new Array<R>(items.length)
  let cursor = 0
  const workers = Math.min(Math.max(1, concurrency), items.length)
  await Promise.all(
    Array.from({ length: workers }, async () => {
      while (cursor < items.length) {
        const index = cursor++
        results[index] = await fn(items[index]!, index)
      }
    })
  )
  return results
}

/**
 * The Orca server a command runs on: null for this computer's own Orca, else the paired server's
 * name (`--environment`), as `orca bot list` names the server a bot lives on (`server.on`).
 */
export type Environment = string | null

/** `--environment <server>` for a bot on a paired server; nothing for one on this computer. */
export const onServer = (args: string[], environment: Environment): string[] =>
  environment ? [...args, '--environment', environment] : args

export type BotRef = { id: string; name: string; environment: Environment }

/**
 * Every bot `orca bot list` names, with its id and the server it lives on: groups name their
 * members by id, the CLI by name. On a computer paired to another Orca, the list also holds that
 * server's bots, each with `server: { name, on }`.
 */
async function botRefs(runner: Runner): Promise<BotRef[]> {
  const { bots } = await cli<{ bots?: { id?: unknown; name?: unknown; server?: { on?: unknown } | null }[] }>(
    runner,
    ['bot', 'list'],
    BOT_LIST_TIMEOUT_MS
  )
  return (bots ?? []).flatMap((bot) =>
    typeof bot.name === 'string'
      ? [
          {
            id: typeof bot.id === 'string' ? bot.id : bot.name,
            name: bot.name,
            environment: typeof bot.server?.on === 'string' && bot.server.on ? bot.server.on : null
          }
        ]
      : []
  )
}

/** The groups as the panel shows them: members by name, a group with no bot left out. */
export function boardGroups(groups: readonly StoredGroup[], names: ReadonlyMap<string, string>): BotGroup[] {
  return groups.flatMap((group) => {
    const members = group.memberIds.flatMap((id) => names.get(id) ?? [])
    return members.length ? [{ id: group.id, name: group.name, members }] : []
  })
}

/** Each item raised in a group's room, tied to that group by the chat session it lives in. */
export function withGroups(
  items: readonly BotItem[],
  groups: readonly StoredGroup[],
  shown: readonly BotGroup[]
): BotItem[] {
  const named = new Set(shown.map((group) => group.id))
  const roomOf = new Map(
    groups
      .filter((group) => named.has(group.id))
      .flatMap((group) => group.sessionIds.map((session) => [session, group.id] as const))
  )
  return items.map((item) => {
    const groupId = item.chatId === null ? undefined : roomOf.get(item.chatId)
    return groupId ? { ...item, groupId } : item
  })
}

async function openItems(
  runner: Runner,
  bot: string,
  environment: Environment = null,
  now = Date.now()
): Promise<{ items: BotItem[]; cut: boolean }> {
  const items: BotItem[] = []
  let cursor: string | null = null
  for (let page = 0; page < MAX_PAGES; page++) {
    const args = ['bot', 'item', 'list', '--bot', bot, '--limit', String(PAGE)]
    if (cursor) args.push('--cursor', cursor)
    const result = await cli<{ items?: unknown[]; nextCursor?: unknown }>(
      runner,
      onServer(args, environment),
      OPEN_TIMEOUT_MS
    )
    for (const raw of result.items ?? []) {
      const item = toBotItem(bot, raw as RawItem, now)
      if (item) items.push(item)
    }
    cursor = typeof result.nextCursor === 'string' ? result.nextCursor : null
    if (!cursor) break
  }
  return { items, cut: cursor !== null }
}

/**
 * Fetches at most ONE bounded page (`--status done --limit 30`) of recently completed items for a
 * bot, keeping only items closed/updated inside the configured Done window. `cut` when the page ends
 * before the window does: the CLI lists the latest activity first, and nothing closes after it.
 */
async function recentDoneItems(
  runner: Runner,
  bot: string,
  cutoffMs: number,
  environment: Environment,
  now: number
): Promise<{ items: BotItem[]; cut: boolean }> {
  const args = ['bot', 'item', 'list', '--bot', bot, '--status', 'done', '--limit', String(DONE_LIMIT)]
  const result = await cli<{ items?: RawItem[]; nextCursor?: unknown }>(
    runner,
    onServer(args, environment),
    DONE_TIMEOUT_MS
  )
  const rows = result.items ?? []
  const last = rows.at(-1)?.lastActivityAt
  return {
    items: rows.flatMap((raw) => toDoneBotItem(bot, raw, cutoffMs, now) ?? []),
    cut: typeof result.nextCursor === 'string' && typeof last === 'number' && last >= cutoffMs
  }
}

/**
 * Collects lightweight active-worker and idle-worktree health from `orca worktree ps --since 24h --json`
 * (and any paired server environments not already covered by `hostScope`) using a short bounded
 * timeout. Failures never throw.
 */
export async function loadWorkspaceHealth(
  runner: Runner = orcaCli,
  environments: readonly string[] = [],
  needsYouCount = 0,
  now = Date.now(),
  timeoutMs = HEALTH_TIMEOUT_MS
): Promise<WorkspaceHealth> {
  const payloads: { environment: Environment; result: RawWorktreePs }[] = []
  let primaryError: string | null = null
  const coveredHosts = new Set<string>()

  try {
    const local = await cli<RawWorktreePs>(runner, ['worktree', 'ps', '--since', '24h', '--limit', '100'], timeoutMs)
    payloads.push({ environment: null, result: local })
    if (Array.isArray(local.hostScope?.hostIds)) {
      for (const host of local.hostScope.hostIds) {
        if (typeof host === 'string' && host.trim()) coveredHosts.add(host.trim())
      }
    }
  } catch (err) {
    primaryError = err instanceof Error ? err.message : String(err)
  }

  const extraEnvs = [...new Set(environments.filter((env) => env && !coveredHosts.has(env)))]
  if (extraEnvs.length) {
    const extraResults = await Promise.all(
      extraEnvs.map(async (env) => {
        try {
          const result = await cli<RawWorktreePs>(
            runner,
            onServer(['worktree', 'ps', '--since', '24h', '--limit', '50'], env),
            timeoutMs
          )
          return { environment: env as Environment, result }
        } catch {
          return null
        }
      })
    )
    for (const entry of extraResults) {
      if (entry) payloads.push(entry)
    }
  }

  if (!payloads.length) return emptyHealth(needsYouCount, now, primaryError)
  return parseWorktreeHealth(payloads, needsYouCount, now, null)
}

export type OpenBoardResult = {
  board: Board
  bots: BotRef[]
  storedGroups: StoredGroup[]
  shownGroups: BotGroup[]
}

/**
 * Phase A critical path: fetches ONLY open items (high parallelism across bots), bot groups, and
 * size-bounded avatars in parallel — never waiting for Done history or Worktree health.
 * A bot that cannot be read keeps what `previous` listed for it.
 */
export async function loadOpenBoard(
  runner: Runner = orcaCli,
  avatars: (names: string[]) => Promise<Board['avatars']> = botAvatars,
  groups: () => Promise<StoredGroup[]> = storedGroups,
  options: { doneWindowDays?: number; now?: number; previous?: readonly BotItem[] } = {}
): Promise<OpenBoardResult> {
  const now = options.now ?? Date.now()
  const doneWindowDays = normalizeDoneWindowDays(options.doneWindowDays, 0)
  const bots = await botRefs(runner)
  const byId = new Map(bots.map((bot) => [bot.id, bot.name] as const))
  const names = bots.map((bot) => bot.name)
  const servers: Record<string, string> = {}
  for (const bot of bots) if (bot.environment) servers[bot.name] = bot.environment

  const [perBot, stored, resolvedAvatars] = await Promise.all([
    runPool(bots, OPEN_PARALLEL, async ({ name: bot, environment }) => {
      const source = names.filter((n) => n === bot).length > 1 ? (environment ?? 'local') : undefined
      try {
        const found = await openItems(runner, bot, environment, now)
        if (source) for (const item of found.items) item.source = source
        const failure = found.cut ? { bot, reason: t().cutAt(PAGE * MAX_PAGES) } : null
        return { items: found.items, failure }
      } catch (error) {
        return {
          items: (options.previous ?? []).filter((item) => item.bot === bot && item.source === source),
          failure: { bot, reason: error instanceof Error ? error.message : String(error) }
        }
      }
    }),
    groups().catch(() => [] as StoredGroup[]),
    avatars(names).catch(() => ({}) as Board['avatars'])
  ])

  const items: BotItem[] = []
  const failures: Board['failures'] = []
  for (const entry of perBot) {
    items.push(...entry.items)
    if (entry.failure) failures.push(entry.failure)
  }

  const shown = boardGroups(stored, byId)
  const openWithGroups = withGroups(items, stored, shown)

  const board = enforceBoardBudget(
    {
      items: openWithGroups,
      doneWindowDays,
      failures,
      loadedAt: now,
      allBots: names,
      groups: shown,
      avatars: resolvedAvatars,
      snoozedHere: [],
      servers
    },
    MAX_RPC_BYTES
  )

  return { board, bots, storedGroups: stored, shownGroups: shown }
}

/**
 * Phase B Done enrichment: fetches at most one bounded page (`--status done --limit 30`) per bot
 * across discovered bots, filters to `doneWindowDays`, sorts newest closed first, and enforces
 * the strict RPC byte budget. A bot that cannot be read keeps what `previous` listed for it.
 */
export async function loadDoneItems(
  runner: Runner = orcaCli,
  bots: readonly BotRef[] = [],
  doneWindowDays = DEFAULT_DONE_WINDOW_DAYS,
  stored: readonly StoredGroup[] = [],
  shown: readonly BotGroup[] = [],
  now = Date.now(),
  previous: readonly BotItem[] = []
): Promise<DonePayload> {
  const days = normalizeDoneWindowDays(doneWindowDays, 0)
  if (days <= 0 || !bots.length) {
    return { doneItems: [], doneWindowDays: days, loadedAt: now, loading: false }
  }
  const cutoffMs = now - days * DAY_MS
  const failures: Board['failures'] = []
  const truncated: string[] = []
  const perBot = await runPool(bots, DONE_PARALLEL, async ({ name: bot, environment }) => {
    const source = bots.filter((b) => b.name === bot).length > 1 ? (environment ?? 'local') : undefined
    try {
      const { items, cut } = await recentDoneItems(runner, bot, cutoffMs, environment, now)
      if (source) for (const item of items) item.source = source
      if (cut) truncated.push(bot)
      return items
    } catch (error) {
      failures.push({ bot, reason: error instanceof Error ? error.message : String(error) })
      return previous.filter((item) => item.bot === bot && item.source === source && (item.closedAt ?? 0) >= cutoffMs)
    }
  })
  const merged = perBot.flat()
  merged.sort(compareDoneItems)
  const doneWithGroups = withGroups(merged, stored, shown)
  return enforceDoneBudget(
    {
      doneItems: doneWithGroups,
      doneWindowDays: days,
      loadedAt: now,
      loading: false,
      ...(truncated.length ? { truncated } : {}),
      ...(failures.length ? { failures } : {})
    },
    MAX_RPC_BYTES
  )
}

export type LoadBoardOptions = {
  doneWindowDays?: number
  includeHealth?: boolean
  now?: number
}

/**
 * Convenience all-in-one loader (used by tests and standalone callers): runs Phase A open items
 * first, then fetches optional Done items and Worktree health in parallel, and enforces the hard
 * 512 KiB RPC payload budget.
 */
export async function loadBoard(
  runner: Runner = orcaCli,
  avatars: (names: string[]) => Promise<Board['avatars']> = botAvatars,
  groups: () => Promise<StoredGroup[]> = storedGroups,
  options: LoadBoardOptions = {}
): Promise<Board> {
  const now = options.now ?? Date.now()
  const doneWindowDays = normalizeDoneWindowDays(options.doneWindowDays, 0)
  const {
    board,
    bots,
    storedGroups: stored,
    shownGroups: shown
  } = await loadOpenBoard(runner, avatars, groups, {
    doneWindowDays,
    now
  })
  const needsCount = board.items.filter((item) => item.status === 'needs_you' && !isSnoozed(item, now)).length
  const envs = Object.values(board.servers ?? {})

  const [donePayload, health] = await Promise.all([
    doneWindowDays > 0
      ? loadDoneItems(runner, bots, doneWindowDays, stored, shown, now)
      : Promise.resolve<DonePayload>({ doneItems: [], doneWindowDays: 0, loadedAt: now }),
    options.includeHealth ? loadWorkspaceHealth(runner, envs, needsCount, now) : Promise.resolve(undefined)
  ])

  const merged: Board = {
    ...board,
    doneItems: donePayload.doneItems,
    doneWindowDays
  }
  if (health) merged.health = health
  return enforceBoardBudget(merged, MAX_RPC_BYTES)
}

/**
 * The server an item, a chat or a bot of the last read lives on. The bot's name settles it when
 * the panel sends it (exact match first, then case-insensitive); else the item's number or chat as
 * the last read found them.
 */
export function environmentOf(
  board: Board | null,
  key: { bot?: string | null; number?: number; chatId?: string },
  extraDoneItems: readonly BotItem[] = []
): Environment {
  const servers = board?.servers ?? {}
  const allItems = [...(board?.items ?? []), ...(board?.doneItems ?? []), ...extraDoneItems]
  const bot =
    key.bot ??
    allItems.find((item) =>
      key.number !== undefined ? item.number === key.number : key.chatId !== undefined && item.chatId === key.chatId
    )?.bot
  if (!bot) return null
  if (servers[bot]) return servers[bot]!
  const lower = bot.toLowerCase()
  const matched = Object.entries(servers).find(([name]) => name.toLowerCase() === lower)
  return matched ? matched[1] : null
}

/** Resolves a bot's canonical casing and paired server environment from the latest board snapshot. */
export function resolveBotTarget(
  board: Board | null,
  botName: string,
  explicitEnv?: string | null
): { bot: string; environment: Environment } {
  const trimmed = botName.trim()
  const lower = trimmed.toLowerCase()
  const allNames = board?.allBots ?? []
  const canonical =
    allNames.find((name) => name === trimmed) ??
    allNames.find((name) => name.toLowerCase() === lower) ??
    Object.keys(board?.servers ?? {}).find((name) => name.toLowerCase() === lower) ??
    trimmed
  const env =
    typeof explicitEnv === 'string' && explicitEnv.trim()
      ? explicitEnv.trim()
      : explicitEnv === null
        ? null
        : environmentOf(board, { bot: canonical })
  return { bot: canonical, environment: env }
}

/** `bot item show` returns 50 events a page, oldest first. shortcut: past 20 pages (1000 events) the newest are cut; jump ahead by cursor if items ever get that long. */
export const MAX_EVENT_PAGES = 20

/**
 * One item with all of its activity: the first page holds the oldest 50 events, so the newest
 * comments (the latest context, the latest `pmo-proposals` block) need `--after <nextCursor>`.
 */
export async function showItemRaw<T extends { events?: unknown[] }>(
  runner: Runner,
  number: number,
  environment: Environment,
  timeoutMs: number
): Promise<T> {
  const show = (after?: string) =>
    cli<T & { nextCursor?: unknown }>(
      runner,
      onServer(['bot', 'item', 'show', String(number), ...(after ? ['--after', after] : [])], environment),
      timeoutMs
    )
  const first = await show()
  const events = [...(first.events ?? [])]
  let cursor = first.nextCursor
  for (let page = 1; typeof cursor === 'string' && cursor && page < MAX_EVENT_PAGES; page++) {
    const next = await show(cursor)
    events.push(...(next.events ?? []))
    cursor = next.nextCursor
  }
  return { ...first, events }
}

/** An item is asked for by number, and each host numbers its own: another bot's item is never shown as this one. */
export async function showItem(
  runner: Runner,
  number: number,
  environment: Environment = null,
  expectedBot?: string
): Promise<ItemDetail> {
  const raw = await showItemRaw<RawShow>(runner, number, environment, SHOW_TIMEOUT_MS)
  const owner = raw.item?.owner?.name
  if (expectedBot && typeof owner === 'string' && owner !== expectedBot) throw new Error(t().otherOwner(number, owner))
  return enforceDetailBudget(toItemDetail(raw), MAX_RPC_BYTES)
}

/** One question of the item and the reply the person chose or wrote for it. */
export type Answer = { question: string; reply: string }

const MAX_REPLY = 1000
// control characters would break the bot's reading of the message, or pass for a new line of it
const clean = (text: string) => text.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim()

/** The message the bot reads in the item's chat: whose answer it is, to what, and what to do with it. */
export function answerBody(number: number, title: string, answers: readonly Answer[]): string {
  return t().answerBody(number, title, answers)
}

type SendMailRawResult = {
  sent?: unknown
  delivered?: unknown
  refused?: unknown
  recordedOnly?: unknown
  delivery?: unknown
  outcome?: unknown
  reason?: unknown
  error?: { message?: unknown } | string | null
  message?: unknown
}

const FALLBACK_TO_ENV_ERROR =
  /--environment\b|use --environment|--on\b|unknown (?:option|flag|argument)|unrecognized|not supported|invalid_argument|mailbox_is_local/i

function checkSendReceipt(result: unknown): { ok: true } | { ok: false; reason: string } {
  if (!result || typeof result !== 'object' || Array.isArray(result)) return { ok: true }
  const rec = result as SendMailRawResult
  const explicitFailure =
    rec.sent === false ||
    rec.delivered === false ||
    rec.refused === true ||
    rec.recordedOnly === true ||
    rec.delivery === 'recorded' ||
    rec.outcome === 'refused' ||
    rec.outcome === 'failed'
  if (!explicitFailure) return { ok: true }
  const errMsg =
    (typeof rec.reason === 'string' && rec.reason.trim()) ||
    (typeof rec.error === 'string' && rec.error.trim()) ||
    (rec.error && typeof rec.error === 'object' && typeof rec.error.message === 'string' && rec.error.message.trim()) ||
    (typeof rec.message === 'string' && rec.message.trim()) ||
    t().panel.notSent
  return { ok: false, reason: errMsg }
}

/**
 * Sends waking `--type handoff` bot mail via safe argument array (no shell interpolation).
 * On paired servers (`environment !== null`), tries `--on <env>` first (matching `orca
 * orchestration send --help`) and automatically falls back to `--environment <env>` if the
 * host refuses `--on`. Verifies the CLI receipt so refusals or passive non-waking records
 * never masquerade as success.
 */
export async function sendBotMail(
  runner: Runner,
  params: {
    bot: string
    subject: string
    body: string
    itemNumber?: number
    environment?: Environment
    timeoutMs?: number
  }
): Promise<{ ok: true } | { ok: false; reason: string }> {
  const timeoutMs = params.timeoutMs ?? ACTION_TIMEOUT_MS
  const sendWith = async (routeMode: 'on' | 'environment'): Promise<{ ok: true } | { ok: false; reason: string }> => {
    const args = buildBotSendArgs({
      bot: params.bot,
      type: 'handoff',
      subject: params.subject,
      body: params.body,
      itemNumber: params.itemNumber,
      environment: params.environment ?? null,
      routeMode
    })
    const result = await cli<SendMailRawResult>(runner, args, timeoutMs)
    return checkSendReceipt(result)
  }

  let primaryReason: string
  try {
    const receipt = await sendWith('on')
    if (receipt.ok || !params.environment || !FALLBACK_TO_ENV_ERROR.test(receipt.reason)) return receipt
    primaryReason = receipt.reason
  } catch (err) {
    primaryReason = err instanceof Error ? err.message : String(err)
    if (!params.environment || !FALLBACK_TO_ENV_ERROR.test(primaryReason)) {
      return { ok: false, reason: primaryReason }
    }
  }

  try {
    return await sendWith('environment')
  } catch (fallbackErr) {
    return {
      ok: false,
      reason: fallbackErr instanceof Error ? fallbackErr.message : String(fallbackErr)
    }
  }
}

/**
 * Sends the person's answer into the chat that owns the item using waking `--type handoff` mail
 * (`--type status` is recorded passively in Orca and never wakes the bot).
 * The item is read again first, so an answer never lands on a question already settled.
 */
export async function answerItem(
  runner: Runner,
  number: number,
  answers: readonly Answer[],
  alreadyAnswered: string | null = null,
  environment: Environment = null,
  fallbackBot?: string,
  expectedQuestion?: string | null
): Promise<{ sent: boolean; reason?: string; question?: string; bot?: string }> {
  const given = answers
    .map((answer) => ({ question: clean(answer.question), reply: clean(answer.reply).slice(0, MAX_REPLY) }))
    .filter((answer) => answer.reply)
  if (!given.length) return { sent: false, reason: t().pickAnAnswer }
  const { item } = await cli<{
    item?: { status?: unknown; title?: unknown; owner?: { name?: unknown }; question?: { eventId?: unknown } | null }
  }>(runner, onServer(['bot', 'item', 'show', String(number)], environment), SHOW_TIMEOUT_MS)
  const bot = typeof item?.owner?.name === 'string' ? item.owner.name : fallbackBot
  if (item?.status !== 'needs_you' || typeof bot !== 'string' || !bot.trim()) {
    return { sent: false, reason: t().noLongerNeedsYou }
  }
  const question = typeof item.question?.eventId === 'string' ? item.question.eventId : ''
  if (
    (fallbackBot && bot !== fallbackBot) ||
    (expectedQuestion !== undefined && expectedQuestion !== (question || null))
  )
    return { sent: false, reason: t().noLongerNeedsYou }
  if (question && question === alreadyAnswered) return { sent: false, reason: t().alreadyAnswered(bot) }
  const title = typeof item.title === 'string' ? item.title : ''
  const delivered = await sendBotMail(runner, {
    bot,
    itemNumber: number,
    subject: t().answerSubject(number),
    body: answerBody(number, title, given),
    environment,
    timeoutMs: ACTION_TIMEOUT_MS
  })
  if (!delivered.ok) return { sent: false, reason: delivered.reason }
  return { sent: true, question, bot }
}

/** Dispatches a PMO proposal to its target bot via waking `--type handoff` mail. */
export async function dispatchProposal(
  runner: Runner,
  params: { id: string; bot: string; title: string; prompt: string; environment?: Environment }
): Promise<{ dispatched: boolean; reason?: string }> {
  const bot = clean(params.bot)
  const title = clean(params.title)
  const prompt = params.prompt.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim()
  if (!bot || !title || !prompt) {
    return { dispatched: false, reason: 'Proposal requires non-empty bot, title, and prompt.' }
  }
  const res = await sendBotMail(runner, {
    bot,
    subject: title,
    body: prompt,
    environment: params.environment ?? null,
    timeoutMs: ACTION_TIMEOUT_MS
  })
  return res.ok ? { dispatched: true } : { dispatched: false, reason: res.reason }
}

type OpenWorkspace = (workspaceId: string) => Promise<unknown>

/** The rows of `workspace.list` this plugin reads: every workspace on every host Orca reaches. */
type ListWorkspaces = () => Promise<{ id: string; path: string; hostId: string | null; kind?: string }[]>

/**
 * The id this Orca opens a paired server's workspace by. A folder workspace keeps its id
 * (`folder:<id>`) on every host Orca lists. A Git worktree's id (`<repo>::<path>`) is that
 * server's own; this Orca names it by the host-qualified id `workspace.list` gives, found by the
 * worktree's path on a `runtime:` host. When none matches, the server's own id is tried.
 */
export async function localWorkspaceId(workspaceId: string, list?: ListWorkspaces): Promise<string> {
  const at = workspaceId.indexOf('::')
  if (workspaceId.startsWith('folder:') || at < 0 || !list) return workspaceId
  const path = workspaceId.slice(at + 2)
  const rows = await list().catch(() => [])
  const row = rows.find((row) => row.kind !== 'folder' && row.path === path && row.hostId?.startsWith('runtime:'))
  return row?.id ?? workspaceId
}

/**
 * The chat's workspace shown in Orca, where the person answers: a group's home for a chat of its
 * room, where Orca opens the room, else the workspace `orca agent list` names for the chat.
 */
export async function openChat(
  runner: Runner,
  open: OpenWorkspace,
  chatId: string,
  groups: readonly StoredGroup[] = [],
  environment: Environment = null,
  list?: ListWorkspaces
): Promise<{ opened: boolean; reason?: string }> {
  const home = groups.find((group) => group.sessionIds.includes(chatId))?.workspaceId
  if (
    home &&
    (await open(home).then(
      () => true,
      () => false
    ))
  )
    return { opened: true }
  const { agents } = await cli<{ agents?: { orcaSessionId?: unknown; worktreeId?: unknown }[] }>(
    runner,
    onServer(['agent', 'list'], environment),
    ACTION_TIMEOUT_MS
  )
  const workspaceId = agents?.find((agent) => agent.orcaSessionId === chatId)?.worktreeId
  if (typeof workspaceId !== 'string') return { opened: false, reason: t().chatGone }
  await open(environment ? await localWorkspaceId(workspaceId, list) : workspaceId)
  return { opened: true }
}

/** Opens a bot's active chat/workspace by bot name (used by PMO proposal cards). */
export async function openBotChat(
  runner: Runner,
  open: OpenWorkspace,
  bot: string,
  groups: readonly StoredGroup[] = [],
  environment: Environment = null,
  list?: ListWorkspaces
): Promise<{ opened: boolean; reason?: string }> {
  try {
    const res = await cli<{ chats?: { id?: unknown }[] }>(
      runner,
      onServer(['bot', 'chats', '--bot', bot], environment),
      ACTION_TIMEOUT_MS
    )
    const chatId = res.chats?.find((entry) => typeof entry.id === 'string' && entry.id)?.id
    if (typeof chatId === 'string') {
      return await openChat(runner, open, chatId, groups, environment, list)
    }
  } catch {
    // Fall back to agent list lookup below
  }
  const { agents } = await cli<{
    agents?: { orcaSessionId?: unknown; worktreeId?: unknown; title?: unknown; bot?: unknown }[]
  }>(runner, onServer(['agent', 'list'], environment), ACTION_TIMEOUT_MS)
  const lower = bot.toLowerCase()
  const match = agents?.find(
    (agent) =>
      typeof agent.worktreeId === 'string' &&
      ((typeof agent.bot === 'string' && agent.bot.toLowerCase() === lower) ||
        (typeof agent.title === 'string' && agent.title.toLowerCase().includes(lower)))
  )
  if (!match || typeof match.worktreeId !== 'string') return { opened: false, reason: t().chatGone }
  await open(environment ? await localWorkspaceId(match.worktreeId, list) : match.worktreeId)
  return { opened: true }
}

/** Snoozes kept by this plugin, by `bot:number` or legacy `number`, with the time each one ends. */
export type Snoozes = Record<string, number>

/** This panel's snoozes on top of Orca's: the later date holds, an ended one is ignored. */
export function withSnoozes(board: Board, snoozes: Snoozes, now: number): Board {
  const snoozedHere: number[] = []
  const items = board.items.map((item) => {
    const until = snoozes[itemKey(item)] ?? snoozes[String(item.number)]
    if (typeof until !== 'number' || until <= now) return item
    snoozedHere.push(item.number)
    return { ...item, snoozedUntil: Math.max(until, item.snoozedUntil ?? 0) }
  })
  return { ...board, items, snoozedHere }
}

/** Answers sent from this panel, by `bot:number` or legacy `number`: question id and timestamp. */
export type Answered = Record<string, { question: string; at: number }>

/**
 * An item whose current question this panel already answered waits on its bot, not on you, until
 * the bot moves it or asks something else; then the record no longer matches and is ignored.
 */
export function withAnswers(board: Board, answered: Answered): Board {
  const items = board.items.map((item) => {
    const sent = answered[itemKey(item)] ?? answered[String(item.number)]
    if (!sent || item.status !== 'needs_you' || item.questionId === null || sent.question !== item.questionId)
      return item
    return {
      ...item,
      status: 'waiting' as const,
      answeredAt: sent.at,
      waitsOn: t().readingYourAnswer(item.bot, t().time(sent.at))
    }
  })
  return { ...board, items }
}

/** What waits on you now: the items that ask for you, less those set aside. */
export function waitingOnYou(board: Board, now: number): BotItem[] {
  return board.items.filter((item) => item.status === 'needs_you' && !isSnoozed(item, now))
}

/** The status bar item: a count you can read at a glance, coloured only when something waits. */
export function attentionLine(
  waiting: readonly BotItem[],
  unread: readonly string[] = []
): {
  text: string
  tone: 'neutral' | 'warning'
  tooltip: string
} {
  const bots = new Set(waiting.map((item) => item.bot)).size
  const partial = unread.length ? '+' : ''
  const missing = unread.length ? `\n${t().unreadable(unread)}` : ''
  if (!waiting.length) return { text: `PMO 0${partial}`, tone: 'neutral', tooltip: t().tooltipNothing(missing) }
  return {
    text: `PMO ${waiting.length}${partial}`,
    tone: 'warning',
    tooltip: t().tooltipWaiting(t().needYou(waiting.length), bots > 1 ? t().acrossBots(bots) : '', missing)
  }
}

/** The status bar item when no read succeeds: it says so instead of keeping a count it cannot vouch for. */
export const failedLine = (reason: string) => ({
  text: 'PMO !',
  tone: 'neutral' as const,
  tooltip: t().tooltipFailed(reason)
})

/** What newly waits on you since the last read; the first read only sets what is already known. */
export function arrivals(known: ReadonlyMap<string, string> | null, waiting: readonly BotItem[]): BotItem[] {
  return known === null ? [] : waiting.filter((item) => !known.has(itemKey(item)))
}

/**
 * What the next read compares against: what waits now, plus what an unreadable bot had, so its
 * items do not all read as new once it answers again.
 */
export function nextKnown(
  known: ReadonlyMap<string, string> | null,
  waiting: readonly BotItem[],
  unread: readonly string[]
): Map<string, string> {
  const next = new Map(waiting.map((item) => [itemKey(item), item.bot] as const))
  for (const [key, bot] of known ?? []) if (unread.includes(bot)) next.set(key, bot)
  return next
}

/** One notification for one arrival, a single summary for several. */
export function notificationOf(items: readonly BotItem[]): { title: string; body: string } | null {
  if (!items.length) return null
  if (items.length === 1) return { title: t().notifyOne(items[0]!.bot), body: `${items[0]!.number} ${items[0]!.title}` }
  const bots = [...new Set(items.map((item) => item.bot))]
  return { title: t().notifyMany(items.length), body: bots.join(', ') }
}

/** Lean open-board fingerprint (without loadedAt) so panels only receive real changes. */
const boardFingerprint = (board: Board) =>
  JSON.stringify([
    board.items,
    board.doneWindowDays ?? 0,
    board.failures,
    board.snoozedHere,
    board.groups,
    board.allBots ?? [],
    board.servers ?? {},
    board.error ?? null
  ])

const doneFingerprint = (payload: DonePayload) =>
  JSON.stringify([
    payload.doneItems,
    payload.doneWindowDays,
    payload.truncated ?? [],
    payload.failures ?? [],
    Boolean(payload.loading)
  ])

const healthFingerprint = (payload: HealthPayload) =>
  JSON.stringify([
    payload.health.activeWorkers,
    payload.health.idleWorktrees,
    payload.health.needsYouCount,
    payload.health.workers,
    payload.health.idleList,
    payload.health.error,
    Boolean(payload.loading)
  ])

const proposalsFingerprint = (payload: ProposalsPayload) =>
  JSON.stringify([payload.feed, payload.dispatched, payload.dismissed, payload.error ?? null, Boolean(payload.loading)])

/** Reads a local UTF-8 file with a strict byte ceiling so huge stray files can never OOM the worker. */
async function readBoundedFile(filePath: string): Promise<string> {
  const info = await stat(filePath)
  if (!info.isFile()) throw new Error('PMO feed path is not a regular file')
  if (info.size > MAX_FEED_FILE_BYTES) {
    throw new Error(`PMO feed file exceeds ${Math.round(MAX_FEED_FILE_BYTES / 1024)} KiB limit`)
  }
  return readFile(filePath, 'utf8')
}

async function pluginKeyOf(runner: Runner): Promise<string | null> {
  const { plugins } = await cli<{ plugins?: { pluginKey?: unknown }[] }>(runner, ['plugin', 'list'], ACTION_TIMEOUT_MS)
  const key = plugins?.map((plugin) => plugin.pluginKey).find((k) => typeof k === 'string' && k.endsWith('.pmo-kanban'))
  return typeof key === 'string' ? key : null
}

/**
 * Shows this plugin's panel via `orca plugin open` (no host method opens a panel directly),
 * caching the discovered plugin key per worker activation so repeated opens only need one fast
 * CLI call. Refreshes the key once if a cached key ever fails.
 */
export function createPanelOpener(runner: Runner) {
  let cachedKey: string | null = null

  const resolveKey = async (): Promise<string | null> => {
    if (cachedKey) return cachedKey
    const found = await pluginKeyOf(runner).catch(() => null)
    if (found) cachedKey = found
    return found
  }

  const open = async (): Promise<void> => {
    const key = await resolveKey()
    if (!key) return
    try {
      await runner(['plugin', 'open', key, '--panel', 'pmo-kanban', '--json'], { timeoutMs: ACTION_TIMEOUT_MS })
    } catch (err) {
      cachedKey = null
      const refreshed = await resolveKey()
      if (!refreshed || refreshed === key) throw err
      await runner(['plugin', 'open', refreshed, '--panel', 'pmo-kanban', '--json'], { timeoutMs: ACTION_TIMEOUT_MS })
    }
  }

  return { resolveKey, open }
}

/**
 * Handles `pmo-kanban.openFromTasks` (`replaces: "view.tasks"`).
 * Reads `interceptTasksView` from `settings.get` (fast IPC, well under Orca's 2 s `replaces`
 * fallback budget): when enabled (default), triggers `openPanel()` non-blocking so the handler
 * resolves immediately; when disabled, passes through to Orca's built-in `view.tasks` via
 * `commands.run` (which never re-enters a plugin replacement).
 */
export async function handleOpenFromTasks(deps: {
  getSetting: (key: string) => Promise<unknown>
  openPanel: () => Promise<void> | void
  runCommand: (params: { action: 'view.tasks' }) => Promise<unknown>
  onLog?: (message: string) => void
}): Promise<void> {
  const intercept = await deps.getSetting('interceptTasksView').catch(() => true)
  if (intercept === false) {
    await deps.runCommand({ action: 'view.tasks' })
    return
  }
  try {
    const pending = deps.openPanel()
    if (pending && typeof (pending as Promise<unknown>).catch === 'function') {
      void (pending as Promise<unknown>).catch((err) => {
        deps.onLog?.(`openFromTasks failed: ${err instanceof Error ? err.message : String(err)}`)
      })
    }
  } catch (err) {
    deps.onLog?.(`openFromTasks failed: ${err instanceof Error ? err.message : String(err)}`)
  }
}

/**
 * Opens a full-width `.pmoboard` custom editor tab: reuses an existing `.pmoboard` in the focused
 * workspace when present, otherwise ensures `~/.orca/pmo-kanban/board.pmoboard` exists and opens it
 * via `orca plugin open <key> --editor <file>`.
 */
async function openWideBoard(
  runner: Runner,
  orca: OrcaWorkerApi,
  resolveKey: () => Promise<string | null> = () => pluginKeyOf(runner)
): Promise<{ opened: boolean; reason?: string }> {
  try {
    const ctx = await orca.host.call('workspace.readContext', undefined).catch(() => null)
    const ws = (ctx as { workspace?: { id?: string; path?: string; hostId?: string | null } } | null)?.workspace
    if (ws?.id && ws.path && (!ws.hostId || ws.hostId === 'local')) {
      const entries = await readdir(ws.path).catch(() => [] as string[])
      const existing = entries.find((name) => name.endsWith('.pmoboard'))
      if (existing) {
        await orca.host.call('editor.open', { workspaceId: ws.id, path: existing })
        return { opened: true }
      }
    }

    const dir = join(homedir(), '.orca', 'pmo-kanban')
    const file = join(dir, 'board.pmoboard')
    await mkdir(dir, { recursive: true })
    const exists = await stat(file).then(
      (s) => s.isFile(),
      () => false
    )
    if (!exists) {
      await writeFile(file, `${JSON.stringify({ version: 1, view: 'lanes', showDone: true }, null, 2)}\n`, 'utf8')
    }
    const key = await resolveKey()
    if (!key) return { opened: false, reason: 'PMO Kanban plugin key not found' }
    await cli(runner, ['plugin', 'open', key, '--editor', file], ACTION_TIMEOUT_MS)
    return { opened: true }
  } catch (error) {
    return { opened: false, reason: error instanceof Error ? error.message : String(error) }
  }
}

export const POLL_MS = 45_000
export const IDLE_POLL_MS = 120_000
export const PANEL_ACTIVE_MS = 4 * 60_000
/** An agent's status moves in bursts: one read once the burst settles. */
export const SETTLE_MS = 3_000
export const FRESH_MS = 15_000
export const DONE_TTL_MS = 90_000
/** How long a board that lost an item waits for Done, so that the item goes there in one step. */
export const DONE_FIRST_MS = 2_000
export const HEALTH_TTL_MS = 45_000
export const PROPOSALS_TTL_MS = 30_000
export const SNOOZES_KEY = 'pmo:snoozes'
export const ANSWERS_KEY = 'pmo:answers'
export const BOARD_CACHE_KEY = 'pmo:boardCache:v1'
export const PMO_DISPATCHED_KEY = 'pmo:dispatched'
export const PMO_DISMISSED_KEY = 'pmo:dismissed'
const STATUS_ITEM = 'pmo-needs-you'

export type StorageLike = {
  get(key: string): Promise<unknown>
  set(key: string, value: unknown): Promise<void>
}

export type BoardControllerDeps = {
  runner?: Runner
  avatars?: (names: string[]) => Promise<Board['avatars']>
  groups?: () => Promise<StoredGroup[]>
  storage: StorageLike
  onBoardChanged: (board: Board) => void
  onDoneChanged: (payload: DonePayload) => void
  onHealthChanged: (payload: HealthPayload) => void
  onProposalsChanged?: (payload: ProposalsPayload) => void
  onStatusBar?: (line: { text: string; tone: 'neutral' | 'warning'; tooltip: string }) => Promise<void> | void
  onNotify?: (note: { title: string; body: string }) => Promise<void> | void
  onLog?: (message: string) => void
  now?: () => number
  freshMs?: number
  doneTtlMs?: number
  doneFirstMs?: number
  healthTtlMs?: number
  proposalsTtlMs?: number
  idlePollMs?: number
  panelActiveMs?: number
  initialDoneWindowDays?: number
  initialPmoFeedPath?: string
  readFileText?: (resolvedPath: string) => Promise<string>
  homeDir?: string
}

type DispatchInput = { id: string; bot: string; title: string; prompt: string; environment?: string | null }
type DispatchResult = { dispatched: boolean; reason?: string; dispatchedAt?: number }

function isValidCachedBoard(value: unknown): value is Board {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const candidate = value as Record<string, unknown>
  return (
    Array.isArray(candidate.items) &&
    typeof candidate.loadedAt === 'number' &&
    Array.isArray(candidate.groups) &&
    Array.isArray(candidate.failures)
  )
}

/**
 * Progressive two-phase board coordinator:
 * - Instant cached first paint from worker memory or persisted `orca.storage` snapshot
 * - Phase A fetches ONLY open items (+ groups + bounded avatars) and publishes immediately
 * - Phase B enriches Done (90s TTL), Worktree Health (45s TTL), and PMO Proposals (30s TTL) asynchronously
 * - In-flight coalescing & stale-generation cancellation prevent redundant CLI storms
 * - Every RPC response (<= 512 KiB / <= 128 KiB proposals) and panel push (<= 240 KiB) passes a hard UTF-8 byte check
 */
export function createBoardController(deps: BoardControllerDeps) {
  const runner = deps.runner ?? orcaCli
  const avatarsFn = deps.avatars ?? botAvatars
  const groupsFn = deps.groups ?? storedGroups
  const nowFn = deps.now ?? Date.now
  const freshMs = deps.freshMs ?? FRESH_MS
  const doneTtlMs = deps.doneTtlMs ?? DONE_TTL_MS
  const doneFirstMs = deps.doneFirstMs ?? DONE_FIRST_MS
  const healthTtlMs = deps.healthTtlMs ?? HEALTH_TTL_MS
  const proposalsTtlMs = deps.proposalsTtlMs ?? PROPOSALS_TTL_MS
  const idlePollMs = deps.idlePollMs ?? IDLE_POLL_MS
  const panelActiveMs = deps.panelActiveMs ?? PANEL_ACTIVE_MS
  const onProposalsChanged = deps.onProposalsChanged ?? (() => undefined)
  const onStatusBar = deps.onStatusBar ?? (() => undefined)
  const onNotify = deps.onNotify ?? (() => undefined)
  const onLog = deps.onLog ?? (() => undefined)
  const readFileText = deps.readFileText ?? readBoundedFile
  const resolvedHomeDir = deps.homeDir ?? homedir()

  let latest: Board | null = null
  let latestRead: Board | null = null
  let cachedSnapshot: Board | null = null
  let latestBots: BotRef[] = []
  let latestStoredGroups: StoredGroup[] = []
  let latestShownGroups: BotGroup[] = []
  let latestDone: DonePayload | null = null
  let latestHealth: HealthPayload | null = null
  let latestProposals: ProposalsPayload | null = null

  let shownBoardPrint = ''
  let shownDonePrint = ''
  let shownHealthPrint = ''
  let shownProposalsPrint = ''
  let panelWaitingForFresh = false
  let known: Map<string, string> | null = null

  let phaseAInFlight: Promise<Board> | null = null
  let doneInFlight: Promise<DonePayload> | null = null
  let doneInFlightForced = false
  let healthInFlight: Promise<HealthPayload> | null = null
  let healthInFlightForced = false
  let proposalsInFlight: Promise<ProposalsPayload> | null = null
  let proposalsInFlightForced = false
  let doneGen = 0
  let healthGen = 0
  let proposalsGen = 0

  let doneWindowDays = normalizeDoneWindowDays(deps.initialDoneWindowDays, DEFAULT_DONE_WINDOW_DAYS)
  let pmoFeedPath = (deps.initialPmoFeedPath ?? '').trim()
  let lastPanelActivityAt = 0
  let hydratePromise: Promise<void> | null = null

  const markPanelActive = () => {
    lastPanelActivityAt = nowFn()
  }

  const hasActivePanel = () => lastPanelActivityAt > 0 && nowFn() - lastPanelActivityAt < panelActiveMs

  async function readSnoozes(): Promise<Snoozes> {
    const stored = await deps.storage.get(SNOOZES_KEY).catch(() => null)
    return stored && typeof stored === 'object' && !Array.isArray(stored) ? (stored as Snoozes) : {}
  }

  async function readAnswered(): Promise<Answered> {
    const stored = await deps.storage.get(ANSWERS_KEY).catch(() => null)
    return stored && typeof stored === 'object' && !Array.isArray(stored) ? (stored as Answered) : {}
  }

  async function readDispatched(): Promise<Record<string, PmoDispatchedRecord>> {
    const stored = await deps.storage.get(PMO_DISPATCHED_KEY).catch(() => null)
    if (!stored || typeof stored !== 'object' || Array.isArray(stored)) return {}
    const out: Record<string, PmoDispatchedRecord> = {}
    for (const [id, entry] of Object.entries(stored as Record<string, unknown>)) {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue
      const row = entry as Record<string, unknown>
      if (typeof row.at === 'number' && typeof row.bot === 'string' && typeof row.title === 'string') {
        out[id] = { at: row.at, bot: row.bot, title: row.title }
      }
    }
    return out
  }

  async function readDismissed(): Promise<string[]> {
    const stored = await deps.storage.get(PMO_DISMISSED_KEY).catch(() => null)
    if (!Array.isArray(stored)) return []
    return [...new Set(stored.filter((id): id is string => typeof id === 'string' && id.trim().length > 0))]
  }

  function hydrateCache(): Promise<void> {
    hydratePromise ??= deps.storage
      .get(BOARD_CACHE_KEY)
      .then(async (raw) => {
        if (!isValidCachedBoard(raw)) return
        const now = nowFn()
        const applied = withAnswers(withSnoozes(raw, await readSnoozes(), now), await readAnswered())
        cachedSnapshot = enforceBoardBudget({ ...applied, doneWindowDays }, MAX_RPC_BYTES)
      })
      .catch(() => undefined)
    return hydratePromise
  }

  function postBoard(board: Board, forceBroadcast = false): void {
    const pushPayload = enforceBoardBudget(
      { ...board, fromCache: Boolean(board.fromCache), refreshing: Boolean(board.refreshing) },
      MAX_POST_BYTES
    )
    const print = boardFingerprint(pushPayload)
    if (forceBroadcast || print !== shownBoardPrint) {
      shownBoardPrint = print
      deps.onBoardChanged(pushPayload)
    }
  }

  function postDone(payload: DonePayload, forceBroadcast = false): void {
    const pushPayload = enforceDoneBudget(payload, MAX_POST_BYTES)
    const print = doneFingerprint(pushPayload)
    if (forceBroadcast || print !== shownDonePrint) {
      shownDonePrint = print
      deps.onDoneChanged(pushPayload)
    }
  }

  function postHealth(payload: HealthPayload, forceBroadcast = false): void {
    const pushPayload = enforceHealthBudget(payload, MAX_POST_BYTES)
    const print = healthFingerprint(pushPayload)
    if (forceBroadcast || print !== shownHealthPrint) {
      shownHealthPrint = print
      deps.onHealthChanged(pushPayload)
    }
  }

  function postProposals(payload: ProposalsPayload, forceBroadcast = false): void {
    const pushPayload = enforceProposalsBudget(payload, MAX_PROPOSALS_BYTES)
    const print = proposalsFingerprint(pushPayload)
    if (forceBroadcast || print !== shownProposalsPrint) {
      shownProposalsPrint = print
      onProposalsChanged(pushPayload)
    }
  }

  async function publishOpen(raw: Board): Promise<Board> {
    const now = nowFn()
    latestRead = raw
    const applied = withAnswers(withSnoozes(raw, await readSnoozes(), now), await readAnswered())
    const board = enforceBoardBudget({ ...applied, fromCache: false, refreshing: false }, MAX_RPC_BYTES)
    latest = board
    cachedSnapshot = board

    const waiting = waitingOnYou(board, now)
    const unread = board.failures.map((failure) => failure.bot)
    await Promise.resolve(onStatusBar(attentionLine(waiting, unread))).catch(() => undefined)

    const note = notificationOf(arrivals(known, waiting))
    known = nextKnown(known, waiting, unread)
    if (note) await Promise.resolve(onNotify(note)).catch(() => undefined)

    // Keep cached health's needsYouCount in sync with fresh open items without re-running worktree ps
    if (latestHealth && latestHealth.health.needsYouCount !== waiting.length) {
      latestHealth = enforceHealthBudget(
        {
          ...latestHealth,
          health: { ...latestHealth.health, needsYouCount: waiting.length }
        },
        MAX_RPC_BYTES
      )
      postHealth(latestHealth)
    }

    const mustEmit = panelWaitingForFresh
    panelWaitingForFresh = false
    postBoard(board, mustEmit)
    void deps.storage.set(BOARD_CACHE_KEY, toCachedBoardSnapshot(raw)).catch(() => undefined)
    return board
  }

  function reportFailure(error: unknown): void {
    const reason = error instanceof Error ? error.message : String(error)
    onLog(`read failed: ${reason}`)
    void Promise.resolve(onStatusBar(failedLine(reason))).catch(() => undefined)
    // a board left on screen must not pass for current; the next read that works posts one without the error
    const fallback = latest ?? cachedSnapshot
    if (fallback) postBoard({ ...fallback, fromCache: true, refreshing: false, error: reason }, panelWaitingForFresh)
    panelWaitingForFresh = false
  }

  function refreshDone(options: { force?: boolean } = {}): Promise<DonePayload> {
    const force = Boolean(options.force)
    const now = nowFn()
    if (doneWindowDays <= 0) {
      const empty: DonePayload = { doneItems: [], doneWindowDays: 0, loadedAt: now, loading: false }
      latestDone = empty
      postDone(empty)
      return Promise.resolve(empty)
    }

    if (!force && latestDone && latestDone.doneWindowDays === doneWindowDays && now - latestDone.loadedAt < doneTtlMs) {
      return Promise.resolve(enforceDoneBudget({ ...latestDone, loading: false }, MAX_RPC_BYTES))
    }

    if (doneInFlight && (!force || doneInFlightForced)) return doneInFlight

    const gen = ++doneGen
    const targetDays = doneWindowDays
    doneInFlightForced = force
    const runTask = (async (): Promise<DonePayload> => {
      if (!latestBots.length && phaseAInFlight) {
        await phaseAInFlight.catch(() => null)
      }
      const bots = latestBots.length ? latestBots : await botRefs(runner).catch(() => [] as BotRef[])
      const payload = await loadDoneItems(
        runner,
        bots,
        targetDays,
        latestStoredGroups,
        latestShownGroups,
        nowFn(),
        latestDone?.doneItems
      )
      if (gen === doneGen && targetDays === doneWindowDays) {
        latestDone = payload
        postDone(payload, true)
      }
      return latestDone ?? payload
    })()
      .catch(() => {
        const fallback: DonePayload = latestDone ?? {
          doneItems: [],
          doneWindowDays: targetDays,
          loadedAt: nowFn(),
          loading: false
        }
        if (gen === doneGen) postDone({ ...fallback, loading: false }, true)
        return fallback
      })
      .finally(() => {
        if (gen === doneGen) {
          doneInFlight = null
          doneInFlightForced = false
        }
      })

    doneInFlight = runTask
    return runTask
  }

  function refreshHealth(options: { force?: boolean } = {}): Promise<HealthPayload> {
    const force = Boolean(options.force)
    const now = nowFn()
    const currentNeedsCount = latest ? waitingOnYou(latest, now).length : 0

    if (!force && latestHealth && now - latestHealth.health.loadedAt < healthTtlMs) {
      const synced = enforceHealthBudget(
        {
          health: { ...latestHealth.health, needsYouCount: currentNeedsCount },
          loading: false
        },
        MAX_RPC_BYTES
      )
      latestHealth = synced
      return Promise.resolve(synced)
    }

    if (healthInFlight && (!force || healthInFlightForced)) return healthInFlight

    const gen = ++healthGen
    healthInFlightForced = force
    const runTask = (async (): Promise<HealthPayload> => {
      if (!latestBots.length && phaseAInFlight) {
        await phaseAInFlight.catch(() => null)
      }
      const envs = [...new Set(latestBots.map((bot) => bot.environment).filter((env): env is string => Boolean(env)))]
      const needsCount = latest ? waitingOnYou(latest, nowFn()).length : 0
      const health = await loadWorkspaceHealth(runner, envs, needsCount, nowFn(), HEALTH_TIMEOUT_MS)
      const payload = enforceHealthBudget({ health, loading: false }, MAX_RPC_BYTES)
      if (gen === healthGen) {
        latestHealth = payload
        postHealth(payload, true)
      }
      return latestHealth ?? payload
    })()
      .catch((error) => {
        const reason = error instanceof Error ? error.message : String(error)
        const fallback = enforceHealthBudget(
          { health: emptyHealth(currentNeedsCount, nowFn(), reason), loading: false },
          MAX_RPC_BYTES
        )
        if (gen === healthGen) {
          latestHealth = fallback
          postHealth(fallback, true)
        }
        return fallback
      })
      .finally(() => {
        if (gen === healthGen) {
          healthInFlight = null
          healthInFlightForced = false
        }
      })

    healthInFlight = runTask
    return runTask
  }

  function refreshProposals(options: { force?: boolean } = {}): Promise<ProposalsPayload> {
    const force = Boolean(options.force)
    const now = nowFn()

    if (!force && latestProposals && now - latestProposals.loadedAt < proposalsTtlMs) {
      return Promise.resolve(enforceProposalsBudget({ ...latestProposals, loading: false }, MAX_PROPOSALS_BYTES))
    }

    if (proposalsInFlight && (!force || proposalsInFlightForced)) return proposalsInFlight

    const gen = ++proposalsGen
    proposalsInFlightForced = force
    const targetFeedPath = pmoFeedPath

    const runTask = (async (): Promise<ProposalsPayload> => {
      if (!latestRead && phaseAInFlight) {
        await phaseAInFlight.catch(() => null)
      }
      const board = latestRead ?? latest ?? cachedSnapshot
      const [dispatched, dismissed, loaded] = await Promise.all([
        readDispatched(),
        readDismissed(),
        loadPmoFeed({
          feedPath: targetFeedPath,
          homeDir: resolvedHomeDir,
          readFileText,
          openItems: board?.items ?? [],
          showItemRaw: (candidate) =>
            showItemRaw<RawItemShowForPmo>(
              runner,
              candidate.number,
              environmentOf(board, { bot: candidate.bot }),
              PROPOSALS_TIMEOUT_MS
            )
        })
      ])
      const payload = enforceProposalsBudget(
        {
          feed: loaded.feed,
          dispatched,
          dismissed,
          loadedAt: nowFn(),
          loading: false,
          error: loaded.error
        },
        MAX_PROPOSALS_BYTES
      )
      if (gen === proposalsGen && targetFeedPath === pmoFeedPath) {
        latestProposals = payload
        postProposals(payload, true)
      }
      return latestProposals ?? payload
    })()
      .catch(async (error) => {
        const reason = error instanceof Error ? error.message : String(error)
        const [dispatched, dismissed] = await Promise.all([readDispatched(), readDismissed()])
        const fallback = enforceProposalsBudget(
          {
            feed: latestProposals?.feed ?? null,
            dispatched,
            dismissed,
            loadedAt: nowFn(),
            loading: false,
            error: reason
          },
          MAX_PROPOSALS_BYTES
        )
        if (gen === proposalsGen) {
          latestProposals = fallback
          postProposals(fallback, true)
        }
        return fallback
      })
      .finally(() => {
        if (gen === proposalsGen) {
          proposalsInFlight = null
          proposalsInFlightForced = false
        }
      })

    proposalsInFlight = runTask
    return runTask
  }

  const dispatching = new Map<string, Promise<DispatchResult>>()

  async function sendProposalOnce(input: DispatchInput): Promise<DispatchResult> {
    const earlier = (await readDispatched())[input.id]
    if (earlier) return { dispatched: true, dispatchedAt: earlier.at }
    const board = latestRead ?? latest ?? cachedSnapshot ?? (await refreshPhaseA().catch(() => null))
    const target = resolveBotTarget(board, input.bot, input.environment)
    const result = await dispatchProposal(runner, {
      id: input.id,
      bot: target.bot,
      title: input.title,
      prompt: input.prompt,
      environment: target.environment
    })
    if (!result.dispatched) {
      onLog(`proposal.dispatch failed (${input.id}): ${result.reason ?? 'unknown error'}`)
      return result
    }
    const dispatchedAt = nowFn()
    const current = await readDispatched()
    const next: Record<string, PmoDispatchedRecord> = {
      ...current,
      [input.id]: { at: dispatchedAt, bot: target.bot, title: input.title }
    }
    await deps.storage.set(PMO_DISPATCHED_KEY, next)
    if (latestProposals) {
      latestProposals = enforceProposalsBudget({ ...latestProposals, dispatched: next }, MAX_PROPOSALS_BYTES)
      postProposals(latestProposals, true)
    }
    return { dispatched: true, dispatchedAt }
  }

  function triggerPhaseB(options: { force?: boolean } = {}): void {
    if (doneWindowDays > 0) void refreshDone(options)
    void refreshHealth(options)
    void refreshProposals(options)
  }

  /** An item gone from the open list most likely closed: Done is read again now, not once its TTL is over. */
  async function readDoneFirst(next: Board): Promise<void> {
    const open = new Set(next.items.map(itemKey))
    const lost = latestRead?.items.some((item) => !open.has(itemKey(item)))
    if (!lost || !hasActivePanel() || !latestBots.length || doneWindowDays <= 0) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const tooLong = new Promise((resolve) => (timer = setTimeout(resolve, doneFirstMs)))
    await Promise.race([refreshDone({ force: true }), tooLong])
    clearTimeout(timer)
  }

  function refreshPhaseA(options: { triggerPhaseB?: boolean; forcePhaseB?: boolean } = {}): Promise<Board> {
    const shouldEnrich = Boolean(options.triggerPhaseB)
    const forcePhaseB = Boolean(options.forcePhaseB)

    if (!phaseAInFlight) {
      phaseAInFlight = loadOpenBoard(
        runner,
        avatarsFn,
        () =>
          groupsFn().then(
            (found) => (latestStoredGroups = found),
            () => latestStoredGroups
          ),
        { doneWindowDays, now: nowFn(), previous: (latestRead ?? cachedSnapshot)?.items ?? [] }
      )
        .then(async (result) => {
          latestBots = result.bots
          latestStoredGroups = result.storedGroups
          latestShownGroups = result.shownGroups
          await readDoneFirst(result.board)
          const published = await publishOpen(result.board)
          return published
        })
        .finally(() => {
          phaseAInFlight = null
        })
    }

    const active = phaseAInFlight
    if (shouldEnrich) {
      void active.then(
        () => triggerPhaseB({ force: forcePhaseB }),
        () => undefined
      )
    }
    return active
  }

  return {
    hydrateCache,

    setDoneWindowDays(nextDays: number): void {
      const normalized = normalizeDoneWindowDays(nextDays, DEFAULT_DONE_WINDOW_DAYS)
      if (normalized === doneWindowDays) return
      doneWindowDays = normalized
      doneGen++
      doneInFlight = null
      doneInFlightForced = false
      latestDone = null
      if (doneWindowDays === 0) {
        const empty: DonePayload = { doneItems: [], doneWindowDays: 0, loadedAt: nowFn(), loading: false }
        latestDone = empty
        postDone(empty, true)
      }
    },

    setPmoFeedPath(nextPath: string): void {
      const normalized = nextPath.trim()
      if (normalized === pmoFeedPath) return
      pmoFeedPath = normalized
      proposalsGen++
      proposalsInFlight = null
      proposalsInFlightForced = false
      latestProposals = null
    },

    getDoneWindowDays(): number {
      return doneWindowDays
    },

    getLatestRead(): Board | null {
      return latestRead
    },

    getLatestDone(): DonePayload | null {
      return latestDone
    },

    getStoredGroups(): StoredGroup[] {
      return latestStoredGroups
    },

    getKnown(): Map<string, string> | null {
      return known
    },

    readSnoozes,
    readAnswered,

    /** Panel open / initial load: instant cached paint when available, otherwise Phase A only. */
    async getBoardForPanel(): Promise<Board> {
      markPanelActive()
      await hydrateCache()
      const now = nowFn()

      if (latest && now - latest.loadedAt < freshMs) {
        triggerPhaseB({ force: false })
        return enforceBoardBudget({ ...latest, fromCache: false, refreshing: Boolean(phaseAInFlight) }, MAX_RPC_BYTES)
      }

      const cached = latest ?? cachedSnapshot
      if (cached) {
        panelWaitingForFresh = true
        void refreshPhaseA({ triggerPhaseB: true }).catch(reportFailure)
        return enforceBoardBudget({ ...cached, doneWindowDays, fromCache: true, refreshing: true }, MAX_RPC_BYTES)
      }

      const fresh = await refreshPhaseA({ triggerPhaseB: true })
      return enforceBoardBudget({ ...fresh, fromCache: false, refreshing: false }, MAX_RPC_BYTES)
    },

    /** Explicit refresh: forces fresh Phase A open items immediately, then refreshes Phase B asynchronously. */
    async refreshForPanel(): Promise<Board> {
      markPanelActive()
      const fresh = await refreshPhaseA({ triggerPhaseB: true, forcePhaseB: true })
      return enforceBoardBudget({ ...fresh, fromCache: false, refreshing: false }, MAX_RPC_BYTES)
    },

    /** Separate lightweight Done RPC (coalesces onto Phase B or returns cached TTL payload). */
    async getDoneForPanel(force = false): Promise<DonePayload> {
      markPanelActive()
      return refreshDone({ force })
    },

    /** Separate lightweight Health RPC (coalesces onto Phase B or returns cached TTL payload). */
    async getHealthForPanel(force = false): Promise<HealthPayload> {
      markPanelActive()
      return refreshHealth({ force })
    },

    /** Separate lightweight PMO Proposals RPC (capped <= 128 KiB, never blocks board.load). */
    async getProposalsForPanel(force = false): Promise<ProposalsPayload> {
      markPanelActive()
      return refreshProposals({ force })
    },

    /**
     * Dispatches a PMO proposal via `orca orchestration send --type handoff` and persists its receipt.
     * The sidebar and the wide board keep separate undo queues, so an id is sent at most once: a
     * concurrent call joins the one in flight, a later one gets the stored receipt.
     */
    dispatchProposalById(input: DispatchInput): Promise<DispatchResult> {
      markPanelActive()
      const running = dispatching.get(input.id)
      if (running) return running
      const task = sendProposalOnce(input).finally(() => dispatching.delete(input.id))
      dispatching.set(input.id, task)
      return task
    },

    /** Dismisses a PMO proposal id and persists it in `pmo:dismissed`. */
    async dismissProposal(id: string): Promise<{ dismissed: string[] }> {
      markPanelActive()
      const trimmed = id.trim()
      const current = await readDismissed()
      const next = trimmed && !current.includes(trimmed) ? [...current, trimmed] : current
      await deps.storage.set(PMO_DISMISSED_KEY, next)
      if (latestProposals) {
        latestProposals = enforceProposalsBudget({ ...latestProposals, dismissed: next }, MAX_PROPOSALS_BYTES)
        postProposals(latestProposals, true)
      }
      return { dismissed: next }
    },

    /** Restores a previously dismissed PMO proposal id. */
    async restoreProposal(id: string): Promise<{ dismissed: string[] }> {
      markPanelActive()
      const trimmed = id.trim()
      const current = await readDismissed()
      const next = current.filter((entry) => entry !== trimmed)
      await deps.storage.set(PMO_DISMISSED_KEY, next)
      if (latestProposals) {
        latestProposals = enforceProposalsBudget({ ...latestProposals, dismissed: next }, MAX_PROPOSALS_BYTES)
        postProposals(latestProposals, true)
      }
      return { dismissed: next }
    },

    /** Background poll / event / startup refresh: coalesced and gentle when no panel is active. */
    refreshBackground(reason: 'startup' | 'poll' | 'event' | 'settings' | 'answer'): Promise<Board | null> {
      const activePanel = hasActivePanel()
      if (reason === 'poll' && !activePanel && latest && nowFn() - latest.loadedAt < idlePollMs) {
        return Promise.resolve(latest)
      }
      const triggerPhaseBFlag = activePanel
      const forcePhaseB = reason === 'settings' && activePanel
      return refreshPhaseA({ triggerPhaseB: triggerPhaseBFlag, forcePhaseB }).catch((err) => {
        reportFailure(err)
        return null
      })
    },

    /** Re-applies snoozes and pending answers to the latest open read and broadcasts. */
    async republishCurrent(): Promise<Board> {
      if (latestRead) return publishOpen(latestRead)
      return this.refreshForPanel()
    },

    /** Resolves which server owns an item/chat/bot using open + recent Done items. */
    async where(key: Parameters<typeof environmentOf>[1] & { source?: string }): Promise<Environment> {
      const board = latestRead ?? cachedSnapshot ?? (await refreshPhaseA().catch(() => null))
      if (
        key.source ||
        (key.bot &&
          (board?.allBots?.filter((name) => name === key.bot).length ?? 0) > 1 &&
          (key.number !== undefined || key.chatId))
      ) {
        const matched = [...(board?.items ?? []), ...(latestDone?.doneItems ?? [])].filter(
          (item) =>
            item.bot === key.bot &&
            item.source === key.source &&
            (key.number !== undefined ? item.number === key.number : item.chatId === key.chatId)
        )
        if (!key.source || !matched?.length) throw new Error(t().noLongerNeedsYou)
        return key.source === 'local' ? null : key.source
      }
      return environmentOf(board, key, latestDone?.doneItems ?? [])
    }
  }
}

let activeCleanup: (() => void) | null = null

export function deactivate(): void {
  activeCleanup?.()
  activeCleanup = null
}

export default function activate(orca: OrcaWorkerApi): void {
  deactivate()
  const panelOpener = createPanelOpener(orcaCli)
  const overview = createOverview((args, timeout) => cli(orcaCli, args, timeout))

  const controller = createBoardController({
    runner: orcaCli,
    avatars: botAvatars,
    groups: storedGroups,
    storage: {
      get: (key) => orca.storage.get(key),
      set: (key, value) => orca.storage.set(key, value as never)
    },
    onBoardChanged: (board) => orca.panels.post('board.changed', board),
    onDoneChanged: (payload) => orca.panels.post('board.done.changed', payload),
    onHealthChanged: (payload) => orca.panels.post('board.health.changed', payload),
    onProposalsChanged: (payload) => orca.panels.post('board.proposals.changed', payload),
    onStatusBar: (line) =>
      orca.host.call('statusBar.update', { id: STATUS_ITEM, ...line }).then(
        () => undefined,
        () => undefined
      ),
    onNotify: (note) =>
      orca.host.call('notifications.show', note).then(
        () => undefined,
        () => undefined
      ),
    onLog: (msg) => orca.log(msg)
  })

  const applySettings = async () => {
    const lang = await orca.settings.get('language').catch(() => undefined)
    setLanguage(resolveLanguage(lang))
    const rawDays = await orca.settings.get('doneWindowDays').catch(() => undefined)
    controller.setDoneWindowDays(normalizeDoneWindowDays(rawDays, DEFAULT_DONE_WINDOW_DAYS))
    const rawFeedPath = await orca.settings.get('pmoFeedPath').catch(() => '')
    controller.setPmoFeedPath(typeof rawFeedPath === 'string' ? rawFeedPath : '')
  }

  void controller
    .hydrateCache()
    .then(() => applySettings())
    .then(() => {
      void panelOpener.resolveKey()
      return controller.refreshBackground('startup')
    })

  orca.settings.onDidChange(({ key }) => {
    // the board alone reads this one, and nothing it shows has changed
    if (key === 'motion') return
    void applySettings().then(() => controller.refreshBackground('settings'))
  })

  const pollTimer = setInterval(() => void controller.refreshBackground('poll'), POLL_MS)

  let settle: ReturnType<typeof setTimeout> | undefined
  orca.events.on('agent.status.changed', () => {
    clearTimeout(settle)
    settle = setTimeout(() => void controller.refreshBackground('event'), SETTLE_MS)
  })

  activeCleanup = () => {
    clearInterval(pollTimer)
    clearTimeout(settle)
  }

  orca.commands.register('pmo-kanban.open', () => panelOpener.open())
  orca.commands.register('pmo-kanban.openFromTasks', () =>
    handleOpenFromTasks({
      getSetting: (key) => orca.settings.get(key),
      openPanel: () => panelOpener.open(),
      runCommand: (params) => orca.host.call('commands.run', params),
      onLog: (msg) => orca.log(msg)
    })
  )
  orca.commands.register('pmo-kanban.refresh', async () => {
    await controller.refreshForPanel()
    return 'Refreshed PMO Kanban board.'
  })

  orca.panels.handle('board.overview', (request) => overview.load(request?.force))
  orca.panels.handle('overview.open', ({ key }) =>
    overview.open(
      key,
      async () => {
        const list = await orca.host.call('workspace.list', undefined)
        return list.truncated ? [] : list.workspaces
      },
      (workspaceId) => orca.host.call('workspace.open', { workspaceId })
    )
  )
  orca.panels.handle('board.load', () => controller.getBoardForPanel())
  orca.panels.handle('board.refresh', () => controller.refreshForPanel())
  orca.panels.handle('board.done', (request) => controller.getDoneForPanel(Boolean(request?.force)))
  orca.panels.handle('board.health', (request) => controller.getHealthForPanel(Boolean(request?.force)))
  orca.panels.handle('board.proposals', (request) => controller.getProposalsForPanel(Boolean(request?.force)))
  orca.panels.handle('proposal.dispatch', (request) => controller.dispatchProposalById(request))
  orca.panels.handle('proposal.dismiss', ({ id }) => controller.dismissProposal(id))
  orca.panels.handle('proposal.restore', ({ id }) => controller.restoreProposal(id))
  orca.panels.handle('board.openWide', () => openWideBoard(orcaCli, orca, panelOpener.resolveKey))

  orca.panels.handle('item.answer', async (request) => {
    const { number, answers, bot, source, questionId } = request
    const sent = await controller.readAnswered()
    const compositeKey = bot ? itemKey({ bot, number, source }) : String(number)
    const already = sent[compositeKey]?.question ?? sent[String(number)]?.question ?? null
    let env: Environment = null
    try {
      env = await controller.where(request)
      const result = await answerItem(orcaCli, number, answers, already, env, bot, questionId)
      if (!result.sent) {
        const reason = result.reason ?? t().panel.notSent
        orca.log(`item.answer refused (#${number}, bot=${bot ?? '?'}, env=${env ?? 'local'}): ${reason}`)
        return { sent: false, reason }
      }
      if (result.question) {
        const latestRead = controller.getLatestRead()
        const openByComposite = new Map<string, string | null>()
        const openByNum = new Map<string, string | null>()
        for (const item of latestRead?.items ?? []) {
          openByComposite.set(itemKey(item), item.questionId)
          openByNum.set(String(item.number), item.questionId)
        }
        const kept = Object.fromEntries(
          Object.entries(sent).filter(
            ([key, entry]) => openByComposite.get(key) === entry.question || openByNum.get(key) === entry.question
          )
        )
        const saveKey = result.bot ? itemKey({ bot: result.bot, number, source }) : compositeKey
        kept[saveKey] = { question: result.question, at: Date.now() }
        await orca.storage.set(ANSWERS_KEY, kept)
        if (latestRead) await controller.republishCurrent()
      }
      setTimeout(() => void controller.refreshBackground('answer'), SETTLE_MS)
      return { sent: true }
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error)
      orca.log(`item.answer failed (#${number}, bot=${bot ?? '?'}, env=${env ?? 'local'}): ${reason}`)
      return { sent: false, reason }
    }
  })

  orca.panels.handle('item.snooze', async ({ number, until, bot, source }) => {
    const now = Date.now()
    const kept = Object.fromEntries(Object.entries(await controller.readSnoozes()).filter(([, end]) => end > now))
    const key = bot ? itemKey({ bot, number, source }) : String(number)
    if (until === null || until <= now) {
      delete kept[key]
      delete kept[String(number)]
      // brought back by hand: no news to notify
      for (const item of controller.getLatestRead()?.items ?? [])
        if (bot ? itemKey(item) === key : item.number === number) controller.getKnown()?.set(itemKey(item), item.bot)
    } else kept[key] = until
    await orca.storage.set(SNOOZES_KEY, kept)
    return controller.republishCurrent()
  })

  orca.panels.handle('item.show', async (request) =>
    showItem(orcaCli, request.number, await controller.where(request), request.bot)
  )

  orca.panels.handle('chat.open', async (request) =>
    openChat(
      orcaCli,
      (workspaceId) => orca.host.call('workspace.open', { workspaceId }),
      request.chatId,
      controller.getStoredGroups(),
      await controller.where(request),
      async () => (await orca.host.call('workspace.list', undefined)).workspaces
    )
  )

  orca.panels.handle('bot.openChat', async ({ bot }) =>
    openBotChat(
      orcaCli,
      (workspaceId) => orca.host.call('workspace.open', { workspaceId }),
      bot,
      controller.getStoredGroups(),
      await controller.where({ bot }),
      async () => (await orca.host.call('workspace.list', undefined)).workspaces
    )
  )

  orca.panels.handle('workspace.open', async ({ workspaceId, host }) => {
    try {
      const target = host
        ? await localWorkspaceId(
            workspaceId,
            async () => (await orca.host.call('workspace.list', undefined)).workspaces
          )
        : workspaceId
      await orca.host.call('workspace.open', { workspaceId: target })
      return { opened: true }
    } catch (error) {
      return { opened: false, reason: error instanceof Error ? error.message : String(error) }
    }
  })

  orca.panels.handle('item.focus', (request) => {
    orca.panels.post('item.focus', { ...request, open: request.open ?? [] })
    return { posted: true }
  })
}
