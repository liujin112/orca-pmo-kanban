// What the panel & wide board draw, computed from the board and the person's choices, with no DOM: tested in Node.
import {
  ageLabel,
  applyFilters,
  choices,
  compareDoneItems,
  compareItems,
  groupItems,
  isSnoozed,
  itemKey,
  needsYou,
  STATUSES,
  whenLabel
} from '../items'
import { language, t } from '../i18n'
import { isHiddenPmoCarrier } from '../proposals'
import { buildSwimlaneBuckets, resolveEffectiveSwimlanes, type SwimlaneBucket } from '../swimlanes'
import type {
  Board,
  BotItem,
  DonePayload,
  ItemStatus,
  LinkedPr,
  PrimaryTab,
  SwimlaneConfig,
  ViewMode,
  WideLanesLayout
} from '../protocol'

export { isSnoozed }

/** Rows shown before "Show N more": more for what waits on you, so the folded headers stay near. */
export const ROW_CAP = 6
export const NEEDS_YOU_CAP = 10
export const DEFAULT_OPEN: GroupKey[] = ['needs_you', 'in_progress']

/** From this width on, whatever surface holds the board, statuses stand side by side; below it, one list. */
export const WIDE_PX = 680
/** A board grows no wider than this; a larger frame leaves margins. */
export const MAX_PX = 1800
/** What a finished item needs to be read on one line; Done takes as many columns as fit. */
const DONE_COLUMN_PX = 310
// typical heights, to judge how much of the window the open items leave; the header's counts the space at the bottom
const HEADER_PX = 280
const LANE_PX = 110
const CARD_PX = 130
const ROW_PX = 48

/**
 * How a board spends its window. Open statuses never need more than its width: one list, two columns
 * or four. Recent Done goes under them, several rows across, and gets the height they leave, split
 * between the lanes; a single board in a landscape window has the width to keep it beside them.
 * `lanes`: for each unfolded lane, how many items each open status holds.
 */
export function boardLayout(
  width: number,
  height: number,
  lanes: number[][]
): { columns: 1 | 2 | 4; doneBeside: boolean; doneAcross: number; doneCap: number } {
  const columns = width >= 900 ? 4 : width >= WIDE_PX ? 2 : 1
  const doneBeside = lanes.length === 1 && width >= 1280 && width > height
  const doneAcross = doneBeside || columns === 1 ? 1 : Math.floor(width / DONE_COLUMN_PX)
  const above = lanes.map((counts) => {
    const total = counts.reduce((sum, count) => sum + count, 0)
    const deep = columns === 4 ? Math.max(0, ...counts) : Math.ceil(total / columns)
    return LANE_PX + (doneBeside ? 0 : deep * (columns === 1 ? ROW_PX : CARD_PX))
  })
  const left = above.reduce((rest, used) => rest - used, height - HEADER_PX)
  // in a column of its own a title takes two lines
  const rowPx = doneBeside ? ROW_PX + 16 : ROW_PX
  const rows = Math.max(columns === 1 ? 3 : 2, Math.floor(left / Math.max(1, lanes.length) / rowPx))
  return { columns, doneBeside, doneAcross, doneCap: rows * doneAcross }
}

/** Rows a wide window's list has room for: in each open group, and in Done, several across under them all. */
export function listRoom(width: number, height: number): { open: number; done: number } {
  const open = Math.floor(height / 100)
  // the bars and a few open items take about 560px of a tall window, Done gets the rest
  const rows = Math.max(open, Math.floor((height - 560) / ROW_PX))
  return { open, done: rows * Math.floor(width / DONE_COLUMN_PX) }
}

/**
 * The board with its finished items. The two lists are read apart, so an item can be in both for a while:
 * it is finished if it closed after the open list was read, else it is open again.
 */
export function withDone(open: Board, done: DonePayload | null): Board {
  const finished = done?.doneItems ?? open.doneItems ?? []
  const closed = new Set(finished.filter((item) => (item.closedAt ?? 0) > open.loadedAt).map(itemKey))
  const items = open.items.filter((item) => !closed.has(itemKey(item)))
  const still = new Set(items.map(itemKey))
  return {
    ...open,
    items,
    doneItems: finished.filter((item) => !still.has(itemKey(item))),
    doneWindowDays: done?.doneWindowDays ?? open.doneWindowDays ?? 0
  }
}

