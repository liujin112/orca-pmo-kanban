// Hard UTF-8 byte-size budgets and summary-field trimming for every IPC response, panel push, and
// persisted snapshot. Orca caps `plugin.request` responses at 1 MiB and `panels.post` broadcasts
// at 256 KiB; keeping every payload strictly below these budgets ensures oversized avatars, large
// Done histories, or verbose worktrees can never break board loading.
import type {
  ActiveWorker,
  Board,
  BotItem,
  DonePayload,
  HealthPayload,
  IdleWorktree,
  ItemDetail,
  ItemStatus,
  LinkedPr,
  PmoAlert,
  PmoFeed,
  PmoFollowUpItem,
  PmoProgressItem,
  PmoProposal,
  ProposalsPayload,
  WorkspaceHealth
} from './protocol'

/** Orca's hard IPC ceiling on a single `plugin.request` reply. */
export const ORCA_IPC_LIMIT_BYTES = 1024 * 1024
/** Strict target budget for `plugin.request` responses (`board.load`, `board.done`, `board.health`, etc.). */
export const MAX_RPC_BYTES = 512 * 1024
/** Strict target budget for `orca.panels.post` pushes (Orca enforces 256 KiB). */
export const MAX_POST_BYTES = 240 * 1024
/** Strict budget for `board.proposals` RPC & pushes. */
export const MAX_PROPOSALS_BYTES = 128 * 1024
/** Strict budget for the persisted cached board snapshot in `orca.storage`. */
export const MAX_STORAGE_BYTES = 200 * 1024

/** Maximum base64 data URL size for a single avatar (keeps mascot SVGs and small icons, skips huge raw PNGs). */
export const MAX_AVATAR_DATA_URL_BYTES = 48 * 1024
/** Maximum combined avatar bytes embedded in a single board payload. */
export const MAX_TOTAL_AVATARS_BYTES = 140 * 1024

/** Global cap on recent Done items across all bots (newest closed first). */
export const MAX_DONE_ITEMS = 80
/** Bounds on worktree health lists shown in the drawer (totals stay exact). */
export const MAX_HEALTH_WORKERS = 40
export const MAX_HEALTH_IDLE = 40

const MAX_TITLE_CHARS = 240
const MAX_QUESTION_CHARS = 320
const MAX_WAITS_ON_CHARS = 240
const MAX_QUICK_QUESTION_CHARS = 200
const MAX_QUICK_LABEL_CHARS = 120
const MAX_CHAT_TITLE_CHARS = 120
const MAX_PR_TITLE_CHARS = 160
const MAX_PRS_PER_ITEM = 10
const MAX_FAILURE_REASON_CHARS = 200
const MAX_HEALTH_TEXT_CHARS = 160
const MAX_HEALTH_PATH_CHARS = 200
const MAX_HEALTH_ERROR_CHARS = 240

const encoder = new TextEncoder()

/** Exact UTF-8 byte length of a string. */
export function utf8StringBytes(text: string): number {
  return typeof Buffer !== 'undefined' ? Buffer.byteLength(text, 'utf8') : encoder.encode(text).byteLength
}

/** Exact UTF-8 byte length of the JSON serialization of any value. */
export function utf8ByteLength(value: unknown): number {
  return utf8StringBytes(JSON.stringify(value))
}

/** Cuts a string cleanly to at most `maxChars` UTF-16 code units, appending an ellipsis when truncated. */
export function truncateText(value: string, maxChars: number): string {
  if (value.length <= maxChars) return value
  if (maxChars <= 1) return value.slice(0, Math.max(0, maxChars))
  return `${value.slice(0, maxChars - 1).trimEnd()}…`
}

function truncateNullable(value: string | null | undefined, maxChars: number): string | null {
  if (typeof value !== 'string') return null
  return truncateText(value, maxChars)
}

function trimPr(pr: LinkedPr, compact: boolean): LinkedPr {
  return {
    ...pr,
    title: compact ? null : truncateNullable(pr.title, MAX_PR_TITLE_CHARS),
    url: truncateText(pr.url, 320)
  }
}

