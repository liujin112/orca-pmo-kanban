import { assert, test } from 'orca/testing'
import {
  enforceBoardBudget,
  enforceDetailBudget,
  enforceDoneBudget,
  enforceHealthBudget,
  enforceProposalsBudget,
  MAX_AVATAR_DATA_URL_BYTES,
  MAX_DONE_ITEMS,
  MAX_HEALTH_IDLE,
  MAX_HEALTH_WORKERS,
  MAX_POST_BYTES,
  MAX_PROPOSALS_BYTES,
  MAX_RPC_BYTES,
  MAX_STORAGE_BYTES,
  MAX_TOTAL_AVATARS_BYTES,
  ORCA_IPC_LIMIT_BYTES,
  toCachedBoardSnapshot,
  trimAvatars,
  trimBotItem,
  utf8ByteLength
} from './payload'
import type { Board, BotItem, DonePayload, HealthPayload, ItemDetail, ProposalsPayload } from './protocol'
import { DAY, NOW, item } from './test-fixtures'

test('trimBotItem truncates verbose summary text and caps PRs while keeping normal cards intact', () => {
  const normal = item({ number: 1, title: 'Review API contract', question: 'Ship v2?', waitsOn: null })
  assert.deepEqual(trimBotItem(normal), normal)

  const huge = item({
    number: 2,
    title: 'T'.repeat(500),
    question: 'Q'.repeat(1000),
    waitsOn: 'W'.repeat(800),
    chatTitle: 'C'.repeat(400),
    quickReply: { question: 'Q'.repeat(500), label: 'L'.repeat(300) },
    prs: Array.from({ length: 18 }, (_, i) => ({
      repo: 'org/repo',
      number: i + 1,
      url: `https://github.com/org/repo/pull/${i + 1}`,
      title: 'P'.repeat(400),
      state: 'open' as const,
      checks: 'success' as const
    }))
  })
  const trimmed = trimBotItem(huge)
  assert.ok(trimmed.title.length <= 240)
  assert.ok((trimmed.question?.length ?? 0) <= 320)
  assert.ok((trimmed.waitsOn?.length ?? 0) <= 240)
  assert.ok((trimmed.chatTitle?.length ?? 0) <= 120)
  assert.ok((trimmed.quickReply?.label.length ?? 0) <= 120)
  assert.equal(trimmed.prs.length, 10)
  assert.ok(trimmed.prs.every((pr) => (pr.title?.length ?? 0) <= 160))
})

test('trimAvatars skips oversized images and caps total bytes preferring smaller vector icons first', () => {
  const smallSvg = `data:image/svg+xml;base64,${'A'.repeat(2_000)}`
  const mediumPng = `data:image/png;base64,${'B'.repeat(40_000)}`
  const hugePng = `data:image/png;base64,${'C'.repeat(500_000)}`

  const avatars: Record<string, string> = {
    'huge-bot': hugePng,
    'svg-1': smallSvg,
    'svg-2': smallSvg,
    'med-1': mediumPng,
    'med-2': mediumPng,
    'med-3': mediumPng,
    'med-4': mediumPng
  }
  const kept = trimAvatars(avatars)
  assert.equal(kept['huge-bot'], undefined)
  assert.equal(kept['svg-1'], smallSvg)
  assert.equal(kept['svg-2'], smallSvg)
  assert.ok(Object.values(kept).every((src) => Buffer.byteLength(src, 'utf8') <= MAX_AVATAR_DATA_URL_BYTES))
  const totalBytes = Object.values(kept).reduce((acc, src) => acc + Buffer.byteLength(src, 'utf8'), 0)
  assert.ok(totalBytes <= MAX_TOTAL_AVATARS_BYTES)
})