/** A status group, or the items set aside until a later day, whatever their status. */
export type GroupKey = ItemStatus | 'snoozed'

export type Choices = {
  /** The bot the list is narrowed to; never set with a group. */
  bot: string | null
  /** The group, by id, whose members' items the list is narrowed to; never set with a bot. */
  group: string | null
  open: GroupKey[]
  uncapped: GroupKey[]
  /** Rows a wide window has room for in a group, when more than the usual caps. */
  roomFor?: { open: number; done: number }
  includeDone?: boolean
  /** Optional free-text search query (matches title, bot, question, waitsOn, or item number). */
  query?: string
  /** When false (default), hides pure `[PMO]` feed carrier items whose status is not `needs_you`. */
  showPmoCarriers?: boolean
}

/** Maps any stored/legacy `ViewMode` into the primary tabs + wide-screen Lanes layout. */
export function resolveTabState(mode: ViewMode): { tab: PrimaryTab; wideLayout: WideLanesLayout } {
  if (mode === 'inbox') return { tab: 'inbox', wideLayout: 'matrix' }
  if (mode === 'overview') return { tab: 'overview', wideLayout: 'matrix' }
  if (mode === 'pmo') return { tab: 'pmo', wideLayout: 'matrix' }
  if (mode === 'kanban') return { tab: 'lanes', wideLayout: 'columns' }
  return { tab: 'lanes', wideLayout: 'matrix' }
}

/** Encodes the active tab + wide layout back into a `.pmoboard`-compatible `ViewMode`. */
export function toBoardDocView(tab: PrimaryTab, wideLayout: WideLanesLayout): ViewMode {
  if (tab === 'inbox') return 'inbox'
  if (tab === 'overview') return 'overview'
  if (tab === 'pmo') return 'pmo'
  return wideLayout === 'columns' ? 'kanban' : 'swimlanes'
}

function matchesQuery(item: BotItem, needle: string): boolean {
  if (!needle) return true
  if (String(item.number) === needle || `#${item.number}` === needle) return true
  return (
    item.title.toLowerCase().includes(needle) ||
    item.bot.toLowerCase().includes(needle) ||
    (item.question?.toLowerCase().includes(needle) ?? false) ||
    (item.waitsOn?.toLowerCase().includes(needle) ?? false)
  )
}

function filterSearch(items: readonly BotItem[], query?: string): BotItem[] {
  const needle = (query ?? '').trim().toLowerCase()
  return needle ? items.filter((item) => matchesQuery(item, needle)) : [...items]
}

/** Flattens a swimlane's items in status priority order for the narrow-sidebar vertical accordion. */
export function laneFlatItems(bucket: SwimlaneBucket, includeDone: boolean): BotItem[] {
  const statuses: ItemStatus[] = includeDone
    ? ['needs_you', 'in_progress', 'waiting', 'planned', 'done']
    : ['needs_you', 'in_progress', 'waiting', 'planned']
  return statuses.flatMap((status) => bucket.byStatus[status])
}

export type BotChip = {
  name: string
  avatar: string | null
  needsYou: number
  open: number
  /** Agents of this bot running right now, its own chat included. */
  running: number
}

/** A group's tile: its members' faces, in the group's order, and what their items add up to. */
export type GroupChip = {
  id: string
  name: string
  members: { name: string; avatar: string | null }[]
  needsYou: number
  open: number
}

export type GroupView = {
  status: GroupKey
  label: string
  count: number
  open: boolean
  rows: BotItem[]
  hidden: number
  /** Unfolded past its cap, so "Show less" can fold it back. */
  canCollapse: boolean
}

export type View = {
  headline: string | null
  since: string | null
  bots: BotChip[]
  bot: string | null
  teams: GroupChip[]
  /** The group the list is narrowed to, by id. */
  team: string | null
  groups: GroupView[]
  empty: 'none' | 'filtered' | null
  /** Number of pure `[PMO]` feed carrier items currently hidden from triage rows. */
  hiddenPmoCount: number
}