/** Trims summary-card text fields on a `BotItem`; full details are loaded on demand via `item.show`. */
export function trimBotItem(item: BotItem, compact = false): BotItem {
  const titleCap = compact ? 120 : MAX_TITLE_CHARS
  const questionCap = compact ? 120 : MAX_QUESTION_CHARS
  const waitsCap = compact ? 100 : MAX_WAITS_ON_CHARS
  const prsCap = compact ? 2 : MAX_PRS_PER_ITEM
  const trimmed: BotItem = {
    ...item,
    title: truncateText(item.title, titleCap),
    question: truncateNullable(item.question, questionCap),
    waitsOn: truncateNullable(item.waitsOn, waitsCap),
    quickReply: item.quickReply
      ? {
          question: truncateText(item.quickReply.question, compact ? 100 : MAX_QUICK_QUESTION_CHARS),
          label: truncateText(item.quickReply.label, compact ? 64 : MAX_QUICK_LABEL_CHARS)
        }
      : null,
    prs: item.prs.slice(0, prsCap).map((pr) => trimPr(pr, compact))
  }
  if (compact) delete trimmed.chatTitle
  else if (typeof item.chatTitle === 'string') trimmed.chatTitle = truncateText(item.chatTitle, MAX_CHAT_TITLE_CHARS)
  return trimmed
}

/**
 * Drops individual avatars over `maxPerAvatar` and caps combined avatar size to `maxTotal`,
 * preferring smaller avatars (such as vector mascots) first so the most bots keep their icons.
 */
export function trimAvatars(
  avatars: Record<string, string>,
  maxPerAvatar = MAX_AVATAR_DATA_URL_BYTES,
  maxTotal = MAX_TOTAL_AVATARS_BYTES
): Record<string, string> {
  const candidates = Object.entries(avatars)
    .map(([name, src]) => ({ name, src, bytes: utf8StringBytes(src) }))
    .filter((entry) => entry.bytes <= maxPerAvatar)
    .sort((a, b) => a.bytes - b.bytes || a.name.localeCompare(b.name))

  const kept: Record<string, string> = {}
  let total = 0
  for (const entry of candidates) {
    if (total + entry.bytes > maxTotal) continue
    kept[entry.name] = entry.src
    total += entry.bytes
  }
  return kept
}

function trimWorker(worker: ActiveWorker): ActiveWorker {
  return {
    ...worker,
    repo: truncateText(worker.repo, 100),
    branch: truncateNullable(worker.branch, 120),
    name: truncateText(worker.name, 120),
    task: truncateNullable(worker.task, MAX_HEALTH_TEXT_CHARS)
  }
}

function trimIdleWorktree(wt: IdleWorktree): IdleWorktree {
  return {
    ...wt,
    repo: truncateText(wt.repo, 100),
    branch: truncateNullable(wt.branch, 120),
    name: truncateText(wt.name, 120),
    path: truncateNullable(wt.path, MAX_HEALTH_PATH_CHARS)
  }
}

/** Caps health drawer rows and trims long paths/task titles while preserving exact summary counts. */
export function trimWorkspaceHealth(health: WorkspaceHealth): WorkspaceHealth {
  return {
    ...health,
    workers: health.workers.slice(0, MAX_HEALTH_WORKERS).map(trimWorker),
    idleList: health.idleList.slice(0, MAX_HEALTH_IDLE).map(trimIdleWorktree),
    error: truncateNullable(health.error, MAX_HEALTH_ERROR_CHARS)
  }
}

/** Binary-searches the largest prefix of `list` for which `build(list.slice(0, len))` stays `<= maxBytes`. */
function fitPrefix<T, P>(list: readonly T[], maxBytes: number, build: (slice: T[]) => P): { kept: T[]; payload: P } {
  let lo = 0
  let hi = list.length
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2)
    if (utf8ByteLength(build(list.slice(0, mid))) <= maxBytes) lo = mid
    else hi = mid - 1
  }
  const kept = list.slice(0, lo)
  return { kept, payload: build(kept) }
}

const STATUS_PRIORITY: Record<ItemStatus, number> = {
  needs_you: 0,
  in_progress: 1,
  waiting: 2,
  planned: 3,
  done: 4
}

/**
 * Guarantees a `Board` payload serializes to at most `maxBytes` UTF-8 bytes by trimming card
 * fields and progressively shedding oversized avatars, optional done/health arrays, and non-urgent
 * items only if still above budget.
 */
