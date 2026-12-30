// PMO Kanban UI. The sidebar panel and the `.pmoboard` tab run the same component, and the size of the
// frame alone picks the layout: one list below 680px, status columns that all fit the width above it.
// Includes Inbox triage, collapsible vertical Swimlane accordion (narrow) / Kanban & Matrix (wide),
// dedicated PMO Proposals tab with 4-second undo dispatch, Micro Health Pill, and reliable
// single/multi-question Needs-you replies across local and paired remote Orca servers.
import { html, useEffect, useMemo, useRef, useState } from '../vendor/preact.mjs'
import { ALL_STATUSES, compareItems, STATUSES, targetOf, whenLabel } from '../items'
import { t } from '../i18n'
import { matchSwimlane, resolveSwimlanesState, type StoredSwimlanes, type SwimlaneBucket } from '../swimlanes'
import type {
  Board,
  BotItem,
  DonePayload,
  FocusRequest,
  ItemDetail,
  ItemStatus,
  LinkedPr,
  PmoProposal,
  PrimaryTab,
  ProposalsPayload,
  SwimlaneConfig,
  ViewMode,
  WideLanesLayout,
  WorkspaceHealth
} from '../protocol'
import { plainText } from '../detail'
import { countActivePmoItems, isHiddenPmoCarrier } from '../proposals'
import { createUndoQueue, itemKey, UNDO_MS, type DeliveryState, type QueueEntry } from './answer-queue'
import { OverviewView } from './overview'
import { HealthStrip } from './health-strip'
import { parseInline, parseMarkdown, type Inline } from './markdown'
import { Glide, restTop, settle } from './motion'
import { PmoView, PmoWideBar } from './pmo-view'
import { SwimlaneModal } from './swimlane-modal'
import {
  allDiscoveredBots,
  askOf,
  boardLayout,
  buildKanbanView,
  buildSwimlanesView,
  buildView,
  DEFAULT_OPEN,
  isSnoozed,
  laneFlatItems,
  listRoom,
  MAX_PX,
  moreLabel,
  prSummary,
  resolveTabState,
  snoozeChoices,
  toBoardDocView,
  WIDE_PX,
  withDone,
  type BotChip,
  type Choices,
  type GroupChip,
  type GroupKey,
  type GroupView
} from './view'

/** Panels rely on worker pushes; returning to a stale panel triggers one light refresh. */
const STALE_RETURN_REFRESH_MS = 60_000
/** While on screen: relative ages move on, and the worker hears that somebody is still looking. */
const VISIBLE_TICK_MS = 60_000
const SEEN_KEY = 'pmo:seen'
const SWIMLANES_KEY = 'pmo:swimlanes'
const UI_STATE_KEY = 'pmo:uiState'
/** The replies a question lists before it points to the chat for the rest. */
const MAX_REPLIES = 5
function shownReplies<Reply extends { recommended: boolean }>(replies: Reply[]): Reply[] {
  return [...replies.filter((reply) => reply.recommended), ...replies.filter((reply) => !reply.recommended)].slice(
    0,
    MAX_REPLIES
  )
}
const LESS_MOTION = '(prefers-reduced-motion: reduce)'
const FIRST_READ_RETRIES = 2
const RETRY_AFTER_MS = 1_500
const NON_RETRYABLE_ERROR = /more than 1 mib|too_large|too large|invalid_request|unknown_method|not_permitted/i

const PATHS = {
  refresh: [
    'M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8',
    'M21 3v5h-5',
    'M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16',
    'M8 16H3v5'
  ],
  chevron: ['m9 18 6-6-6-6'],
  sliders: ['M4 21v-7', 'M4 10V3', 'M12 21v-9', 'M12 8V3', 'M20 21v-5', 'M20 12V3', 'M1 14h6', 'M9 8h6', 'M17 16h6'],
  maximize: ['M15 3h6v6', 'M9 21H3v-6', 'M21 3l-7 7', 'M3 21l7-7'],
  clock: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z', 'M12 7v5l3 2'],
  still: ['M11 5h9a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z'],
  motion: ['M11 5h9a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z', 'M2 8h3', 'M1 12h4', 'M2 16h3'],
  check: ['M20 6 9 17l-5-5'],
  star: [
    'M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.123 2.123 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.123 2.123 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.122 2.122 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.122 2.122 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.122 2.122 0 0 0 1.597-1.16z'
  ],
  pr: [
    'M21 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
    'M9 6a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
    'M13 6h3a2 2 0 0 1 2 2v7',
    'M6 9v12'
  ],
  prDraft: [
    'M21 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
    'M9 6a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
    'M18 6V5',
    'M18 11v-1',
    'M6 9v12'
  ],
  prMerged: ['M21 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z', 'M9 6a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z', 'M6 21V9a9 9 0 0 0 9 9'],
  prClosed: [
    'M21 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
    'M9 6a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
    'M6 9v12',
    'm21 3-6 6',
    'm21 9-6-6',
    'M18 11.5V15'
  ],
  cross: ['M18 6 6 18', 'm6 6 12 12'],
  chat: [
    'M22 17a2 2 0 0 1-2 2H6.828a2 2 0 0 0-1.414.586l-2.202 2.202A.71.71 0 0 1 2 21.286V5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2z'
  ]
} as const

function Icon({ name, size = 14, spin = false }: { name: keyof typeof PATHS; size?: number; spin?: boolean }) {
  return html`<svg
    class=${`icon${spin ? ' spin' : ''}`}
    width=${size}
    height=${size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="2"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    ${PATHS[name].map((d) => html`<path d=${d} />`)}
  </svg>`
}

/** Linear-style status rings: needs you amber dot, in progress half, waiting quarter, planned dashed, done green check. */
function StatusRing({ status, size = 14 }: { status: GroupKey; size?: number }) {
  if (status === 'snoozed')
    return html`<svg class="icon" width=${size} height=${size} viewBox="0 0 14 14" aria-hidden="true">
      <circle cx="7" cy="7" r="5.5" fill="none" stroke="var(--waiting)" stroke-width="1.5" />
      <path d="M7 4.2V7l1.9 1.2" fill="none" stroke="var(--waiting)" stroke-width="1.3" stroke-linecap="round" />
    </svg>`
  if (status === 'done')
    return html`<svg class="icon" width=${size} height=${size} viewBox="0 0 14 14" aria-hidden="true">
      <circle cx="7" cy="7" r="5.5" fill="none" stroke="var(--success)" stroke-width="1.5" />
      <path
        d="M4.5 7.2 6.2 8.9 9.6 5.4"
        fill="none"
        stroke="var(--success)"
        stroke-width="1.5"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    </svg>`
  const color = {
    needs_you: 'var(--needs)',
    in_progress: 'var(--progress)',
    waiting: 'var(--waiting)',
    planned: 'var(--waiting)'
  }[status]
  return html`<svg class="icon" width=${size} height=${size} viewBox="0 0 14 14" aria-hidden="true">
    <circle
      cx="7"
      cy="7"
      r="5.5"
      fill="none"
      stroke=${color}
      stroke-width="1.5"
      stroke-dasharray=${status === 'planned' ? '2 1.6' : 'none'}
    />
    ${status === 'needs_you' ? html`<circle cx="7" cy="7" r="2.6" fill=${color} />` : null}
    ${status === 'in_progress' ? html`<path d="M7 3.5 A3.5 3.5 0 0 1 7 10.5 Z" fill=${color} />` : null}
    ${status === 'waiting' ? html`<path d="M7 7 L7 3.5 A3.5 3.5 0 0 1 10.5 7 Z" fill=${color} />` : null}
  </svg>`
}

type StatusCount = { status: ItemStatus; label: string; count: number | string }

/** How many items stand in each status, zeros included: in words for the board, rings and numbers for a lane. */
function StatusCounts({ counts, words = false }: { counts: StatusCount[]; words?: boolean }) {
  return html`<span class=${words ? 'status-totals tabular' : 'status-counts tabular'}>
    ${counts.map(
      ({ status, label, count }) =>
        html`<span class=${`status-count${count ? '' : ' none'}`} title=${`${label} ${count}`}>
          <${StatusRing} status=${status} size=${words ? 14 : 12} />
          <span class=${words ? 'status-word' : 'visually-hidden'}>${label}</span>
          <b>${count}</b>
        </span>`
    )}
  </span>`
}

function Avatar({ name, src, size }: { name: string; src: string | null; size: number }) {
  if (src)
    return html`<img
      class="avatar"
      src=${src}
      alt=""
      width=${size}
      height=${size}
      style=${`width:${size}px;height:${size}px`}
    />`
  const initials = name
    .split(/[\s_-]+/)
    .filter((word) => /^[\p{L}\p{N}]/u.test(word))
    .map((word) => word[0])
    .join('')
    .slice(0, 2)
    .toUpperCase()
  return html`<span class="avatar fallback" style=${`width:${size}px;height:${size}px`} aria-hidden="true"
    >${initials || name.slice(0, 2).toUpperCase()}</span
  >`
}

const FACE_SPOTS: Record<1 | 2 | 3, { x: number; y: number; size: number }[]> = {
  1: [{ x: 2, y: 2, size: 24 }],
  2: [
    { x: 10, y: 10, size: 18 },
    { x: 0, y: 0, size: 18 }
  ],
  3: [
    { x: 12, y: 12, size: 16 },
    { x: 0, y: 12, size: 16 },
    { x: 6, y: 0, size: 16 }
  ]
}
const FACE_SLOT = 28
const FACE_GAP = 1.5

