import { assert, test } from 'orca/testing'
import {
  buildBotSendArgs,
  countActivePmoItems,
  expandHomePath,
  extractPmoFeedFromItemShow,
  extractPmoProposalsBlock,
  followUpDismissKey,
  isFollowUpDismissed,
  isHiddenPmoCarrier,
  isPmoFeedItem,
  loadPmoFeed,
  parsePmoFeed,
  partitionPmoCarriers
} from './proposals'
import type { Board, ProposalsPayload } from './protocol'
import { NOW, item } from './test-fixtures'
import { buildKanbanView, buildSwimlanesView, buildView, DEFAULT_OPEN } from './web/view'

const VALID_FEED_OBJ = {
  version: 1 as const,
  generatedAt: '2026-12-16T17:30:00Z',
  windowLabel: 'Tonight 17:30 Proposals',
  summary: 'Two background runs prepared for overnight execution.',
  alerts: [
    { level: 'warn' as const, text: 'GPU queue utilization is high after 21:00.' },
    { level: 'info' as const, text: 'Data pipeline check passed.' }
  ],
  proposals: [
    {
      id: 'prop-gpu-1',
      category: 'gpu' as const,
      title: 'Run overnight eval sweep',
      goal: 'Evaluate candidate checkpoints on validation split',
      bot: 'data-bot',
      usesGpu: true,
      eta: '3h',
      deliverable: 'Metrics table posted to item #42',
      prompt: 'Run the evaluation pipeline on checkpoints A/B and summarize metrics.'
    },
    {
      id: 'prop-cpu-1',
      category: 'cpu' as const,
      title: 'Literature diff on retrieval baselines',
      goal: 'Compare top 3 recent methods and outline next experiment',
      bot: 'research-bot',
      usesGpu: false,
      eta: '35m',
      deliverable: '1-page comparison note in repo docs',
      prompt: 'Summarize recent retrieval baselines and propose an ablation plan.'
    }
  ]
}

test('parsePmoFeed validates valid v1 feeds and rejects malformed payloads gracefully', () => {
  const parsed = parsePmoFeed(JSON.stringify(VALID_FEED_OBJ), { source: 'file', sourceRef: '/tmp/feed.json' })
  assert.equal(parsed.ok, true)
  if (!parsed.ok) return
  assert.equal(parsed.feed.version, 1)
  assert.equal(parsed.feed.proposals.length, 2)
  assert.equal(parsed.feed.alerts.length, 2)
  assert.equal(parsed.feed.source, 'file')
  assert.equal(parsed.feed.sourceRef, '/tmp/feed.json')

  // Deduplicates duplicate proposal ids and infers category from usesGpu when omitted
  const inferred = parsePmoFeed({
    version: 1,
    generatedAt: '2026-12-16T18:00:00Z',
    proposals: [
      { id: 'dup', usesGpu: true, title: 'GPU run', bot: 'data-bot', prompt: 'run' },
      { id: 'dup', usesGpu: false, title: 'Duplicate ignored', bot: 'research-bot', prompt: 'skip' }
    ]
  })
  assert.equal(inferred.ok, true)
  if (inferred.ok) {
    assert.equal(inferred.feed.proposals.length, 1)
    assert.equal(inferred.feed.proposals[0]!.category, 'gpu')
  }

  // Graceful errors on invalid JSON, wrong version, missing fields
  assert.equal(parsePmoFeed('{not valid json').ok, false)
  assert.equal(parsePmoFeed('').ok, false)
  assert.equal(parsePmoFeed({ version: 2, generatedAt: '2026-12-16T18:00:00Z', proposals: [] }).ok, false)
  assert.equal(parsePmoFeed({ version: 1, proposals: [] }).ok, false)
  assert.equal(
    parsePmoFeed({ version: 1, generatedAt: '2026-12-16T18:00:00Z', proposals: [{ id: 'x', title: 'Missing bot' }] })
      .ok,
    false
  )
})

