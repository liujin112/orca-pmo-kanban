// The panel / custom-editor <-> worker contract, declared once so worker and UI surfaces share it.
export type OpenItemStatus = 'needs_you' | 'in_progress' | 'waiting' | 'planned'
export type ItemStatus = OpenItemStatus | 'done'
export type PrimaryTab = 'inbox' | 'lanes' | 'pmo' | 'overview'
export type WideLanesLayout = 'columns' | 'matrix'
export type ViewMode = PrimaryTab | 'kanban' | 'swimlanes'

/** One bot item (open, or recently completed when fetched for the Done window). */
export type BotItem = {
  /** When bot names collide across paired hosts, carry the exact server selector. */
  source?: string
  bot: string
  number: number
  status: ItemStatus
  title: string
  /** The question the bot asked, when it asked one. */
  question: string | null
  /** What the item waits on, when it waits. */
  waitsOn: string | null
  /** The event of the question the bot asks now: an answer is tied to it, a new question is not. */
  questionId: string | null
  /** The reply the bot recommends when it asks one question: what the row offers in one gesture. */
  quickReply: { question: string; label: string } | null
  /** When an answer to that question left this panel, while the bot has not taken it yet. */
  answeredAt: number | null
  createdAt: number
  /** The chat the item belongs to, whose workspace a press opens. */
  chatId: string | null
  /** Optional chat title, used for swimlane fallback keyword matching. */
  chatTitle?: string | null
  /** The bot group whose room the item was raised in, by id; null for one of the bot's own chats. */
  groupId: string | null
  /** The first deadline the title, question or waits-on note names, or null. */
  deadline: Deadline | null
  /** The pull requests the bot linked to the item, as Orca last checked them. */
  prs: LinkedPr[]
  /** Set aside until then, in Orca or in this panel; null when it is not. */
  snoozedUntil: number | null
  /** When the item was last updated, when reported by the CLI. */
  updatedAt?: number | null
  /** When a completed item was closed, when reported by the CLI. */
  closedAt?: number | null
  /** True when the item's description carries a `pmo-proposals` fenced block (never embeds raw text). */
  hasPmoProposals?: boolean
}

/** A pull request linked to an item; Orca fills its state when it has checked it, else only the ref. */
export type LinkedPr = {
  repo: string
  number: number
  url: string
  title: string | null
  state: 'open' | 'draft' | 'merged' | 'closed' | null
  checks: 'success' | 'failure' | 'pending' | null
}

export type Deadline = {
  /** As the row shows it, in the panel's language: `Dec 1`, `Friday`, `12月1日`, or `Le 27/11`. */
  label: string
  /** The day it names, or null for a word that names none. */
  at: number | null
  /** Announced as a deadline and already past. */
  overdue: boolean
}

/** One item to unfold, optionally with its description or history folds open. */
export type FocusRequest = { number: number; open?: ('detail' | 'history')[]; unfold?: boolean }

export type ItemDetail = {
  /** What the bot asks, at most five, each with the replies it offers (the recommended one marked). */
  decisions: { question: string; replies: { label: string; recommended: boolean }[] }[]
  /** Questions past the fifth, left to the chat. */
  moreDecisions: number
  /** The text that explains the ask: the question's own prose, else the bot's latest comment. Markdown. */
  explanation: string | null
  /** The item's description, Markdown as the bot wrote it. */
  description: string | null
  /** The activity, newest first, without what the explanation already shows. */
  history: { at: number; who: 'owner' | 'bot'; text: string }[]
}

/** A bot group, as Orca's Bots sidebar lists it: its name and its members, by bot name, in order. */
export type BotGroup = { id: string; name: string; members: string[] }

/** User-configured workstream swimlane mapping bots (and optional fallback keywords) to a lane. */
export type SwimlaneConfig = {
  id: string
  name: string
  color?: string
  bots: string[]
  keywords?: string[]
}