test('large realistic datasets stay strictly below 1 MiB (<= 512 KiB RPC / <= 240 KiB push) across all payloads', () => {
  const largeAvatars: Record<string, string> = {}
  for (let i = 0; i < 8; i++) {
    // 600 KiB each = 4.8 MiB raw base64 avatars (mirrors unresized uploaded PNGs)
    largeAvatars[`bot-${i}`] = `data:image/png;base64,${'X'.repeat(600_000)}`
  }
  for (let i = 0; i < 4; i++) {
    largeAvatars[`svg-bot-${i}`] = `data:image/svg+xml;base64,${'S'.repeat(30_000)}`
  }

  const manyOpen: BotItem[] = Array.from({ length: 600 }, (_, idx) => {
    const statuses = ['needs_you', 'in_progress', 'waiting', 'planned'] as const
    const status = statuses[idx % statuses.length]!
    return item({
      number: idx + 1,
      bot: `bot-${idx % 8}`,
      status,
      title: `Workstream deliverable ${idx + 1}: ${'detail '.repeat(80)}`,
      question:
        status === 'needs_you' ? `Should we proceed with rollout phase ${idx}? ${'context '.repeat(120)}` : null,
      waitsOn: status === 'waiting' ? `Blocked on upstream review ${'notes '.repeat(80)}` : null,
      chatTitle: `Chat thread ${idx} ${'topic '.repeat(40)}`,
      createdAt: NOW - idx * 60_000,
      prs: Array.from({ length: 6 }, (_, p) => ({
        repo: 'acme/platform-service',
        number: idx * 10 + p,
        url: `https://github.com/acme/platform-service/pull/${idx * 10 + p}`,
        title: `Implement feature slice ${idx}-${p} ${'summary '.repeat(30)}`,
        state: 'open' as const,
        checks: 'pending' as const
      }))
    })
  })

  const manyDone: BotItem[] = Array.from({ length: 300 }, (_, idx) =>
    item({
      number: 10_000 + idx,
      bot: `bot-${idx % 8}`,
      status: 'done',
      title: `Completed milestone ${idx}: ${'summary '.repeat(90)}`,
      createdAt: NOW - 5 * DAY,
      closedAt: NOW - idx * 1000
    })
  )

  const hugeHealth: HealthPayload = {
    health: {
      activeWorkers: 120,
      idleWorktrees: 150,
      needsYouCount: 150,
      loadedAt: NOW,
      error: null,
      workers: Array.from({ length: 120 }, (_, i) => ({
        id: `worker-${i}`,
        worktreeId: `repo::/workspace/projects/very-long-worktree-directory-name-${i}`,
        repo: 'acme/platform-service',
        branch: `feat/long-branch-name-iteration-${i}-${'x'.repeat(120)}`,
        name: `Worker ${i}`,
        agent: 'claude',
        bot: `bot-${i % 8}`,
        task: `Executing benchmark pipeline stage ${i} ${'description '.repeat(80)}`,
        host: 'build-box',
        startedAt: NOW - i * 10_000
      })),
      idleList: Array.from({ length: 150 }, (_, i) => ({
        worktreeId: `repo::/workspace/projects/idle-worktree-dir-${i}`,
        repo: 'acme/platform-service',
        branch: `chore/cleanup-branch-${i}-${'y'.repeat(120)}`,
        name: `Idle ${i}`,
        path: `/workspace/very/deep/nested/directory/structure/worktree-${i}/${'subdir/'.repeat(30)}`,
        host: 'build-box',
        bot: `bot-${i % 8}`,
        lastActivityAt: NOW - i * 60_000
      }))
    }
  }

  const hugeBoard: Board = {
    items: manyOpen,
    doneItems: manyDone,
    doneWindowDays: 7,
    failures: Array.from({ length: 10 }, (_, i) => ({ bot: `broken-${i}`, reason: 'E'.repeat(1000) })),
    loadedAt: NOW,
    allBots: Array.from({ length: 12 }, (_, i) => `bot-${i}`),
    groups: [{ id: 'g1', name: 'Platform Squad', members: ['bot-0', 'bot-1', 'bot-2'] }],
    avatars: largeAvatars,
    snoozedHere: [],
    servers: { 'bot-0': 'build-box' },
    health: hugeHealth.health
  }

  // Raw board is well over 5 MiB before budget enforcement
  assert.ok(Buffer.byteLength(JSON.stringify(hugeBoard), 'utf8') > 5 * ORCA_IPC_LIMIT_BYTES)

  const rpcBoard = enforceBoardBudget(hugeBoard, MAX_RPC_BYTES)
  const rpcBoardBytes = Buffer.byteLength(JSON.stringify(rpcBoard), 'utf8')
  assert.ok(rpcBoardBytes <= MAX_RPC_BYTES, `RPC board ${rpcBoardBytes} exceeded ${MAX_RPC_BYTES}`)
  assert.ok(rpcBoardBytes < ORCA_IPC_LIMIT_BYTES)
  assert.ok(rpcBoard.items.some((entry) => entry.status === 'needs_you'))

  const postBoard = enforceBoardBudget(hugeBoard, MAX_POST_BYTES)
  const postBoardBytes = Buffer.byteLength(JSON.stringify(postBoard), 'utf8')
  assert.ok(postBoardBytes <= MAX_POST_BYTES, `Post board ${postBoardBytes} exceeded ${MAX_POST_BYTES}`)

  const snapshot = toCachedBoardSnapshot(hugeBoard)
  const snapshotBytes = Buffer.byteLength(JSON.stringify(snapshot), 'utf8')
  assert.ok(snapshotBytes <= MAX_STORAGE_BYTES, `Snapshot ${snapshotBytes} exceeded ${MAX_STORAGE_BYTES}`)
  assert.deepEqual(snapshot.avatars, {})
  assert.equal(snapshot.doneItems, undefined)
  assert.equal(snapshot.health, undefined)

  const doneInput: DonePayload = { doneItems: manyDone, doneWindowDays: 7, loadedAt: NOW }
  const rpcDone = enforceDoneBudget(doneInput, MAX_RPC_BYTES)
  assert.ok(rpcDone.doneItems.length <= MAX_DONE_ITEMS)
  // whoever lost a row to the cap is named: that bot's count is a floor
  assert.deepEqual(rpcDone.truncated, [...new Set(manyDone.slice(rpcDone.doneItems.length).map((entry) => entry.bot))])
  assert.ok(rpcDone.truncated!.length > 0)
  assert.ok(Buffer.byteLength(JSON.stringify(rpcDone), 'utf8') <= MAX_RPC_BYTES)

  const postDone = enforceDoneBudget(doneInput, MAX_POST_BYTES)
  assert.ok(Buffer.byteLength(JSON.stringify(postDone), 'utf8') <= MAX_POST_BYTES)

  const rpcHealth = enforceHealthBudget(hugeHealth, MAX_RPC_BYTES)
  assert.equal(rpcHealth.health.activeWorkers, 120)
  assert.equal(rpcHealth.health.idleWorktrees, 150)
  assert.ok(rpcHealth.health.workers.length <= MAX_HEALTH_WORKERS)
  assert.ok(rpcHealth.health.idleList.length <= MAX_HEALTH_IDLE)
  assert.ok(Buffer.byteLength(JSON.stringify(rpcHealth), 'utf8') <= MAX_RPC_BYTES)

  const postHealth = enforceHealthBudget(hugeHealth, MAX_POST_BYTES)
  assert.ok(Buffer.byteLength(JSON.stringify(postHealth), 'utf8') <= MAX_POST_BYTES)

  const hugeDetail: ItemDetail = {
    decisions: [{ question: 'Pick an approach?'.repeat(100), replies: [{ label: 'Option A', recommended: true }] }],
    moreDecisions: 0,
    explanation: 'Long analysis paragraph.\n'.repeat(30_000),
    description: 'Massive log dump line.\n'.repeat(60_000),
    history: Array.from({ length: 20 }, (_, i) => ({ at: NOW - i * 1000, who: 'bot' as const, text: 'H'.repeat(5000) }))
  }
  assert.ok(utf8ByteLength(hugeDetail) > ORCA_IPC_LIMIT_BYTES)
  const boundedDetail = enforceDetailBudget(hugeDetail, MAX_RPC_BYTES)
  assert.ok(Buffer.byteLength(JSON.stringify(boundedDetail), 'utf8') <= MAX_RPC_BYTES)
})

