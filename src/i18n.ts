// Every string the plugin shows or sends, in English, Simplified Chinese, French and Korean.
// The worker and UI surfaces both read it, so it imports no runtime modules.
import type { ItemStatus } from './protocol'

export type Language = 'en' | 'zh' | 'fr' | 'ko'

type Host = {
  document?: unknown
  navigator?: { language?: string }
  process?: { env?: Record<string, string | undefined> }
}

/** The machine's language: the panel asks its page, the worker its runtime, then `LANG`. */
export function detectLanguage(): Language {
  const host = globalThis as Host
  let locale = ''
  if (host.document !== undefined) locale = host.navigator?.language ?? ''
  else {
    try {
      locale = Intl.DateTimeFormat().resolvedOptions().locale
    } catch {
      locale = ''
    }
    if (!locale || locale === 'und') locale = host.process?.env?.LANG ?? ''
  }
  return localeLanguage(locale)
}

export function localeLanguage(locale: string): Language {
  const tag = locale.toLowerCase().split(/[-_.@]/)[0]
  return tag === 'zh' || tag === 'ko' || tag === 'fr' ? tag : 'en'
}

let current: Language = detectLanguage()

export const language = (): Language => current

/** The language the person picked in the plugin's settings, or the machine's when they left it on auto. */
export function resolveLanguage(setting: unknown): Language {
  return setting === 'en' || setting === 'zh' || setting === 'fr' || setting === 'ko' ? setting : detectLanguage()
}

/** Set from the plugin's Language setting, and by tests so they do not depend on the machine. */
export function setLanguage(next: Language): void {
  current = next
}

/** A day a relative word names, whatever language the bot wrote it in. */
export type RelativeDay = 'today' | 'tonight' | 'tomorrow' | 0 | 1 | 2 | 3 | 4 | 5 | 6

const plural = (count: number, one: string, many: string) => (count === 1 ? one : many)

const enDate = (at: number, options: Intl.DateTimeFormatOptions) => new Date(at).toLocaleDateString('en-US', options)
const enShortDate = (at: number) => enDate(at, { month: 'short', day: 'numeric' })