/** One live working agent observed via `orca worktree ps`. */
export type ActiveWorker = {
  id: string
  worktreeId: string
  repo: string
  branch: string | null
  name: string
  agent: string | null
  bot: string | null
  task: string | null
  host: string | null
  startedAt: number | null
}

/** One non-bot-home worktree with no live working agent, observed via `orca worktree ps`. */
export type IdleWorktree = {
  worktreeId: string
  repo: string
  branch: string | null
  name: string
  path: string | null
  host: string | null
  bot: string | null
  lastActivityAt: number | null
}

/** Concise workspace and worker health snapshot attached to the board. */
export type WorkspaceHealth = {
  activeWorkers: number
  idleWorktrees: number
  needsYouCount: number
  workers: ActiveWorker[]
  idleList: IdleWorktree[]
  loadedAt: number
  error: string | null
}

/** Lightweight response payload for recent Done items fetched separately from `board.load`. */
export type DonePayload = {
  doneItems: BotItem[]
  doneWindowDays: number
  loadedAt: number
  loading?: boolean
  /** Bots that completed more inside the window than is listed: their count is a floor. */
  truncated?: string[]
  /** Bots whose history could not be read this time, with why; what the last read found stays listed. */
  failures?: Board['failures']
}

/** Lightweight response payload for Workspace & Worker health fetched separately from `board.load`. */
export type HealthPayload = {
  health: WorkspaceHealth
  loading?: boolean
}

export type PmoProposalCategory = 'gpu' | 'cpu'

export type PmoAlert = {
  level: 'info' | 'warn' | 'error'
  text: string
}

export type PmoProgressStatus = 'on_track' | 'attention' | 'blocked' | 'done'

export type PmoProgressItem = {
  id: string
  mainline: string
  status: PmoProgressStatus
  summary: string
  bot?: string
}

export type PmoFollowUpKind = 'next' | 'watch'

export type PmoFollowUpItem = {
  id: string
  kind: PmoFollowUpKind
  title: string
  detail: string
  bot?: string
  source?: string
}

export type PmoProposal = {
  id: string
  category: PmoProposalCategory
  title: string
  goal: string
  bot: string
  environment?: string | null
  usesGpu: boolean
  eta: string
  deliverable: string
  prompt: string
  rationale?: string
}

export type PmoFeed = {
  version: 1
  generatedAt: string
  windowLabel?: string
  summary?: string
  alerts: PmoAlert[]
  inProgress?: PmoProgressItem[]
  followUps?: PmoFollowUpItem[]
  proposals: PmoProposal[]
  source?: 'file' | 'item'
  sourceRef?: string
}

export type PmoDispatchedRecord = {
  at: number
  bot: string
  title: string
}

/** Lightweight response payload for PMO proposals fetched off the `board.load` critical path (<= 128 KiB). */
export type ProposalsPayload = {
  feed: PmoFeed | null
  dispatched: Record<string, PmoDispatchedRecord>
  dismissed: string[]
  loadedAt: number
  loading?: boolean
  error?: string | null
}

export type Board = {
  items: BotItem[]
  /** Recently completed items within `doneWindowDays`, newest closed first (merged in UI from `board.done`). */
  doneItems?: BotItem[]
  /** Active Done-window length in days (0 means Done fetching is disabled). */
  doneWindowDays?: number
  /** Bots whose items could not be read, with why. */
  failures: { bot: string; reason: string }[]
  /** Why the last read failed altogether: what is shown is older than it looks. */
  error?: string
  loadedAt: number
  /** Every discovered bot name, including bots with zero open items. */
  allBots?: string[]
  /** The bot groups on this computer, in the sidebar's order. */
  groups: BotGroup[]
  /** Each bot's mascot as Orca draws it, a data URL keyed by bot name; oversized/missing ones are left out. */
  avatars: Record<string, string>
  /** Items this panel set aside, which it can bring back; one set aside in Orca is only shown. */
  snoozedHere: number[]
  /** The paired Orca server each bot of another computer lives on, by bot name; this computer's bots are left out. */
  servers?: Record<string, string>
  /** Real-time active worker and idle worktree health metrics (merged in UI from `board.health`). */
  health?: WorkspaceHealth
  /** True when served immediately from cached snapshot while a background refresh runs. */
  fromCache?: boolean
  /** True while Phase A open-item refresh is currently in flight. */
  refreshing?: boolean
}