function GroupFaces({ members, size }: { members: GroupChip['members']; size: number }) {
  const scale = size / FACE_SLOT
  const [first, second, ...rest] = members
  const shown = second ? [second, first!, ...(rest.length > 1 ? [null] : rest)] : members
  const spots = FACE_SPOTS[Math.min(shown.length, 3) as 1 | 2 | 3].map((spot) => ({
    x: spot.x * scale,
    y: spot.y * scale,
    size: spot.size * scale
  }))
  return html`<span class="faces" style=${`width:${size}px;height:${size}px`} aria-hidden="true">
    ${shown.map((member, index) => {
      const spot = spots[index]!
      const cuts = spots.slice(index + 1).map((above) => {
        const cx = above.x + above.size / 2 - spot.x
        const cy = above.y + above.size / 2 - spot.y
        const r = above.size / 2 + FACE_GAP
        return `radial-gradient(circle at ${cx}px ${cy}px, transparent ${r}px, #000 ${r + 0.5}px)`
      })
      const mask = cuts.length ? `-webkit-mask-image:${cuts.join(',')};mask-image:${cuts.join(',')};` : ''
      const place = `left:${spot.x}px;top:${spot.y}px;width:${spot.size}px;height:${spot.size}px;${mask}`
      if (member === null)
        return html`<span class="face more" style=${`${place}font-size:${Math.round(spot.size * 0.5)}px`}
          >+${members.length - 2}</span
        >`
      return member.avatar
        ? html`<img class="face" src=${member.avatar} alt="" style=${place} />`
        : html`<span class="face more" style=${`${place}font-size:${Math.round(spot.size * 0.5)}px`}
            >${member.name.charAt(0).toUpperCase()}</span
          >`
    })}
  </span>`
}

type Scope = Pick<Choices, 'bot' | 'group'>
const EVERY_BOT: Scope = { bot: null, group: null }

function BotStrip({
  bots,
  teams,
  current,
  onPick
}: {
  bots: BotChip[]
  teams: GroupChip[]
  current: Scope
  onPick: (scope: Scope) => void
}) {
  const strings = t().panel
  const count = (needsYou: number) =>
    needsYou ? html`<span class="count" aria-hidden="true">${needsYou}</span>` : null
  const strip = useRef<HTMLDivElement>(null)
  const [hidden, setHidden] = useState({ start: false, end: false })
  const measure = () => {
    const el = strip.current
    if (!el) return
    const start = el.scrollLeft > 1
    const end = el.scrollLeft + el.clientWidth < el.scrollWidth - 1
    setHidden((was) => (was.start === start && was.end === end ? was : { start, end }))
  }
  useEffect(measure)
  useEffect(() => {
    const observer = new ResizeObserver(measure)
    if (strip.current) observer.observe(strip.current)
    return () => observer.disconnect()
  }, [])
  const onWheel = (event: WheelEvent) => {
    const el = strip.current
    if (!el || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return
    const before = el.scrollLeft
    el.scrollLeft += event.deltaY
    if (el.scrollLeft !== before) event.preventDefault()
  }
  const fades = [hidden.start ? 'fade-start' : '', hidden.end ? 'fade-end' : ''].join(' ').trim()
  return html`<div
    ref=${strip}
    class=${`bots ${fades}`.trim()}
    role="group"
    aria-label=${strings.filterByBot}
    onScroll=${measure}
    onWheel=${onWheel}
  >
    <button
      class="bot all"
      aria-pressed=${current.bot === null && current.group === null}
      onClick=${() => onPick(EVERY_BOT)}
    >
      ${strings.all}
    </button>
    ${teams.map(
      (team) =>
        html`<button
          class="bot"
          aria-pressed=${current.group === team.id}
          title=${strings.groupTitle(
            team.name,
            team.members.map((member) => member.name),
            team.needsYou,
            team.open
          )}
          aria-label=${strings.groupLabel(
            team.name,
            team.members.map((member) => member.name),
            team.needsYou
          )}
          onClick=${() => onPick(current.group === team.id ? EVERY_BOT : { bot: null, group: team.id })}
        >
          <${GroupFaces} members=${team.members} size=${22} />
          <span class="bot-name">${team.name}</span>
          ${count(team.needsYou)}
        </button>`
    )}
    ${teams.length && bots.length ? html`<span class="strip-divider" aria-hidden="true"></span>` : null}
    ${bots.map((bot) => {
      const live = bot.running ? ` · ${strings.health.working(bot.running)}` : ''
      return html`<button
        class="bot"
        aria-pressed=${current.bot === bot.name}
        title=${strings.botTitle(bot.name, bot.needsYou, bot.open) + live}
        aria-label=${strings.botLabel(bot.name, bot.needsYou) + live}
        onClick=${() => onPick(current.bot === bot.name ? EVERY_BOT : { bot: bot.name, group: null })}
      >
        <span class=${`bot-face${live ? ' live' : ''}`}
          ><${Avatar} name=${bot.name} src=${bot.avatar} size=${22}
        /></span>
        <span class="bot-name">${bot.name}</span>
        ${count(bot.needsYou)}
      </button>`
    })}
  </div>`
}

type DetailState =
  | { status: 'loading' }
  /** `questionId`: the question the item asked when this was read. */
  | { status: 'ready'; detail: ItemDetail; questionId: string | null }
  | { status: 'failed'; reason: string }

/** A reply being written and the folds of a card outlive its remount: another column, another layout, closed and reopened. */
const kept = new Map<string, unknown>()
function useKept<T>(key: string, initial: () => T): [T, (next: T | ((was: T) => T)) => void] {
  const [value, setValue] = useState<T>(() => (kept.has(key) ? (kept.get(key) as T) : initial()))
  kept.set(key, value)
  return [value, setValue]
}

const LONG_DESCRIPTION = 480
const HISTORY_SHOWN = 5

function InlineText({ parts }: { parts: Inline[] }) {
  return parts.map((part) =>
    part.kind === 'strong'
      ? html`<strong>${part.text}</strong>`
      : part.kind === 'em'
        ? html`<em>${part.text}</em>`
        : part.kind === 'code'
          ? html`<code>${part.text}</code>`
          : part.text
  )
}

function Markdown({ source }: { source: string }) {
  return html`<div class="md">
    ${parseMarkdown(source).map((block) => {
      switch (block.kind) {
        case 'heading':
          return html`<p class=${`md-h md-h${Math.min(block.level, 3)}`}><${InlineText} parts=${block.inline} /></p>`
        case 'paragraph':
          return html`<p><${InlineText} parts=${block.inline} /></p>`
        case 'quote':
          return html`<blockquote><${InlineText} parts=${block.inline} /></blockquote>`
        case 'code':
          return html`<pre><code>${block.text}</code></pre>`
        case 'rule':
          return html`<hr />`
        case 'list':
          return block.ordered
            ? html`<ol>
                ${block.items.map((parts) => html`<li><${InlineText} parts=${parts} /></li>`)}
              </ol>`
            : html`<ul>
                ${block.items.map((parts) => html`<li><${InlineText} parts=${parts} /></li>`)}
              </ul>`
      }
    })}
  </div>`
}

function Fold({
  label,
  note,
  open,
  onToggle,
  children
}: {
  label: string
  note?: string
  open: boolean
  onToggle: () => void
  children: unknown
}) {
  return html`<section class="fold">
    <button class="fold-head" aria-expanded=${open} onClick=${onToggle}>
      <span class="chevron"><${Icon} name="chevron" size=${11} /></span>
      <span class="fold-label">${label}</span>
      ${note ? html`<span class="muted tabular">${note}</span>` : null}
    </button>
    ${open ? html`<div class="fold-body">${children}</div>` : null}
  </section>`
}

const PRS_SHOWN = 5
const PR_ICONS = { open: 'pr', draft: 'prDraft', merged: 'prMerged', closed: 'prClosed' } as const

function PullRequests({ prs }: { prs: LinkedPr[] }) {
  const [all, setAll] = useState(false)
  if (!prs.length) return null
  const strings = t().panel
  const repos = new Set(prs.map((pr) => pr.repo))
  const oneRepo = repos.size === 1 ? prs[0]!.repo.split('/').pop()! : null
  const sorted = [...prs].sort((a, b) => prSummary(a).rank - prSummary(b).rank || a.number - b.number)
  const shown = all ? sorted : sorted.slice(0, PRS_SHOWN)
  return html`<section class="prs" aria-label=${strings.linkedPrs}>
    <p class="prs-head">${oneRepo ? strings.prsIn(oneRepo) : strings.prsHead}</p>
    ${shown.map((pr) => {
      const summary = prSummary(pr)
      const where = `${oneRepo ? '' : pr.repo}#${pr.number}`
      const stateLabel = pr.state ? t().pr[pr.state] : strings.prNotRead
      const ci = (pr.state === 'open' || pr.state === 'draft') && (pr.checks === 'success' || pr.checks === 'failure')
      return html`<button
        class="pr"
        title=${[stateLabel, pr.checks ? summary.label : null, pr.repo].filter(Boolean).join(' · ')}
        aria-label=${strings.openPr(`${pr.repo}#${pr.number}`, pr.state ? summary.label : null)}
        onClick=${() => void orca.shell?.openExternal(pr.url)}
      >
        <span class=${`pr-state ${pr.state ?? 'unread'}`}
          ><${Icon} name=${PR_ICONS[pr.state ?? 'open']} size=${14}
        /></span>
        <span class=${`pr-title clamp1${pr.title ? '' : ' muted'}`}>${pr.title ?? strings.prNumber(pr.number)}</span>
        <span class="muted tabular">${pr.title ? where : oneRepo ? '' : pr.repo}</span>
        ${ci ? html`<span class=${`pr-ci ${pr.checks}`}><${Icon} name=${pr.checks === 'success' ? 'check' : 'cross'} size=${12} /></span>` : html`<span></span>`}
      </button>`
    })}
    ${
      sorted.length > PRS_SHOWN
        ? html`<button class="link prs-more" aria-expanded=${all} onClick=${() => setAll(!all)}>
            ${all ? strings.showLess : strings.morePrs(sorted.length - PRS_SHOWN)}
          </button>`
        : null
    }
  </section>`
}

function Snooze({
  item,
  local,
  onSnooze,
  compact = false
}: {
  item: BotItem
  local: boolean
  onSnooze: (until: number | null) => void
  compact?: boolean
}) {
  const [open, setOpen] = useState(false)
  const anchor = useRef<HTMLSpanElement | null>(null)
  const trigger = useRef<HTMLButtonElement | null>(null)
  const now = Date.now()
  const strings = t().panel
  const close = (refocus: boolean) => {
    setOpen(false)
    if (refocus) trigger.current?.focus()
  }
  useEffect(() => {
    if (!open) return
    anchor.current?.querySelector<HTMLButtonElement>('.menu button')?.focus()
    const outside = (event: PointerEvent) => {
      if (!anchor.current?.contains(event.target as Node)) close(false)
    }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [open])
  if (isSnoozed(item, now) && compact) {
    const label = local
      ? strings.snoozedBringBack(dayLabel(item.snoozedUntil!))
      : strings.snoozedInOrca(dayLabel(item.snoozedUntil!))
    return local
      ? html`<button class="icon-button small on" onClick=${() => onSnooze(null)} title=${label} aria-label=${label}>
          <${Icon} name="clock" size=${14} />
        </button>`
      : html`<span class="icon-button small on static" title=${label} role="img" aria-label=${label}
          ><${Icon} name="clock" size=${14}
        /></span>`
  }
  if (isSnoozed(item, now))
    return local
      ? html`<button class="quiet" onClick=${() => onSnooze(null)}>
          <${Icon} name="clock" size=${13} />${strings.snoozedBringBack(dayLabel(item.snoozedUntil!))}
        </button>`
      : html`<span class="quiet static"
          ><${Icon} name="clock" size=${13} />${strings.snoozedInOrca(dayLabel(item.snoozedUntil!))}</span
        >`
  return html`<span
    class="menu-anchor"
    ref=${anchor}
    onKeyDown=${(event: KeyboardEvent) => {
      if (event.key === 'Escape' && open) {
        event.stopPropagation()
        close(true)
      }
    }}
    onFocusOut=${(event: FocusEvent) => {
      if (open && !anchor.current?.contains(event.relatedTarget as Node | null)) close(false)
    }}
  >
    <button
      class=${compact ? 'icon-button small' : 'quiet'}
      ref=${trigger}
      aria-expanded=${open}
      aria-controls=${open ? 'snooze-menu' : undefined}
      aria-label=${compact ? strings.snooze : undefined}
      title=${compact ? strings.snooze : undefined}
      onClick=${() => setOpen(!open)}
    >
      <${Icon} name="clock" size=${compact ? 14 : 13} />${compact ? null : strings.snooze}
    </button>
    ${
      open
        ? html`<span class=${`menu${compact ? ' end' : ''}`} id="snooze-menu" aria-label=${strings.snoozeMenu}>
            ${snoozeChoices(now).map(
              (choice) =>
                html`<button
                  aria-label=${choice.name}
                  onClick=${() => {
                    setOpen(false)
                    onSnooze(choice.until)
                  }}
                >
                  <span>${choice.label[0]!.toUpperCase()}${choice.label.slice(1)}</span>
                  <span class="muted tabular">${choice.when}</span>
                </button>`
            )}
          </span>`
        : null
    }
  </span>`
}

function waitLine(item: BotItem): string {
  const line = t().panel.waitLine
  if (item.status === 'needs_you') return line.needsYou
  if (item.status === 'waiting') return item.answeredAt ? line.answered : line.waiting
  if (item.status === 'in_progress') return line.working
  if (item.status === 'done') return line.done
  return line.planned
}

const dayLabel = (at: number) => t().dayLabel(at)

/** Who holds an item: the bot, with its host when another host has a bot of that name, and its group. */
function holder(item: BotItem, room: string | null): string {
  const host = item.source === 'local' ? t().overview.local : item.source
  const bot = host ? `${item.bot} · ${host}` : item.bot
  return room ? t().panel.inGroup(bot, room) : bot
}

type Answer = { question: string; reply: string }

function Detail({
  id,
  item,
  room,
  state: read,
  openNote,
  quick,
  answers,
  onAnswer,
  onUndo,
  onSendNow,
  onOpenChat,
  folds = [],
  compact = false
}: {
  /** What this detail is about: the item, its question and the last request to show it. */
  id: string
  item: BotItem
  room: string | null
  state: DetailState | undefined
  openNote: string | null
  quick: DeliveryState | undefined
  answers: Answer[] | undefined
  onAnswer: (answers: Answer[]) => void
  onUndo: () => void
  onSendNow: () => void
  onOpenChat: () => void
  folds?: FocusRequest['open']
  compact?: boolean
}) {
  // replies read for an earlier question are never offered under the new one
  const state = read?.status === 'ready' && read.questionId !== item.questionId ? undefined : read
  const strings = t().panel
  const [explained, setExplained] = useKept(`${id} explained`, () => false)
  const clampRef = useRef<HTMLDivElement | null>(null)
  const [clipped, setClipped] = useState(false)
  useEffect(() => {
    const element = clampRef.current
    if (element && !explained) setClipped(element.scrollHeight > element.clientHeight + 1)
  })
  const [descriptionOpen, setDescriptionOpen] = useKept<boolean | null>(`${id} description`, () =>
    folds.includes('detail') ? true : null
  )
  const [historyOpen, setHistoryOpen] = useKept(`${id} history`, () => folds.includes('history'))
  const [historyAll, setHistoryAll] = useKept(`${id} all history`, () => false)
  const now = Date.now()
  const decisions = state?.status === 'ready' ? state.detail.decisions : []
  const given = quick !== undefined && typeof quick === 'string'
  const failed = quick !== undefined && typeof quick !== 'string' ? quick.error : null
  const canAnswer = item.status === 'needs_you' && decisions.length > 0 && !given
  const [held, setHeld] = useKept<Record<number, string>>(`${id} held`, () =>
    Object.fromEntries(
      (answers ?? []).flatMap((answer) => {
        const at = decisions.findIndex((decision) => plainText(decision.question) === answer.question)
        return at >= 0 ? [[at, answer.reply]] : []
      })
    )
  )
  const [typed, setTyped] = useKept<Record<number, string>>(`${id} typed`, () => ({}))
  const [reopened, setReopened] = useKept<number | null>(`${id} reopened`, () => null)
  const replyAt = (index: number): string | undefined => {
    if (given && answers)
      return answers.find((answer) => answer.question === plainText(decisions[index]!.question))?.reply
    return held[index]
  }
  const open = canAnswer ? (reopened ?? decisions.findIndex((_, index) => held[index] === undefined)) : -1
  const openIndex = open >= 0 ? open : null
  const answersOf = (replies: Record<number, string>): Answer[] =>
    decisions.flatMap((decision, index) =>
      replies[index] ? [{ question: plainText(decision.question), reply: replies[index]! }] : []
    )
  const rootRef = useRef<HTMLDivElement | null>(null)
  const [focusNext, setFocusNext] = useState<'open' | 'undo' | null>(null)
  useEffect(() => {
    if (!focusNext) return
    const root = rootRef.current
    const target =
      focusNext === 'undo'
        ? root?.querySelector<HTMLElement>('.pending button')
        : (root?.querySelector<HTMLElement>('.ask-block.open .reply.chosen') ??
          root?.querySelector<HTMLElement>('.ask-block.open button.reply, .ask-block.open input'))
    target?.focus()
    setFocusNext(null)
  })
  function hold(index: number, reply: string): void {
    const next = { ...held, [index]: reply }
    setHeld(next)
    setTyped((all) => ({ ...all, [index]: '' }))
    setReopened(null)
    if (decisions.every((_, at) => next[at] !== undefined)) {
      onAnswer(answersOf(next))
      setFocusNext('undo')
    } else setFocusNext('open')
  }
  function holdOwn(index: number): void {
    const words = typed[index]?.trim()
    const recommended = decisions[index]?.replies.find((reply) => reply.recommended)
    if (words) hold(index, words)
    else if (recommended) hold(index, plainText(recommended.label))
  }
  function change(index: number): void {
    if (quick === 'pending') onUndo()
    setReopened(index)
    setFocusNext('open')
  }
  function undo(): void {
    onUndo()
    setReopened(decisions.every((_, index) => held[index] !== undefined) ? decisions.length - 1 : null)
    setFocusNext('open')
  }
  const ownInput = (index: number, label: string, placeholder: string, className = 'own inline') =>
    html`<input
      class=${className}
      data-own=${index}
      type="text"
      maxlength="1000"
      aria-label=${label}
      placeholder=${placeholder}
      value=${typed[index] ?? ''}
      onInput=${(event: Event) => {
        const value = (event.target as HTMLInputElement).value
        setTyped((all) => ({ ...all, [index]: value }))
      }}
      onKeyDown=${(event: KeyboardEvent) => {
        if (event.key !== 'Enter' || event.isComposing) return
        event.preventDefault()
        holdOwn(index)
      }}
    />`
  const latestAsk = useRef({ decisions, openIndex, hold })
  latestAsk.current = { decisions, openIndex, hold }
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const { decisions: asked, openIndex: at, hold: answer } = latestAsk.current
      const target = event.target as HTMLElement
      if (at === null || event.defaultPrevented || event.repeat) return
      if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey || !/^[1-9]$/.test(event.key)) return
      if (target.closest('input, textarea, select, [role="menu"], [role="dialog"]')) return
      const digit = Number(event.key)
      const replies = shownReplies(asked[at]!.replies)
      if (!replies.length) return
      if (digit <= replies.length) answer(at, plainText(replies[digit - 1]!.label))
      else if (digit === replies.length + 1)
        rootRef.current?.querySelector<HTMLInputElement>(`input[data-own="${at}"]`)?.focus()
      else return
      event.preventDefault()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])
  const heldCount = Object.keys(held).length
  const pendingLabel = (answers ?? []).map((answer) => answer.reply).join(', ')
  const leaves = (answers?.length ?? 0) > 1 ? strings.answersLeave : strings.answerLeaves(pendingLabel)
  const submit =
    quick === 'pending'
      ? html`<div class="pending">
          <span>${leaves}</span>
          <div class="pending-btns">
            <button class="answer compact" onClick=${undo} aria-label=${strings.undoLabel(pendingLabel)}>
              ${strings.undo}
            </button>
            <button class="quiet compact" onClick=${onSendNow}>${strings.sendNow}</button>
          </div>
        </div>`
      : quick === 'sending'
        ? html`<p class="pending" role="status">${strings.sending}</p>`
        : failed && canAnswer && heldCount
          ? html`<div class="actions">
              <button class="answer compact" onClick=${() => onAnswer(answersOf(held))}>${strings.sendAgain}</button>
              ${
                item.chatId
                  ? html`<button class="quiet compact" onClick=${onOpenChat}>
                      <${Icon} name="chat" size=${12} />${strings.openChat}
                    </button>`
                  : null
              }
            </div>`
          : canAnswer && decisions.length > 1 && heldCount > 0 && openIndex !== null && reopened === null
            ? html`<button class="quiet compact" onClick=${() => onAnswer(answersOf(held))}>${strings.sendNow}</button>`
            : null
  const actions = submit ? html`<div class="actions">${submit}</div>` : null
  const note = openNote ? html`<p class="note error" role="status">${openNote}</p>` : null
  const sentNote =
    quick === 'sent'
      ? html`<p class="sent"><${Icon} name="check" size=${12} />${strings.sentTo(item.bot)}</p>`
      : failed
        ? html`<div class="answer-error-box" role="alert">
            <p class="note error">${strings.answerFailedHint} ${failed}</p>
            ${
              item.chatId && (!canAnswer || !heldCount)
                ? html`<button class="quiet compact" onClick=${onOpenChat}>
                    <${Icon} name="chat" size=${12} />${strings.openChat}
                  </button>`
                : null
            }
          </div>`
        : null
  if (!state || state.status === 'loading')
    return html`<div class=${`detail${compact ? ' card-detail' : ''}`}>
      <div class="skeleton small" role="status" aria-label=${strings.loadingItem}></div>
      ${actions}${note}
    </div>`
  if (state.status === 'failed')
    return html`<div class=${`detail${compact ? ' card-detail' : ''}`}>
      <p class="note error" role="alert">${strings.unreadableContent(state.reason)}</p>
      ${
        item.chatId
          ? html`<button class="quiet compact" onClick=${onOpenChat}>
              <${Icon} name="chat" size=${12} />${strings.openChat}
            </button>`
          : null
      }
      ${actions}${note}
    </div>`
  const { detail } = state
  const asks = detail.decisions.length > 0
  const longDescription = (detail.description?.length ?? 0) > LONG_DESCRIPTION
  const showDescription = descriptionOpen ?? (!longDescription && !detail.explanation)
  const history = historyAll ? detail.history : detail.history.slice(0, HISTORY_SHOWN)
  return html`<div class=${`detail${compact ? ' card-detail' : ''}`} ref=${rootRef}>
    <p class="visually-hidden" role="status" aria-live="polite">
      ${quick === 'pending' ? leaves : quick === 'sent' ? strings.sentTo(item.bot) : ''}
    </p>
    <section class="decision" aria-label=${asks ? strings.botAsks : strings.itemStands}>
      <p class="who">
        <span class=${`dot ${item.status}`}></span><strong>${holder(item, room)}</strong> ${waitLine(item)}
      </p>
      ${
        asks
          ? detail.decisions.map((decision, index) => {
              const several = detail.decisions.length > 1
              const number = several ? html`<span class="q-n tabular">${index + 1}.</span>` : null
              const reply = replyAt(index)
              const isOpen = index === openIndex
              if (!isOpen && reply !== undefined)
                return html`<div class="answered-line">
                  ${
                    canAnswer || quick === 'pending'
                      ? html`<button class="answered" onClick=${() => change(index)} title=${strings.change}>
                          <${Icon} name="check" size=${13} />
                          <span class="aq">${number}${plainText(decision.question)}</span>
                          <span class="ar">${reply}</span>
                          <span class="change">${strings.change}</span>
                        </button>`
                      : html`<p class="answered">
                          <${Icon} name="check" size=${13} />
                          <span class="aq">${number}${plainText(decision.question)}</span>
                          <span class="ar">${reply}</span>
                        </p>`
                  }
                </div>`
              if (!isOpen && (canAnswer || given))
                return html`<p class="upcoming">${number}${plainText(decision.question)}</p>`
              const keyClass = `k tabular${isOpen ? ' key' : ''}`
              const replies = shownReplies(decision.replies)
              return html`<div class=${`ask-block${isOpen ? ' open' : ''}`}>
                <p class="q">${number}<${InlineText} parts=${parseInline(decision.question)} /></p>
                ${
                  replies.length
                    ? html`<ol class="replies" aria-label=${plainText(decision.question)}>
                          ${replies.map((option, at) => {
                            const label = plainText(option.label)
                            const chosen = reply === label
                            const inner = html`<span class=${keyClass} aria-hidden="true">${at + 1}</span>
                              <span class="label" title=${label}>${label}</span>
                              ${
                                option.recommended
                                  ? html`<span
                                      class="star"
                                      role="img"
                                      aria-label=${strings.recommended}
                                      title=${strings.recommended}
                                      ><${Icon} name="star" size=${13}
                                    /></span>`
                                  : null
                              }
                              ${chosen ? html`<span class="picked"><${Icon} name="check" size=${13} /></span>` : null}`
                            return html`<li class=${option.recommended ? 'recommended' : ''}>
                              ${
                                isOpen
                                  ? html`<button
                                      class=${`reply${chosen ? ' chosen' : ''}`}
                                      aria-pressed=${chosen}
                                      aria-keyshortcuts=${String(at + 1)}
                                      onClick=${() => hold(index, label)}
                                    >
                                      ${inner}
                                    </button>`
                                  : html`<div class=${`reply static${chosen ? ' chosen' : ''}`}>
                                      ${inner}${chosen ? html`<span class="visually-hidden">${strings.answeredMark}</span>` : null}
                                    </div>`
                              }
                            </li>`
                          })}
                          ${
                            isOpen
                              ? html`<li class="other">
                                  <label class="reply">
                                    <span class=${keyClass} aria-hidden="true">${replies.length + 1}</span>
                                    ${ownInput(index, strings.ownAnswer, strings.writeOwn)}
                                    ${
                                      typed[index]?.trim()
                                        ? html`<button
                                            class="enter"
                                            onClick=${() => holdOwn(index)}
                                            aria-label=${strings.send(null)}
                                          >
                                            <span class="k tabular key" aria-hidden="true">↵</span>
                                          </button>`
                                        : null
                                    }
                                  </label>
                                </li>`
                              : null
                          }
                        </ol>
                        ${decision.replies.length > MAX_REPLIES ? html`<p class="muted small">${strings.moreReplies(decision.replies.length - MAX_REPLIES)}</p>` : null}`
                    : isOpen
                      ? ownInput(index, strings.yourAnswer, strings.write, 'own')
                      : html`<p class="free muted">${strings.freeAnswer}</p>`
                }
              </div>`
            })
          : item.waitsOn
            ? html`<p class="q waits">${item.waitsOn}</p>`
            : null
      }
      ${detail.moreDecisions ? html`<p class="muted small">${strings.moreQuestions(detail.moreDecisions)}</p>` : null}
      ${asks ? html`${actions} ${sentNote} ${note}` : null}
    </section>
    ${
      detail.explanation
        ? html`<div class=${`explanation${asks ? '' : ' news'}`}>
            <div class=${explained ? '' : 'clamp3'} ref=${clampRef}><${Markdown} source=${detail.explanation} /></div>
            ${
              explained || clipped
                ? html`<button class="link" aria-expanded=${explained} onClick=${() => setExplained(!explained)}>
                    ${explained ? strings.showLess : strings.readMore}
                  </button>`
                : null
            }
          </div>`
        : null
    }
    ${asks ? null : html`${actions}${note}`}
    <${PullRequests} prs=${item.prs} />
    ${
      detail.description
        ? html`<${Fold}
            label=${strings.details}
            open=${showDescription}
            onToggle=${() => setDescriptionOpen(!showDescription)}
          >
            <${Markdown} source=${detail.description} />
          <//>`
        : null
    }
    ${
      detail.history.length
        ? html`<${Fold}
            label=${strings.history}
            note=${String(detail.history.length)}
            open=${historyOpen}
            onToggle=${() => setHistoryOpen(!historyOpen)}
          >
            <ol class="events">
              ${history.map(
                (event) =>
                  html`<li title=${event.text}>
                    <span class="muted tabular when">${whenLabel(event.at, now)}</span>
                    <span class="clamp2"
                      >${event.who === 'owner' ? html`<strong>${strings.you} · </strong>` : null}${event.text}</span
                    >
                  </li>`
              )}
            </ol>
            ${
              detail.history.length > HISTORY_SHOWN
                ? html`<button class="link" onClick=${() => setHistoryAll(!historyAll)}>
                    ${historyAll ? strings.showLess : strings.older(detail.history.length - HISTORY_SHOWN)}
                  </button>`
                : null
            }
          <//>`
        : null
    }
  </div>`
}

function itemChip(item: BotItem, now: number, expanded: boolean): { text: string; tone: string; title: string } | null {
  const strings = t().panel
  const lead = [...item.prs].sort((a, b) => prSummary(a).rank - prSummary(b).rank)[0]
  const leadSummary = lead ? prSummary(lead) : null
  const prChip =
    lead && leadSummary && !expanded
      ? {
          tone: leadSummary.tone,
          text: `PR ${leadSummary.label}${item.prs.length > 1 ? ` +${item.prs.length - 1}` : ''}`
        }
      : null
  const dueChip = item.deadline ? { tone: item.deadline.overdue ? 'overdue' : '', text: item.deadline.label } : null
  const title = [dueChip?.text, ...item.prs.map((pr) => strings.prOf(`${pr.repo}#${pr.number}`, prSummary(pr).label))]
    .filter(Boolean)
    .join('\n')
  if (isSnoozed(item, now))
    return expanded ? null : { tone: '', text: strings.snoozedUntil(dayLabel(item.snoozedUntil!)), title }
  const chip = dueChip?.tone === 'overdue' ? dueChip : prChip?.tone === 'danger' ? prChip : (dueChip ?? prChip)
  return chip ? { ...chip, title } : null
}

