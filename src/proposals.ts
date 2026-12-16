// Universal PMO Proposals Protocol (v1): pure schema validation, fenced-block extraction from
// `[PMO]` bot items (comments newest-first, then description), dual-source discovery (optional
// local file + zero-config native Orca item auto-discovery), and `[PMO]` feed-carrier filtering.
// Browser- and worker-safe (no direct Node built-in imports).
import type { BotItem, PmoAlert, PmoFeed, PmoProposal, PmoProposalCategory } from './protocol'

export const PMO_TITLE_PREFIX = '[PMO]'
export const MAX_PROPOSAL_CANDIDATES = 3
export const MAX_FEED_FILE_BYTES = 512 * 1024

const FENCE_RE = /(`{3,})[ \t]*pmo-proposals[ \t]*\r?\n([\s\S]*?)\r?\n?[ \t]*\1(?=[ \t]*(?:\r?\n|$))/gi

/** True when an item's title carries the `[PMO]` feed marker (case-insensitive). */
export function isPmoFeedItem(item: Pick<BotItem, 'title'>): boolean {
  return item.title.trim().toUpperCase().startsWith(PMO_TITLE_PREFIX)
}

/** True when an open item is eligible for PMO proposals auto-discovery. */
export function isPmoFeedCandidate(item: Pick<BotItem, 'title' | 'hasPmoProposals'>): boolean {
  return isPmoFeedItem(item) || Boolean(item.hasPmoProposals)
}

/**
 * Pure `[PMO]` feed carriers (title starts with `[PMO]` and status is NOT `needs_you`) are hidden
 * from regular Inbox / Lanes triage rows by default so they never clutter everyday tasks.
 */
export function isHiddenPmoCarrier(item: Pick<BotItem, 'title' | 'status'>): boolean {
  return isPmoFeedItem(item) && item.status !== 'needs_you'
}

/** Splits items into regular visible items and hidden `[PMO]` carrier items. */
export function partitionPmoCarriers(items: readonly BotItem[]): { visible: BotItem[]; hiddenCarriers: BotItem[] } {
  const visible: BotItem[] = []
  const hiddenCarriers: BotItem[] = []
  for (const item of items) {
    if (isHiddenPmoCarrier(item)) hiddenCarriers.push(item)
    else visible.push(item)
  }
  return { visible, hiddenCarriers }
}

/** Extracts the latest fenced ```` ```pmo-proposals\n...\n``` ```` body from Markdown, or null. */
export function extractPmoProposalsBlock(markdown: string): string | null {
  if (!markdown) return null
  FENCE_RE.lastIndex = 0
  let latest: string | null = null
  let match: RegExpExecArray | null
  while ((match = FENCE_RE.exec(markdown)) !== null) {
    const body = match[2]?.trim()
    if (body) latest = body
  }
  return latest
}

const str = (value: unknown): string | null => (typeof value === 'string' && value.trim() ? value.trim() : null)

const VALID_ALERT_LEVELS = new Set<PmoAlert['level']>(['info', 'warn', 'error'])

export type ParsePmoFeedResult = { ok: true; feed: PmoFeed } | { ok: false; error: string }

/** Validates a JSON string or raw object into a `PmoFeed` (version 1). */
export function parsePmoFeed(
  input: unknown,
  meta: { source?: 'file' | 'item'; sourceRef?: string } = {}
): ParsePmoFeedResult {
  let raw: unknown = input
  if (typeof input === 'string') {
    const trimmed = input.trim()
    if (!trimmed) return { ok: false, error: 'Empty PMO proposals payload.' }
    try {
      raw = JSON.parse(trimmed)
    } catch (err) {
      return { ok: false, error: `Invalid PMO proposals JSON: ${err instanceof Error ? err.message : String(err)}` }
    }
  }

  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'PMO proposals payload must be a JSON object.' }
  }

  const obj = raw as Record<string, unknown>
  if (obj.version !== 1) {
    return { ok: false, error: `Unsupported PMO proposals version: ${String(obj.version ?? 'missing')} (expected 1).` }
  }

  const generatedAt = str(obj.generatedAt)
  if (!generatedAt) {
    return { ok: false, error: 'PMO proposals payload requires a non-empty "generatedAt" timestamp string.' }
  }

  const alerts: PmoAlert[] = []
  if (obj.alerts !== undefined) {
    if (!Array.isArray(obj.alerts)) return { ok: false, error: '"alerts" must be an array.' }
    for (const entry of obj.alerts) {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue
      const row = entry as Record<string, unknown>
      const text = str(row.text)
      if (!text) continue
      const level =
        typeof row.level === 'string' && VALID_ALERT_LEVELS.has(row.level as PmoAlert['level'])
          ? (row.level as PmoAlert['level'])
          : 'info'
      alerts.push({ level, text })
    }
  }

  if (!Array.isArray(obj.proposals)) {
    return { ok: false, error: 'PMO proposals payload requires a "proposals" array.' }
  }

  const seenIds = new Set<string>()
  const proposals: PmoProposal[] = []
  for (let i = 0; i < obj.proposals.length; i++) {
    const entry = obj.proposals[i]
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      return { ok: false, error: `Proposal #${i + 1} must be an object.` }
    }
    const row = entry as Record<string, unknown>
    const id = str(row.id)
    const title = str(row.title)
    const bot = str(row.bot)
    const prompt = str(row.prompt)
    if (!id) return { ok: false, error: `Proposal #${i + 1} requires a non-empty "id".` }
    if (!title) return { ok: false, error: `Proposal "${id}" requires a non-empty "title".` }
    if (!bot) return { ok: false, error: `Proposal "${id}" requires a non-empty "bot".` }
    if (!prompt) return { ok: false, error: `Proposal "${id}" requires a non-empty "prompt".` }
    if (seenIds.has(id)) continue
    seenIds.add(id)

    let category: PmoProposalCategory
    if (row.category === 'gpu' || row.category === 'cpu') {
      category = row.category
    } else if (typeof row.usesGpu === 'boolean') {
      category = row.usesGpu ? 'gpu' : 'cpu'
    } else {
      return { ok: false, error: `Proposal "${id}" requires category "gpu" or "cpu".` }
    }

    const usesGpu = typeof row.usesGpu === 'boolean' ? row.usesGpu : category === 'gpu'
    const goal = typeof row.goal === 'string' ? row.goal.trim() : ''
    const eta = typeof row.eta === 'string' ? row.eta.trim() : ''
    const deliverable = typeof row.deliverable === 'string' ? row.deliverable.trim() : ''
    const environment =
      row.environment === null
        ? null
        : typeof row.environment === 'string' && row.environment.trim()
          ? row.environment.trim()
          : undefined

    const proposal: PmoProposal = {
      id,
      category,
      title,
      goal,
      bot,
      usesGpu,
      eta,
      deliverable,
      prompt
    }
    if (environment !== undefined) proposal.environment = environment
    proposals.push(proposal)
  }

  const feed: PmoFeed = {
    version: 1,
    generatedAt,
    alerts,
    proposals
  }
  const windowLabel = str(obj.windowLabel)
  const summary = str(obj.summary)
  if (windowLabel) feed.windowLabel = windowLabel
  if (summary) feed.summary = summary
  if (meta.source) feed.source = meta.source
  if (meta.sourceRef) feed.sourceRef = meta.sourceRef

  return { ok: true, feed }
}