const en = {
  overview: {
    summary: (bots: number | string, workers: number | string) => `${bots} bots · ${workers} active workers`,
    details: 'Task details',
    title: 'Work overview',
    mine: 'My Orca',
    only: 'Active only',
    sort: 'Highest cost first',
    newest: 'By activity',
    decisions: 'Needs your decision',
    status: { running: 'Running', waiting: 'Needs input', failed: 'Failed', done: 'Finished', unknown: 'Unknown' },
    quota: 'Ark left',
    today: 'Today',
    tokens: 'Tokens',
    total: 'Total',
    local: 'Local',
    remote: 'Devbox',
    cost: 'Cost',
    estimate: 'est.',
    partial: 'Partial',
    rounds: 'turns',
    unassigned: 'Unattributed',
    direct: 'Bot only',
    workerTotal: 'Worker total today, including resumed work',
    active: 'active',
    idle: 'Idle bots',
    history: 'Finished workers',
    main: 'Main chat',
    default: 'Default',
    actual: 'In use',
    model: 'Model',
    duration: 'Duration',
    current: 'This state',
    start: 'Started',
    ago: 'Updated',
    none: 'No workers found',
    noActive: 'No active workers in this view',
    empty: 'No bots found on connected hosts.',
    unknown: 'Unknown',
    untitled: 'Untitled task',
    noNote: 'No progress note yet',
    open: 'Open workspace',
    noTarget: 'Cannot verify this workspace. Check the host connection and refresh.',
    offline: 'Unable to refresh. Any rows shown are from the last snapshot.',
    incomplete: 'Some work is unverified. Counts show confirmed workers only.',
    unreachable: 'Unreachable',
    read: 'Reading work…',
    key: 'Click a task to open its workspace. Use the arrow for details.',
    missing: 'No Ark summary yet',
    stale: 'Ark summary expired',
    invalid: 'Cannot verify the Ark summary',
    updated: 'Snapshot'
  },
  locale: 'en-US',
  status: {
    needs_you: 'Needs you',
    in_progress: 'In progress',
    waiting: 'Waiting',
    planned: 'Planned',
    done: 'Done',
    canceled: 'Canceled'
  } as Record<ItemStatus | 'canceled', string>,
  snoozedGroup: 'Snoozed',
  doneWindow: (days: number) => `Done (${days}d)`,
  doneCount: (count: number, days: number) => `${count} done (${days}d)`,
  unassignedLane: 'Unassigned',

  age: (count: number, unit: 'minute' | 'hour' | 'day') => `${count}${{ minute: 'm', hour: 'h', day: 'd' }[unit]}`,
  shortDate: enShortDate,
  dayLabel: (at: number) => enDate(at, { weekday: 'short', month: 'short', day: 'numeric' }),
  time: (at: number) => new Date(at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }),

  deadlineOn: (_token: string, at: number) => enShortDate(at),
  overdueSince: (_token: string, at: number) => `Overdue since ${enShortDate(at)}`,
  dueToday: 'Today',
  relativeDay: (day: RelativeDay) =>
    typeof day === 'number'
      ? ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][day]!
      : { today: 'Today', tonight: 'Tonight', tomorrow: 'Tomorrow' }[day],

  needYou: (count: number) => plural(count, '1 item needs you', `${count} items need you`),
  acrossBots: (count: number) => ` across ${count} bots`,
  forBot: (bot: string, text: string) => `${bot}: ${text}`,
  oldestFor: (age: string) => `Oldest one waiting for ${age}.`,
  oldestSince: (date: string) => `Oldest one waiting since ${date}.`,
  waitsOn: (note: string) => `Waiting on: ${note}`,
  more: (hidden: number) => `Show ${hidden} more`,
  pr: {
    failing: 'checks failing',
    running: 'checks running',
    passed: 'checks passed',
    open: 'open',
    draft: 'draft',
    merged: 'merged',
    closed: 'closed'
  },
  snooze: {
    tomorrow: 'tomorrow',
    monday: 'Monday',
    week: 'in a week',
    name: (day: number) => `Snooze until ${enDate(day, { weekday: 'long', month: 'long', day: 'numeric' })}, 9 AM`,
    when: (day: number) => `${enDate(day, { weekday: 'short', month: 'short', day: 'numeric' })}, 9 AM`
  },

  cutAt: (count: number) => `cut off at ${count} items`,
  answerBody: (number: number, title: string, answers: readonly { question: string; reply: string }[]) =>
    [
      `Answer from your owner to item ${number} "${title}", sent from the PMO Kanban panel.`,
      '',
      ...answers.map((answer) =>
        answers.length > 1
          ? `- ${answer.question}\n  Answer: ${answer.reply}`
          : `Question: ${answer.question}\nAnswer: ${answer.reply}`
      ),
      '',
      `Only you can write the item, so it still shows Needs you: first record this answer and move it on with orca bot item set ${number} --status in-progress --comment '<the answer>', then carry on.`
    ].join('\n'),
  answerSubject: (number: number) => `Your answer to item ${number}`,
  pickAnAnswer: 'Pick or write an answer',
  noLongerNeedsYou: 'This item no longer needs your answer',
  otherOwner: (number: number, bot: string) => `Item ${number} belongs to ${bot} here. Refresh, then open it again`,
  alreadyAnswered: (bot: string) => `You already answered; ${bot} has not read it yet`,
  chatGone: 'This chat is no longer open in Orca',
  readingYourAnswer: (bot: string, time: string) => `${bot} to read your answer, sent at ${time}`,
  unreadable: (bots: readonly string[]) =>
    bots.length === 1 ? `${bots[0]} unreadable` : `${bots.length} bots unreadable`,
  tooltipNothing: (missing: string) => `PMO Kanban: nothing needs you${missing}`,
  tooltipWaiting: (cards: string, bots: string, missing: string) => `PMO Kanban: ${cards}${bots}${missing}`,
  tooltipFailed: (reason: string) => `PMO Kanban: could not read the bots (${reason})`,
  notifyOne: (bot: string) => `${bot} needs you`,
  notifyMany: (count: number) => `${count} new items need you`,

  fields: { title: 'title', description: 'description', doneMeans: 'done criteria', status: 'status' } as Record<
    string,
    string
  >,
  movedAfterAnswer: (to: string) => `Moved to ${to} after your answer`,
  moved: (to: string) => `Moved to ${to}`,
  created: 'Item created',
  editedFields: (fields: string) => `Edited: ${fields}`,
  edited: 'Edited',

  panel: {
    title: 'PMO Kanban',
    filterByBot: 'Filter by bot or group',
    all: 'All',
    botTitle: (bot: string, needsYou: number, open: number) =>
      `${bot}: ${needsYou ? `${needsYou} ${plural(needsYou, 'needs', 'need')} you, ` : ''}${open} open`,
    botLabel: (bot: string, needsYou: number) =>
      `${bot}${needsYou ? `, ${needsYou} ${plural(needsYou, 'needs', 'need')} you` : ''}`,
    groupTitle: (group: string, members: readonly string[], needsYou: number, open: number) =>
      `${group} · ${members.join(', ')}\n${needsYou ? `${needsYou} ${plural(needsYou, 'needs', 'need')} you, ` : ''}${open} open`,
    groupLabel: (group: string, members: readonly string[], needsYou: number) =>
      `${group}, group of ${members.join(', ')}${needsYou ? `, ${needsYou} ${plural(needsYou, 'needs', 'need')} you` : ''}`,
    inGroup: (bot: string, group: string) => `${bot} in ${group}`,
    openGroupChat: (group: string) => `Open the ${group} conversation`,
    linkedPrs: 'Linked pull requests',
    prsHead: 'Pull requests',
    prsIn: (repo: string) => `Pull requests · ${repo}`,
    prNumber: (number: number) => `PR #${number}`,
    prNotRead: 'not read yet',
    morePrs: (count: number) => `${count} more pull request${count > 1 ? 's' : ''}`,
    openPr: (ref: string, state: string | null) => `Open pull request ${ref} on GitHub${state ? `, ${state}` : ''}`,
    snoozedBringBack: (day: string) => `Snoozed until ${day} · Bring back`,
    snoozedInOrca: (day: string) => `Snoozed in Orca until ${day}`,
    snoozedUntil: (day: string) => `Snoozed until ${day}`,
    snooze: 'Snooze',
    snoozeMenu: 'Snooze the item until',
    waitLine: {
      needsYou: 'needs your answer',
      answered: 'has your answer, not read yet',
      waiting: 'is waiting',
      working: 'is working on it',
      planned: 'has it planned',
      done: 'completed it'
    },
    notSent: 'The answer was not sent',
    send: (reply: string | null) => (reply ? `Send "${reply}"` : 'Send answer'),
    sending: 'Sending…',
    openChatOf: (bot: string) => `Open ${bot}'s chat`,
    openChat: 'Open chat',
    sentTo: (bot: string) => `Sent to ${bot}, who picks the item back up.`,
    loadingItem: 'Loading the item',
    unreadableContent: (reason: string) => `Could not read the item: ${reason}`,
    botAsks: 'What the bot asks you',
    itemStands: 'Where the item stands',
    suggested: 'Suggested answers',
    recommended: 'Suggested',
    moreReplies: (count: number) => `+ ${count} more ${plural(count, 'answer', 'answers')} in the chat`,
    ownAnswer: 'Other: your own answer',
    yourAnswer: 'Your answer',
    writeOwn: 'Other…',
    write: 'Write your answer…',
    freeAnswer: 'Free answer, in the chat',
    moreQuestions: (count: number) => `+ ${count} more ${plural(count, 'question', 'questions')} in the chat`,
    showLess: 'Show less',
    readMore: 'Read more',
    details: 'Details',
    history: 'History',
    older: (count: number) => `Show ${count} older`,
    you: 'You',
    newSince: 'New since your last visit',
    newPrefix: 'New, ',
    prOf: (ref: string, label: string) => `${ref}: ${label}`,
    undoTitle: (reply: string) => `Undo sending "${reply}" (4s)`,
    undoLabel: (reply: string) => `Undo sending ${reply}`,
    undo: 'Undo',
    change: 'Change',
    answersLeave: 'Your answers leave in a few seconds',
    sendNow: 'Send now',
    sendAgain: 'Send again',
    answeredMark: '(answered)',
    answerLeaves: (reply: string) => `"${reply}" leaves in a few seconds`,
    sendingNow: 'Sending',
    sentShort: (bot: string) => `Sent to ${bot}`,
    replyTip: (reply: string, bot: string) => `Reply "${reply}" to ${bot}`,
    replyLabel: (reply: string, bot: string) => `Reply ${reply} to ${bot}`,
    snoozeTomorrowKey: 'Snooze until tomorrow, 9 AM (R)',
    snoozeTomorrow: 'Snooze until tomorrow, 9 AM',
    quickSent: (reply: string, bot: string, number: number, group: string) =>
      `"${reply}" sent to ${bot}. Item ${number} moves to ${group}.`,
    chatNotOpened: 'The chat could not be opened',
    refresh: 'Refresh',
    refreshing: 'Refreshing…',
    loadingDone: 'Loading recent done…',
    doneLoadingPill: (days: number) => `Done (${days}d) …`,
    readFailed: 'The items could not be read.',
    reading: 'Reading the items…',
    cannotRead: 'Could not read',
    nothingFor: (bot: string) => `${bot}: nothing needs you`,
    nothing: 'Nothing needs you',
    unread: (count: number) => `${count} unread`,
    carryOn: 'The bots carry on; their next request lands here.',
    partial: 'Some bots could not be read',
    failure: (bot: string, reason: string) => `${bot}: ${reason}`,
    refreshFailed: 'Last refresh failed',
    noneFiltered: 'No items for this filter',
    pickOther: 'Pick another bot.',
    keysTitle: 'Keyboard shortcuts',
    keys: {
      move: 'next, previous item',
      send: 'send the recommended answer',
      pick: 'answer the open question',
      fold: 'expand, collapse',
      snooze: 'snooze until tomorrow, 9 AM',
      chat: "open the bot's chat",
      help: 'show or hide this help'
    },
    views: {
      switcherLabel: 'Board view',
      inbox: 'Inbox',
      lanes: 'Lanes',
      pmo: 'PMO',
      kanban: 'Columns',
      swimlanes: 'Matrix',
      wideLayoutLabel: 'Wide board layout',
      openWide: 'Open wide board (.pmoboard)',
      filterToggle: 'Filter & search',
      searchPlaceholder: 'Search items…',
      clearFilter: 'Clear filter',
      hiddenPmo: (count: number) => `${count} hidden [PMO] ${plural(count, 'feed', 'feeds')}`,
      showHiddenPmo: 'Show',
      hideHiddenPmo: 'Hide'
    },
    columnEmpty: 'No items',
    completedAt: (when: string) => `Done ${when}`,
    answerFailedHint: 'Could not deliver answer via Orca CLI. Retry or answer in chat:',
    health: {
      stripLabel: 'Workspace health',
      loading: 'Checking…',
      working: (count: number) => `${count} working`,
      idle: (count: number) => `${count} idle worktrees`,
      needsYou: (count: number) => `${count} needs you`,
      compactSummary: (active: number, idle: number) => `${active} active · ${idle} idle WT`,
      doneCompact: (count: number | string, days: number) => `${days}d: ${count}`,
      doneCompactLoading: (days: number) => `${days}d …`,
      activeWorkersTitle: 'Active workers',
      idleWorktreesTitle: 'Idle worktrees (24h)',
      noActiveWorkers: 'No active workers right now.',
      noIdleWorktrees: 'No idle worktrees in the last 24h.',
      unavailable: (reason: string) => `Worktree health unavailable: ${reason}`,
      openWorkspace: 'Open workspace',
      idleSince: (age: string) => `idle ${age}`,
      runningFor: (age: string) => `running ${age}`
    },
    swimlanes: {
      configure: 'Configure swimlanes',
      autoNotice: 'Grouping by Orca bot groups. Configure custom workstream swimlanes anytime.',
      modalTitle: 'Workstream Swimlanes',
      modalSubtitle:
        'Group bots and optional fallback keywords into workstreams. Leave empty to group by Orca bot groups automatically.',
      addLane: 'Add swimlane',
      emptyLanes: 'No custom swimlanes configured. Currently using Orca bot groups automatically.',
      laneNamePlaceholder: 'Swimlane name (e.g. Product & UI)',
      botsLabel: 'Bots',
      noBotsYet: 'No bots discovered yet. Add a bot name below.',
      addBotPlaceholder: 'Add bot name…',
      addBotButton: 'Add',
      keywordsLabel: 'Fallback keywords (optional, comma-separated)',
      keywordsPlaceholder: 'e.g. ui, design, checkout',
      moveUp: 'Move up',
      moveDown: 'Move down',
      deleteLane: 'Delete swimlane',
      exportJson: 'Export JSON',
      importJson: 'Import JSON',
      copyJson: 'Copy JSON',
      saveFile: 'Save file…',
      copied: 'Copied!',
      applyImport: 'Apply JSON',
      importPlaceholder: 'Paste a JSON array of swimlane objects…',
      importApplied: (count: number) => `Loaded ${count} ${plural(count, 'swimlane', 'swimlanes')}`,
      resetAuto: 'Reset to auto',
      cancel: 'Cancel',
      save: 'Save',
      close: 'Close',
      invalidSetting: (reason: string) => `Invalid swimlanesJson setting: ${reason}`,
      colorLabel: 'Lane color',
      laneItems: (count: number) => plural(count, '1 item', `${count} items`),
      needsBadge: (count: number) => `${count} needs you`,
      activeBadge: (count: number) => `${count} active`,
      waitingBadge: (count: number) => `${count} waiting`,
      doneBadge: (count: number) => `${count} done`,
      compactNeeds: (count: number) => `${count} needs`,
      compactActive: (count: number) => `${count} active`,
      compactDone: (count: number) => `${count} 7d`
    },
    pmo: {
      defaultTitle: 'PMO Briefing',
      loading: 'Loading PMO briefing…',
      inProgressHeading: 'In Progress',
      followUpsHeading: 'Next Steps & Watchlist',
      proposalsHeading: 'Dispatchable Tasks',
      progressStatus: {
        on_track: 'On track',
        attention: 'Attention',
        blocked: 'Blocked',
        done: 'Done'
      },
      nextTag: 'Next',
      watchTag: 'Watch',
      gpuGroup: 'Long-Running / GPU',
      cpuGroup: 'Zero-GPU / Research & Prep',
      gpuTag: 'GPU',
      cpuTag: '0-GPU',
      rationaleLabel: 'Why now',
      goalLabel: 'Goal',
      deliverableLabel: 'Deliverable',
      previewPrompt: 'Preview prompt',
      hidePrompt: 'Hide prompt',
      dispatch: 'Dispatch',
      dispatching: 'Dispatching…',
      dispatchPending: 'Dispatching in 4s…',
      dispatchNow: 'Send now',
      dispatched: 'Dispatched',
      dispatchedAt: (when: string) => `Dispatched ${when}`,
      dismiss: 'Dismiss',
      dismissFollowUp: 'Dismiss reminder',
      restore: 'Restore',
      dismissedCount: (count: number) => `${count} dismissed`,
      openBotChat: (bot: string) => `Open ${bot}'s chat`,
      retry: 'Retry',
      dispatchFailed: 'Failed to dispatch proposal',
      sourceItem: (ref: string) => `Item ${ref}`,
      sourceFile: 'Local file',
      updatedAgo: (when: string) => `Updated ${when}`,
      wideBarLabel: (count: number, label: string) => `${label} · ${count} ${plural(count, 'proposal', 'proposals')}`,
      wideBarBriefing: (proposals: number, followUps: number, inProgress: number, label: string) => {
        const parts: string[] = []
        if (inProgress > 0) parts.push(`${inProgress} in progress`)
        if (followUps > 0) parts.push(`${followUps} ${plural(followUps, 'follow-up', 'follow-ups')}`)
        if (proposals > 0) parts.push(`${proposals} ${plural(proposals, 'task', 'tasks')}`)
        return parts.length ? `${label} · ${parts.join(' · ')}` : label
      },
      openTab: 'Open PMO tab',
      emptyTitle: 'No active PMO briefing',
      emptyHint:
        'Publish a bot item titled "[PMO] ..." with a ```pmo-proposals JSON block (works across paired servers automatically), or set pmoFeedPath in plugin settings.',
      emptyAllHandled: 'All PMO items in this briefing have been handled.'
    }
  }
}