function Row({
  item,
  room,
  avatar,
  laneTag,
  now,
  showBot,
  showStatusDot = false,
  expanded,
  detail,
  openNote,
  folds,
  snoozedHere,
  fresh,
  quick,
  answers,
  selected,
  onToggle,
  onOpenChat,
  onSnooze,
  onQuick,
  onAnswer,
  onUndo,
  onSendNow
}: {
  item: BotItem
  room: string | null
  avatar: string | null
  laneTag?: { name: string; color: string } | null
  now: number
  showBot: boolean
  showStatusDot?: boolean
  expanded: boolean
  detail: DetailState | undefined
  openNote: string | null
  folds: { open: FocusRequest['open']; seq: number } | null
  snoozedHere: boolean
  fresh: boolean
  quick: DeliveryState | undefined
  answers: Answer[] | undefined
  selected: boolean
  onToggle: () => void
  onOpenChat: () => void
  onSnooze: (until: number | null) => void
  onQuick: () => void
  onAnswer: (answers: Answer[]) => void
  onUndo: () => void
  onSendNow: () => void
}) {
  const triage = !expanded && item.status === 'needs_you' && !isSnoozed(item, now)
  const ask = askOf(item)
  const strings = t().panel
  const by = showBot ? holder(item, room) : room
  const timeStamp = item.status === 'done' ? (item.closedAt ?? item.updatedAt ?? item.createdAt) : item.createdAt
  const chip = itemChip(item, now, expanded)
  const errorText = quick && typeof quick === 'object' ? quick.error : null
  const key = itemKey(item)
  const detailId = `${key} ${item.questionId} ${folds?.seq ?? 0}`

  return html`<li
    class=${[expanded ? 'expanded' : triage ? 'triage' : '', selected ? 'selected' : '', item.status === 'done' ? 'done-item' : ''].join(' ').trim()}
  >
    <button
      class="item"
      data-item-key=${key}
      data-number=${item.number}
      data-status=${item.status}
      aria-expanded=${expanded}
      title=${`${item.number} ${item.title}${ask ? `\n${ask}` : ''}`}
      onClick=${onToggle}
    >
      <span class="item-lead">
        <${Avatar} name=${item.bot} src=${avatar} size=${26} />
        ${
          showStatusDot
            ? html`<span class="row-status-badge" title=${t().status[item.status]}>
                <${StatusRing} status=${item.status} size=${11} />
              </span>`
            : null
        }
      </span>
      <span class="text">
        <span class=${`title ${expanded ? '' : 'clamp1'}`}
          >${fresh ? html`<span class="fresh" title=${strings.newSince}><span class="visually-hidden">${strings.newPrefix}</span></span>` : null}<span
            class="number tabular"
            >${item.number}</span
          >${item.title}</span
        >
        ${
          !expanded && (by || ask || laneTag)
            ? html`<span class="ask clamp1"
                >${laneTag ? html`<span class=${`lane-tag lane-c-${laneTag.color}`}>${laneTag.name}</span> ` : null}${by ? html`<span class="by">${by}</span>` : null}${by && ask ? ' · ' : ''}${ask ?? ''}</span
              >`
            : null
        }
        ${!expanded && errorText ? html`<span class="row-err-inline clamp1">${errorText}</span>` : null}
      </span>
      <span class="side">
        <span class="age tabular">${whenLabel(timeStamp, now)}</span>
        ${chip ? html`<span class=${`chip ${chip.tone}`.trim()} title=${chip.title}>${chip.text}</span>` : null}
      </span>
    </button>
    ${
      expanded
        ? html`<div class="cardbar">
            ${
              item.chatId
                ? html`<button
                    class="icon-button small"
                    onClick=${onOpenChat}
                    title=${strings.openChat}
                    aria-label=${room ? strings.openGroupChat(room) : strings.openChatOf(item.bot)}
                  >
                    <${Icon} name="chat" size=${14} />
                  </button>`
                : null
            }
            ${
              item.status !== 'done' &&
              (item.status === 'needs_you' || isSnoozed(item, now)) &&
              (quick === undefined || typeof quick !== 'string')
                ? html`<${Snooze} item=${item} local=${snoozedHere} onSnooze=${onSnooze} compact=${true} />`
                : null
            }
          </div>`
        : null
    }
    ${
      triage
        ? html`<div class=${`quickbar${quick ? ' active' : ''}`}>
            ${
              quick === 'pending'
                ? html`<button
                    class="icon-button small undo"
                    onClick=${onUndo}
                    title=${strings.undoTitle(answers?.map((answer) => answer.reply).join(', ') ?? '')}
                    aria-label=${strings.undoLabel(answers?.map((answer) => answer.reply).join(', ') ?? '')}
                  >
                    ${strings.undo}
                  </button>`
                : quick === 'sending'
                  ? html`<span class="quick-note" role="status" aria-label=${strings.sendingNow}>…</span>`
                  : quick === 'sent'
                    ? html`<span class="quick-note sent" role="status" aria-label=${strings.sentShort(item.bot)}
                        ><${Icon} name="check" size=${14}
                      /></span>`
                    : html`${
                          errorText
                            ? html`<button
                                class="icon-button small err-btn"
                                role="alert"
                                title=${errorText}
                                onClick=${onToggle}
                              >
                                !
                              </button>`
                            : item.quickReply
                              ? html`<button
                                  class="icon-button small send"
                                  onClick=${onQuick}
                                  data-tip=${strings.replyTip(item.quickReply.label, item.bot)}
                                  aria-label=${strings.replyLabel(item.quickReply.label, item.bot)}
                                >
                                  <${Icon} name="check" size=${14} />
                                </button>`
                              : null
                        }
                        <button
                          class="icon-button small"
                          onClick=${() => onSnooze(snoozeChoices(Date.now())[0]!.until)}
                          title=${strings.snoozeTomorrowKey}
                          aria-label=${strings.snoozeTomorrow}
                        >
                          <${Icon} name="clock" size=${14} />
                        </button>`
            }
          </div>`
        : null
    }
    ${
      expanded
        ? html`<${Detail}
            key=${detailId}
            id=${detailId}
            item=${item}
            room=${room}
            state=${detail}
            openNote=${openNote}
            quick=${quick}
            answers=${answers}
            onAnswer=${onAnswer}
            onUndo=${onUndo}
            onSendNow=${onSendNow}
            onOpenChat=${onOpenChat}
            folds=${folds?.open ?? []}
            compact=${showStatusDot}
          />`
        : null
    }
  </li>`
}