/** Every bot name known to the board, including bots with zero open items. */
export function allDiscoveredBots(board: Board): string[] {
  const names = [
    ...(board.allBots ?? []),
    ...board.items.map((item) => item.bot),
    ...(board.doneItems ?? []).map((item) => item.bot),
    ...board.groups.flatMap((group) => group.members),
    ...Object.keys(board.avatars)
  ]
  return choices(names)
}

/** The bots in the strip: those with something waiting on you first, then those at work, then by name. */
function botChips(board: Board): BotChip[] {
  const workers = board.health?.workers ?? []
  return choices([
    ...board.items.map((item) => item.bot),
    ...(board.doneItems ?? []).map((item) => item.bot),
    ...workers.map((worker) => worker.bot)
  ])
    .map((name) => {
      const own = board.items.filter((item) => item.bot === name)
      return {
        name,
        avatar: board.avatars[name] ?? null,
        needsYou: waitsOnYou(own, board.loadedAt),
        open: own.length,
        running: workers.filter((worker) => worker.bot === name).length
      }
    })
    .sort(
      (a, b) =>
        b.needsYou - a.needsYou ||
        Number(b.running > 0) - Number(a.running > 0) ||
        a.name.localeCompare(b.name, language())
    )
}

const waitsOnYou = (items: readonly BotItem[], now: number) =>
  items.filter((item) => item.status === 'needs_you' && !isSnoozed(item, now)).length

/** The groups in the strip, in the sidebar's order: those whose members hold an open or recent done item. */
function groupChips(board: Board): GroupChip[] {
  const doneItems = board.doneItems ?? []
  return board.groups.flatMap((group) => {
    const own = board.items.filter((item) => group.members.includes(item.bot))
    const ownDone = doneItems.filter((item) => group.members.includes(item.bot))
    if (!own.length && !ownDone.length) return []
    return [
      {
        id: group.id,
        name: group.name,
        members: group.members.map((name) => ({ name, avatar: board.avatars[name] ?? null })),
        needsYou: waitsOnYou(own, board.loadedAt),
        open: own.length
      }
    ]
  })
}

function scopedBots(board: Board, bot: string | null, group: string | null): string[] | null {
  if (bot !== null) return [bot]
  if (group !== null) {
    const found = board.groups.find((entry) => entry.id === group)
    if (found) return found.members
  }
  return null
}