test('enforceProposalsBudget caps massive PMO proposals feeds strictly <= 128 KiB', () => {
  const hugeProposals: ProposalsPayload = {
    loadedAt: NOW,
    loading: false,
    error: null,
    dismissed: Array.from({ length: 300 }, (_, i) => `dismissed-${i}`),
    dispatched: Object.fromEntries(
      Array.from({ length: 100 }, (_, i) => [`d-${i}`, { at: NOW - i * 1000, bot: 'data-bot', title: `Job ${i}` }])
    ),
    feed: {
      version: 1,
      generatedAt: '2026-12-16T17:30:00Z',
      windowLabel: 'Tonight Proposals',
      summary: 'S'.repeat(1_000),
      alerts: Array.from({ length: 30 }, (_, i) => ({
        level: 'warn' as const,
        text: `Alert ${i}: ${'A'.repeat(600)}`
      })),
      proposals: Array.from({ length: 80 }, (_, i) => ({
        id: `p-${i}`,
        category: i % 2 === 0 ? ('gpu' as const) : ('cpu' as const),
        title: `Proposal ${i}: ${'T'.repeat(400)}`,
        goal: 'G'.repeat(800),
        bot: 'data-bot',
        usesGpu: i % 2 === 0,
        eta: '2h',
        deliverable: 'D'.repeat(800),
        prompt: `Execute experiment ${i}:\n${'P'.repeat(12_000)}`
      }))
    }
  }

  assert.ok(utf8ByteLength(hugeProposals) > 512 * 1024)
  const bounded = enforceProposalsBudget(hugeProposals, MAX_PROPOSALS_BYTES)
  const bytes = Buffer.byteLength(JSON.stringify(bounded), 'utf8')
  assert.ok(bytes <= MAX_PROPOSALS_BYTES, `Proposals payload ${bytes} exceeded ${MAX_PROPOSALS_BYTES}`)
  assert.ok((bounded.feed?.proposals.length ?? 0) > 0)
})