export function enforceBoardBudget(board: Board, maxBytes = MAX_RPC_BYTES): Board {
  let current: Board = {
    ...board,
    items: board.items.map((item) => trimBotItem(item, false)),
    failures: board.failures.map((f) => ({ bot: f.bot, reason: truncateText(f.reason, MAX_FAILURE_REASON_CHARS) })),
    avatars: trimAvatars(board.avatars)
  }
  if (board.doneItems !== undefined) {
    current.doneItems = board.doneItems.slice(0, MAX_DONE_ITEMS).map((item) => trimBotItem(item, false))
  }
  if (board.health !== undefined) {
    current.health = trimWorkspaceHealth(board.health)
  }

  if (utf8ByteLength(current) <= maxBytes) return current

  // Stage 1: shed largest avatars first (UI falls back cleanly to initials)
  const bySizeDesc = Object.entries(current.avatars)
    .map(([name, src]) => ({ name, bytes: utf8StringBytes(src) }))
    .sort((a, b) => b.bytes - a.bytes)
  if (bySizeDesc.length) {
    const avatars = { ...current.avatars }
    for (const entry of bySizeDesc) {
      delete avatars[entry.name]
      current = { ...current, avatars }
      if (utf8ByteLength(current) <= maxBytes) return current
    }
  }

  // Stage 2: shrink embedded doneItems (if present on legacy loadBoard callers)
  if (current.doneItems && current.doneItems.length > 0) {
    const compactDone = current.doneItems.map((item) => trimBotItem(item, true))
    current = { ...current, doneItems: compactDone }
    if (utf8ByteLength(current) <= maxBytes) return current
    current = fitPrefix(compactDone, maxBytes, (doneItems) => ({ ...current, doneItems })).payload
    if (utf8ByteLength(current) <= maxBytes) return current
  }

  // Stage 3: shrink embedded health lists while preserving summary counts
  if (current.health) {
    const h = current.health
    if (h.idleList.length) {
      current = fitPrefix(h.idleList, maxBytes, (idleList) => ({
        ...current,
        health: { ...h, idleList }
      })).payload
      if (utf8ByteLength(current) <= maxBytes) return current
    }
    if (current.health && current.health.workers.length) {
      const h2 = current.health
      current = fitPrefix(h2.workers, maxBytes, (workers) => ({
        ...current,
        health: { ...h2, workers }
      })).payload
      if (utf8ByteLength(current) <= maxBytes) return current
    }
  }

  // Stage 4: compact open items (shorter text, drop chatTitle and PR titles)
  current = { ...current, items: current.items.map((item) => trimBotItem(item, true)) }
  if (utf8ByteLength(current) <= maxBytes) return current

  // Stage 5: last-resort cap on open items, keeping needs_you and in_progress first
  const prioritized = [...current.items].sort(
    (a, b) => STATUS_PRIORITY[a.status] - STATUS_PRIORITY[b.status] || a.createdAt - b.createdAt || a.number - b.number
  )
  current = fitPrefix(prioritized, maxBytes, (items) => ({ ...current, items })).payload
  if (utf8ByteLength(current) <= maxBytes) return current

  // Stage 6: extreme fallback if metadata alone exceeded maxBytes
  if (current.failures.length) {
    current = fitPrefix(current.failures, maxBytes, (failures) => ({ ...current, failures })).payload
  }
  return current
}

/** Guarantees a `DonePayload` stays capped to `MAX_DONE_ITEMS` and strictly `<= maxBytes` UTF-8 bytes. */
export function enforceDoneBudget(payload: DonePayload, maxBytes = MAX_RPC_BYTES): DonePayload {
  const keep = (doneItems: BotItem[]): DonePayload => {
    const dropped = payload.doneItems.slice(doneItems.length).map((item) => item.bot)
    const truncated = [...new Set([...(payload.truncated ?? []), ...dropped])]
    return { ...payload, doneItems, ...(truncated.length ? { truncated } : {}) }
  }
  const capped = payload.doneItems.slice(0, MAX_DONE_ITEMS)
  const full = keep(capped.map((item) => trimBotItem(item, false)))
  if (utf8ByteLength(full) <= maxBytes) return full

  const compactItems = capped.map((item) => trimBotItem(item, true))
  const compact = keep(compactItems)
  return utf8ByteLength(compact) <= maxBytes ? compact : fitPrefix(compactItems, maxBytes, keep).payload
}