test('extractPmoProposalsBlock and extractPmoFeedFromItemShow prefer newest comment over description', () => {
  const olderFeed = { ...VALID_FEED_OBJ, generatedAt: '2026-12-16T16:00:00Z', windowLabel: 'Old Draft' }
  const newerFeed = { ...VALID_FEED_OBJ, generatedAt: '2026-12-16T18:00:00Z', windowLabel: 'Latest Evening Batch' }

  const desc = `Intro text\n\n\`\`\`pmo-proposals\n${JSON.stringify(olderFeed)}\n\`\`\`\n`
  const commentOld = `Update 1\n\`\`\`pmo-proposals\n${JSON.stringify(olderFeed)}\n\`\`\``
  const commentNew = `Update 2\n\`\`\`pmo-proposals\n${JSON.stringify(newerFeed)}\n\`\`\``

  assert.ok(extractPmoProposalsBlock(desc)?.includes('Old Draft'))

  // Newest comment wins
  const fromComments = extractPmoFeedFromItemShow(
    {
      item: { description: desc },
      events: [
        { kind: 'commented', at: 1000, data: { text: commentOld } },
        { kind: 'commented', at: 2000, data: { text: commentNew } },
        { kind: 'commented', at: 3000, data: { text: 'Plain status note without block' } }
      ]
    },
    'infra-bot#77'
  )
  assert.equal(fromComments.error, null)
  assert.equal(fromComments.feed?.windowLabel, 'Latest Evening Batch')
  assert.equal(fromComments.feed?.source, 'item')
  assert.equal(fromComments.feed?.sourceRef, 'infra-bot#77')

  // Falls back to description when no comment carries a pmo-proposals block
  const fromDesc = extractPmoFeedFromItemShow(
    {
      item: { description: desc },
      events: [{ kind: 'commented', at: 1000, data: { text: 'Just a regular comment' } }]
    },
    'infra-bot#77'
  )
  assert.equal(fromDesc.error, null)
  assert.equal(fromDesc.feed?.windowLabel, 'Old Draft')

  // Invalid JSON inside block returns a clean parse error
  const broken = extractPmoFeedFromItemShow(
    {
      item: { description: '```pmo-proposals\n{broken json\n```' },
      events: []
    },
    'infra-bot#88'
  )
  assert.equal(broken.feed, null)
  assert.match(broken.error ?? '', /Invalid PMO proposals JSON/)
})

test('extractPmoFeedFromItemShow: a description with a newer generatedAt beats older comments; a newest plain note falls back to the newest fenced comment', () => {
  const fence = (feed: object) => `\`\`\`pmo-proposals\n${JSON.stringify(feed)}\n\`\`\``
  const day1 = { ...VALID_FEED_OBJ, generatedAt: '2026-12-15T17:30:00+08:00', windowLabel: 'Day 1' }
  const day2 = { ...VALID_FEED_OBJ, generatedAt: '2026-12-16T17:30:00+08:00', windowLabel: 'Day 2' }
  const day3 = { ...VALID_FEED_OBJ, generatedAt: '2026-12-17T17:30:00+08:00', windowLabel: 'Day 3' }
  const events = [
    { kind: 'commented', at: 1000, data: { text: `Briefing\n${fence(day1)}` } },
    { kind: 'commented', at: 2000, data: { text: `Briefing\n${fence(day2)}` } },
    { kind: 'commented', at: 3000, data: { text: 'A human note, no fence' } },
    { kind: 'commented', at: 4000, data: { text: '```pmo-proposals\n{"version":2}\n```' } }
  ]

  // publisher moved the live briefing into the description: it wins over yesterday's comment
  const live = extractPmoFeedFromItemShow({ item: { description: fence(day3) }, events }, 'pmo#1')
  assert.equal(live.feed?.windowLabel, 'Day 3')
  assert.equal(live.error, null)

  // a stale description never hides a newer comment
  const stale = extractPmoFeedFromItemShow({ item: { description: fence(day1) }, events }, 'pmo#1')
  assert.equal(stale.feed?.windowLabel, 'Day 2')

  // newest comment is a plain note and the next one is invalid: the newest valid fence still wins
  const noDesc = extractPmoFeedFromItemShow({ item: { description: '' }, events }, 'pmo#1')
  assert.equal(noDesc.feed?.windowLabel, 'Day 2')
  assert.equal(noDesc.error, null)
})