/** An open item in a wide status column. Finished ones are `Row`s: many, and short. */
function KanbanCard({
  item,
  room,
  avatar,
  laneTag,
  now,
  expanded,
  detail,
  openNote,
  folds,
  snoozedHere,
  fresh,
  quick,
  answers,
  selected,
  onToggle,
  onOpenChat,
  onSnooze,
  onQuick,
  onAnswer,
  onUndo,
  onSendNow
}: {
  item: BotItem
  room: string | null
  avatar: string | null
  laneTag?: { name: string; color: string } | null
  now: number
  expanded: boolean
  detail: DetailState | undefined
  openNote: string | null
  folds: { open: FocusRequest['open']; seq: number } | null
  snoozedHere: boolean
  fresh: boolean
  quick: DeliveryState | undefined
  answers: Answer[] | undefined
  selected: boolean
  onToggle: () => void
  onOpenChat: () => void
  onSnooze: (until: number | null) => void
  onQuick: () => void
  onAnswer: (answers: Answer[]) => void
  onUndo: () => void
  onSendNow: () => void
}) {
  const triage = !expanded && item.status === 'needs_you' && !isSnoozed(item, now)
  const ask = askOf(item)
  const strings = t().panel
  const chip = itemChip(item, now, expanded)
  const errorText = quick && typeof quick === 'object' ? quick.error : null
  const key = itemKey(item)
  const detailId = `${key} ${item.questionId} ${folds?.seq ?? 0}`

  return html`<li
    class=${[
      'kcard',
      `st-${item.status}`,
      expanded ? 'expanded' : '',
      triage ? 'triage' : '',
      selected ? 'selected' : ''
    ]
      .filter(Boolean)
      .join(' ')}
  >
    <button
      class="item kcard-btn"
      data-item-key=${key}
      data-number=${item.number}
      data-status=${item.status}
      aria-expanded=${expanded}
      title=${`${item.number} ${item.title}${ask ? `\n${ask}` : ''}`}
      onClick=${onToggle}
    >
      <div class="kcard-top">
        <${Avatar} name=${item.bot} src=${avatar} size=${20} />
        <span class="kcard-bot clamp1">${holder(item, room)}</span>
        <span class="age tabular">${whenLabel(item.createdAt, now)}</span>
      </div>
      <div class=${`kcard-title${expanded ? '' : ' clamp2'}`}>
        ${fresh ? html`<span class="fresh" title=${strings.newSince}><span class="visually-hidden">${strings.newPrefix}</span></span>` : null}
        <span class="number tabular">#${item.number}</span>${item.title}
      </div>
      ${!expanded && ask ? html`<p class="kcard-ask clamp2">${ask}</p>` : null}
      ${!expanded && errorText ? html`<p class="row-err-inline clamp1">${errorText}</p>` : null}
      ${
        !expanded && (chip || laneTag)
          ? html`<div class="kcard-meta">
              ${laneTag ? html`<span class=${`lane-tag lane-c-${laneTag.color}`}>${laneTag.name}</span>` : null}
              ${chip ? html`<span class=${`chip ${chip.tone}`.trim()} title=${chip.title}>${chip.text}</span>` : null}
            </div>`
          : null
      }
    </button>
    ${
      expanded
        ? html`<div class="cardbar kcard-bar">
            ${
              item.chatId
                ? html`<button
                    class="icon-button small"
                    onClick=${onOpenChat}
                    title=${strings.openChat}
                    aria-label=${room ? strings.openGroupChat(room) : strings.openChatOf(item.bot)}
                  >
                    <${Icon} name="chat" size=${14} />
                  </button>`
                : null
            }
            ${
              item.status !== 'done' &&
              (item.status === 'needs_you' || isSnoozed(item, now)) &&
              (quick === undefined || typeof quick !== 'string')
                ? html`<${Snooze} item=${item} local=${snoozedHere} onSnooze=${onSnooze} compact=${true} />`
                : null
            }
          </div>`
        : null
    }
    ${
      triage
        ? html`<div class=${`quickbar kcard-quick${quick ? ' active' : ''}`}>
            ${
              quick === 'pending'
                ? html`<button
                    class="icon-button small undo"
                    onClick=${onUndo}
                    title=${strings.undoTitle(answers?.map((answer) => answer.reply).join(', ') ?? '')}
                    aria-label=${strings.undoLabel(answers?.map((answer) => answer.reply).join(', ') ?? '')}
                  >
                    ${strings.undo}
                  </button>`
                : quick === 'sending'
                  ? html`<span class="quick-note" role="status" aria-label=${strings.sendingNow}>…</span>`
                  : quick === 'sent'
                    ? html`<span class="quick-note sent" role="status" aria-label=${strings.sentShort(item.bot)}
                        ><${Icon} name="check" size=${14}
                      /></span>`
                    : html`${
                          errorText
                            ? html`<button
                                class="icon-button small err-btn"
                                role="alert"
                                title=${errorText}
                                onClick=${onToggle}
                              >
                                !
                              </button>`
                            : item.quickReply
                              ? html`<button
                                  class="icon-button small send"
                                  onClick=${onQuick}
                                  data-tip=${strings.replyTip(item.quickReply.label, item.bot)}
                                  aria-label=${strings.replyLabel(item.quickReply.label, item.bot)}
                                >
                                  <${Icon} name="check" size=${14} />
                                </button>`
                              : null
                        }
                        <button
                          class="icon-button small"
                          onClick=${() => onSnooze(snoozeChoices(Date.now())[0]!.until)}
                          title=${strings.snoozeTomorrowKey}
                          aria-label=${strings.snoozeTomorrow}
                        >
                          <${Icon} name="clock" size=${14} />
                        </button>`
            }
          </div>`
        : null
    }
    ${
      expanded
        ? html`<${Detail}
            key=${detailId}
            id=${detailId}
            item=${item}
            room=${room}
            state=${detail}
            openNote=${openNote}
            quick=${quick}
            answers=${answers}
            onAnswer=${onAnswer}
            onUndo=${onUndo}
            onSendNow=${onSendNow}
            onOpenChat=${onOpenChat}
            folds=${folds?.open ?? []}
            compact=${true}
          />`
        : null
    }
  </li>`
}

type RowActions = {
  fresh: (item: BotItem) => boolean
  quick: (item: BotItem) => DeliveryState | undefined
  answers: (item: BotItem) => Answer[] | undefined
  onQuick: (item: BotItem, answers?: Answer[]) => void
  onUndo: (item: BotItem) => void
  onSendNow: (item: BotItem) => void
  selected: string | null
  expanded: string | null
  details: Record<string, DetailState>
  openNote: { key: string; text: string } | null
  foldsOpen: { key: string; open: FocusRequest['open']; seq: number } | null
  onToggle: (item: BotItem) => void
  onOpenChat: (item: BotItem) => void
  onSnooze: (item: BotItem, until: number | null) => void
}

function Group({
  group,
  board,
  now,
  showBot,
  actions,
  onToggle,
  onMore
}: {
  group: GroupView
  board: Board
  now: number
  showBot: boolean
  actions: RowActions
  onToggle: () => void
  onMore: () => void
}) {
  return html`<section class=${`group group-${group.status}`}>
    <button class="group-head" aria-expanded=${group.open} onClick=${onToggle}>
      <span class="chevron"><${Icon} name="chevron" size=${12} /></span>
      <${StatusRing} status=${group.status} />
      <span class="group-label">${group.label}</span>
      <span class="group-count tabular">${group.count}</span>
    </button>
    ${
      group.open
        ? html`<ul class="rows" aria-label=${group.label}>
              ${group.rows.map((item) => {
                const key = itemKey(item)
                return html`<${Row}
                  key=${key}
                  item=${item}
                  room=${board.groups.find((entry) => entry.id === item.groupId)?.name ?? null}
                  avatar=${board.avatars[item.bot] ?? null}
                  now=${now}
                  showBot=${showBot}
                  expanded=${actions.expanded === key}
                  detail=${actions.details[key]}
                  openNote=${actions.openNote?.key === key ? actions.openNote.text : null}
                  folds=${actions.foldsOpen?.key === key ? actions.foldsOpen : null}
                  snoozedHere=${board.snoozedHere.includes(item.number)}
                  fresh=${actions.fresh(item)}
                  quick=${actions.quick(item)}
                  answers=${actions.answers(item)}
                  selected=${actions.selected === key}
                  onToggle=${() => actions.onToggle(item)}
                  onOpenChat=${() => actions.onOpenChat(item)}
                  onSnooze=${(until: number | null) => actions.onSnooze(item, until)}
                  onQuick=${() => actions.onQuick(item)}
                  onAnswer=${(answers: Answer[]) => actions.onQuick(item, answers)}
                  onUndo=${() => actions.onUndo(item)}
                  onSendNow=${() => actions.onSendNow(item)}
                />`
              })}
            </ul>
            ${
              group.hidden > 0 || group.canCollapse
                ? html`<button class="more" onClick=${onMore}>
                    ${group.hidden > 0 ? moreLabel(group.hidden) : t().panel.showLess}
                  </button>`
                : null
            }`
        : null
    }
  </section>`
}

const reasonOf = (failure: unknown) => (failure instanceof Error ? failure.message : String(failure))

/** Null once Orca shows the workspace, else why it does not. */
const jumpFailure = (request: Promise<{ opened: boolean; reason?: string }>, fallback: string) =>
  request.then((answer) => (answer.opened ? null : (answer.reason ?? fallback)), reasonOf)

const cardButton = (key: string) =>
  document.querySelector<HTMLButtonElement>(`button.item[data-item-key="${CSS.escape(key)}"]`)

const toggle = (list: GroupKey[], status: GroupKey) =>
  list.includes(status) ? list.filter((s) => s !== status) : [...list, status]