test('enforceProposalsBudget caps oversized 3-part PMO briefings (inProgress, followUps, rationale) strictly <= 128 KiB', () => {
  const hugeBriefing: ProposalsPayload = {
    loadedAt: NOW,
    loading: false,
    error: null,
    dismissed: Array.from({ length: 120 }, (_, i) => `followup:f-${i}`),
    dispatched: {},
    feed: {
      version: 1,
      generatedAt: '2026-12-16T18:00:00Z',
      windowLabel: '晚间简报',
      summary: '摘要内容'.repeat(200),
      alerts: Array.from({ length: 25 }, (_, i) => ({
        level: 'info' as const,
        text: `提醒 ${i}: ${'警报说明'.repeat(120)}`
      })),
      inProgress: Array.from({ length: 60 }, (_, i) => ({
        id: `m-${i}`,
        mainline: `主线任务 ${i} ${'标题'.repeat(60)}`,
        status: i % 2 === 0 ? ('on_track' as const) : ('attention' as const),
        summary: `当前进展详情 ${i}: ${'进展说明'.repeat(180)}`,
        bot: 'data-bot'
      })),
      followUps: Array.from({ length: 80 }, (_, i) => ({
        id: `f-${i}`,
        kind: i % 2 === 0 ? ('next' as const) : ('watch' as const),
        title: `后续事项 ${i}: ${'待办'.repeat(80)}`,
        detail: `补充细节 ${i}: ${'详细备注'.repeat(180)}`,
        bot: 'research-bot',
        source: `完成 #${i} 后 ${'来源'.repeat(50)}`
      })),
      proposals: Array.from({ length: 60 }, (_, i) => ({
        id: `p-${i}`,
        category: i % 2 === 0 ? ('gpu' as const) : ('cpu' as const),
        usesGpu: i % 2 === 0,
        title: `后台提案 ${i}: ${'任务名称'.repeat(50)}`,
        rationale: `派发依据 ${i}: ${'原因说明'.repeat(120)}`,
        goal: '目标'.repeat(200),
        bot: 'data-bot',
        eta: '约 2 小时'.repeat(15),
        deliverable: '产出'.repeat(200),
        prompt: `执行步骤 ${i}:\n${'指令内容'.repeat(2_000)}`
      }))
    }
  }

  assert.ok(utf8ByteLength(hugeBriefing) > 512 * 1024)
  const bounded = enforceProposalsBudget(hugeBriefing, MAX_PROPOSALS_BYTES)
  const bytes = Buffer.byteLength(JSON.stringify(bounded), 'utf8')
  assert.ok(bytes <= MAX_PROPOSALS_BYTES, `3-part PMO payload ${bytes} exceeded ${MAX_PROPOSALS_BYTES}`)
  assert.ok((bounded.feed?.inProgress?.length ?? 0) > 0)
  assert.ok((bounded.feed?.inProgress?.length ?? 0) <= 30)
  assert.ok((bounded.feed?.followUps?.length ?? 0) > 0)
  assert.ok((bounded.feed?.followUps?.length ?? 0) <= 40)
  assert.ok((bounded.feed?.proposals[0]?.rationale?.length ?? 0) <= 240)

  // Tight budget test with briefing-only feed (proposals: []) ensures followUps/inProgress shed cleanly
  const tightBriefing: ProposalsPayload = {
    ...hugeBriefing,
    feed: { ...hugeBriefing.feed!, proposals: [] }
  }
  const tightBounded = enforceProposalsBudget(tightBriefing, 8 * 1024)
  assert.ok(Buffer.byteLength(JSON.stringify(tightBounded), 'utf8') <= 8 * 1024)
})