test('[PMO] feed carriers are hidden from regular Inbox/Lanes views unless status is needs_you', () => {
  const carrierActive = item({ number: 10, bot: 'infra-bot', status: 'in_progress', title: '[PMO] Evening Schedule' })
  const carrierWaiting = item({ number: 11, bot: 'infra-bot', status: 'waiting', title: '[pmo] Weekend Queue' })
  const carrierNeedsYou = item({
    number: 12,
    bot: 'infra-bot',
    status: 'needs_you',
    title: '[PMO] Approve cluster budget?'
  })
  const normal = item({ number: 13, bot: 'frontend-bot', status: 'in_progress', title: 'Polish sidebar layout' })

  assert.equal(isPmoFeedItem(carrierActive), true)
  assert.equal(isHiddenPmoCarrier(carrierActive), true)
  assert.equal(isHiddenPmoCarrier(carrierWaiting), true)
  assert.equal(isHiddenPmoCarrier(carrierNeedsYou), false)
  assert.equal(isHiddenPmoCarrier(normal), false)

  const partitioned = partitionPmoCarriers([carrierActive, carrierWaiting, carrierNeedsYou, normal])
  assert.deepEqual(
    partitioned.visible.map((row) => row.number),
    [12, 13]
  )
  assert.deepEqual(
    partitioned.hiddenCarriers.map((row) => row.number),
    [10, 11]
  )

  const board: Board = {
    loadedAt: NOW,
    failures: [],
    groups: [],
    avatars: {},
    snoozedHere: [],
    items: [carrierActive, carrierWaiting, carrierNeedsYou, normal]
  }

  const inboxDefault = buildView(board, { bot: null, group: null, open: DEFAULT_OPEN, uncapped: [] })
  assert.equal(inboxDefault.hiddenPmoCount, 2)
  assert.deepEqual(
    inboxDefault.groups.flatMap((g) => g.rows.map((r) => r.number)).sort((a, b) => a - b),
    [12, 13]
  )

  const inboxRevealed = buildView(board, {
    bot: null,
    group: null,
    open: [...DEFAULT_OPEN, 'waiting'],
    uncapped: [],
    showPmoCarriers: true
  })
  assert.equal(inboxRevealed.hiddenPmoCount, 0)
  assert.deepEqual(
    inboxRevealed.groups.flatMap((g) => g.rows.map((r) => r.number)).sort((a, b) => a - b),
    [10, 11, 12, 13]
  )

  const kanban = buildKanbanView(board, { bot: null, group: null }, false)
  assert.deepEqual(
    kanban.columns.flatMap((c) => c.items.map((r) => r.number)).sort((a, b) => a - b),
    [12, 13]
  )

  const lanes = buildSwimlanesView(board, { bot: null, group: null }, [], false)
  assert.deepEqual(
    lanes.lanes
      .flatMap((l) => [...l.byStatus.needs_you, ...l.byStatus.in_progress].map((r) => r.number))
      .sort((a, b) => a - b),
    [12, 13]
  )
})