export type Strings = typeof en

const zhDate = (at: number, options: Intl.DateTimeFormatOptions) => new Date(at).toLocaleDateString('zh-CN', options)
const zhShortDate = (at: number) => {
  const d = new Date(at)
  return `${d.getMonth() + 1}月${d.getDate()}日`
}
const zhDay = (at: number) => zhDate(at, { month: 'numeric', day: 'numeric', weekday: 'short' })

const zh: Strings = {
  overview: {
    summary: (bots: number | string, workers: number | string) => `${bots} 个 Bot · ${workers} 个 Worker 运行中`,
    details: '任务详情',
    title: '工作全景',
    mine: '我的 Orca',
    only: '只看活跃',
    sort: '费用从高到低',
    newest: '按活跃度',
    decisions: '等你决定',
    status: { running: '运行中', waiting: '等决定', failed: '异常', done: '已结束', unknown: '状态未知' },
    quota: 'Ark 剩余',
    today: '今日',
    tokens: 'Token',
    total: '合计',
    local: '本机',
    remote: '开发机',
    cost: '费用',
    estimate: '估算',
    partial: '部分统计',
    rounds: '轮',
    unassigned: '未归属',
    direct: 'Bot 自身',
    workerTotal: '该 Worker 今日合计，含续跑',
    active: '运行中',
    idle: '空闲 Bot',
    history: '已结束的 Worker',
    main: '主会话',
    default: '默认',
    actual: '实际',
    model: '模型',
    duration: '耗时',
    current: '当前状态',
    start: '开始',
    ago: '更新',
    none: '未发现子 Worker',
    noActive: '当前没有可见的活跃 Worker',
    empty: '已连接的主机上还没有 Bot。',
    unknown: '未知',
    untitled: '未命名任务',
    noNote: '还没有进度说明',
    open: '打开工作区',
    noTarget: '无法确认工作区。请检查主机连接后刷新。',
    offline: '刷新失败。下方如有任务，显示的是上次结果。',
    incomplete: '部分任务状态未核实，只统计已确认在运行的 Worker。',
    unreachable: '未连接',
    read: '正在读取任务…',
    key: '点任务打开工作区，点箭头看详情。',
    missing: '暂无 Ark 汇总',
    stale: 'Ark 汇总已过期',
    invalid: '无法核实 Ark 汇总',
    updated: '快照'
  },
  locale: 'zh-CN',
  status: {
    needs_you: '待你处理',
    in_progress: '进行中',
    waiting: '等待中',
    planned: '计划中',
    done: '已完成',
    canceled: '已取消'
  },
  snoozedGroup: '已延后',
  doneWindow: (days) => `已完成 (${days}天)`,
  doneCount: (count, days) => `近 ${days} 天完成 ${count} 项`,
  unassignedLane: '未分组',

  age: (count, unit) => `${count}${{ minute: '分钟', hour: '小时', day: '天' }[unit]}`,
  shortDate: zhShortDate,
  dayLabel: zhDay,
  time: (at) => new Date(at).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false }),

  deadlineOn: (_token, at) => zhShortDate(at),
  overdueSince: (_token, at) => `已逾期 (${zhShortDate(at)})`,
  dueToday: '今天',
  relativeDay: (day) =>
    typeof day === 'number'
      ? ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][day]!
      : { today: '今天', tonight: '今晚', tomorrow: '明天' }[day],

  needYou: (count) => `${count} 项待你处理`,
  acrossBots: (count) => ` · ${count} 个机器人`,
  forBot: (bot, text) => `${bot}：${text}`,
  oldestFor: (age) => `最早一项已等待 ${age}。`,
  oldestSince: (date) => `最早一项始于 ${date}。`,
  waitsOn: (note) => `等待：${note}`,
  more: (hidden) => `展开其余 ${hidden} 项`,
  pr: {
    failing: '检查失败',
    running: '检查中',
    passed: '检查通过',
    open: '开启中',
    draft: '草稿',
    merged: '已合并',
    closed: '已关闭'
  },
  snooze: {
    tomorrow: '明天',
    monday: '下周一',
    week: '一周后',
    name: (day) => `延后至 ${zhDate(day, { month: 'long', day: 'numeric', weekday: 'long' })} 上午 9 点`,
    when: (day) => `${zhDay(day)} 09:00`
  },

  cutAt: (count) => `最多展示 ${count} 项`,
  answerBody: (number, title, answers) =>
    [
      `来自所有者的回复，针对事项 ${number}「${title}」（由 PMO 看板面板发送）。`,
      '',
      ...answers.map((answer) =>
        answers.length > 1
          ? `- ${answer.question}\n  回复：${answer.reply}`
          : `问题：${answer.question}\n回复：${answer.reply}`
      ),
      '',
      `事项只有你能改，所以它现在仍显示「需要你」：请先用 orca bot item set ${number} --status in-progress --comment '<回复内容>' 记下这条回复并把事项转为进行中，再据此继续推进。`
    ].join('\n'),
  answerSubject: (number) => `事项 ${number} 的回复`,
  pickAnAnswer: '请选择或输入回复内容',
  noLongerNeedsYou: '该事项已不再等待你的回复',
  otherOwner: (number, bot) => `这里的事项 ${number} 属于 ${bot}，请刷新后重新打开`,
  alreadyAnswered: (bot) => `你已经回复过了，${bot} 尚未读取`,
  chatGone: '该会话在 Orca 中已关闭',
  readingYourAnswer: (bot, time) => `等待 ${bot} 读取你于 ${time} 发送的回复`,
  unreadable: (bots) => (bots.length === 1 ? `${bots[0]} 读取失败` : `${bots.length} 个机器人读取失败`),
  tooltipNothing: (missing) => `PMO 看板：暂无待处理事项${missing}`,
  tooltipWaiting: (cards, bots, missing) => `PMO 看板：${cards}${bots}${missing}`,
  tooltipFailed: (reason) => `PMO 看板：无法读取机器人（${reason}）`,
  notifyOne: (bot) => `${bot} 需要你的回复`,
  notifyMany: (count) => `${count} 项新事项待你处理`,

  fields: { title: '标题', description: '描述', doneMeans: '完成标准', status: '状态' },
  movedAfterAnswer: (to) => `回复后流转至「${to}」`,
  moved: (to) => `流转至「${to}」`,
  created: '创建了事项',
  editedFields: (fields) => `更新了：${fields}`,
  edited: '已更新',

  panel: {
    title: 'PMO 看板',
    filterByBot: '按机器人或分组筛选',
    all: '全部',
    botTitle: (bot, needsYou, open) => `${bot}：${needsYou ? `${needsYou} 项待处理，` : ''}${open} 项进行中`,
    botLabel: (bot, needsYou) => `${bot}${needsYou ? `，${needsYou} 项待处理` : ''}`,
    groupTitle: (group, members, needsYou, open) =>
      `${group} · ${members.join('、')}\n${needsYou ? `${needsYou} 项待处理，` : ''}${open} 项开放`,
    groupLabel: (group, members, needsYou) =>
      `${group}（${members.join('、')}）${needsYou ? `，${needsYou} 项待处理` : ''}`,
    inGroup: (bot, group) => `${bot} · ${group}`,
    openGroupChat: (group) => `打开 ${group} 群聊`,
    linkedPrs: '关联 PR',
    prsHead: '关联 PR',
    prsIn: (repo) => `关联 PR · ${repo}`,
    prNumber: (number) => `PR #${number}`,
    prNotRead: '尚未同步',
    morePrs: (count) => `展开其余 ${count} 个 PR`,
    openPr: (ref, state) => `在 GitHub 打开 ${ref}${state ? `（${state}）` : ''}`,
    snoozedBringBack: (day) => `已延后至 ${day} · 立即恢复`,
    snoozedInOrca: (day) => `已在 Orca 中延后至 ${day}`,
    snoozedUntil: (day) => `延后至 ${day}`,
    snooze: '延后',
    snoozeMenu: '延后事项至',
    waitLine: {
      needsYou: '等待你的回复',
      answered: '已收到回复，尚未读取',
      waiting: '等待中',
      working: '正在处理',
      planned: '已排期',
      done: '已完成'
    },
    notSent: '回复未能发送',
    send: (reply) => (reply ? `发送「${reply}」` : '发送回复'),
    sending: '发送中…',
    openChatOf: (bot) => `打开 ${bot} 的对话`,
    openChat: '打开对话',
    sentTo: (bot) => `已发送给 ${bot}，机器人将接续处理。`,
    loadingItem: '正在加载事项详情',
    unreadableContent: (reason) => `无法读取详情：${reason}`,
    botAsks: '机器人向你提问',
    itemStands: '当前进展',
    suggested: '推荐回复',
    recommended: '推荐',
    moreReplies: (count) => `对话中还有 ${count} 个选项`,
    ownAnswer: '其他：自定义回复',
    yourAnswer: '你的回复',
    writeOwn: '自定义回复…',
    write: '输入你的回复…',
    freeAnswer: '请在对话中自由回复',
    moreQuestions: (count) => `对话中还有 ${count} 个问题`,
    showLess: '收起',
    readMore: '展开全文',
    details: '详细说明',
    history: '动态记录',
    older: (count) => `查看更早的 ${count} 条`,
    you: '你',
    newSince: '上次查看后的新请求',
    newPrefix: '未读，',
    prOf: (ref, label) => `${ref}：${label}`,
    undoTitle: (reply) => `撤回「${reply}」（4 秒内）`,
    undoLabel: (reply) => `撤回发送 ${reply}`,
    undo: '撤回',
    change: '修改',
    answersLeave: '回复将在几秒后发出',
    sendNow: '立即发送',
    sendAgain: '重新发送',
    answeredMark: '（已回复）',
    answerLeaves: (reply) => `「${reply}」将在几秒后发送`,
    sendingNow: '正在发送',
    sentShort: (bot) => `已发给 ${bot}`,
    replyTip: (reply, bot) => `快捷回复「${reply}」给 ${bot}`,
    replyLabel: (reply, bot) => `回复 ${reply} 给 ${bot}`,
    snoozeTomorrowKey: '延后至明天 09:00 (R)',
    snoozeTomorrow: '延后至明天 09:00',
    quickSent: (reply, bot, number, group) => `已回复「${reply}」给 ${bot}，事项 #${number} 移至「${group}」。`,
    chatNotOpened: '未能打开该对话',
    refresh: '刷新',
    refreshing: '正在刷新…',
    loadingDone: '正在加载近期已完成…',
    doneLoadingPill: (days) => `已完成 (${days}天) …`,
    readFailed: '读取事项失败。',
    reading: '正在读取事项…',
    cannotRead: '读取失败',
    nothingFor: (bot) => `${bot}：暂无待你处理事项`,
    nothing: '暂无待你处理事项',
    unread: (count) => `${count} 项未读`,
    carryOn: '机器人正在自主推进，需要决策时会汇总到这里。',
    partial: '部分机器人读取失败',
    failure: (bot, reason) => `${bot}：${reason}`,
    refreshFailed: '上次刷新失败',
    noneFiltered: '当前筛选条件下无事项',
    pickOther: '试试切换其他机器人或视图。',
    keysTitle: '键盘快捷键',
    keys: {
      move: '切换下一项 / 上一项',
      send: '一键发送推荐回复',
      pick: '按数字选择当前问题的回复',
      fold: '展开 / 收起详情',
      snooze: '延后至明天 09:00',
      chat: '打开机器人对话',
      help: '显示 / 隐藏快捷键说明'
    },
    views: {
      switcherLabel: '看板视图',
      inbox: '待办',
      lanes: '泳道',
      pmo: '提案',
      kanban: '状态列',
      swimlanes: '泳道矩阵',
      wideLayoutLabel: '宽屏布局',
      openWide: '宽屏打开 (.pmoboard)',
      filterToggle: '筛选与搜索',
      searchPlaceholder: '搜索事项…',
      clearFilter: '清除筛选',
      hiddenPmo: (count) => `已隐藏 ${count} 条 [PMO] 提案源`,
      showHiddenPmo: '显示',
      hideHiddenPmo: '隐藏'
    },
    columnEmpty: '暂无事项',
    completedAt: (when) => `完成于 ${when}`,
    answerFailedHint: '未能通过 Orca CLI 发送回复，请重试或前往对话回复：',
    health: {
      stripLabel: '工作区健康状态',
      loading: '检测中…',
      working: (count) => `${count} 运行中`,
      idle: (count) => `${count} 空闲工作树`,
      needsYou: (count) => `${count} 待处理`,
      compactSummary: (active, idle) => `在跑 ${active} · 闲置WT ${idle}`,
      doneCompact: (count, days) => `${days}天完成 ${count}`,
      doneCompactLoading: (days) => `${days}天 …`,
      activeWorkersTitle: '运行中的 Agent',
      idleWorktreesTitle: '空闲工作树（近 24 小时）',
      noActiveWorkers: '当前没有运行中的 Agent。',
      noIdleWorktrees: '近 24 小时无空闲工作树。',
      unavailable: (reason) => `工作树状态暂不可用：${reason}`,
      openWorkspace: '打开工作区',
      idleSince: (age) => `空闲 ${age}`,
      runningFor: (age) => `运行 ${age}`
    },
    swimlanes: {
      configure: '配置泳道',
      autoNotice: '当前按 Orca 机器人分组自动归类，点击配置可自定义业务线泳道。',
      modalTitle: '配置业务线泳道',
      modalSubtitle: '为每条泳道分配机器人与可选兜底关键词；留空时自动按 Orca 机器人分组展示。',
      addLane: '新建泳道',
      emptyLanes: '尚未配置自定义泳道，当前自动按 Orca 机器人分组展示。',
      laneNamePlaceholder: '泳道名称（例如：产品与前端）',
      botsLabel: '分配机器人',
      noBotsYet: '暂未发现机器人，可在下方手动添加名称。',
      addBotPlaceholder: '输入机器人名称…',
      addBotButton: '添加',
      keywordsLabel: '兜底关键词（可选，逗号分隔）',
      keywordsPlaceholder: '例如：ui, design, frontend',
      moveUp: '上移',
      moveDown: '下移',
      deleteLane: '删除泳道',
      exportJson: '导出 JSON',
      importJson: '导入 JSON',
      copyJson: '复制 JSON',
      saveFile: '保存文件…',
      copied: '已复制！',
      applyImport: '应用 JSON',
      importPlaceholder: '粘贴泳道 JSON 数组…',
      importApplied: (count) => `已载入 ${count} 条泳道`,
      resetAuto: '恢复自动分组',
      cancel: '取消',
      save: '保存',
      close: '关闭',
      invalidSetting: (reason) => `swimlanesJson 设置无效：${reason}`,
      colorLabel: '泳道颜色',
      laneItems: (count) => `${count} 项`,
      needsBadge: (count) => `${count} 待处理`,
      activeBadge: (count) => `${count} 进行中`,
      waitingBadge: (count) => `${count} 等待中`,
      doneBadge: (count) => `${count} 已完成`,
      compactNeeds: (count) => `${count}待`,
      compactActive: (count) => `${count}进`,
      compactDone: (count) => `${count}完`
    },
    pmo: {
      defaultTitle: 'PMO 简报',
      loading: '正在加载 PMO 简报…',
      inProgressHeading: '在干的事怎么样了',
      followUpsHeading: '后续待办 & 可关注',
      proposalsHeading: '可派发后台任务',
      progressStatus: {
        on_track: '正常',
        attention: '关注',
        blocked: '阻塞',
        done: '已完成'
      },
      nextTag: '下一步',
      watchTag: '可关注',
      gpuGroup: '长耗时 / 占 GPU',
      cpuGroup: '零 GPU / 调研与准备',
      gpuTag: 'GPU',
      cpuTag: '零GPU',
      rationaleLabel: '依据',
      goalLabel: '目标',
      deliverableLabel: '产出',
      previewPrompt: '查看指令',
      hidePrompt: '收起指令',
      dispatch: '派发',
      dispatching: '派发中…',
      dispatchPending: '4 秒后派发…',
      dispatchNow: '立即派发',
      dispatched: '已派发',
      dispatchedAt: (when) => `已于 ${when} 派发`,
      dismiss: '跳过',
      dismissFollowUp: '已知晓 / 跳过',
      restore: '恢复',
      dismissedCount: (count) => `已跳过 ${count} 项`,
      openBotChat: (bot) => `打开 ${bot} 的对话`,
      retry: '重试',
      dispatchFailed: '派发失败',
      sourceItem: (ref) => `事项 ${ref}`,
      sourceFile: '本地文件',
      updatedAgo: (when) => `更新于 ${when}`,
      wideBarLabel: (count, label) => `${label} · ${count} 条待派发`,
      wideBarBriefing: (proposals, followUps, inProgress, label) => {
        const parts: string[] = []
        if (inProgress > 0) parts.push(`进行中 ${inProgress}`)
        if (followUps > 0) parts.push(`后续 ${followUps}`)
        if (proposals > 0) parts.push(`待派发 ${proposals}`)
        return parts.length ? `${label} · ${parts.join(' · ')}` : label
      },
      openTab: '查看提案',
      emptyTitle: '暂无活跃 PMO 简报',
      emptyHint:
        '发布标题以 [PMO] 开头并包含 ```pmo-proposals JSON 代码块的机器人事项（跨配对服务器自动发现），或在插件设置中指定 pmoFeedPath 本地文件。',
      emptyAllHandled: '本期简报中的事项已全部处理。'
    }
  }
}

