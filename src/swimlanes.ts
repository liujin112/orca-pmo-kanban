// User-configurable workstream swimlanes: schema validation, JSON import/export, bot & keyword
// matching, and graceful auto-grouping by Orca bot groups when custom swimlanes are empty.
import type { BotGroup, BotItem, ItemStatus, SwimlaneConfig } from './protocol'
import { compareDoneItems, compareItems } from './items.ts'
import { language, t } from './i18n.ts'

export type SwimlaneColor = 'blue' | 'emerald' | 'violet' | 'amber' | 'rose' | 'cyan' | 'slate'

export const SWIMLANE_COLORS: readonly SwimlaneColor[] = ['blue', 'emerald', 'violet', 'amber', 'rose', 'cyan', 'slate']

export const UNASSIGNED_LANE_ID = '__unassigned__'

const SAFE_PALETTE = new Set<string>(SWIMLANE_COLORS)
const SAFE_HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i

export function sanitizeLaneColor(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim().toLowerCase()
  if (SAFE_PALETTE.has(trimmed)) return trimmed
  if (SAFE_HEX.test(trimmed)) return trimmed
  return undefined
}

/** Generates a unique kebab-case id from a lane name. */
export function slugifyLaneId(name: string, used: Set<string>): string {
  const base =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'lane'
  let id = base
  let index = 2
  while (used.has(id) || id === UNASSIGNED_LANE_ID) {
    id = `${base}-${index++}`
  }
  used.add(id)
  return id
}

function dedupeStrings(values: readonly string[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of values) {
    const trimmed = raw.trim()
    if (!trimmed) continue
    const key = trimmed.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(trimmed)
  }
  return out
}

export type ValidationResult = { ok: true; lanes: SwimlaneConfig[] } | { ok: false; error: string }

/** Validates an unknown parsed JSON value as a `SwimlaneConfig[]` (or `{ swimlanes: [...] }`). */
export function validateSwimlaneConfigs(input: unknown): ValidationResult {
  const list = Array.isArray(input)
    ? input
    : input && typeof input === 'object' && Array.isArray((input as { swimlanes?: unknown }).swimlanes)
      ? (input as { swimlanes: unknown[] }).swimlanes
      : null
  if (!list) return { ok: false, error: 'Expected a JSON array of swimlane objects.' }

  const usedIds = new Set<string>()
  const lanes: SwimlaneConfig[] = []

  for (let i = 0; i < list.length; i++) {
    const entry = list[i]
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      return { ok: false, error: `Entry #${i + 1} must be an object.` }
    }
    const raw = entry as Record<string, unknown>
    if (typeof raw.name !== 'string' || !raw.name.trim()) {
      return { ok: false, error: `Entry #${i + 1} requires a non-empty string "name".` }
    }
    const name = raw.name.trim()

    let id: string
    if (raw.id === undefined || raw.id === null || raw.id === '') {
      id = slugifyLaneId(name, usedIds)
    } else if (typeof raw.id === 'string' && raw.id.trim()) {
      const candidate = raw.id.trim()
      if (candidate === UNASSIGNED_LANE_ID) {
        return { ok: false, error: `Entry #${i + 1} cannot use reserved id "${UNASSIGNED_LANE_ID}".` }
      }
      id = usedIds.has(candidate) ? slugifyLaneId(candidate, usedIds) : candidate
      usedIds.add(id)
    } else {
      return { ok: false, error: `Entry #${i + 1} has an invalid "id" (expected string).` }
    }

    if (raw.bots !== undefined && (!Array.isArray(raw.bots) || !raw.bots.every((b) => typeof b === 'string'))) {
      return { ok: false, error: `Entry #${i + 1} ("${name}"): "bots" must be an array of strings.` }
    }
    if (
      raw.keywords !== undefined &&
      (!Array.isArray(raw.keywords) || !raw.keywords.every((k) => typeof k === 'string'))
    ) {
      return { ok: false, error: `Entry #${i + 1} ("${name}"): "keywords" must be an array of strings.` }
    }
    if (raw.color !== undefined && typeof raw.color !== 'string') {
      return { ok: false, error: `Entry #${i + 1} ("${name}"): "color" must be a string.` }
    }

    const bots = dedupeStrings((raw.bots as string[] | undefined) ?? [])
    const keywords = dedupeStrings((raw.keywords as string[] | undefined) ?? [])
    const color = sanitizeLaneColor(raw.color)

    const lane: SwimlaneConfig = { id, name, bots }
    if (color) lane.color = color
    if (keywords.length) lane.keywords = keywords
    lanes.push(lane)
  }

  return { ok: true, lanes }
}