test('loadPmoFeed supports local file (~ expansion), native [PMO] item auto-discovery, and newer-wins merge', async () => {
  assert.equal(expandHomePath('~/.orca/pmo-board.json', '/home/demo'), '/home/demo/.orca/pmo-board.json')
  assert.equal(expandHomePath('/abs/path.json', '/home/demo'), '/abs/path.json')

  const fileOlder = { ...VALID_FEED_OBJ, generatedAt: '2026-12-16T17:00:00Z', windowLabel: 'File 17:00' }
  const itemNewer = { ...VALID_FEED_OBJ, generatedAt: '2026-12-16T18:30:00Z', windowLabel: 'Item 18:30' }

  const pmoItem = item({
    number: 55,
    bot: 'infra-bot',
    status: 'in_progress',
    title: '[PMO] Overnight Batch',
    updatedAt: NOW
  })

  // Zero-config item discovery (no feedPath)
  const itemOnly = await loadPmoFeed({
    openItems: [pmoItem],
    showItemRaw: async () => ({
      item: { description: `\`\`\`pmo-proposals\n${JSON.stringify(itemNewer)}\n\`\`\`` },
      events: []
    })
  })
  assert.equal(itemOnly.error, null)
  assert.equal(itemOnly.feed?.source, 'item')
  assert.equal(itemOnly.feed?.sourceRef, 'infra-bot#55')

  // Both present: newer generatedAt wins
  const readPaths: string[] = []
  const merged = await loadPmoFeed({
    feedPath: '~/.orca/pmo-board.json',
    homeDir: '/Users/demo',
    readFileText: async (resolved) => {
      readPaths.push(resolved)
      return JSON.stringify(fileOlder)
    },
    openItems: [pmoItem],
    showItemRaw: async () => ({
      item: { description: `\`\`\`pmo-proposals\n${JSON.stringify(itemNewer)}\n\`\`\`` },
      events: []
    })
  })
  assert.deepEqual(readPaths, ['/Users/demo/.orca/pmo-board.json'])
  assert.equal(merged.feed?.windowLabel, 'Item 18:30')

  // File-only when newer or no [PMO] items exist
  const fileOnly = await loadPmoFeed({
    feedPath: '~/.orca/pmo-board.json',
    homeDir: '/Users/demo',
    readFileText: async () => JSON.stringify(fileOlder),
    openItems: [],
    showItemRaw: async () => ({})
  })
  assert.equal(fileOnly.feed?.source, 'file')
  assert.equal(fileOnly.feed?.windowLabel, 'File 17:00')
})

test('buildBotSendArgs constructs safe argument arrays with no shell interpolation', () => {
  const trickyPrompt = `Run "$(rm -rf /)" && echo 'quoted' \`backticks\``
  const localArgs = buildBotSendArgs({
    bot: 'data-bot',
    type: 'handoff',
    subject: 'Overnight eval',
    body: trickyPrompt
  })
  assert.deepEqual(localArgs, [
    'orchestration',
    'send',
    '--from',
    'plugin:pmo-kanban',
    '--to',
    'bot:data-bot',
    '--type',
    'handoff',
    '--subject',
    'Overnight eval',
    '--body',
    trickyPrompt
  ])

  const remoteDefaultArgs = buildBotSendArgs({
    bot: 'research-bot',
    type: 'handoff',
    subject: 'Your answer to item 14',
    body: 'Answer text',
    itemNumber: 14,
    environment: 'gpu-box'
  })
  assert.deepEqual(remoteDefaultArgs.slice(-2), ['--on', 'gpu-box'])
  assert.ok(!remoteDefaultArgs.includes('--environment'))
  assert.ok(remoteDefaultArgs.includes('--item') && remoteDefaultArgs[remoteDefaultArgs.indexOf('--item') + 1] === '14')

  const remoteOnArgs = buildBotSendArgs({
    bot: 'research-bot',
    type: 'handoff',
    subject: 'Your answer to item 14',
    body: 'Answer text',
    itemNumber: 14,
    environment: 'gpu-box',
    routeMode: 'on'
  })
  assert.deepEqual(remoteOnArgs.slice(-2), ['--on', 'gpu-box'])
  assert.ok(!remoteOnArgs.includes('--environment'))

  const remoteEnvArgs = buildBotSendArgs({
    bot: 'research-bot',
    type: 'handoff',
    subject: 'Your answer to item 14',
    body: 'Answer text',
    itemNumber: 14,
    environment: 'gpu-box',
    routeMode: 'environment'
  })
  assert.deepEqual(remoteEnvArgs.slice(-2), ['--environment', 'gpu-box'])
  assert.ok(!remoteEnvArgs.includes('--on'))
})