export type RawItemShowForPmo = {
  item?: {
    description?: unknown
  } | null
  events?: {
    kind?: unknown
    at?: unknown
    data?: Record<string, unknown> | null
  }[]
}

/**
 * Extracts and validates the latest fenced ```` ```pmo-proposals ```` JSON block from an
 * `orca bot item show --json` payload: checks comments newest-first, then falls back to item
 * description.
 */
export function extractPmoFeedFromItemShow(
  raw: RawItemShowForPmo,
  sourceRef: string
): { feed: PmoFeed | null; error: string | null } {
  const comments = (raw.events ?? [])
    .filter((event) => event.kind === 'commented' && typeof event.data?.text === 'string')
    .sort((a, b) => (typeof b.at === 'number' ? b.at : 0) - (typeof a.at === 'number' ? a.at : 0))

  let lastError: string | null = null

  for (const comment of comments) {
    const block = extractPmoProposalsBlock(comment.data!.text as string)
    if (!block) continue
    const parsed = parsePmoFeed(block, { source: 'item', sourceRef })
    if (parsed.ok) return { feed: parsed.feed, error: null }
    lastError ??= parsed.error
  }

  const description = typeof raw.item?.description === 'string' ? raw.item.description : ''
  const descBlock = extractPmoProposalsBlock(description)
  if (descBlock) {
    const parsed = parsePmoFeed(descBlock, { source: 'item', sourceRef })
    if (parsed.ok) return { feed: parsed.feed, error: null }
    lastError ??= parsed.error
  }

  return { feed: null, error: lastError }
}