const frDate = (at: number, options: Intl.DateTimeFormatOptions) => new Date(at).toLocaleDateString('fr-FR', options)

const FRENCH_MONTH =
  /janvier|février|fevrier|mars|avril|mai|juin|juillet|août|aout|septembre|octobre|novembre|décembre|decembre/iu

const frShortDate = (at: number) => frDate(at, { day: '2-digit', month: '2-digit' })
/** A date the bot wrote in French is shown as written; one written in English as a French day. */
const frToken = (token: string, at: number) =>
  /\p{L}/u.test(token) && !FRENCH_MONTH.test(token) ? frShortDate(at) : token

const fr: Strings = {
  overview: en.overview,
  locale: 'fr-FR',
  status: {
    needs_you: 'Besoin de toi',
    in_progress: 'En cours',
    waiting: 'En attente',
    planned: 'Prévu',
    done: 'Terminée',
    canceled: 'Annulée'
  },
  snoozedGroup: 'Reportées',
  doneWindow: (days) => `Terminées (${days} j)`,
  doneCount: (count, days) => `${count} terminées (${days} j)`,
  unassignedLane: 'Non assigné',

  age: (count, unit) => `${count} ${{ minute: 'min', hour: 'h', day: 'j' }[unit]}`,
  shortDate: frShortDate,
  dayLabel: (at) => frDate(at, { weekday: 'short', day: '2-digit', month: '2-digit' }),
  time: (at) => new Date(at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }),

  deadlineOn: (token, at) => `Le ${frToken(token, at)}`,
  overdueSince: (token, at) => `Dépassée le ${frToken(token, at)}`,
  dueToday: "Aujourd'hui",
  relativeDay: (day) =>
    typeof day === 'number'
      ? ['Dimanche', 'Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi'][day]!
      : { today: "Aujourd'hui", tonight: 'Ce soir', tomorrow: 'Demain' }[day],

  needYou: (count) => plural(count, "1 carte t'attend", `${count} cartes t'attendent`),
  acrossBots: (count) => ` chez ${count} bots`,
  forBot: (bot, text) => `${bot} : ${text}`,
  oldestFor: (age) => `La plus ancienne depuis ${age}.`,
  oldestSince: (date) => `La plus ancienne depuis le ${date}.`,
  waitsOn: (note) => `Attend : ${note}`,
  more: (hidden) => (hidden === 1 ? "Voir l'autre carte" : `Voir les ${hidden} autres`),
  pr: {
    failing: 'checks en échec',
    running: 'checks en cours',
    passed: 'checks OK',
    open: 'ouverte',
    draft: 'brouillon',
    merged: 'mergée',
    closed: 'fermée'
  },
  snooze: {
    tomorrow: 'demain',
    monday: 'lundi',
    week: 'dans une semaine',
    name: (day) => `Reporter à ${frDate(day, { weekday: 'long', day: 'numeric', month: 'long' })}, 9 h`,
    when: (day) => `${frDate(day, { weekday: 'short', day: 'numeric', month: 'short' })}, 9 h`
  },

  cutAt: (count) => `coupé à ${count} cartes`,
  answerBody: (number, title, answers) =>
    [
      `Réponse de ton propriétaire à la carte ${number} « ${title} », envoyée depuis le panneau PMO Kanban.`,
      '',
      ...answers.map((answer) =>
        answers.length > 1
          ? `- ${answer.question}\n  Réponse : ${answer.reply}`
          : `Question : ${answer.question}\nRéponse : ${answer.reply}`
      ),
      '',
      `Toi seul peux modifier la carte, elle affiche donc encore « Needs you » : consigne d'abord cette réponse et fais-la avancer avec orca bot item set ${number} --status in-progress --comment '<la réponse>', puis continue.`
    ].join('\n'),
  answerSubject: (number) => `Ta réponse à la carte ${number}`,
  pickAnAnswer: 'Choisis ou écris une réponse',
  noLongerNeedsYou: "La carte n'attend plus ta réponse",
  otherOwner: (number, bot) => `La carte ${number} appartient ici à ${bot}. Rafraîchis, puis rouvre-la`,
  alreadyAnswered: (bot) => `Tu as déjà répondu ; ${bot} ne l'a pas encore lu`,
  chatGone: "Ce chat n'est plus ouvert dans Orca",
  readingYourAnswer: (bot, time) => `que ${bot} lise ta réponse, envoyée à ${time}`,
  unreadable: (bots) => (bots.length === 1 ? `${bots[0]} illisible` : `${bots.length} bots illisibles`),
  tooltipNothing: (missing) => `PMO Kanban : rien ne t'attend${missing}`,
  tooltipWaiting: (cards, bots, missing) => `PMO Kanban : ${cards}${bots}${missing}`,
  tooltipFailed: (reason) => `PMO Kanban : lecture impossible (${reason})`,
  notifyOne: (bot) => `${bot} a besoin de toi`,
  notifyMany: (count) => `${count} nouvelles cartes t'attendent`,

  fields: { title: 'titre', description: 'description', doneMeans: 'critère de fin', status: 'statut' },
  movedAfterAnswer: (to) => `Passée en ${to} après ta réponse`,
  moved: (to) => `Passée en ${to}`,
  created: 'Carte créée',
  editedFields: (fields) => `Modifiée : ${fields}`,
  edited: 'Modifiée',

  panel: {
    ...en.panel,
    title: 'PMO Kanban',
    filterByBot: 'Filtrer par bot ou groupe',
    all: 'Tous',
    botTitle: (bot, needsYou, open) => `${bot} : ${needsYou ? `${needsYou} t'attendent, ` : ''}${open} ouvertes`,
    botLabel: (bot, needsYou) => `${bot}${needsYou ? `, ${needsYou} t'attendent` : ''}`,
    groupTitle: (group, members, needsYou, open) =>
      `${group} · ${members.join(', ')}\n${needsYou ? `${needsYou} t'attendent, ` : ''}${open} ouvertes`,
    groupLabel: (group, members, needsYou) =>
      `${group}, groupe de ${members.join(', ')}${needsYou ? `, ${needsYou} t'attendent` : ''}`,
    inGroup: (bot, group) => `${bot} dans ${group}`,
    openGroupChat: (group) => `Ouvrir la conversation de ${group}`,
    linkedPrs: 'Pull requests liées',
    prsHead: 'Pull requests',
    prsIn: (repo) => `Pull requests · ${repo}`,
    prNumber: (number) => `PR #${number}`,
    prNotRead: 'pas encore lue',
    morePrs: (count) => `${count} autre${count > 1 ? 's' : ''} PR`,
    openPr: (ref, state) => `Ouvrir sur GitHub la PR ${ref}${state ? `, ${state}` : ''}`,
    snoozedBringBack: (day) => `Reportée au ${day} · Remettre`,
    snoozedInOrca: (day) => `Reportée dans Orca au ${day}`,
    snoozedUntil: (day) => `Reportée au ${day}`,
    snooze: 'Reporter',
    snoozeMenu: "Reporter la carte jusqu'à",
    waitLine: {
      needsYou: 'attend ta réponse',
      answered: 'a ta réponse, pas encore lue',
      waiting: 'attend',
      working: 'y travaille',
      planned: "l'a prévue",
      done: "l'a terminée"
    },
    notSent: "La réponse n'est pas partie",
    send: (reply) => `Envoyer ${reply ? `« ${reply} »` : 'la réponse'}`,
    sending: 'Envoi…',
    openChatOf: (bot) => `Ouvrir le chat de ${bot}`,
    openChat: 'Ouvrir le chat',
    sentTo: (bot) => `Envoyée à ${bot}, qui reprend la carte.`,
    loadingItem: 'Lecture de la carte',
    unreadableContent: (reason) => `Contenu illisible : ${reason}`,
    botAsks: 'Ce que le bot te demande',
    itemStands: 'Où en est la carte',
    suggested: 'Réponses proposées',
    recommended: 'Suggérée',
    moreReplies: (count) => `+ ${count} autres réponses dans le chat`,
    ownAnswer: 'Autre : ta propre réponse',
    yourAnswer: 'Ta réponse',
    writeOwn: 'Autre…',
    write: 'Écris ta réponse…',
    freeAnswer: 'Réponse libre, dans le chat',
    moreQuestions: (count) => `+ ${count} autres questions dans le chat`,
    showLess: 'Réduire',
    readMore: 'Lire la suite',
    details: 'Détail',
    history: 'Historique',
    older: (count) => `Voir les ${count} plus anciens`,
    you: 'Toi',
    newSince: 'Nouvelle depuis ton passage',
    newPrefix: 'Nouvelle, ',
    prOf: (ref, label) => `${ref} : ${label}`,
    undoTitle: (reply) => `Annuler l'envoi de « ${reply} » (4 s)`,
    undoLabel: (reply) => `Annuler l'envoi de ${reply}`,
    undo: 'Annuler',
    change: 'Changer',
    answersLeave: 'Tes réponses partent dans quelques secondes',
    sendNow: 'Envoyer maintenant',
    sendAgain: 'Renvoyer',
    answeredMark: '(répondu)',
    answerLeaves: (reply) => `« ${reply} » part dans quelques secondes`,
    sendingNow: 'Envoi en cours',
    sentShort: (bot) => `Envoyée à ${bot}`,
    replyTip: (reply, bot) => `Répondre « ${reply} » à ${bot}`,
    replyLabel: (reply, bot) => `Répondre ${reply} à ${bot}`,
    snoozeTomorrowKey: 'Reporter à demain, 9 h (R)',
    snoozeTomorrow: 'Reporter à demain, 9 h',
    quickSent: (reply, bot, number, group) => `« ${reply} » envoyé à ${bot}. La carte ${number} passe ${group}.`,
    chatNotOpened: "Le chat n'a pas pu être ouvert",
    refresh: 'Rafraîchir',
    refreshing: 'Actualisation…',
    loadingDone: 'Chargement des terminées…',
    doneLoadingPill: (days) => `Terminées (${days} j) …`,
    readFailed: "Les cartes n'ont pas pu être lues.",
    reading: 'Lecture des cartes…',
    cannotRead: 'Lecture impossible',
    nothingFor: (bot) => `${bot} : rien ne t'attend`,
    nothing: "Rien ne t'attend",
    unread: (count) => (count === 1 ? '1 non lue' : `${count} non lues`),
    carryOn: 'Les bots continuent ; leur prochaine demande arrive ici.',
    partial: 'Lecture incomplète',
    failure: (bot, reason) => `${bot} : ${reason}`,
    refreshFailed: 'Dernier rafraîchissement en échec',
    noneFiltered: 'Aucune carte pour ce filtre',
    pickOther: 'Choisis un autre bot ou un autre projet.',
    keysTitle: 'Raccourcis clavier',
    keys: {
      move: 'carte suivante, précédente',
      send: 'envoyer la réponse conseillée',
      pick: 'répondre à la question ouverte',
      fold: 'déplier, replier',
      snooze: 'reporter à demain, 9 h',
      chat: 'ouvrir le chat du bot',
      help: 'afficher ou masquer cette aide'
    },
    views: {
      ...en.panel.views,
      switcherLabel: 'Vue du tableau',
      inbox: 'Boîte',
      lanes: 'Lignes',
      pmo: 'PMO',
      kanban: 'Colonnes',
      swimlanes: 'Matrice'
    },
    columnEmpty: 'Aucune carte',
    completedAt: (when) => `Terminée ${when}`,
    health: {
      ...en.panel.health,
      loading: 'Vérification…'
    }
  }
}