test('parsePmoFeed parses and sanitizes 3-part briefing fields (inProgress, followUps, rationale) with v1 backward compatibility', () => {
  // 1. Legacy v1 payload without new fields defaults inProgress & followUps to []
  const legacy = parsePmoFeed(VALID_FEED_OBJ)
  assert.equal(legacy.ok, true)
  if (!legacy.ok) return
  assert.deepEqual(legacy.feed.inProgress, [])
  assert.deepEqual(legacy.feed.followUps, [])
  assert.equal(legacy.feed.proposals[0]!.rationale, undefined)

  // 2. Full 3-part briefing with sanitization, deduplication, and rationale
  const briefing = parsePmoFeed({
    version: 1,
    generatedAt: '2026-12-16T18:15:00Z',
    windowLabel: 'Evening Briefing',
    summary: 'Mainlines steady; two follow-ups to check.',
    alerts: [],
    inProgress: [
      {
        id: 'm1',
        mainline: 'Data Pipeline',
        status: 'on_track',
        summary: 'Batch 2/3 completed cleanly.',
        bot: 'data-bot'
      },
      {
        id: 'm1',
        mainline: 'Duplicate ID skipped',
        status: 'blocked',
        summary: 'Should be ignored'
      },
      {
        mainline: 'Paper Submission',
        status: 'unknown_status_sanitized',
        summary: 'Drafting appendix tables.'
      },
      {
        id: 'm3',
        mainline: 'Release Cut',
        status: 'attention',
        summary: 'Waiting on one flaky check.'
      },
      { id: 'bad-missing-summary', mainline: 'Incomplete', status: 'done' },
      'not-an-object'
    ],
    followUps: [
      {
        id: 'f1',
        kind: 'next',
        title: 'Verify final eval numbers',
        detail: 'Check metrics table before freezing release.',
        bot: 'research-bot',
        source: 'After #74 completed'
      },
      {
        id: 'f1',
        kind: 'watch',
        title: 'Duplicate follow-up ignored',
        detail: 'Should be skipped'
      },
      {
        kind: 'watch',
        title: 'Monitor GPU queue spikes',
        detail: 'Peak hours expected after 21:00.'
      },
      {
        id: 'f3',
        kind: 'invalid_kind_fallback',
        title: 'Confirm changelog',
        detail: ''
      },
      { id: 'bad-missing-title', kind: 'next', detail: 'No title' }
    ],
    proposals: [
      {
        id: 'p-with-rationale',
        category: 'cpu',
        usesGpu: false,
        title: 'Audit test edge cases',
        goal: 'Close remaining parser coverage gaps',
        bot: 'research-bot',
        eta: '约 30 分钟',
        deliverable: 'Coverage report',
        rationale: 'Tests are fast and unblock tomorrow release',
        prompt: 'Audit parser edge cases and summarize gaps.'
      }
    ]
  })
  assert.equal(briefing.ok, true)
  if (!briefing.ok) return
  assert.equal(briefing.feed.inProgress?.length, 3)
  assert.deepEqual(briefing.feed.inProgress?.[0], {
    id: 'm1',
    mainline: 'Data Pipeline',
    status: 'on_track',
    summary: 'Batch 2/3 completed cleanly.',
    bot: 'data-bot'
  })
  assert.equal(briefing.feed.inProgress?.[1]?.id, 'prog-3')
  assert.equal(briefing.feed.inProgress?.[1]?.status, 'on_track')
  assert.equal(briefing.feed.inProgress?.[2]?.status, 'attention')

  assert.equal(briefing.feed.followUps?.length, 3)
  assert.deepEqual(briefing.feed.followUps?.[0], {
    id: 'f1',
    kind: 'next',
    title: 'Verify final eval numbers',
    detail: 'Check metrics table before freezing release.',
    bot: 'research-bot',
    source: 'After #74 completed'
  })
  assert.equal(briefing.feed.followUps?.[1]?.kind, 'watch')
  assert.equal(briefing.feed.followUps?.[2]?.kind, 'next')
  assert.equal(briefing.feed.proposals[0]?.rationale, 'Tests are fast and unblock tomorrow release')

  // 3. Briefing-only payload with empty proposals: [] (or omitted proposals) succeeds cleanly
  const emptyProposals = parsePmoFeed({
    version: 1,
    generatedAt: '2026-12-16T18:20:00Z',
    inProgress: [{ id: 'm1', mainline: 'Docs', status: 'done', summary: 'All merged.' }],
    followUps: [{ id: 'f1', kind: 'watch', title: 'Watch nightly build', detail: 'Check green at 08:00.' }],
    proposals: []
  })
  assert.equal(emptyProposals.ok, true)
  if (emptyProposals.ok) {
    assert.deepEqual(emptyProposals.feed.proposals, [])
    assert.equal(emptyProposals.feed.inProgress?.length, 1)
    assert.equal(emptyProposals.feed.followUps?.length, 1)
  }

  const omittedProposals = parsePmoFeed({
    version: 1,
    generatedAt: '2026-12-16T18:20:00Z',
    followUps: [{ id: 'f1', kind: 'next', title: 'Sign off release', detail: 'Tag once CI passes.' }]
  })
  assert.equal(omittedProposals.ok, true)
  if (omittedProposals.ok) assert.deepEqual(omittedProposals.feed.proposals, [])

  // 4. Rejects non-array inProgress or followUps
  assert.equal(
    parsePmoFeed({ version: 1, generatedAt: '2026-12-16T18:20:00Z', inProgress: 'bad', proposals: [] }).ok,
    false
  )
  assert.equal(
    parsePmoFeed({ version: 1, generatedAt: '2026-12-16T18:20:00Z', followUps: {}, proposals: [] }).ok,
    false
  )
})

