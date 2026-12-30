import { assert, test } from 'orca/testing'
import type { Board, LinkedPr } from '../protocol'
import { DAY, NOW, inLanguage, item } from '../test-fixtures'
import {
  boardLayout,
  buildView,
  DEFAULT_OPEN,
  listRoom,
  moreLabel,
  NEEDS_YOU_CAP,
  prSummary,
  ROW_CAP,
  snoozeChoices,
  withDone
} from './view'

const board = (items: Board['items'], avatars: Board['avatars'] = {}, groups: Board['groups'] = []): Board => ({
  loadedAt: NOW,
  failures: [],
  items,
  groups,
  avatars,
  snoozedHere: []
})
const chosen = { bot: null, group: null, open: DEFAULT_OPEN, uncapped: [] }

const sample = board(
  [
    item({ number: 81, bot: 'Release Manager', createdAt: NOW - 8 * DAY }),
    item({ number: 82, bot: 'Release Manager', createdAt: NOW - DAY }),
    item({ number: 23, bot: 'DevEx Engineer', createdAt: NOW - 2 * DAY }),
    item({ number: 88, bot: 'Bot Father', status: 'waiting' }),
    item({ number: 98, bot: 'Bot Father', status: 'in_progress' })
  ],
  { 'Release Manager': 'data:image/svg+xml;base64,AA' }
)

test('the header says how many wait, at how many bots, and since when', () => {
  const view = buildView(sample, chosen)
  assert.equal(view.headline, "3 cartes t'attendent chez 2 bots")
  assert.equal(view.since, 'La plus ancienne depuis le 17/11.')
  assert.equal(buildView(board([item({ number: 1, createdAt: NOW - 3 * DAY })]), chosen).headline, "1 carte t'attend")
  assert.equal(
    buildView(board([item({ number: 1, createdAt: NOW - 3 * DAY })]), chosen).since,
    'La plus ancienne depuis 3 j.'
  )
})

test('the bot strip puts who waits on you first, with its mascot', () => {
  assert.deepEqual(
    buildView(sample, chosen).bots.map((bot) => [bot.name, bot.needsYou, bot.open, bot.avatar !== null]),
    [
      ['Release Manager', 2, 2, true],
      ['DevEx Engineer', 1, 1, false],
      ['Bot Father', 0, 2, false]
    ]
  )
})

test('a bot at work comes before an idle one, even with no item of its own on the board', () => {
  const worker = (bot: string | null, id: string) => ({
    id,
    worktreeId: id,
    repo: 'demo',
    branch: null,
    name: id,
    agent: null,
    bot,
    task: null,
    host: null,
    startedAt: null
  })
  const workers = [
    worker('Night Shift', 'w1'),
    worker('Bot Father', 'w2'),
    worker('Bot Father', 'w3'),
    worker(null, 'w4')
  ]
  const health = {
    activeWorkers: workers.length,
    idleWorktrees: 0,
    needsYouCount: 0,
    workers,
    idleList: [],
    loadedAt: NOW,
    error: null
  }
  assert.deepEqual(
    buildView({ ...sample, health }, chosen).bots.map((bot) => [bot.name, bot.needsYou, bot.open, bot.running]),
    [
      ['Release Manager', 2, 2, 0],
      ['DevEx Engineer', 1, 1, 0],
      ['Bot Father', 0, 2, 2],
      ['Night Shift', 0, 0, 1]
    ]
  )
})

test('a board fits its window: open statuses in its width, Done in the height they leave, lanes kept near', () => {
  const lane = [1, 1, 1, 1]
  // a portrait monitor at 2x: four open columns, Done three across underneath
  assert.deepEqual(boardLayout(1067, 1815, [lane, lane]), {
    columns: 4,
    doneBeside: false,
    doneAcross: 3,
    doneCap: 30
  })
  // more to read above, or more lanes, leaves less of it, down to two rows a lane
  assert.equal(boardLayout(1067, 1815, [lane, [6, 1, 1, 0]]).doneCap, 12)
  assert.equal(boardLayout(1067, 1815, [lane, lane, lane, lane, lane]).doneCap, 6)
  // a single board in a landscape window keeps Done beside; lanes, or a portrait window that wide, do not
  assert.deepEqual(boardLayout(1440, 900, [lane]), { columns: 4, doneBeside: true, doneAcross: 1, doneCap: 7 })
  assert.deepEqual(boardLayout(1440, 900, [lane, lane]), { columns: 4, doneBeside: false, doneAcross: 4, doneCap: 8 })
  assert.equal(boardLayout(1440, 2560, [lane]).doneBeside, false)
  // half a screen takes them two by two, a sidebar one by one
  assert.deepEqual(boardLayout(768, 1024, [lane]), { columns: 2, doneBeside: false, doneAcross: 2, doneCap: 14 })
  assert.deepEqual(boardLayout(320, 900, [lane, lane]), { columns: 1, doneBeside: false, doneAcross: 1, doneCap: 3 })
  // nothing unfolded, nothing to divide by
  assert.equal(boardLayout(1067, 1815, []).doneCap, 93)
})