/** Parses a raw JSON string into validated swimlanes; empty string cleanly yields `[]`. */
export function parseSwimlanesJson(raw: string): { lanes: SwimlaneConfig[]; error: string | null } {
  const trimmed = raw.trim()
  if (!trimmed) return { lanes: [], error: null }
  let parsed: unknown
  try {
    parsed = JSON.parse(trimmed)
  } catch (err) {
    return { lanes: [], error: err instanceof Error ? err.message : 'Invalid JSON syntax.' }
  }
  const validated = validateSwimlaneConfigs(parsed)
  return validated.ok ? { lanes: validated.lanes, error: null } : { lanes: [], error: validated.error }
}

/** Pretty-prints swimlane configs for export and clipboard copy. */
export function serializeSwimlanes(lanes: readonly SwimlaneConfig[]): string {
  const clean = lanes.map((lane) => {
    const out: SwimlaneConfig = {
      id: lane.id,
      name: lane.name.trim(),
      bots: dedupeStrings(lane.bots)
    }
    const color = sanitizeLaneColor(lane.color)
    if (color) out.color = color
    const keywords = dedupeStrings(lane.keywords ?? [])
    if (keywords.length) out.keywords = keywords
    return out
  })
  return JSON.stringify(clean, null, 2)
}

/**
 * Matches an item to its swimlane:
 * 1. First matching lane whose `bots` contains `item.bot` (case-insensitive).
 * 2. Fallback: first matching lane whose `keywords` match `item.title` or `item.chatTitle` (case-insensitive).
 * 3. Otherwise `null` (placed in the automatic Unassigned lane).
 */
export function matchSwimlane(
  item: Pick<BotItem, 'bot' | 'title' | 'chatTitle'>,
  lanes: readonly SwimlaneConfig[]
): string | null {
  const botKey = item.bot.trim().toLowerCase()
  for (const lane of lanes) {
    if (lane.bots.some((b) => b.trim().toLowerCase() === botKey)) return lane.id
  }
  const haystack = `${item.title}\n${item.chatTitle ?? ''}`.toLowerCase()
  for (const lane of lanes) {
    if (lane.keywords?.some((kw) => kw.trim() && haystack.includes(kw.trim().toLowerCase()))) {
      return lane.id
    }
  }
  return null
}

/**
 * Resolves the active swimlanes list:
 * - When the user has custom swimlanes configured, uses those in order.
 * - When empty (default out-of-the-box state), groups by Orca's native Bot Groups, plus one lane
 *   per ungrouped bot so nothing is hidden or forced into a hardcoded template.
 */
export function resolveEffectiveSwimlanes(
  customLanes: readonly SwimlaneConfig[],
  groups: readonly BotGroup[],
  allBots: readonly string[]
): { mode: 'custom' | 'auto'; lanes: SwimlaneConfig[] } {
  if (customLanes.length > 0) return { mode: 'custom', lanes: [...customLanes] }

  const lanes: SwimlaneConfig[] = []
  const covered = new Set<string>()

  groups.forEach((group, idx) => {
    const members = dedupeStrings(group.members)
    if (!members.length) return
    for (const m of members) covered.add(m.toLowerCase())
    lanes.push({
      id: `group:${group.id}`,
      name: group.name,
      color: SWIMLANE_COLORS[idx % SWIMLANE_COLORS.length],
      bots: members
    })
  })

  const ungrouped = dedupeStrings(allBots)
    .filter((bot) => !covered.has(bot.toLowerCase()))
    .sort((a, b) => a.localeCompare(b, language()))

  ungrouped.forEach((bot, idx) => {
    lanes.push({
      id: `bot:${bot}`,
      name: bot,
      color: SWIMLANE_COLORS[(lanes.length + idx) % SWIMLANE_COLORS.length],
      bots: [bot]
    })
  })

  return { mode: 'auto', lanes }
}

export type SwimlaneBucket = {
  id: string
  name: string
  color: string
  bots: string[]
  isUnassigned: boolean
  byStatus: Record<ItemStatus, BotItem[]>
  counts: {
    needsYou: number
    inProgress: number
    waiting: number
    planned: number
    done: number
    total: number
  }
}