export function buildView(board: Board, chosen: Choices): View {
  const hideCarriers = !chosen.showPmoCarriers
  const hiddenPmoCount = hideCarriers ? board.items.filter(isHiddenPmoCarrier).length : 0
  const baseOpen = hideCarriers ? board.items.filter((item) => !isHiddenPmoCarrier(item)) : board.items
  const effectiveBoard: Board = hideCarriers ? { ...board, items: baseOpen } : board
  const bots = botChips(effectiveBoard)
  const teams = groupChips(effectiveBoard)
  // a stored choice whose bot or group left the board falls back to all, instead of hiding everything
  const bot = chosen.bot !== null && bots.some((chip) => chip.name === chosen.bot) ? chosen.bot : null
  const chosenTeam = bot === null ? teams.find((chip) => chip.id === chosen.group) : undefined
  const team = chosenTeam?.id ?? null
  const now = board.loadedAt
  const filterBots = bot !== null ? [bot] : chosenTeam ? chosenTeam.members.map((member) => member.name) : null
  const filtered = filterSearch(applyFilters(baseOpen, { bots: filterBots }), chosen.query)
  const shown = filtered.filter((item) => !isSnoozed(item, now))
  const snoozed = filtered
    .filter((item) => isSnoozed(item, now))
    .sort((a, b) => (a.snoozedUntil ?? 0) - (b.snoozedUntil ?? 0) || a.number - b.number)
  const doneWindowDays = board.doneWindowDays ?? 0
  const filteredDone =
    chosen.includeDone && doneWindowDays > 0
      ? filterSearch(applyFilters(board.doneItems ?? [], { bots: filterBots }), chosen.query).sort(compareDoneItems)
      : []

  const { count, oldestAt } = needsYou(shown)
  const waitingBots = new Set(shown.filter((item) => item.status === 'needs_you').map((item) => item.bot)).size
  const sections: { status: GroupKey; label: string; items: BotItem[] }[] = [
    ...groupItems(shown),
    ...(snoozed.length ? [{ status: 'snoozed' as const, label: t().snoozedGroup, items: snoozed }] : []),
    ...(filteredDone.length
      ? [{ status: 'done' as const, label: t().doneWindow(doneWindowDays), items: filteredDone }]
      : [])
  ]
  const groups = sections.map((group) => {
    const uncapped = chosen.uncapped.includes(group.status)
    const room = chosen.roomFor?.[group.status === 'done' ? 'done' : 'open'] ?? 0
    const cap = Math.max(group.status === 'needs_you' ? NEEDS_YOU_CAP : ROW_CAP, room)
    const rows = uncapped ? group.items : group.items.slice(0, cap)
    return {
      status: group.status,
      label: group.label,
      count: group.items.length,
      open: chosen.open.includes(group.status),
      rows,
      hidden: group.items.length - rows.length,
      canCollapse: uncapped && group.items.length > cap
    }
  })
  const strings = t()
  const everyBot = `${strings.needYou(count)}${waitingBots > 1 ? strings.acrossBots(waitingBots) : ''}`
  return {
    headline:
      count === 0
        ? null
        : bot !== null
          ? strings.forBot(bot, strings.needYou(count))
          : chosenTeam
            ? strings.forBot(chosenTeam.name, everyBot)
            : everyBot,
    since:
      oldestAt === null
        ? null
        : now - oldestAt < 7 * 86_400_000
          ? strings.oldestFor(ageLabel(oldestAt, now))
          : strings.oldestSince(whenLabel(oldestAt, now)),
    bots,
    bot,
    teams,
    team,
    groups,
    empty: groups.length ? null : baseOpen.length || (board.doneItems?.length ?? 0) ? 'filtered' : 'none',
    hiddenPmoCount
  }
}

export type KanbanColumn = {
  status: ItemStatus
  label: string
  items: BotItem[]
}

export type KanbanView = {
  columns: KanbanColumn[]
  snoozed: BotItem[]
  doneCount: number
}

/** Builds status columns for Kanban view (with optional Done window column). */
export function buildKanbanView(
  board: Board,
  scope: { bot: string | null; group: string | null; query?: string; showPmoCarriers?: boolean },
  includeDone: boolean
): KanbanView {
  const filterBots = scopedBots(board, scope.bot, scope.group)
  const baseOpen = scope.showPmoCarriers ? board.items : board.items.filter((item) => !isHiddenPmoCarrier(item))
  const filteredOpen = filterSearch(applyFilters(baseOpen, { bots: filterBots }), scope.query)
  const now = board.loadedAt
  const active = filteredOpen.filter((item) => !isSnoozed(item, now))
  const snoozed = filteredOpen
    .filter((item) => isSnoozed(item, now))
    .sort((a, b) => (a.snoozedUntil ?? 0) - (b.snoozedUntil ?? 0) || a.number - b.number)
  const doneWindowDays = board.doneWindowDays ?? 0
  const filteredDone = filterSearch(applyFilters(board.doneItems ?? [], { bots: filterBots }), scope.query).sort(
    compareDoneItems
  )

  const columns: KanbanColumn[] = STATUSES.map((status) => ({
    status,
    label: t().status[status],
    items: active.filter((item) => item.status === status).sort(compareItems)
  }))

  if (includeDone && doneWindowDays > 0) {
    columns.push({
      status: 'done',
      label: t().doneWindow(doneWindowDays),
      items: filteredDone
    })
  }

  return { columns, snoozed, doneCount: filteredDone.length }
}

export type SwimlanesView = {
  mode: 'custom' | 'auto'
  lanes: SwimlaneBucket[]
  snoozed: BotItem[]
  doneCount: number
  statuses: ItemStatus[]
}