test('a wide window lists more rows before the rest is folded, never fewer', () => {
  const planned = board(Array.from({ length: 30 }, (_, at) => item({ number: at + 1, status: 'planned' })))
  const rows = (open: number) => buildView(planned, { ...chosen, roomFor: { open, done: 0 } }).groups[0]!.rows.length
  assert.deepEqual([rows(0), rows(3), rows(20)], [ROW_CAP, ROW_CAP, 20])
  // on a laptop Done stays about a screen long, on a portrait monitor it takes the height the open groups leave
  assert.deepEqual(listRoom(1440, 900), { open: 9, done: 36 })
  assert.deepEqual(listRoom(1080, 1890), { open: 18, done: 81 })
})

test('groups come in order, waiting folded, and a long group shows six rows then the rest', () => {
  const view = buildView(sample, chosen)
  assert.deepEqual(
    view.groups.map((group) => [group.label, group.count, group.open]),
    [
      ['Besoin de toi', 3, true],
      ['En cours', 1, true],
      ['En attente', 1, false]
    ]
  )
  const needs = board(Array.from({ length: NEEDS_YOU_CAP + 3 }, (_, at) => item({ number: at + 1 })))
  const [capped] = buildView(needs, chosen).groups
  assert.deepEqual([capped.rows.length, capped.hidden, capped.canCollapse], [NEEDS_YOU_CAP, 3, false])
  assert.equal(moreLabel(capped.hidden), 'Voir les 3 autres')
  assert.equal(moreLabel(1), "Voir l'autre carte")
  const [all] = buildView(needs, { ...chosen, uncapped: ['needs_you'] }).groups
  assert.deepEqual([all.rows.length, all.hidden, all.canCollapse], [NEEDS_YOU_CAP + 3, 0, true])
  const waiting = board(Array.from({ length: ROW_CAP + 2 }, (_, at) => item({ number: at + 1, status: 'waiting' })))
  const [folded] = buildView(waiting, { ...chosen, open: ['waiting'] }).groups
  assert.deepEqual([folded.rows.length, folded.hidden], [ROW_CAP, 2])
})

test('filters narrow the list, fall back when their value left, and tell a filtered list from an empty one', () => {
  assert.deepEqual(
    buildView(sample, { ...chosen, bot: 'Bot Father' }).groups.map((group) => group.label),
    ['En cours', 'En attente']
  )
  assert.equal(buildView(sample, { ...chosen, bot: 'Bot Father' }).headline, null)
  assert.equal(
    buildView(sample, { ...chosen, bot: 'Release Manager' }).headline,
    "Release Manager : 2 cartes t'attendent"
  )
  assert.equal(buildView(sample, { ...chosen, bot: 'Gone' }).bot, null)
  assert.equal(
    buildView(board(sample.items.filter((row) => row.bot !== 'DevEx Engineer')), { ...chosen, bot: 'DevEx Engineer' })
      .bot,
    null
  )
  assert.equal(buildView(board([]), chosen).empty, 'none')
})

test("a group's tile shows its members' faces in order and narrows the list to their items", () => {
  const devGroup = { id: 'g1', name: 'Dev Group', members: ['Security Officer', 'Release Manager', 'DevEx Engineer'] }
  const idle = { id: 'g2', name: 'Idle', members: ['Daily Reporter'] }
  const grouped = board(sample.items, { 'Release Manager': 'data:image/svg+xml;base64,AA' }, [devGroup, idle])
  const all = buildView(grouped, chosen)
  assert.deepEqual(
    all.teams.map((team) => [
      team.name,
      team.members.map((m) => [m.name, m.avatar !== null]),
      team.needsYou,
      team.open
    ]),
    [
      [
        'Dev Group',
        [
          ['Security Officer', false],
          ['Release Manager', true],
          ['DevEx Engineer', false]
        ],
        3,
        3
      ]
    ]
  )
  const narrowed = buildView(grouped, { ...chosen, group: 'g1' })
  assert.equal(narrowed.team, 'g1')
  assert.deepEqual(narrowed.groups.flatMap((group) => group.rows.map((row) => row.bot)).sort(), [
    'DevEx Engineer',
    'Release Manager',
    'Release Manager'
  ])
  assert.equal(narrowed.headline, "Dev Group : 3 cartes t'attendent chez 2 bots")
  assert.equal(buildView(grouped, { ...chosen, bot: 'Bot Father', group: 'g1' }).team, null)
  assert.equal(buildView(grouped, { ...chosen, group: 'g2' }).team, null)
})