test('countActivePmoItems counts undismissed, undispatched proposals plus undismissed followUps', () => {
  const payload: ProposalsPayload = {
    loadedAt: NOW,
    dispatched: { p1: { at: NOW, bot: 'data-bot', title: 'Dispatched run' } },
    dismissed: ['p2', followUpDismissKey('f1')],
    feed: {
      version: 1,
      generatedAt: '2026-12-16T18:30:00Z',
      alerts: [],
      inProgress: [{ id: 'm1', mainline: 'Pipeline', status: 'on_track', summary: 'Running.' }],
      followUps: [
        { id: 'f1', kind: 'next', title: 'Dismissed follow-up', detail: '' },
        { id: 'f2', kind: 'next', title: 'Active follow-up', detail: 'Needs review.' },
        { id: 'f3', kind: 'watch', title: 'Active watch item', detail: 'Keep an eye on latency.' }
      ],
      proposals: [
        {
          id: 'p1',
          category: 'gpu',
          usesGpu: true,
          title: 'Dispatched run',
          goal: 'Already dispatched',
          bot: 'data-bot',
          eta: '2h',
          deliverable: 'Metrics',
          prompt: 'Run'
        },
        {
          id: 'p2',
          category: 'cpu',
          usesGpu: false,
          title: 'Dismissed task',
          goal: 'Skipped',
          bot: 'research-bot',
          eta: '20m',
          deliverable: 'Note',
          prompt: 'Write'
        },
        {
          id: 'p3',
          category: 'cpu',
          usesGpu: false,
          title: 'Active task',
          goal: 'Pending',
          bot: 'research-bot',
          eta: '30m',
          deliverable: 'Report',
          prompt: 'Analyze'
        }
      ]
    }
  }

  assert.equal(isFollowUpDismissed('f1', new Set(payload.dismissed)), true)
  assert.equal(isFollowUpDismissed('f2', new Set(payload.dismissed)), false)
  // 1 active proposal (p3) + 2 active follow-ups (f2, f3) = 3
  assert.equal(countActivePmoItems(payload), 3)

  // Even when proposals is empty, active follow-ups still drive the tab badge count
  const followUpsOnly: ProposalsPayload = {
    ...payload,
    feed: { ...payload.feed!, proposals: [] }
  }
  assert.equal(countActivePmoItems(followUpsOnly), 2)
  assert.equal(countActivePmoItems(null), 0)
})