/** Guarantees a `HealthPayload` stays strictly `<= maxBytes` UTF-8 bytes while preserving summary totals. */
export function enforceHealthBudget(payload: HealthPayload, maxBytes = MAX_RPC_BYTES): HealthPayload {
  let current: HealthPayload = {
    ...payload,
    health: trimWorkspaceHealth(payload.health)
  }
  if (utf8ByteLength(current) <= maxBytes) return current

  current = fitPrefix(current.health.idleList, maxBytes, (idleList) => ({
    ...current,
    health: { ...current.health, idleList }
  })).payload
  if (utf8ByteLength(current) <= maxBytes) return current

  current = fitPrefix(current.health.workers, maxBytes, (workers) => ({
    ...current,
    health: { ...current.health, workers }
  })).payload
  if (utf8ByteLength(current) <= maxBytes) return current

  if (current.health.error) {
    current = { ...current, health: { ...current.health, error: truncateText(current.health.error, 80) } }
  }
  return current
}

/** Guarantees an on-demand `ItemDetail` payload stays strictly `<= maxBytes` UTF-8 bytes. */
export function enforceDetailBudget(detail: ItemDetail, maxBytes = MAX_RPC_BYTES): ItemDetail {
  if (utf8ByteLength(detail) <= maxBytes) return detail
  let current: ItemDetail = {
    ...detail,
    description: truncateNullable(detail.description, 48_000),
    explanation: truncateNullable(detail.explanation, 24_000),
    history: detail.history.map((entry) => ({ ...entry, text: truncateText(entry.text, 400) }))
  }
  if (utf8ByteLength(current) <= maxBytes) return current

  current = {
    ...current,
    description: truncateNullable(current.description, 8_000),
    explanation: truncateNullable(current.explanation, 4_000),
    decisions: current.decisions.map((decision) => ({
      question: truncateText(decision.question, 600),
      replies: decision.replies.slice(0, 10).map((r) => ({ ...r, label: truncateText(r.label, 240) }))
    }))
  }
  if (utf8ByteLength(current) <= maxBytes) return current

  return fitPrefix(current.history, maxBytes, (history) => ({ ...current, history })).payload
}

/** Compact persisted snapshot for `orca.storage` (open items + metadata only, no avatars/done/health). */
export function toCachedBoardSnapshot(board: Board): Board {
  const lean: Board = {
    items: board.items,
    doneWindowDays: board.doneWindowDays ?? 0,
    failures: board.failures,
    loadedAt: board.loadedAt,
    allBots: board.allBots ?? [],
    groups: board.groups,
    avatars: {},
    snoozedHere: board.snoozedHere,
    servers: board.servers ?? {}
  }
  return JSON.parse(JSON.stringify(enforceBoardBudget(lean, MAX_STORAGE_BYTES))) as Board
}

const MAX_PROPOSALS_COUNT = 50
const MAX_PROPOSAL_ALERTS = 20
const MAX_PMO_PROGRESS_ITEMS = 30
const MAX_PMO_FOLLOWUP_ITEMS = 40

function trimPmoProposal(proposal: PmoProposal, compact: boolean): PmoProposal {
  const out: PmoProposal = {
    ...proposal,
    id: truncateText(proposal.id, 120),
    title: truncateText(proposal.title, compact ? 140 : 220),
    goal: truncateText(proposal.goal, compact ? 180 : 360),
    bot: truncateText(proposal.bot, 80),
    eta: truncateText(proposal.eta, 60),
    deliverable: truncateText(proposal.deliverable, compact ? 160 : 320),
    prompt: truncateText(proposal.prompt, compact ? 1_200 : 4_000)
  }
  if (typeof proposal.rationale === 'string') {
    out.rationale = truncateText(proposal.rationale, compact ? 140 : 240)
  }
  return out
}

function trimPmoAlert(alert: PmoAlert, compact: boolean): PmoAlert {
  return { level: alert.level, text: truncateText(alert.text, compact ? 160 : 320) }
}

function trimPmoProgress(item: PmoProgressItem, compact: boolean): PmoProgressItem {
  const out: PmoProgressItem = {
    id: truncateText(item.id, 120),
    mainline: truncateText(item.mainline, compact ? 80 : 120),
    status: item.status,
    summary: truncateText(item.summary, compact ? 180 : 320)
  }
  if (typeof item.bot === 'string' && item.bot.trim()) out.bot = truncateText(item.bot, 80)
  return out
}