/** Expands a leading `~` or `~/` path segment using the provided home directory. */
export function expandHomePath(filePath: string, homeDir: string): string {
  const trimmed = filePath.trim()
  if (!trimmed) return ''
  if (trimmed === '~') return homeDir
  if (trimmed.startsWith('~/') || trimmed.startsWith('~\\')) {
    const sep = homeDir.endsWith('/') || homeDir.endsWith('\\') ? '' : '/'
    return `${homeDir}${sep}${trimmed.slice(2)}`
  }
  return trimmed
}

function generatedAtMs(feed: PmoFeed): number {
  const parsed = Date.parse(feed.generatedAt)
  return Number.isFinite(parsed) ? parsed : 0
}

export type LoadPmoFeedOptions = {
  feedPath?: string
  homeDir?: string
  readFileText?: (resolvedPath: string) => Promise<string>
  openItems: readonly BotItem[]
  showItemRaw: (item: BotItem) => Promise<RawItemShowForPmo>
}

/**
 * Dual-source PMO proposals discovery:
 * 1. Optional local JSON file (`pmoFeedPath` setting, supports `~` expansion).
 * 2. Zero-config native Orca `[PMO]` item auto-discovery (newest open `[PMO]` item or item with
 *    a `pmo-proposals` block; works automatically across paired remote servers with zero SSH).
 * When both sources produce valid feeds, the newer `generatedAt` wins (ties prefer local file).
 */
export async function loadPmoFeed(
  options: LoadPmoFeedOptions
): Promise<{ feed: PmoFeed | null; error: string | null }> {
  let fileFeed: PmoFeed | null = null
  let fileError: string | null = null

  const rawPath = (options.feedPath ?? '').trim()
  if (rawPath && options.readFileText) {
    const resolved = expandHomePath(rawPath, options.homeDir ?? '')
    try {
      const content = await options.readFileText(resolved)
      const parsed = parsePmoFeed(content, { source: 'file', sourceRef: resolved })
      if (parsed.ok) fileFeed = parsed.feed
      else fileError = parsed.error
    } catch (err) {
      fileError = err instanceof Error ? err.message : String(err)
    }
  }

  let itemFeed: PmoFeed | null = null
  let itemError: string | null = null

  const candidates = options.openItems
    .filter(isPmoFeedCandidate)
    .sort((a, b) => (b.updatedAt ?? b.createdAt) - (a.updatedAt ?? a.createdAt) || b.number - a.number)
    .slice(0, MAX_PROPOSAL_CANDIDATES)

  for (const candidate of candidates) {
    const ref = `${candidate.bot}#${candidate.number}`
    try {
      const rawShow = await options.showItemRaw(candidate)
      const extracted = extractPmoFeedFromItemShow(rawShow, ref)
      if (extracted.feed) {
        itemFeed = extracted.feed
        itemError = null
        break
      }
      if (extracted.error) itemError ??= `${ref}: ${extracted.error}`
    } catch (err) {
      itemError ??= `${ref}: ${err instanceof Error ? err.message : String(err)}`
    }
  }

  if (fileFeed && itemFeed) {
    return {
      feed: generatedAtMs(itemFeed) > generatedAtMs(fileFeed) ? itemFeed : fileFeed,
      error: null
    }
  }
  if (fileFeed) return { feed: fileFeed, error: null }
  if (itemFeed) return { feed: itemFeed, error: null }
  return { feed: null, error: fileError ?? itemError }
}

/** Builds safe argument array for `orca orchestration send` (no shell interpolation). */
export function buildBotSendArgs(params: {
  bot: string
  type: 'handoff' | 'question' | 'status'
  subject: string
  body: string
  itemNumber?: number
  environment?: string | null
  routeMode?: 'environment' | 'on'
}): string[] {
  const args = [
    'orchestration',
    'send',
    '--from',
    'plugin:pmo-kanban',
    '--to',
    `bot:${params.bot}`,
    '--type',
    params.type
  ]
  if (params.itemNumber !== undefined) {
    args.push('--item', String(params.itemNumber))
  }
  args.push('--subject', params.subject, '--body', params.body)
  if (params.environment) {
    if (params.routeMode === 'on') args.push('--on', params.environment)
    else args.push('--environment', params.environment)
  }
  return args
}