test('a snoozed item leaves its group and the count for a folded Reportées group, soonest first', () => {
  const view = buildView(
    board([
      item({ number: 1 }),
      item({ number: 2, snoozedUntil: NOW + 3 * DAY }),
      item({ number: 3, status: 'in_progress', snoozedUntil: NOW + DAY })
    ]),
    chosen
  )
  assert.equal(view.headline, "1 carte t'attend")
  assert.deepEqual(
    view.groups.map((group) => [group.status, group.open, group.rows.map((row) => row.number)]),
    [
      ['needs_you', true, [1]],
      ['snoozed', false, [3, 2]]
    ]
  )
})

test('a pull request reads worst first: failing checks, running, open, draft, unchecked, then done', () => {
  const pr = (fields: Partial<LinkedPr>): LinkedPr => ({
    repo: 'a/b',
    number: 1,
    url: 'u',
    title: null,
    state: 'open',
    checks: null,
    ...fields
  })
  const labels = [
    pr({ state: 'merged' }),
    pr({ state: null }),
    pr({ state: 'draft' }),
    pr({ checks: 'success' }),
    pr({ checks: 'pending' }),
    pr({ checks: 'failure' })
  ]
    .sort((x, y) => prSummary(x).rank - prSummary(y).rank)
    .map((one) => prSummary(one).label)
  assert.deepEqual(labels, ['checks en échec', 'checks en cours', 'checks OK', 'brouillon', '#1', 'mergée'])
})

test('a snooze ends on a later morning at nine: tomorrow, the next Monday, a week out', () => {
  // a Wednesday afternoon
  const now = new Date(2026, 10, 25, 15, 30).getTime()
  assert.deepEqual(
    snoozeChoices(now).map((choice) => [choice.label, new Date(choice.until).toString().slice(0, 21)]),
    [
      ['demain', new Date(2026, 10, 26, 9).toString().slice(0, 21)],
      ['lundi', new Date(2026, 10, 30, 9).toString().slice(0, 21)],
      ['dans une semaine', new Date(2026, 11, 2, 9).toString().slice(0, 21)]
    ]
  )
})

test('on a Sunday Monday is tomorrow, and on a Monday it is a week out: each day is offered once', () => {
  const sunday = new Date(2026, 10, 29, 15).getTime()
  const monday = new Date(2026, 10, 30, 15).getTime()
  assert.deepEqual(
    snoozeChoices(sunday).map((choice) => choice.label),
    ['demain', 'dans une semaine']
  )
  assert.deepEqual(
    snoozeChoices(monday).map((choice) => choice.label),
    ['demain', 'lundi']
  )
  assert.match(snoozeChoices(sunday)[0]!.name, /^Reporter à lundi 30 novembre, 9 h$/)
})

test('the English header counts with plurals, and the folds and snoozes read in English', async () => {
  await inLanguage('en', () => {
    const view = buildView(sample, chosen)
    assert.equal(view.headline, '3 items need you across 2 bots')
    assert.equal(view.since, 'Oldest one waiting since Nov 17.')
    assert.equal(buildView(board([item({ number: 1, createdAt: NOW - 3 * DAY })]), chosen).headline, '1 item needs you')
    assert.equal(buildView(sample, { ...chosen, bot: 'Release Manager' }).headline, 'Release Manager: 2 items need you')
    assert.deepEqual(
      view.groups.map((group) => group.label),
      ['Needs you', 'In progress', 'Waiting']
    )
    assert.equal(moreLabel(1), 'Show 1 more')
    assert.equal(moreLabel(3), 'Show 3 more')
    assert.equal(
      prSummary({ repo: 'a/b', number: 1, url: 'u', title: null, state: 'open', checks: 'failure' }).label,
      'checks failing'
    )
    const sunday = new Date(2026, 10, 29, 15).getTime()
    assert.deepEqual(
      snoozeChoices(sunday).map((choice) => [choice.label, choice.name, choice.when]),
      [
        ['tomorrow', 'Snooze until Monday, November 30, 9 AM', 'Mon, Nov 30, 9 AM'],
        ['in a week', 'Snooze until Sunday, December 6, 9 AM', 'Sun, Dec 6, 9 AM']
      ]
    )
  })
})