declare module 'orca' {
  interface PluginRequests {
    'board.overview': { input: { force?: boolean } | undefined; output: import('./overview').Overview }
    'overview.open': { input: { key: string }; output: { opened: boolean } }
    /** Fast lean open items + metadata read through the `orca` CLI (instant from cache when available). */
    'board.load': { output: Board }
    /** Forces a fresh Phase A open-item read (and triggers background Done + Health refresh). */
    'board.refresh': { output: Board }
    /** Recent completed items within `doneWindowDays`, cached and fetched off the `board.load` critical path. */
    'board.done': { input: { force?: boolean } | undefined; output: DonePayload }
    /** Workspace & active worker health from `orca worktree ps`, cached and fetched off `board.load`. */
    'board.health': { input: { force?: boolean } | undefined; output: HealthPayload }
    /** PMO proposals feed (local file or `[PMO]` item auto-discovery), cached and capped <= 128 KiB. */
    'board.proposals': { input: { force?: boolean } | undefined; output: ProposalsPayload }
    /** Dispatches a PMO proposal to its target bot via `orca orchestration send --type handoff`. */
    'proposal.dispatch': {
      input: { id: string; bot: string; title: string; prompt: string; environment?: string | null }
      output: { dispatched: boolean; reason?: string; dispatchedAt?: number }
    }
    /** Marks a PMO proposal as dismissed in plugin storage. */
    'proposal.dismiss': { input: { id: string }; output: { dismissed: string[] } }
    /** Restores a previously dismissed PMO proposal. */
    'proposal.restore': { input: { id: string }; output: { dismissed: string[] } }
    /** Opens a bot's active chat/workspace by bot name (used by PMO proposal cards). */
    'bot.openChat': { input: { bot: string }; output: { opened: boolean; reason?: string } }
    /** Opens the full-width `.pmoboard` custom editor tab from the narrow sidebar. */
    'board.openWide': { input: undefined; output: { opened: boolean; reason?: string } }
    /** One item's full content, as `orca bot item show` gives it. */
    'item.show': { input: { number: number; bot?: string; source?: string }; output: ItemDetail }
    /** Shows the bot's workspace holding this chat, where the person answers. */
    'chat.open': {
      input: { chatId: string; bot?: string; source?: string }
      output: { opened: boolean; reason?: string }
    }
    /** Opens a workspace/worktree by id from the health drawer. */
    'workspace.open': {
      input: { workspaceId: string; host?: string | null }
      output: { opened: boolean; reason?: string }
    }
    /** Unfolds one item in every open panel: what a command or `orca plugin dev request` uses to show it. */
    'item.focus': { input: FocusRequest; output: { posted: boolean } }
    /** Sends the person's answers into the chat that owns the item, once the item still waits on them. */
    'item.answer': {
      input: {
        number: number
        answers: { question: string; reply: string }[]
        bot?: string
        source?: string
        questionId?: string | null
      }
      output: { sent: boolean; reason?: string }
    }
    /** Sets an item aside until a time, or brings it back with null; kept in the plugin's own store. */
    'item.snooze': { input: { number: number; until: number | null; bot?: string; source?: string }; output: Board }
  }
  interface PluginPanelEvents {
    'item.focus': FocusRequest
    /** Lean open board changed since the panel last heard. */
    'board.changed': Board
    /** Recent Done items finished loading or changed in background Phase B. */
    'board.done.changed': DonePayload
    /** Workspace & worker health finished loading or changed in background Phase B. */
    'board.health.changed': HealthPayload
    /** PMO proposals feed or dispatch/dismiss state changed in background Phase B. */
    'board.proposals.changed': ProposalsPayload
  }
}