/** Groups open (and optional recent Done) items into swimlanes × status columns. */
export function buildSwimlaneBuckets(
  openItems: readonly BotItem[],
  doneItems: readonly BotItem[],
  lanes: readonly SwimlaneConfig[],
  includeDone: boolean,
  showEmptyLanes = false
): SwimlaneBucket[] {
  const makeBucket = (lane: SwimlaneConfig, isUnassigned = false): SwimlaneBucket => ({
    id: lane.id,
    name: lane.name,
    color: sanitizeLaneColor(lane.color) ?? 'slate',
    bots: lane.bots,
    isUnassigned,
    byStatus: { needs_you: [], in_progress: [], waiting: [], planned: [], done: [] },
    counts: { needsYou: 0, inProgress: 0, waiting: 0, planned: 0, done: 0, total: 0 }
  })

  const ordered = lanes.map((lane) => makeBucket(lane, false))
  const byId = new Map(ordered.map((bucket) => [bucket.id, bucket] as const))
  const unassigned = makeBucket({ id: UNASSIGNED_LANE_ID, name: t().unassignedLane, color: 'slate', bots: [] }, true)

  const place = (item: BotItem) => {
    const matchedId = matchSwimlane(item, lanes)
    const target = (matchedId ? byId.get(matchedId) : undefined) ?? unassigned
    target.byStatus[item.status].push(item)
  }

  for (const item of openItems) place(item)
  if (includeDone) {
    for (const item of doneItems) place(item)
  }

  const finalize = (bucket: SwimlaneBucket): SwimlaneBucket => {
    bucket.byStatus.needs_you.sort(compareItems)
    bucket.byStatus.in_progress.sort(compareItems)
    bucket.byStatus.waiting.sort(compareItems)
    bucket.byStatus.planned.sort(compareItems)
    bucket.byStatus.done.sort(compareDoneItems)
    bucket.counts = {
      needsYou: bucket.byStatus.needs_you.length,
      inProgress: bucket.byStatus.in_progress.length,
      waiting: bucket.byStatus.waiting.length,
      planned: bucket.byStatus.planned.length,
      done: bucket.byStatus.done.length,
      total:
        bucket.byStatus.needs_you.length +
        bucket.byStatus.in_progress.length +
        bucket.byStatus.waiting.length +
        bucket.byStatus.planned.length +
        bucket.byStatus.done.length
    }
    return bucket
  }

  const result = ordered.map(finalize).filter((bucket) => showEmptyLanes || bucket.counts.total > 0)
  const finalUnassigned = finalize(unassigned)
  if (finalUnassigned.counts.total > 0) result.push(finalUnassigned)
  return result
}

export type StoredSwimlanes = {
  lanes: SwimlaneConfig[]
  lastSettingJson?: string
}

/**
 * Reconciles `orca.storage` swimlanes with the `swimlanesJson` plugin setting:
 * - If the setting string changed since last synced, tries to parse it:
 *   - Valid JSON -> applies it (and flags `shouldPersist = true`).
 *   - Invalid JSON -> keeps existing stored lanes and surfaces a non-fatal `settingError`.
 * - Otherwise preserves the stored lanes (including edits made from the UI modal).
 */
export function resolveSwimlanesState(
  stored: unknown,
  settingRaw: unknown
): { lanes: SwimlaneConfig[]; settingError: string | null; shouldPersist: boolean; lastSettingJson: string } {
  const settingStr = typeof settingRaw === 'string' ? settingRaw.trim() : ''

  let storedLanes: SwimlaneConfig[] = []
  let lastSettingJson = ''
  if (Array.isArray(stored)) {
    const validated = validateSwimlaneConfigs(stored)
    if (validated.ok) storedLanes = validated.lanes
  } else if (stored && typeof stored === 'object') {
    const obj = stored as { lanes?: unknown; lastSettingJson?: unknown }
    if (Array.isArray(obj.lanes)) {
      const validated = validateSwimlaneConfigs(obj.lanes)
      if (validated.ok) storedLanes = validated.lanes
    }
    if (typeof obj.lastSettingJson === 'string') lastSettingJson = obj.lastSettingJson
  }

  if (settingStr !== lastSettingJson) {
    if (!settingStr) {
      // Setting was cleared; if it previously drove the lanes, clear to auto mode
      return {
        lanes: lastSettingJson ? [] : storedLanes,
        settingError: null,
        shouldPersist: Boolean(lastSettingJson),
        lastSettingJson: ''
      }
    }
    const parsed = parseSwimlanesJson(settingStr)
    if (parsed.error) {
      return {
        lanes: storedLanes,
        settingError: parsed.error,
        shouldPersist: false,
        lastSettingJson
      }
    }
    return {
      lanes: parsed.lanes,
      settingError: null,
      shouldPersist: true,
      lastSettingJson: settingStr
    }
  }

  return {
    lanes: storedLanes,
    settingError: null,
    shouldPersist: false,
    lastSettingJson
  }
}