test('buildKanbanView builds status columns with optional Done window and separates snoozed items', async () => {
  const { buildKanbanView } = await import('./view')
  const fullBoard: Board = {
    loadedAt: NOW,
    failures: [],
    groups: [],
    avatars: {},
    snoozedHere: [],
    doneWindowDays: 7,
    items: [
      item({ number: 1, bot: 'frontend-bot', status: 'needs_you' }),
      item({ number: 2, bot: 'data-bot', status: 'in_progress' }),
      item({ number: 3, bot: 'frontend-bot', status: 'waiting', snoozedUntil: NOW + DAY })
    ],
    doneItems: [item({ number: 4, bot: 'frontend-bot', status: 'done', closedAt: NOW - DAY })]
  }
  await inLanguage('en', () => {
    const withoutDone = buildKanbanView(fullBoard, { bot: null, group: null }, false)
    assert.deepEqual(
      withoutDone.columns.map((c) => [c.status, c.items.length]),
      [
        ['needs_you', 1],
        ['in_progress', 1],
        ['waiting', 0],
        ['planned', 0]
      ]
    )
    assert.deepEqual(
      withoutDone.snoozed.map((i) => i.number),
      [3]
    )

    const withDone = buildKanbanView(fullBoard, { bot: 'frontend-bot', group: null }, true)
    assert.deepEqual(
      withDone.columns.map((c) => [c.status, c.label, c.items.length]),
      [
        ['needs_you', 'Needs you', 1],
        ['in_progress', 'In progress', 0],
        ['waiting', 'Waiting', 0],
        ['planned', 'Planned', 0],
        ['done', 'Done (7d)', 1]
      ]
    )
  })
})

test('buildSwimlanesView supports auto bot-groups mode and custom swimlanes mode with Done column', async () => {
  const { buildSwimlanesView } = await import('./view')
  const fullBoard: Board = {
    loadedAt: NOW,
    failures: [],
    groups: [{ id: 'g1', name: 'Product Squad', members: ['frontend-bot'] }],
    allBots: ['frontend-bot', 'data-bot'],
    avatars: {},
    snoozedHere: [],
    doneWindowDays: 7,
    items: [
      item({ number: 1, bot: 'frontend-bot', status: 'needs_you', title: 'Review nav' }),
      item({ number: 2, bot: 'data-bot', status: 'in_progress', title: 'Train baseline' })
    ],
    doneItems: [item({ number: 3, bot: 'data-bot', status: 'done', title: 'Clean eval set', closedAt: NOW - DAY })]
  }

  const auto = buildSwimlanesView(fullBoard, { bot: null, group: null }, [], true)
  assert.equal(auto.mode, 'auto')
  assert.deepEqual(
    auto.lanes.map((l) => [l.name, l.counts.total, l.counts.done]),
    [
      ['Product Squad', 1, 0],
      ['data-bot', 2, 1]
    ]
  )

  const custom = buildSwimlanesView(
    fullBoard,
    { bot: null, group: null },
    [{ id: 'product', name: 'Product & UI', color: 'blue', bots: ['frontend-bot'] }],
    true
  )
  assert.equal(custom.mode, 'custom')
  assert.equal(custom.lanes.length, 2)
  assert.equal(custom.lanes[0]!.name, 'Product & UI')
  assert.equal(custom.lanes[1]!.isUnassigned, true)
  assert.equal(custom.lanes[1]!.counts.total, 2)
})

test('an item that both lists name is shown once, where it was last seen to be', () => {
  const done = (number: number, closedAt: number, source?: string) =>
    item({ number, status: 'done', closedAt, ...(source ? { source } : {}) })
  const open = {
    ...board([
      item({ number: 1 }),
      item({ number: 2 }),
      item({ number: 7, source: 'local' }),
      item({ number: 7, source: 'build-box' })
    ]),
    doneItems: [done(9, NOW - DAY)],
    doneWindowDays: 7
  }
  const shown = (merged: Board) => [merged.items, merged.doneItems!].map((list) => list.map((one) => one.number))
  assert.deepEqual(shown(withDone(open, null)), [[1, 2, 7, 7], [9]])
  // 1 closed after the open list was read; 2 had closed before, so it was opened again
  const later = { doneItems: [done(1, NOW + 1), done(2, NOW - 1)], doneWindowDays: 7, loadedAt: NOW + 2 }
  assert.deepEqual(shown(withDone(open, later)), [[2, 7, 7], [1]])
  // the same number on another host is another item
  const remote = withDone(open, { ...later, doneItems: [done(7, NOW + 1, 'build-box')] })
  assert.deepEqual(
    [remote.items.map((one) => one.source), remote.doneItems!.map((one) => one.source)],
    [[undefined, undefined, 'local'], ['build-box']]
  )
})