const VALID_TABS = new Set<PrimaryTab>(['inbox', 'lanes', 'pmo', 'overview'])
const VALID_LAYOUTS = new Set<WideLanesLayout>(['columns', 'matrix'])

export function App({
  surface = 'panel',
  defaultView = 'inbox',
  initialShowDone,
  motion = true,
  onSurfaceStateChange
}: {
  surface?: 'panel' | 'editor'
  defaultView?: ViewMode
  initialShowDone?: boolean
  motion?: boolean
  onSurfaceStateChange?: (next: { view: ViewMode; showDone: boolean }) => void
}) {
  const initialState = resolveTabState(defaultView)
  const mainRef = useRef<HTMLElement | null>(null)
  const [size, setSize] = useState(surface === 'editor' ? { width: 1024, height: 768 } : { width: 360, height: 720 })
  const isWide = size.width >= WIDE_PX
  const wasZeroWidthRef = useRef(false)
  const [clockNow, setClockNow] = useState<number>(() => Date.now())
  const lastSyncAtRef = useRef<number>(0)
  const loadingRef = useRef(false)
  const refreshIfStaleRef = useRef<() => void>(() => undefined)
  const onVisibleTickRef = useRef<() => void>(() => undefined)

  useEffect(() => {
    const el = mainRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const update = () => {
      if (el.clientWidth <= 0) {
        wasZeroWidthRef.current = true
        return
      }
      // the frame, not the content: a scrollbar that comes or goes must not flip the layout back and forth
      const width = Math.min(window.innerWidth, MAX_PX)
      const height = window.innerHeight
      setSize((was) => (was.width === width && was.height === height ? was : { width, height }))
      if (wasZeroWidthRef.current) {
        wasZeroWidthRef.current = false
        refreshIfStaleRef.current()
      }
    }
    update()
    const ro = new ResizeObserver(update)
    ro.observe(el)
    window.addEventListener('resize', update)
    return () => {
      ro.disconnect()
      window.removeEventListener('resize', update)
    }
  }, [surface])

  const [openBoard, setOpenBoard] = useState<Board | null>(null)
  const [doneState, setDoneState] = useState<DonePayload | null>(null)
  const [healthState, setHealthState] = useState<WorkspaceHealth | undefined>(undefined)
  const [proposalsState, setProposalsState] = useState<ProposalsPayload | null>(null)
  const [doneLoading, setDoneLoading] = useState(true)
  const [healthLoading, setHealthLoading] = useState(false)
  const [proposalsLoading, setProposalsLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  const board = useMemo<Board | null>(() => {
    if (!openBoard) return null
    const merged = withDone(openBoard, doneState)
    const activeHealth = healthState ?? openBoard.health
    if (activeHealth) merged.health = activeHealth
    return merged
  }, [openBoard, doneState, healthState])

  const hasBoardRef = useRef(false)
  hasBoardRef.current = openBoard !== null
  const [scope, setScope] = useState<Scope>(EVERY_BOT)
  const [query, setQuery] = useState('')
  const [filterOpen, setFilterOpen] = useState(false)
  const [showPmoCarriers, setShowPmoCarriers] = useState(false)
  // a wide frame has room for every group, a sidebar starts with what needs attention; a fold made by hand stays
  const [folds, setFolds] = useState<Partial<Record<GroupKey, boolean>>>({})
  const unfold = (key: GroupKey) => setFolds((all) => (all[key] ? all : { ...all, [key]: true }))
  const [uncapped, setUncapped] = useState<GroupKey[]>([])
  const [expanded, setExpanded] = useState<string | null>(null)
  const [details, setDetails] = useState<Record<string, DetailState>>({})
  const [detailRefresh, setDetailRefresh] = useState(0)
  const [openNote, setOpenNote] = useState<{ key: string; text: string } | null>(null)

  const [decisionsOpen, setDecisionsOpen] = useState(true)
  const [overviewRefresh, setOverviewRefresh] = useState(0)
  const [activeTab, setActiveTab] = useState<PrimaryTab>(initialState.tab)
  const [wideLayout, setWideLayout] = useState<WideLanesLayout>(initialState.wideLayout)
  const [showDone, setShowDone] = useState<boolean>(initialShowDone ?? surface === 'editor')
  const [customLanes, setCustomLanes] = useState<SwimlaneConfig[]>([])
  const [lastSettingJson, setLastSettingJson] = useState<string>('')
  const [swimlaneSettingError, setSwimlaneSettingError] = useState<string | null>(null)
  const [modalOpen, setModalOpen] = useState(false)
  const [collapsedLanes, setCollapsedLanes] = useState<Record<string, boolean>>({})
  const [allDone, setAllDone] = useState<Record<string, boolean>>({})
  const [snoozedShelfOpen, setSnoozedShelfOpen] = useState(false)

  // Sync external `.pmoboard` doc updates when running inside custom editor
  useEffect(() => {
    if (surface !== 'editor') return
    const resolved = resolveTabState(defaultView)
    setActiveTab(resolved.tab)
    setWideLayout(resolved.wideLayout)
    if (typeof initialShowDone === 'boolean') setShowDone(initialShowDone)
  }, [surface, defaultView, initialShowDone])

  // Load persisted panel preferences
  useEffect(() => {
    if (surface !== 'panel') return
    orca.host
      .call('storage.get', { key: UI_STATE_KEY })
      .then((stored) => {
        const val = stored.value as { tab?: unknown; view?: unknown; wideLayout?: unknown; showDone?: unknown } | null
        if (val && typeof val === 'object') {
          if (typeof val.tab === 'string' && VALID_TABS.has(val.tab as PrimaryTab)) {
            setActiveTab(val.tab as PrimaryTab)
          } else if (typeof val.view === 'string') {
            const legacy = resolveTabState(val.view as ViewMode)
            setActiveTab(legacy.tab)
            setWideLayout(legacy.wideLayout)
          }
          if (typeof val.wideLayout === 'string' && VALID_LAYOUTS.has(val.wideLayout as WideLanesLayout)) {
            setWideLayout(val.wideLayout as WideLanesLayout)
          }
          if (typeof val.showDone === 'boolean') setShowDone(val.showDone)
        }
      })
      .catch(() => undefined)
  }, [surface])

  const persistUiState = (nextTab: PrimaryTab, nextLayout: WideLanesLayout, nextShowDone: boolean) => {
    if (surface === 'editor') {
      onSurfaceStateChange?.({ view: toBoardDocView(nextTab, nextLayout), showDone: nextShowDone })
    } else {
      void orca.host
        .call('storage.set', {
          key: UI_STATE_KEY,
          value: { tab: nextTab, wideLayout: nextLayout, showDone: nextShowDone }
        })
        .catch(() => undefined)
    }
  }

  const changeTab = (next: PrimaryTab) => {
    setActiveTab(next)
    persistUiState(next, wideLayout, showDone)
  }

  const changeWideLayout = (next: WideLanesLayout) => {
    setWideLayout(next)
    persistUiState(activeTab, next, showDone)
  }

  const toggleShowDone = () => {
    const next = !showDone
    setShowDone(next)
    persistUiState(activeTab, wideLayout, next)
  }

  const [lessMotion, setLessMotion] = useState(() => matchMedia(LESS_MOTION).matches)
  useEffect(() => {
    const system = matchMedia(LESS_MOTION)
    const update = () => setLessMotion(system.matches)
    system.addEventListener('change', update)
    return () => system.removeEventListener('change', update)
  }, [])
  function toggleMotion(): void {
    if (lessMotion) return say(t().panel.motion.system)
    // Orca tells every open board, this one too, and each reads the setting again
    orca.settings.set('motion', !motion).catch((failure) => say(reasonOf(failure), true))
  }

  // Load and sync swimlanes from `orca.storage` + `swimlanesJson` plugin setting
  const syncSwimlanes = async () => {
    const [storedRes, settingVal] = await Promise.all([
      orca.host.call('storage.get', { key: SWIMLANES_KEY }).catch(() => ({ value: null })),
      orca.settings.get('swimlanesJson').catch(() => '')
    ])
    const resolved = resolveSwimlanesState(storedRes.value, settingVal)
    setCustomLanes(resolved.lanes)
    setLastSettingJson(resolved.lastSettingJson)
    setSwimlaneSettingError(resolved.settingError)
    if (resolved.shouldPersist) {
      const payload: StoredSwimlanes = { lanes: resolved.lanes, lastSettingJson: resolved.lastSettingJson }
      void orca.host.call('storage.set', { key: SWIMLANES_KEY, value: payload }).catch(() => undefined)
    }
  }

  useEffect(() => {
    void syncSwimlanes()
    const subSettings = orca.settings.onDidChange(() => void syncSwimlanes())
    const subStorage = orca.storage?.onDidChange?.(({ key }: { key: string }) => {
      if (key === SWIMLANES_KEY) void syncSwimlanes()
    })
    return () => {
      subSettings?.dispose?.()
      subStorage?.dispose?.()
    }
  }, [])

  const saveSwimlanes = (next: SwimlaneConfig[]) => {
    setCustomLanes(next)
    setSwimlaneSettingError(null)
    const payload: StoredSwimlanes = { lanes: next, lastSettingJson }
    void orca.host.call('storage.set', { key: SWIMLANES_KEY, value: payload }).catch(() => undefined)
  }

  const retry = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  async function loadDone(force = false): Promise<void> {
    setDoneLoading(true)
    try {
      const payload = await orca.plugin.request('board.done', force ? { force: true } : undefined, {
        timeoutMs: 30_000
      })
      setDoneState(payload)
    } catch {
      // Non-blocking
    } finally {
      setDoneLoading(false)
    }
  }

  async function loadHealth(force = false, quiet = false): Promise<void> {
    if (!quiet) setHealthLoading(true)
    try {
      const payload = await orca.plugin.request('board.health', force ? { force: true } : undefined, {
        timeoutMs: 25_000
      })
      setHealthState(payload.health)
    } catch {
      // Non-blocking
    } finally {
      setHealthLoading(false)
    }
  }

  async function loadProposals(force = false): Promise<void> {
    setProposalsLoading(true)
    try {
      const payload = await orca.plugin.request('board.proposals', force ? { force: true } : undefined, {
        timeoutMs: 20_000
      })
      setProposalsState(payload)
    } catch {
      // Non-blocking
    } finally {
      setProposalsLoading(false)
    }
  }

  async function refresh(attempt = 0, force = false): Promise<void> {
    clearTimeout(retry.current)
    loadingRef.current = true
    setLoading(true)
    let retrying = false
    try {
      const method = force ? 'board.refresh' : 'board.load'
      const next = await orca.plugin.request(method, undefined, { timeoutMs: 25_000 })
      const now = Date.now()
      lastSyncAtRef.current = now
      setClockNow(now)
      setOpenBoard(next)
      if (force) setDetailRefresh((count) => count + 1)
      setError(next.error ?? null)
      if ((next.doneWindowDays ?? 0) > 0) void loadDone(force)
      else setDoneState({ doneItems: [], doneWindowDays: 0, loadedAt: next.loadedAt, loading: false })
      void loadHealth(force)
      void loadProposals(force)
    } catch (failure) {
      const message = reasonOf(failure)
      if (!hasBoardRef.current && attempt < FIRST_READ_RETRIES && !NON_RETRYABLE_ERROR.test(message)) {
        retrying = true
        retry.current = setTimeout(() => void refresh(attempt + 1, force), RETRY_AFTER_MS)
        return
      }
      setError(message)
    } finally {
      if (!retrying) {
        loadingRef.current = false
        setLoading(false)
      }
    }
  }

  refreshIfStaleRef.current = () => {
    if (loadingRef.current) return
    if (Date.now() - lastSyncAtRef.current >= STALE_RETURN_REFRESH_MS) {
      void refresh(FIRST_READ_RETRIES)
    }
  }
  onVisibleTickRef.current = () => {
    setClockNow(Date.now())
    if (error !== null && !loadingRef.current) void refresh(FIRST_READ_RETRIES)
    // the worker reads done items, health and proposals only for a panel that asks: a board that
    // stays on screen untouched, such as on a second monitor, has to ask too
    else void loadHealth(false, true)
  }

  const [seen, setSeen] = useState<Record<string, string> | null>(null)
  const seenKey = (item: BotItem) => item.questionId ?? `${item.status}:${item.createdAt}`
  const isFresh = (item: BotItem) =>
    seen !== null &&
    item.status === 'needs_you' &&
    !isSnoozed(item, Date.now()) &&
    seen[itemKey(item)] !== seenKey(item) &&
    seen[String(item.number)] !== seenKey(item)
  function markSeen(item: BotItem): void {
    const k = itemKey(item)
    setSeen((all) => {
      if (!all || all[k] === seenKey(item)) return all
      const next = { ...all, [k]: seenKey(item) }
      void orca.host.call('storage.set', { key: SEEN_KEY, value: next }).catch(() => undefined)
      return next
    })
  }
  const [seenState, setSeenState] = useState<'loading' | 'first' | 'ready' | 'unavailable'>('loading')
  useEffect(() => {
    orca.host.call('storage.get', { key: SEEN_KEY }).then(
      (stored) => {
        const value = stored.value
        const valid = value && typeof value === 'object' && !Array.isArray(value)
        setSeen(valid ? (value as Record<string, string>) : {})
        setSeenState(valid ? 'ready' : 'first')
      },
      () => setSeenState('unavailable')
    )
  }, [])
  useEffect(() => {
    if (seenState !== 'first' || !board) return
    const first = Object.fromEntries(
      board.items.filter((item) => item.status === 'needs_you').map((item) => [itemKey(item), seenKey(item)])
    )
    setSeen(first)
    setSeenState('ready')
    void orca.host.call('storage.set', { key: SEEN_KEY, value: first }).catch(() => undefined)
  }, [board, seenState])

  const [announce, setAnnounce] = useState<{ text: string; failed: boolean } | null>(null)
  const announceTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  function say(text: string, failed = false): void {
    clearTimeout(announceTimer.current)
    setAnnounce({ text, failed })
    announceTimer.current = setTimeout(() => setAnnounce(null), 6_000)
  }

  // Render-independent 4-second undo queue for Needs-you item answers (survives Phase B pushes!)
  type AnswerPayload = { item: BotItem; answers: Answer[] }
  const [answerEntries, setAnswerEntries] = useState<ReadonlyMap<string, QueueEntry<AnswerPayload>>>(() => new Map())
  const expandedRef = useRef<string | null>(null)
  expandedRef.current = expanded

  const answerQueueRef = useRef<ReturnType<typeof createUndoQueue<AnswerPayload>> | null>(null)
  if (!answerQueueRef.current) {
    answerQueueRef.current = createUndoQueue<AnswerPayload>({
      undoMs: UNDO_MS,
      onChange: (next) => setAnswerEntries(next),
      deliver: async (key, { item, answers }) => {
        const rows = [...document.querySelectorAll<HTMLButtonElement>('button.item[data-item-key]')]
        const at = rows.findIndex((row) => row.dataset.itemKey === key)
        const hadFocus = at >= 0 && rows[at]!.closest('li')?.contains(document.activeElement)
        const response = await orca.plugin.request('item.answer', {
          number: item.number,
          ...targetOf(item),
          questionId: item.questionId,
          answers
        })
        if (response.sent) {
          if (expandedRef.current !== key) {
            say(
              t().panel.quickSent(
                answers.map((answer) => answer.reply).join(', '),
                item.bot,
                item.number,
                t().status.waiting
              )
            )
          }
          if (hadFocus) (rows[at + 1] ?? rows[at - 1])?.focus()
          return { ok: true }
        }
        return { ok: false, reason: response.reason ?? t().panel.notSent }
      }
    })
  }

  // Render-independent 4-second undo queue for PMO proposal dispatches
  const [dispatchEntries, setDispatchEntries] = useState<ReadonlyMap<string, QueueEntry<PmoProposal>>>(() => new Map())
  const dispatchQueueRef = useRef<ReturnType<typeof createUndoQueue<PmoProposal>> | null>(null)
  if (!dispatchQueueRef.current) {
    dispatchQueueRef.current = createUndoQueue<PmoProposal>({
      undoMs: UNDO_MS,
      onChange: (next) => setDispatchEntries(next),
      deliver: async (_id, proposal) => {
        const res = await orca.plugin.request('proposal.dispatch', {
          id: proposal.id,
          bot: proposal.bot,
          title: proposal.title,
          prompt: proposal.prompt,
          ...(proposal.environment === undefined ? {} : { environment: proposal.environment })
        })
        if (res.dispatched) {
          setProposalsState((prev) =>
            prev
              ? {
                  ...prev,
                  dispatched: {
                    ...prev.dispatched,
                    [proposal.id]: {
                      at: res.dispatchedAt ?? Date.now(),
                      bot: proposal.bot,
                      title: proposal.title
                    }
                  }
                }
              : prev
          )
          return { ok: true }
        }
        return { ok: false, reason: res.reason ?? t().panel.pmo.dispatchFailed }
      }
    })
  }

  useEffect(() => {
    return () => {
      answerQueueRef.current?.dispose()
      dispatchQueueRef.current?.dispose()
    }
  }, [])

  const dispatchDeliveryMap = useMemo(() => {
    const map = new Map<string, DeliveryState>()
    for (const [id, entry] of dispatchEntries) map.set(id, entry.state)
    return map
  }, [dispatchEntries])

  function quickAnswer(item: BotItem, answers?: Answer[]): void {
    const given =
      answers ?? (item.quickReply ? [{ question: item.quickReply.question, reply: item.quickReply.label }] : [])
    if (!given.length) return
    const key = itemKey(item)
    const scheduled = answerQueueRef.current!.schedule(key, { item, answers: given }, item.questionId)
    if (!scheduled) return
    markSeen(item)
    if (expanded !== key) say(t().panel.answerLeaves(given.map((answer) => answer.reply).join(', ')))
  }

  function undoQuick(item: BotItem): void {
    const key = itemKey(item)
    answerQueueRef.current!.undo(key)
    setAnnounce(null)
    if (expanded !== key) cardButton(key)?.focus()
  }

  function sendNowQuick(item: BotItem): void {
    void answerQueueRef.current!.sendNow(itemKey(item))
  }

  function getQuickEntry(item: BotItem): QueueEntry<AnswerPayload> | undefined {
    const entry = answerEntries.get(itemKey(item))
    if (!entry) return undefined
    if (
      entry.state === 'sent' &&
      item.questionId !== null &&
      entry.questionId !== null &&
      entry.questionId !== item.questionId
    ) {
      return undefined
    }
    return entry
  }

  const hold = useRef<(() => void) | null>(null)
  function toggleItem(item: BotItem): void {
    const key = itemKey(item)
    // a card that folds above this one, or a column that widens, must not move it from under the pointer
    const top = cardButton(key)?.getBoundingClientRect().top
    if (top !== undefined)
      hold.current = () => {
        const card = cardButton(key)
        if (card) window.scrollBy(0, restTop(card) - top)
      }
    if (expanded === key) return setExpanded(null)
    markSeen(item)
    setExpanded(key)
    setOpenNote(null)
  }

  // read when the item opens, and again whenever it changes or the board is refreshed; what was read
  // before stays on screen meanwhile, unless the bot now asks something else
  const openItem = expanded
    ? [...(board?.items ?? []), ...(board?.doneItems ?? [])].find((item) => itemKey(item) === expanded)
    : undefined
  const detailRead = useRef(0)
  useEffect(() => {
    if (!openItem) return
    const read = ++detailRead.current
    const { questionId } = openItem
    const settle = (next: DetailState) => {
      if (read !== detailRead.current) return
      setDetails((all) => {
        const known = all[expanded!]
        const current = known?.status === 'ready' && known.questionId === questionId
        return next.status !== 'ready' && current ? all : { ...all, [expanded!]: next }
      })
    }
    settle({ status: 'loading' })
    orca.plugin.request('item.show', { number: openItem.number, ...targetOf(openItem) }).then(
      (detail) => settle({ status: 'ready', detail, questionId }),
      (failure) => settle({ status: 'failed', reason: reasonOf(failure) })
    )
  }, [expanded, openItem?.status, openItem?.questionId, openItem?.updatedAt, detailRefresh])

  // the other layout draws the cards anew: keep the open one on screen, and the caret in its reply
  const crossing = useRef<{ wide: boolean; own: string | undefined }>({ wide: isWide, own: undefined })
  if (crossing.current.wide !== isWide)
    crossing.current = { wide: isWide, own: (document.activeElement as HTMLElement | null)?.dataset.own }
  useEffect(() => {
    const card = expanded ? cardButton(expanded)?.closest('li') : null
    card?.scrollIntoView({ block: 'nearest' })
    card?.querySelector<HTMLInputElement>(`input[data-own="${crossing.current.own}"]`)?.focus()
  }, [isWide])

  /** Why something asked from a card did not happen: on the card when it is open, else in the announce line. */
  function explain(item: BotItem, reason: string): void {
    const key = itemKey(item)
    if (expandedRef.current === key) setOpenNote({ key, text: reason })
    else say(reason, true)
  }

  async function openChat(item: BotItem): Promise<void> {
    if (!item.chatId) return
    setOpenNote(null)
    const request = orca.plugin.request('chat.open', { chatId: item.chatId, ...targetOf(item) })
    const reason = await jumpFailure(request, t().panel.chatNotOpened)
    if (reason) explain(item, reason)
  }

  async function openBotChatByName(bot: string): Promise<void> {
    const reason = await jumpFailure(orca.plugin.request('bot.openChat', { bot }), t().panel.chatNotOpened)
    if (reason) say(`${bot} · ${reason}`, true)
  }

  async function openWorkspace(workspaceId: string, host: string | null): Promise<void> {
    const reason = await jumpFailure(
      orca.plugin.request('workspace.open', { workspaceId, host }),
      t().overview.noTarget
    )
    if (reason) say(reason, true)
  }

  async function openWideBoardTab(): Promise<void> {
    try {
      const res = await orca.plugin.request('board.openWide', undefined)
      if (!res.opened && res.reason) setError(res.reason)
    } catch (failure) {
      setError(reasonOf(failure))
    }
  }

  async function snooze(item: BotItem, until: number | null): Promise<void> {
    if (until !== null) markSeen(item)
    try {
      setOpenBoard(await orca.plugin.request('item.snooze', { number: item.number, until, ...targetOf(item) }))
      if (until !== null) setExpanded(null)
    } catch (failure) {
      explain(item, reasonOf(failure))
    }
  }

  async function dismissProposal(id: string): Promise<void> {
    dispatchQueueRef.current?.undo(id)
    try {
      const res = await orca.plugin.request('proposal.dismiss', { id })
      setProposalsState((prev) => (prev ? { ...prev, dismissed: res.dismissed } : prev))
    } catch {
      // ignore
    }
  }

  async function restoreProposal(id: string): Promise<void> {
    try {
      const res = await orca.plugin.request('proposal.restore', { id })
      setProposalsState((prev) => (prev ? { ...prev, dismissed: res.dismissed } : prev))
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    if (expanded === null || !board) return
    const item = board.items.find((candidate) => itemKey(candidate) === expanded)
    if (item && !isSnoozed(item, board.loadedAt)) unfold(item.status)
  }, [board])

  useEffect(() => {
    const subBoard = orca.plugin.on('board.changed', (next) => {
      clearTimeout(retry.current)
      const now = Date.now()
      lastSyncAtRef.current = now
      setClockNow(now)
      setOpenBoard(next)
      setError(next.error ?? null)
      loadingRef.current = false
      setLoading(false)
    })
    const subDone = orca.plugin.on('board.done.changed', (next) => {
      setDoneState(next)
      setDoneLoading(Boolean(next.loading))
    })
    const subHealth = orca.plugin.on('board.health.changed', (next) => {
      setHealthState(next.health)
      setHealthLoading(Boolean(next.loading))
    })
    const subProposals = orca.plugin.on('board.proposals.changed', (next) => {
      setProposalsState(next)
      setProposalsLoading(Boolean(next.loading))
    })
    return () => {
      subBoard.dispose()
      subDone.dispose()
      subHealth.dispose()
      subProposals.dispose()
    }
  }, [])

  const [focus, setFocus] = useState<FocusRequest | null>(null)
  const [foldsOpen, setFoldsOpen] = useState<{ key: string; open: FocusRequest['open']; seq: number } | null>(null)
  useEffect(() => {
    const subscription = orca.plugin.on('item.focus', (request) => setFocus(request))
    return () => subscription.dispose()
  }, [])
  const focusTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => {
    if (focus === null || !board) return
    const allItems = [...board.items, ...(board.doneItems ?? [])]
    const item = allItems.find((candidate) => candidate.number === focus.number)
    if (!item) return setFocus(null)
    const k = itemKey(item)
    setFoldsOpen({ key: k, open: focus.open ?? [], seq: Date.now() })
    setFocus(null)
    setScope(EVERY_BOT)
    setQuery('')
    if (activeTab === 'pmo' || activeTab === 'overview') setActiveTab('inbox')
    const key: GroupKey = isSnoozed(item, Date.now()) ? 'snoozed' : item.status
    unfold(key)
    setUncapped((list) => (list.includes(key) ? list : [...list, key]))
    if (key === 'snoozed') setSnoozedShelfOpen(true)
    if (item.status === 'done') setShowDone(true)
    const everything = buildSwimlanesView(board, { ...EVERY_BOT, showPmoCarriers }, customLanes, true)
    const lane = everything.lanes.find((one) => one.byStatus[item.status].some((other) => itemKey(other) === k))
    if (lane) setCollapsedLanes((all) => ({ ...all, [lane.id]: false }))
    clearTimeout(focusTimer.current)
    if (focus.unfold === false) {
      setSelected(k)
      focusTimer.current = setTimeout(() => cardButton(k)?.focus(), 100)
      return
    }
    if (expanded !== k) toggleItem(item)
    focusTimer.current = setTimeout(() => {
      settle()
      cardButton(k)?.closest('li')?.scrollIntoView({ block: 'start' })
    }, 100)
  }, [focus, board])

  // Load once on mount, then rely on worker pushes; catch up when the user returns to a stale panel.
  // The one frame-side loop runs once a minute and only on screen: a hidden kept panel
  // (`whenHidden: "keep"`) has no layout width, and stays silent.
  useEffect(() => {
    void refresh()
    const onReturn = () => {
      if (document.visibilityState === 'visible') refreshIfStaleRef.current()
    }
    const tick = setInterval(() => {
      if (document.visibilityState === 'visible' && (mainRef.current?.clientWidth ?? 0) > 0) onVisibleTickRef.current()
    }, VISIBLE_TICK_MS)
    window.addEventListener('focus', onReturn)
    document.addEventListener('visibilitychange', onReturn)
    return () => {
      clearInterval(tick)
      clearTimeout(retry.current)
      clearTimeout(announceTimer.current)
      clearTimeout(focusTimer.current)
      window.removeEventListener('focus', onReturn)
      document.removeEventListener('visibilitychange', onReturn)
    }
  }, [])

  const view = useMemo(() => {
    if (!board) return null
    const groups: GroupKey[] = [...ALL_STATUSES, 'snoozed']
    const open = groups.filter((key) => folds[key] ?? (isWide ? key !== 'snoozed' : DEFAULT_OPEN.includes(key)))
    const roomFor = isWide ? listRoom(size.width, size.height) : { open: 0, done: 0 }
    return buildView(board, { ...scope, open, uncapped, roomFor, includeDone: showDone, query, showPmoCarriers })
  }, [board, scope, folds, isWide, uncapped, size, showDone, query, showPmoCarriers])

  const kanban = useMemo(
    () =>
      board
        ? buildKanbanView(
            board,
            { bot: view?.bot ?? null, group: view?.team ?? null, query, showPmoCarriers },
            showDone
          )
        : null,
    [board, view?.bot, view?.team, query, showPmoCarriers, showDone]
  )

  const swimlanesView = useMemo(
    () =>
      board
        ? buildSwimlanesView(
            board,
            { bot: view?.bot ?? null, group: view?.team ?? null, query, showPmoCarriers },
            customLanes,
            showDone
          )
        : null,
    [board, view?.bot, view?.team, query, showPmoCarriers, customLanes, showDone]
  )

  const [keysShown, setKeysShown] = useState(false)
  const [selected, setSelected] = useState<string | null>(null)
  const latest = useRef({ view, board, expanded, selected, modalOpen })
  latest.current = { view, board, expanded, selected, modalOpen }
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (latest.current.modalOpen) return
      const target = event.target as HTMLElement
      if (
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        target.closest('input, textarea, select, [role="menu"], [role="dialog"]')
      )
        return
      const rows = [...document.querySelectorAll<HTMLButtonElement>('button.item[data-item-key]')]
      const own = target.closest('li')?.querySelector<HTMLButtonElement>('button.item[data-item-key]')
      const at = own ? rows.indexOf(own) : -1
      const { board: current, expanded: openKey, selected: picked } = latest.current
      const allItems = [...(current?.items ?? []), ...(current?.doneItems ?? [])]
      const item = at >= 0 ? allItems.find((one) => itemKey(one) === rows[at]!.dataset.itemKey) : undefined
      const move = (step: number) => {
        const next = rows[at < 0 ? (step > 0 ? 0 : rows.length - 1) : Math.max(0, Math.min(rows.length - 1, at + step))]
        if (!next) return
        settle()
        next.focus()
        next.scrollIntoView({ block: 'nearest' })
        setSelected(next.dataset.itemKey ?? null)
      }
      const key = event.key.length === 1 ? event.key.toLowerCase() : event.key
      if (key === 'j' || (key === 'ArrowDown' && at >= 0)) move(1)
      else if (key === 'k' || (key === 'ArrowUp' && at >= 0)) move(-1)
      else if (key === '?') setKeysShown((shown) => !shown)
      else if (key === 'Escape' && keysShown) setKeysShown(false)
      else if (!item) return
      else if (
        key === 'Enter' &&
        !event.repeat &&
        picked === itemKey(item) &&
        openKey !== itemKey(item) &&
        item.quickReply
      )
        quickAnswer(item)
      else if (key === 'ArrowRight' && openKey !== itemKey(item)) toggleItem(item)
      else if ((key === 'ArrowLeft' || key === 'Escape') && openKey === itemKey(item)) toggleItem(item)
      else if (key === 'r' && item.status === 'needs_you') void snooze(item, snoozeChoices(Date.now())[0]!.until)
      else if (key === 'c' && item.chatId) void openChat(item)
      else return
      event.preventDefault()
    }
    const onPointer = () => setSelected(null)
    document.addEventListener('keydown', onKey)
    document.addEventListener('pointerdown', onPointer)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('pointerdown', onPointer)
    }
  })

  const strings = t().panel
  const isRefreshing = loading || Boolean(openBoard?.refreshing)
  const moving = motion && !lessMotion

  const activeProposalsCount = useMemo(() => countActivePmoItems(proposalsState), [proposalsState])

  const needsYouTotal = board
    ? board.items.filter((item) => item.status === 'needs_you' && !isSnoozed(item, board.loadedAt)).length
    : 0
  const visibleOpenTotal = board
    ? board.items.filter((item) => !isSnoozed(item, board.loadedAt) && (showPmoCarriers || !isHiddenPmoCarrier(item)))
        .length
    : 0

  const topBar = html`<header class="topbar">
    <div class="top-tabs" role="tablist" aria-label=${strings.views.switcherLabel}>
      <button
        role="tab"
        class=${`top-tab${activeTab === 'inbox' ? ' active' : ''}`}
        aria-selected=${activeTab === 'inbox'}
        onClick=${() => changeTab('inbox')}
      >
        <span>${strings.views.inbox}</span>
        ${needsYouTotal > 0 ? html`<span class="tab-badge needs tabular">${needsYouTotal}</span>` : null}
      </button>
      <button
        role="tab"
        class=${`top-tab${activeTab === 'lanes' ? ' active' : ''}`}
        aria-selected=${activeTab === 'lanes'}
        onClick=${() => changeTab('lanes')}
      >
        <span>${strings.views.lanes}</span>
        ${visibleOpenTotal > 0 ? html`<span class="tab-badge tabular">${visibleOpenTotal}</span>` : null}
      </button>
      <button
        role="tab"
        class=${`top-tab${activeTab === 'pmo' ? ' active' : ''}`}
        aria-selected=${activeTab === 'pmo'}
        onClick=${() => changeTab('pmo')}
      >
        <span>${strings.views.pmo}</span>
        ${activeProposalsCount > 0 ? html`<span class="tab-badge accent tabular">${activeProposalsCount}</span>` : null}
      </button>
      <button
        role="tab"
        class=${`top-tab${activeTab === 'overview' ? ' active' : ''}`}
        aria-selected=${activeTab === 'overview'}
        onClick=${() => changeTab('overview')}
      >
        ${t().overview.title}
      </button>
    </div>

    <div class="top-actions">
      <button
        class="icon-button tiny"
        aria-label=${strings.refresh}
        title=${strings.refresh}
        aria-disabled=${isRefreshing}
        aria-busy=${isRefreshing}
        onClick=${() => {
          if (activeTab === 'overview') setOverviewRefresh((n) => n + 1)
          if (!loading) void refresh(FIRST_READ_RETRIES, true)
        }}
      >
        <${Icon} name="refresh" size=${13} spin=${isRefreshing} />
      </button>
      ${
        surface !== 'editor'
          ? html`<button
              class="icon-button tiny"
              aria-label=${strings.views.openWide}
              title=${strings.views.openWide}
              onClick=${() => void openWideBoardTab()}
            >
              <${Icon} name="maximize" size=${13} />
            </button>`
          : null
      }
      <button
        class=${`icon-button tiny${moving ? ' on' : ''}`}
        aria-label=${strings.motion.label}
        aria-pressed=${moving}
        aria-disabled=${lessMotion}
        title=${lessMotion ? strings.motion.system : motion ? strings.motion.on : strings.motion.off}
        onClick=${toggleMotion}
      >
        <${Icon} name=${moving ? 'motion' : 'still'} size=${13} />
      </button>
      <button
        class=${`icon-button tiny${customLanes.length ? ' on' : ''}`}
        aria-label=${strings.swimlanes.configure}
        title=${strings.swimlanes.configure}
        onClick=${() => setModalOpen(true)}
      >
        <${Icon} name="sliders" size=${13} />
      </button>
    </div>
  </header>`

  if (!board || !view || !kanban || !swimlanesView) {
    return html`<main ref=${mainRef} class=${isWide ? 'is-wide' : 'is-narrow'}>
      <div class="head">${topBar}</div>
      ${
        error
          ? html`<div class="notice danger" role="alert"><strong>${strings.cannotRead}</strong>${error}</div>`
          : html`<div class="skeleton"></div>
              <div class="skeleton"></div>
              <div class="skeleton"></div>`
      }
    </main>`
  }

  const displayNow = Math.max(board.loadedAt, clockNow)
  const doneWindowDays = board.doneWindowDays ?? 0
  // the first read only: later ones keep what is listed, and a refresh must not make room for a spinner
  const readingDone = doneLoading && doneState === null
  /** Still unread, or a floor when one of these bots finished more than is listed. */
  const doneCount = (items: BotItem[], bots = (!filterActive && doneState?.truncated) || []): number | string => {
    if (readingDone) return '…'
    const more = doneState?.truncated?.some((bot) => bots.includes(bot) || items.some((item) => item.bot === bot))
    return more ? `${items.length}+` : items.length
  }
  const discoveredBots = allDiscoveredBots(board)
  const unread = [
    ...board.failures,
    // the history of a bot that is not readable at all needs no second line
    ...(doneState?.failures ?? [])
      .filter((failure) => !board.failures.some((other) => other.bot === failure.bot))
      .map(({ bot, reason }) => ({ bot: `${bot} · ${t().status.done}`, reason }))
  ]
  const filterActive = view.bot !== null || view.team !== null || query.trim().length > 0
  const panorama = activeTab === 'overview'
  const showFilterStrip = !panorama && activeTab !== 'pmo' && (isWide || filterOpen || filterActive)

  const rowActions: RowActions = {
    expanded,
    details,
    openNote,
    foldsOpen,
    fresh: isFresh,
    quick: (item: BotItem) => getQuickEntry(item)?.state,
    answers: (item: BotItem) => getQuickEntry(item)?.payload.answers,
    onQuick: quickAnswer,
    onUndo: undoQuick,
    onSendNow: sendNowQuick,
    selected,
    onToggle: toggleItem,
    onOpenChat: openChat,
    onSnooze: snooze
  }

  function renderDecisions() {
    if (!board) return null
    const waiting = board.items
      .filter((item) => item.status === 'needs_you' && !item.answeredAt && !isSnoozed(item, displayNow))
      .sort(compareItems)
    if (!waiting.length) return null
    const uncappedAll = uncapped.includes('needs_you')
    const rows = uncappedAll ? waiting : waiting.slice(0, 5)
    const group: GroupView = {
      status: 'needs_you',
      label: t().overview.decisions,
      count: waiting.length,
      open: decisionsOpen,
      rows,
      hidden: waiting.length - rows.length,
      canCollapse: uncappedAll && waiting.length > 5
    }
    return html`<div class="ov-decisions">
      <${Group}
        group=${group}
        board=${board}
        now=${displayNow}
        showBot=${true}
        actions=${rowActions}
        onToggle=${() => setDecisionsOpen((v) => !v)}
        onMore=${() => setUncapped((list) => toggle(list, 'needs_you'))}
      />
    </div>`
  }

  const laneTagFor = (item: BotItem): { name: string; color: string } | null => {
    if (!customLanes.length) return null
    const id = matchSwimlane(item, customLanes)
    const found = id ? customLanes.find((lane) => lane.id === id) : undefined
    return found ? { name: found.name, color: found.color ?? 'slate' } : null
  }

  const renderCard = (item: BotItem, includeLaneTag: boolean) => {
    const key = itemKey(item)
    return html`<${KanbanCard}
      key=${key}
      item=${item}
      room=${board.groups.find((entry) => entry.id === item.groupId)?.name ?? null}
      avatar=${board.avatars[item.bot] ?? null}
      laneTag=${includeLaneTag ? laneTagFor(item) : null}
      now=${displayNow}
      expanded=${rowActions.expanded === key}
      detail=${rowActions.details[key]}
      openNote=${rowActions.openNote?.key === key ? rowActions.openNote.text : null}
      folds=${rowActions.foldsOpen?.key === key ? rowActions.foldsOpen : null}
      snoozedHere=${board.snoozedHere.includes(item.number)}
      fresh=${rowActions.fresh(item)}
      quick=${rowActions.quick(item)}
      answers=${rowActions.answers(item)}
      selected=${rowActions.selected === key}
      onToggle=${() => rowActions.onToggle(item)}
      onOpenChat=${() => rowActions.onOpenChat(item)}
      onSnooze=${(until: number | null) => rowActions.onSnooze(item, until)}
      onQuick=${() => rowActions.onQuick(item)}
      onAnswer=${(answers: Answer[]) => rowActions.onQuick(item, answers)}
      onUndo=${() => rowActions.onUndo(item)}
      onSendNow=${() => rowActions.onSendNow(item)}
    />`
  }

  const renderRow = (item: BotItem, inLane = false, laneTag: ReturnType<typeof laneTagFor> = null) => {
    const key = itemKey(item)
    return html`<${Row}
      key=${key}
      item=${item}
      room=${board.groups.find((entry) => entry.id === item.groupId)?.name ?? null}
      avatar=${board.avatars[item.bot] ?? null}
      laneTag=${laneTag}
      now=${displayNow}
      showBot=${view.bot === null}
      showStatusDot=${inLane}
      expanded=${rowActions.expanded === key}
      detail=${rowActions.details[key]}
      openNote=${rowActions.openNote?.key === key ? rowActions.openNote.text : null}
      folds=${rowActions.foldsOpen?.key === key ? rowActions.foldsOpen : null}
      snoozedHere=${board.snoozedHere.includes(item.number)}
      fresh=${rowActions.fresh(item)}
      quick=${rowActions.quick(item)}
      answers=${rowActions.answers(item)}
      selected=${rowActions.selected === key}
      onToggle=${() => rowActions.onToggle(item)}
      onOpenChat=${() => rowActions.onOpenChat(item)}
      onSnooze=${(until: number | null) => rowActions.onSnooze(item, until)}
      onQuick=${() => rowActions.onQuick(item)}
      onAnswer=${(answers: Answer[]) => rowActions.onQuick(item, answers)}
      onUndo=${() => rowActions.onUndo(item)}
      onSendNow=${() => rowActions.onSendNow(item)}
    />`
  }

  const renderEmpty = () =>
    html`<div class="empty">
      <strong>${view.empty === 'none' ? strings.nothing : strings.noneFiltered}</strong>
      <span class="muted">${view.empty === 'none' ? strings.carryOn : strings.pickOther}</span>
    </div>`

  const renderSnoozedShelf = () =>
    kanban.snoozed.length
      ? html`<section class="snoozed-shelf">
          <button
            class="group-head"
            aria-expanded=${snoozedShelfOpen}
            onClick=${() => setSnoozedShelfOpen(!snoozedShelfOpen)}
          >
            <span class="chevron"><${Icon} name="chevron" size=${12} /></span>
            <${StatusRing} status="snoozed" />
            <span class="group-label">${t().snoozedGroup}</span>
            <span class="group-count tabular">${kanban.snoozed.length}</span>
          </button>
          ${
            snoozedShelfOpen
              ? html`<ul class="rows">
                  ${kanban.snoozed.map((item) => renderRow(item))}
                </ul>`
              : null
          }
        </section>`
      : null

  const renderHiddenPmoToggle = () =>
    view.hiddenPmoCount > 0 || showPmoCarriers
      ? html`<div class="pmo-carrier-toggle">
          <span class="muted">${strings.views.hiddenPmo(view.hiddenPmoCount)}</span>
          <button class="link" onClick=${() => setShowPmoCarriers(!showPmoCarriers)}>
            ${showPmoCarriers ? strings.views.hideHiddenPmo : strings.views.showHiddenPmo}
          </button>
        </div>`
      : null

  const doneShown = showDone && doneWindowDays > 0
  const byStatus = isWide && wideLayout === 'columns'
  const boardStatuses = Object.fromEntries(
    ALL_STATUSES.map((status) => [status, kanban.columns.find((column) => column.status === status)?.items ?? []])
  ) as Record<ItemStatus, BotItem[]>
  const unfolded = byStatus
    ? [boardStatuses]
    : swimlanesView.lanes.filter((lane) => !collapsedLanes[lane.id]).map((lane) => lane.byStatus)
  const layout = boardLayout(
    size.width,
    size.height,
    unfolded.map((items) => STATUSES.map((status) => items[status].length))
  )
  const statusCount = (status: ItemStatus, items: BotItem[], bots?: string[]): StatusCount => ({
    status,
    label: status === 'done' ? t().doneWindow(doneWindowDays) : t().status[status],
    count: status === 'done' ? doneCount(items, bots) : items.length
  })

  /** Recent Done, newest first: as many as the window has room for, the rest one click away. */
  const recentDone = (id: string, items: BotItem[]) => {
    const picked = items.findIndex((item) => [expanded, selected].includes(itemKey(item))) + 1
    const cap = Math.max(layout.doneCap, picked)
    const all = Boolean(allDone[id])
    return {
      rows: all ? items : items.slice(0, cap),
      more:
        items.length > cap
          ? html`<button class="more" aria-expanded=${all} onClick=${() => setAllDone({ ...allDone, [id]: !all })}>
              ${all ? strings.showLess : moreLabel(items.length - cap)}
            </button>`
          : null
    }
  }

  /** The statuses of the whole board or of one lane. All fit the width, and an empty one keeps its share of it. */
  const renderStatuses = (items: Record<ItemStatus, BotItem[]>, lane?: SwimlaneBucket) => {
    const filled = STATUSES.filter((status) => items[status].length > 0)
    const done = recentDone(lane?.id ?? '', items.done)
    const beside = doneShown && layout.doneBeside && filled.length > 0
    const columns: ItemStatus[] = layout.columns === 4 && filled.length ? [...STATUSES] : [...filled]
    // an open card gets the room to be read and answered in
    const track = (status: ItemStatus) =>
      `minmax(0,${items[status].some((item) => itemKey(item) === expanded) ? 2 : 1}fr)`
    const tracks =
      layout.columns === 4
        ? [...columns, ...(beside ? (['done'] as const) : [])].map(track).join(' ')
        : `repeat(${Math.min(2, columns.length)},minmax(0,1fr))`
    const heading = (status: ItemStatus) => {
      const { label, count } = statusCount(status, items[status], lane?.bots)
      return html`<header class="kcol-head">
        <${StatusRing} status=${status} />
        <span class="kcol-title">${label}</span>
        <span class="kcol-count tabular">${count}</span>
      </header>`
    }
    const listLabel = (status: ItemStatus) => [lane?.name, statusCount(status, []).label].filter(Boolean).join(' · ')
    return html`<div class="status-grid" style=${`grid-template-columns:${tracks || 'minmax(0,1fr)'}`}>
      ${columns.map(
        (status, at) =>
          html`<section
            class=${`kcol kcol-${status}${layout.columns === 2 && at % 2 === 0 && at === columns.length - 1 ? ' whole' : ''}`}
            key=${status}
          >
            ${heading(status)}
            ${
              items[status].length
                ? html`<ul class="kcol-cards" aria-label=${listLabel(status)}>
                    ${items[status].map((item) => renderCard(item, !lane))}
                  </ul>`
                : null
            }
          </section>`
      )}
      ${
        doneShown && (beside || items.done.length || readingDone)
          ? html`<section class=${`kcol kcol-done${beside ? '' : ' whole'}`} key="done">
              ${heading('done')}
              ${
                items.done.length
                  ? html`<ul
                      class="rows done-rows"
                      style=${`--across:${layout.doneAcross}`}
                      aria-label=${listLabel('done')}
                    >
                      ${done.rows.map((item) => renderRow(item, false, lane ? null : laneTagFor(item)))}
                    </ul>`
                  : readingDone
                    ? html`<p class="kcol-empty loading-pill muted" role="status">
                        <span class="sync-dot"></span>${strings.loadingDone}
                      </p>`
                    : null
              }
              ${done.more}
            </section>`
          : null
      }
    </div>`
  }

  const layoutSwitch = () =>
    html`<div class="layout-switch">
      ${
        wideLayout === 'matrix' && swimlanesView.mode === 'auto'
          ? html`<button class="link" onClick=${() => setModalOpen(true)}>${strings.swimlanes.configure}</button>`
          : null
      }
      <div class="view-tabs" role="group" aria-label=${strings.views.wideLayoutLabel}>
        <button
          class=${`view-tab${wideLayout === 'columns' ? ' active' : ''}`}
          aria-pressed=${wideLayout === 'columns'}
          onClick=${() => changeWideLayout('columns')}
        >
          ${strings.views.kanban}
        </button>
        <button
          class=${`view-tab${wideLayout === 'matrix' ? ' active' : ''}`}
          aria-pressed=${wideLayout === 'matrix'}
          onClick=${() => changeWideLayout('matrix')}
        >
          ${strings.views.swimlanes}
        </button>
      </div>
    </div>`

  const shownStatuses = ALL_STATUSES.filter((status) => status !== 'done' || doneShown)

  const renderLane = (lane: SwimlaneBucket) => {
    const collapsed = Boolean(collapsedLanes[lane.id])
    const done = recentDone(lane.id, lane.byStatus.done)
    return html`<section class=${`lane lane-c-${lane.color}`} key=${lane.id}>
      <button
        class="lane-head"
        aria-expanded=${!collapsed}
        onClick=${() => setCollapsedLanes((all) => ({ ...all, [lane.id]: !collapsed }))}
      >
        <span class="lane-dot" aria-hidden="true"></span>
        <span class="chevron"><${Icon} name="chevron" size=${12} /></span>
        <span class="lane-name clamp1" title=${lane.name}>${lane.name}</span>
        <${StatusCounts}
          counts=${shownStatuses.map((status) => statusCount(status, lane.byStatus[status], lane.bots))}
        />
      </button>
      ${
        collapsed
          ? null
          : !lane.counts.total
            ? html`<p class="lane-empty muted">${strings.columnEmpty}</p>`
            : isWide
              ? renderStatuses(lane.byStatus, lane)
              : html`<ul class="rows lane-rows" aria-label=${lane.name}>
                    ${[...laneFlatItems(lane, false), ...done.rows].map((item) => renderRow(item, true))}
                  </ul>
                  ${done.more}`
      }
    </section>`
  }

  const renderLanes = () =>
    html`<div class="lanes-wrap">
      ${
        // the column headings already say it all when the four stand side by side
        byStatus && layout.columns === 4 && STATUSES.some((status) => boardStatuses[status].length)
          ? null
          : html`<${StatusCounts}
              words=${true}
              counts=${shownStatuses.map((status) => statusCount(status, boardStatuses[status]))}
            />`
      }
      ${
        shownStatuses.every((status) => !boardStatuses[status].length) && !readingDone && !swimlanesView.lanes.length
          ? renderEmpty()
          : byStatus
            ? renderStatuses(boardStatuses)
            : swimlanesView.lanes.map(renderLane)
      }
      ${renderSnoozedShelf()} ${renderHiddenPmoToggle()}
    </div>`

  return html`<main ref=${mainRef} class=${isWide ? 'is-wide' : 'is-narrow'}>
    <${Glide}
      on=${moving}
      view=${[
        ...[activeTab, wideLayout, scope, query, showDone, showPmoCarriers, customLanes],
        ...[board.fromCache, !doneState, !healthState, !proposalsState, seenState]
      ]}
      hold=${hold}
    />
    <div class="head">
      ${topBar}
      ${
        panorama
          ? null
          : html`<${HealthStrip}
              health=${board.health}
              healthLoading=${healthLoading}
              now=${displayNow}
              doneCount=${doneCount(board.doneItems ?? [], doneState?.truncated)}
              doneWindowDays=${doneWindowDays}
              doneLoading=${doneLoading}
              doneLoaded=${doneState !== null}
              showDone=${showDone}
              showFilterControl=${!isWide && activeTab !== 'pmo'}
              filterOpen=${filterOpen}
              filterActive=${filterActive}
              refreshing=${isRefreshing}
              onToggleDone=${toggleShowDone}
              onToggleFilter=${() => setFilterOpen(!filterOpen)}
              onOpenWorkspace=${openWorkspace}
            />`
      }
    </div>
    ${
      !panorama && isWide && activeTab !== 'pmo'
        ? html`<${PmoWideBar}
            payload=${proposalsState}
            now=${displayNow}
            deliveryMap=${dispatchDeliveryMap}
            onOpenPmoTab=${() => changeTab('pmo')}
            onDispatch=${(proposal: PmoProposal) => dispatchQueueRef.current?.schedule(proposal.id, proposal)}
            onUndoDispatch=${(id: string) => dispatchQueueRef.current?.undo(id)}
            onSendNowDispatch=${(id: string) => void dispatchQueueRef.current?.sendNow(id)}
            onDismiss=${(id: string) => void dismissProposal(id)}
            onOpenBotChat=${(bot: string) => void openBotChatByName(bot)}
          />`
        : null
    }
    ${
      showFilterStrip
        ? html`<div class="filter-strip">
            <div class="search-row">
              <input
                class="search-input"
                type="search"
                placeholder=${strings.views.searchPlaceholder}
                aria-label=${strings.views.searchPlaceholder}
                value=${query}
                onInput=${(event: Event) => setQuery((event.target as HTMLInputElement).value)}
              />
              ${
                filterActive
                  ? html`<button
                      class="link clear-filter"
                      onClick=${() => {
                        setScope(EVERY_BOT)
                        setQuery('')
                      }}
                    >
                      ${strings.views.clearFilter}
                    </button>`
                  : null
              }
            </div>
            ${
              view.bots.length > 1 || view.teams.length > 0
                ? html`<${BotStrip}
                    bots=${view.bots}
                    teams=${view.teams}
                    current=${{ bot: view.bot, group: view.team }}
                    onPick=${setScope}
                  />`
                : null
            }
            ${isWide && activeTab === 'lanes' ? layoutSwitch() : null}
          </div>`
        : null
    }
    ${
      keysShown
        ? html`<dl class="keys" aria-label=${strings.keysTitle}>
            <dt><kbd>J</kbd> <kbd>K</kbd></dt>
            <dd>${strings.keys.move}</dd>
            <dt><kbd>↵</kbd></dt>
            <dd>${strings.keys.send}</dd>
            <dt><kbd>1</kbd>…<kbd>9</kbd></dt>
            <dd>${strings.keys.pick}</dd>
            <dt><kbd>→</kbd> <kbd>←</kbd></dt>
            <dd>${strings.keys.fold}</dd>
            <dt><kbd>R</kbd></dt>
            <dd>${strings.keys.snooze}</dd>
            <dt><kbd>C</kbd></dt>
            <dd>${strings.keys.chat}</dd>
            <dt><kbd>?</kbd></dt>
            <dd>${strings.keys.help}</dd>
          </dl>`
        : null
    }
    <p class=${`announce${announce?.failed ? ' failed' : ''}`} role="status" aria-live="polite">
      ${announce?.text ?? ''}
    </p>
    ${
      swimlaneSettingError
        ? html`<div class="notice danger" role="status">${strings.swimlanes.invalidSetting(swimlaneSettingError)}</div>`
        : null
    }
    ${
      unread.length
        ? html`<div class="notice" role="status">
            <strong>${strings.partial}</strong
            >${unread.map((failure) => html`<div>${strings.failure(failure.bot, failure.reason)}</div>`)}
          </div>`
        : null
    }
    ${error ? html`<div class="notice danger" role="alert"><strong>${strings.refreshFailed}</strong>${error}</div>` : null}
    ${
      panorama
        ? html`<${OverviewView} compact=${!isWide} refresh=${overviewRefresh} now=${displayNow}>
          ${renderDecisions()}
        </${OverviewView}>`
        : activeTab === 'pmo'
          ? html`<${PmoView}
              payload=${proposalsState}
              loading=${proposalsLoading}
              now=${displayNow}
              deliveryMap=${dispatchDeliveryMap}
              isWide=${isWide}
              onDispatch=${(proposal: PmoProposal) => dispatchQueueRef.current?.schedule(proposal.id, proposal)}
              onUndoDispatch=${(id: string) => dispatchQueueRef.current?.undo(id)}
              onSendNowDispatch=${(id: string) => void dispatchQueueRef.current?.sendNow(id)}
              onDismiss=${(id: string) => void dismissProposal(id)}
              onRestore=${(id: string) => void restoreProposal(id)}
              onOpenBotChat=${(bot: string) => void openBotChatByName(bot)}
            />`
          : activeTab === 'inbox'
            ? html`<div class="inbox-wrap">
                ${
                  view.empty
                    ? renderEmpty()
                    : view.groups.map(
                        (group) =>
                          html`<${Group}
                            key=${group.status}
                            group=${group}
                            board=${board}
                            now=${displayNow}
                            showBot=${view.bot === null}
                            actions=${rowActions}
                            onToggle=${() => setFolds((all) => ({ ...all, [group.status]: !group.open }))}
                            onMore=${() => setUncapped((list) => toggle(list, group.status))}
                          />`
                      )
                }
                ${renderHiddenPmoToggle()}
              </div>`
            : renderLanes()
    }
    ${
      modalOpen
        ? html`<${SwimlaneModal}
            lanes=${customLanes}
            discoveredBots=${discoveredBots}
            onSave=${saveSwimlanes}
            onClose=${() => setModalOpen(false)}
          />`
        : null
    }
  </main>`
}