const koDate = (at: number, options: Intl.DateTimeFormatOptions) => new Date(at).toLocaleDateString('ko-KR', options)
const koShortDate = (at: number) => koDate(at, { month: 'long', day: 'numeric' })
const koDay = (at: number) => koDate(at, { month: 'long', day: 'numeric', weekday: 'short' })

const ko: Strings = {
  overview: en.overview,
  locale: 'ko-KR',
  status: {
    needs_you: '답변 필요',
    in_progress: '진행 중',
    waiting: '대기 중',
    planned: '예정',
    done: '완료',
    canceled: '취소됨'
  },
  snoozedGroup: '나중에 보기',
  doneWindow: (days) => `완료 (${days}일)`,
  doneCount: (count, days) => `${days}일 완료 ${count}개`,
  unassignedLane: '미분류',

  age: (count, unit) => `${count}${{ minute: '분', hour: '시간', day: '일' }[unit]}`,
  shortDate: koShortDate,
  dayLabel: koDay,
  time: (at) => new Date(at).toLocaleTimeString('ko-KR', { hour: 'numeric', minute: '2-digit' }),

  deadlineOn: (_token, at) => koShortDate(at),
  overdueSince: (_token, at) => `${koShortDate(at)} 기한 지남`,
  dueToday: '오늘',
  relativeDay: (day) =>
    typeof day === 'number'
      ? ['일요일', '월요일', '화요일', '수요일', '목요일', '금요일', '토요일'][day]!
      : { today: '오늘', tonight: '오늘 밤', tomorrow: '내일' }[day],

  needYou: (count) => `답변이 필요한 항목 ${count}개`,
  acrossBots: (count) => ` · 봇 ${count}개`,
  forBot: (bot, text) => `${bot} · ${text}`,
  oldestFor: (age) => `가장 오래 기다린 항목은 ${age}째 대기 중입니다.`,
  oldestSince: (date) => `가장 오래된 항목은 ${date}부터 대기 중입니다.`,
  waitsOn: (note) => `기다리는 내용: ${note}`,
  more: (hidden) => `${hidden}개 더 보기`,
  pr: {
    failing: '검사 실패',
    running: '검사 중',
    passed: '검사 통과',
    open: '열림',
    draft: '초안',
    merged: '병합됨',
    closed: '닫힘'
  },
  snooze: {
    tomorrow: '내일',
    monday: '월요일',
    week: '일주일 뒤',
    name: (day) => `${koDay(day)} 오전 9시까지 미루기`,
    when: (day) => `${koDay(day)} 오전 9시`
  },

  cutAt: (count) => `${count}개까지만 표시`,
  answerBody: (number, title, answers) =>
    [
      `항목 ${number} 「${title}」에 대한 소유자의 답변입니다. PMO 칸반 패널에서 보냈습니다.`,
      '',
      ...answers.map((answer) =>
        answers.length > 1
          ? `- ${answer.question}\n  답변: ${answer.reply}`
          : `질문: ${answer.question}\n답변: ${answer.reply}`
      ),
      '',
      `항목은 봇만 바꿀 수 있어서 아직 '나에게 필요'로 보입니다: 먼저 orca bot item set ${number} --status in-progress --comment '<답변>'으로 이 답변을 기록하고 진행 중으로 옮긴 뒤 진행하세요.`
    ].join('\n'),
  answerSubject: (number) => `항목 ${number}에 대한 답변`,
  pickAnAnswer: '답변을 선택하거나 입력하세요.',
  noLongerNeedsYou: '이 항목에는 더 이상 답변이 필요하지 않습니다.',
  otherOwner: (number, bot) => `여기서 ${number}번 항목은 ${bot}의 것입니다. 새로 고친 뒤 다시 여세요.`,
  alreadyAnswered: (bot) => `이미 답변을 보냈습니다. 아직 ${bot}에서 읽지 않았습니다.`,
  chatGone: 'Orca에서 채팅이 더 이상 열려 있지 않습니다.',
  readingYourAnswer: (bot, time) => `${bot}의 내 답변 확인 (${time} 전송)`,
  unreadable: (bots) => (bots.length === 1 ? `읽지 못한 봇: ${bots[0]}` : `읽지 못한 봇 ${bots.length}개`),
  tooltipNothing: (missing) => `PMO 칸반 · 답변할 항목 없음${missing}`,
  tooltipWaiting: (cards, bots, missing) => `PMO 칸반 · ${cards}${bots}${missing}`,
  tooltipFailed: (reason) => `PMO 칸반 · 봇을 읽지 못했습니다 (${reason})`,
  notifyOne: (bot) => `${bot}에게 답변이 필요합니다`,
  notifyMany: (count) => `답변할 새 항목 ${count}개`,

  fields: { title: '제목', description: '설명', doneMeans: '완료 기준', status: '상태' },
  movedAfterAnswer: (to) => `답변 후 상태 변경 · ${to}`,
  moved: (to) => `상태 변경 · ${to}`,
  created: '항목 생성',
  editedFields: (fields) => `수정한 필드: ${fields}`,
  edited: '수정됨',

  panel: {
    ...en.panel,
    title: 'PMO 칸반',
    filterByBot: '봇 또는 그룹으로 필터링',
    all: '전체',
    botTitle: (bot, needsYou, open) => `${bot} · ${needsYou ? `답변 필요 ${needsYou}개 · ` : ''}열린 항목 ${open}개`,
    botLabel: (bot, needsYou) => `${bot}${needsYou ? ` · 답변 필요 ${needsYou}개` : ''}`,
    groupTitle: (group, members, needsYou, open) =>
      `${group} · ${members.join(', ')}\n${needsYou ? `답변 필요 ${needsYou}개 · ` : ''}열린 항목 ${open}개`,
    groupLabel: (group, members, needsYou) =>
      `${group} 그룹: ${members.join(', ')}${needsYou ? ` · 답변 필요 ${needsYou}개` : ''}`,
    inGroup: (bot, group) => `${bot} (${group})`,
    openGroupChat: (group) => `${group} 그룹 대화 열기`,
    linkedPrs: '연결된 풀 리퀘스트',
    prsHead: '풀 리퀘스트',
    prsIn: (repo) => `풀 리퀘스트 · ${repo}`,
    prNumber: (number) => `PR #${number}`,
    prNotRead: '아직 읽지 않음',
    morePrs: (count) => `풀 리퀘스트 ${count}개 더`,
    openPr: (ref, state) => `GitHub에서 ${ref} 열기${state ? ` · ${state}` : ''}`,
    snoozedBringBack: (day) => `${day}까지 미룸 · 지금 보기`,
    snoozedInOrca: (day) => `Orca에서 ${day}까지 미룸`,
    snoozedUntil: (day) => `${day}까지 미룸`,
    snooze: '미루기',
    snoozeMenu: '다시 표시할 시간',
    waitLine: {
      needsYou: '답변 필요',
      answered: '내 답변을 아직 읽지 않음',
      waiting: '대기 중',
      working: '작업 중',
      planned: '작업 예정',
      done: '완료됨'
    },
    notSent: '답변을 보내지 못했습니다.',
    send: (reply) => (reply ? `「${reply}」 보내기` : '답변 보내기'),
    sending: '전송 중…',
    openChatOf: (bot) => `${bot} 채팅 열기`,
    openChat: '채팅 열기',
    sentTo: (bot) => `${bot}에게 답변을 보냈습니다. 봇이 항목을 이어서 처리합니다.`,
    loadingItem: '항목 읽는 중',
    unreadableContent: (reason) => `항목을 읽지 못했습니다 · ${reason}`,
    botAsks: '봇의 질문',
    itemStands: '항목 현황',
    suggested: '제안된 답변',
    recommended: '추천',
    moreReplies: (count) => `채팅에 답변 ${count}개 더 있음`,
    ownAnswer: '기타: 직접 입력',
    yourAnswer: '내 답변',
    writeOwn: '기타…',
    write: '답변을 입력하세요…',
    freeAnswer: '채팅에서 자유롭게 답변하세요.',
    moreQuestions: (count) => `채팅에 질문 ${count}개 더 있음`,
    showLess: '접기',
    readMore: '더 읽기',
    details: '세부 정보',
    history: '기록',
    older: (count) => `이전 기록 ${count}개 보기`,
    you: '나',
    newSince: '지난 방문 이후 새 요청',
    newPrefix: '새 항목, ',
    prOf: (ref, label) => `${ref} · ${label}`,
    undoTitle: (reply) => `「${reply}」 전송 취소 (4초)`,
    undoLabel: (reply) => `「${reply}」 전송 취소`,
    undo: '취소',
    change: '바꾸기',
    answersLeave: '몇 초 뒤 답변이 전송됩니다.',
    sendNow: '지금 보내기',
    sendAgain: '다시 보내기',
    answeredMark: '(답변함)',
    answerLeaves: (reply) => `「${reply}」 답변이 몇 초 뒤 전송됩니다.`,
    sendingNow: '전송 중',
    sentShort: (bot) => `${bot}에게 전송됨`,
    replyTip: (reply, bot) => `${bot}에게 「${reply}」 답장하기`,
    replyLabel: (reply, bot) => `${bot}에게 「${reply}」 답장하기`,
    snoozeTomorrowKey: '내일 오전 9시까지 미루기 (R)',
    snoozeTomorrow: '내일 오전 9시까지 미루기',
    quickSent: (reply, bot, number, group) =>
      `${bot}에게 「${reply}」 답변을 보냈습니다. ${number}번 항목이 「${group}」 상태로 이동합니다.`,
    chatNotOpened: '채팅을 열지 못했습니다.',
    refresh: '새로 고침',
    refreshing: '새로 고치는 중…',
    loadingDone: '최근 완료 불러오는 중…',
    doneLoadingPill: (days) => `완료 (${days}일) …`,
    readFailed: '항목을 읽지 못했습니다.',
    reading: '항목을 읽는 중…',
    cannotRead: '읽기 실패',
    nothingFor: (bot) => `${bot}에 답변할 항목이 없습니다`,
    nothing: '답변할 항목이 없습니다',
    unread: (count) => `읽지 않음 ${count}개`,
    carryOn: '봇이 다음 요청을 보내면 여기에 표시됩니다.',
    partial: '일부 봇을 읽지 못했습니다.',
    failure: (bot, reason) => `${bot} · ${reason}`,
    refreshFailed: '최근 갱신 실패',
    noneFiltered: '필터에 맞는 항목이 없습니다',
    pickOther: '다른 봇을 선택하세요.',
    keysTitle: '키보드 단축키',
    keys: {
      move: '다음 또는 이전 항목',
      send: '추천 답변 보내기',
      pick: '열린 질문에 답하기',
      fold: '펼치기 또는 접기',
      snooze: '내일 오전 9시까지 미루기',
      chat: '봇 채팅 열기',
      help: '도움말 표시 또는 숨기기'
    },
    views: {
      ...en.panel.views,
      switcherLabel: '보드 보기',
      inbox: '대기',
      lanes: '레인',
      pmo: 'PMO',
      kanban: '열 보기',
      swimlanes: '매트릭스'
    },
    columnEmpty: '항목 없음',
    completedAt: (when) => `${when} 완료`,
    health: {
      ...en.panel.health,
      loading: '확인 중…'
    }
  }
}

/** Language table exported for i18n completeness tests. */
export const TRANSLATIONS: Record<Language, Strings> = { en, zh, fr, ko }

/** The strings of the language in use, read at each call so a test can switch it. */
export const t = (): Strings => TRANSLATIONS[current]