/** Builds workstream swimlanes × statuses view. */
export function buildSwimlanesView(
  board: Board,
  scope: { bot: string | null; group: string | null; query?: string; showPmoCarriers?: boolean },
  customLanes: readonly SwimlaneConfig[],
  includeDone: boolean
): SwimlanesView {
  const filterBots = scopedBots(board, scope.bot, scope.group)
  const baseOpen = scope.showPmoCarriers ? board.items : board.items.filter((item) => !isHiddenPmoCarrier(item))
  const filteredOpen = filterSearch(applyFilters(baseOpen, { bots: filterBots }), scope.query)
  const now = board.loadedAt
  const active = filteredOpen.filter((item) => !isSnoozed(item, now))
  const snoozed = filteredOpen
    .filter((item) => isSnoozed(item, now))
    .sort((a, b) => (a.snoozedUntil ?? 0) - (b.snoozedUntil ?? 0) || a.number - b.number)
  const doneWindowDays = board.doneWindowDays ?? 0
  const filteredDone = filterSearch(applyFilters(board.doneItems ?? [], { bots: filterBots }), scope.query).sort(
    compareDoneItems
  )
  const showDone = includeDone && doneWindowDays > 0

  const effective = resolveEffectiveSwimlanes(customLanes, board.groups, allDiscoveredBots(board))
  // Keep user-configured empty lanes visible when no bot/group/search filter is narrowing the board
  const hasSearch = Boolean((scope.query ?? '').trim())
  const showEmptyLanes = effective.mode === 'custom' && filterBots === null && !hasSearch
  const lanes = buildSwimlaneBuckets(active, filteredDone, effective.lanes, showDone, showEmptyLanes)
  const statuses: ItemStatus[] = showDone ? [...STATUSES, 'done'] : [...STATUSES]

  return {
    mode: effective.mode,
    lanes,
    snoozed,
    doneCount: filteredDone.length,
    statuses
  }
}

/** What a row says it waits on: the bot's question, else its waits-on note. */
export function askOf(item: BotItem): string | null {
  return item.question ?? (item.waitsOn ? t().waitsOn(item.waitsOn) : null)
}

export const moreLabel = (hidden: number) => t().more(hidden)

/** What a linked pull request needs, worst first: `rank` orders them, `tone` colours the chip. */
export function prSummary(pr: LinkedPr): { label: string; tone: '' | 'danger' | 'success' | 'muted'; rank: number } {
  const labels = t().pr
  if (pr.state === 'open' && pr.checks === 'failure') return { label: labels.failing, tone: 'danger', rank: 0 }
  if (pr.state === 'open' && pr.checks === 'pending') return { label: labels.running, tone: '', rank: 1 }
  if (pr.state === 'open')
    return { label: pr.checks === 'success' ? labels.passed : labels.open, tone: 'success', rank: 2 }
  if (pr.state === 'draft') return { label: labels.draft, tone: '', rank: 3 }
  if (pr.state === null) return { label: `#${pr.number}`, tone: '', rank: 4 }
  return { label: pr.state === 'merged' ? labels.merged : labels.closed, tone: 'muted', rank: 5 }
}

const MORNING_HOUR = 9

function morning(from: number, days: number): number {
  const date = new Date(from)
  date.setDate(date.getDate() + days)
  date.setHours(MORNING_HOUR, 0, 0, 0)
  return date.getTime()
}

/** Tomorrow, next Monday and a week from now, each at nine in the morning, local time. */
export function snoozeChoices(now: number): { label: string; until: number; name: string; when: string }[] {
  const weekday = new Date(now).getDay()
  const toMonday = (8 - weekday) % 7 || 7
  const strings = t().snooze
  const choices = [
    { label: strings.tomorrow, until: morning(now, 1) },
    { label: strings.monday, until: morning(now, toMonday) },
    { label: strings.week, until: morning(now, 7) }
  ]
  // on a Sunday Monday is tomorrow, on a Monday it is a week out: the first name of a day wins
  return choices
    .filter((choice, index) => choices.findIndex((other) => other.until === choice.until) === index)
    .map((choice) => ({ ...choice, name: strings.name(choice.until), when: strings.when(choice.until) }))
}