function trimPmoFollowUp(item: PmoFollowUpItem, compact: boolean): PmoFollowUpItem {
  const out: PmoFollowUpItem = {
    id: truncateText(item.id, 120),
    kind: item.kind,
    title: truncateText(item.title, compact ? 120 : 200),
    detail: truncateText(item.detail, compact ? 180 : 320)
  }
  if (typeof item.bot === 'string' && item.bot.trim()) out.bot = truncateText(item.bot, 80)
  if (typeof item.source === 'string' && item.source.trim()) {
    out.source = truncateText(item.source, compact ? 60 : 100)
  }
  return out
}

function trimPmoFeed(feed: PmoFeed, compact: boolean): PmoFeed {
  const trimmed: PmoFeed = {
    ...feed,
    alerts: feed.alerts.slice(0, MAX_PROPOSAL_ALERTS).map((alert) => trimPmoAlert(alert, compact)),
    proposals: feed.proposals.slice(0, MAX_PROPOSALS_COUNT).map((proposal) => trimPmoProposal(proposal, compact))
  }
  if (feed.inProgress !== undefined) {
    trimmed.inProgress = feed.inProgress.slice(0, MAX_PMO_PROGRESS_ITEMS).map((item) => trimPmoProgress(item, compact))
  }
  if (feed.followUps !== undefined) {
    trimmed.followUps = feed.followUps.slice(0, MAX_PMO_FOLLOWUP_ITEMS).map((item) => trimPmoFollowUp(item, compact))
  }
  if (trimmed.windowLabel) trimmed.windowLabel = truncateText(trimmed.windowLabel, 120)
  if (trimmed.summary) trimmed.summary = truncateText(trimmed.summary, compact ? 200 : 400)
  if (trimmed.sourceRef) trimmed.sourceRef = truncateText(trimmed.sourceRef, 200)
  return trimmed
}

/** Guarantees a `ProposalsPayload` stays strictly `<= maxBytes` UTF-8 bytes (default 128 KiB). */
export function enforceProposalsBudget(payload: ProposalsPayload, maxBytes = MAX_PROPOSALS_BYTES): ProposalsPayload {
  let current: ProposalsPayload = {
    ...payload,
    feed: payload.feed ? trimPmoFeed(payload.feed, false) : null,
    dismissed: payload.dismissed.slice(-200),
    error: truncateNullable(payload.error, 240)
  }
  if (utf8ByteLength(current) <= maxBytes) return current

  if (current.feed) {
    const compactFeed = trimPmoFeed(current.feed, true)
    current = { ...current, feed: compactFeed }
    if (utf8ByteLength(current) <= maxBytes) return current

    if (compactFeed.proposals.length) {
      current = fitPrefix(compactFeed.proposals, maxBytes, (proposals) => ({
        ...current,
        feed: { ...compactFeed, proposals }
      })).payload
      if (utf8ByteLength(current) <= maxBytes) return current
    }

    if (current.feed?.followUps?.length) {
      const feedAfterProposals = current.feed
      current = fitPrefix(feedAfterProposals.followUps!, maxBytes, (followUps) => ({
        ...current,
        feed: { ...feedAfterProposals, followUps }
      })).payload
      if (utf8ByteLength(current) <= maxBytes) return current
    }

    if (current.feed?.inProgress?.length) {
      const feedAfterFollowUps = current.feed
      current = fitPrefix(feedAfterFollowUps.inProgress!, maxBytes, (inProgress) => ({
        ...current,
        feed: { ...feedAfterFollowUps, inProgress }
      })).payload
      if (utf8ByteLength(current) <= maxBytes) return current
    }

    if (current.feed && current.feed.alerts.length) {
      const feedAfterProgress = current.feed
      current = fitPrefix(feedAfterProgress.alerts, maxBytes, (alerts) => ({
        ...current,
        feed: { ...feedAfterProgress, alerts }
      })).payload
      if (utf8ByteLength(current) <= maxBytes) return current
    }
  }

  // Last resort: shed oldest dispatched/dismissed metadata
  const dispatchedEntries = Object.entries(current.dispatched).sort((a, b) => b[1].at - a[1].at)
  current = fitPrefix(dispatchedEntries, maxBytes, (entries) => ({
    ...current,
    dispatched: Object.fromEntries(entries)
  })).payload
  if (utf8ByteLength(current) <= maxBytes) return current

  return fitPrefix(current.dismissed, maxBytes, (dismissed) => ({ ...current, dismissed })).payload
}
