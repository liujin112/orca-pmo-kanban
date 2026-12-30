import { assert, test } from 'orca/testing'
import { createOverview, targetWorkspace } from './overview'
import { parseArk } from './ark'
import { running, idle, byCost } from '../overview'
import { MAX_RPC_BYTES, utf8ByteLength } from '../payload'
import { parseBoardDoc } from '../web/board-doc'
import { resolveTabState, toBoardDocView } from '../web/view'
import { answerItem, loadOpenBoard, withAnswers } from '../worker'
import { itemKey } from '../items'

const A = 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',
  B = 'bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb'
const session = 'cccccccc-cccc-4ccc-cccc-cccccccccccc'
const local = { id: A, name: 'qa', agent: 'codex' }
const remote = { id: B, name: 'qa', agent: 'claude', server: { on: 'pair' } }
const main = { state: 'working', agentType: 'claude', paneKey: 'main', orcaSessionId: 'master' }
const child = {
  state: 'working',
  agentType: 'codex',
  paneKey: 'child',
  parentPaneKey: 'main',
  orcaSessionId: session,
  taskTitle: 'Inspect',
  prompt: 'PRIVATE',
  lastAssistantMessage: 'PRIVATE',
  stateStartedAt: 1000
}
const home = { botHome: true, bot: 'qa', hostId: 'local', worktreeId: 'folder:main', agents: [main] }
const sub = { hostId: 'local', worktreeId: 'repo::/PRIVATE', botOwner: { botId: A }, agents: [child] }
const dispatch = { dispatchId: 'ctx_aa', title: 'Inspect', state: 'working', progressNote: 'Checked', startedAt: 1000 }
const detail = {
  dispatch: { id: 'ctx_aa', assigneePaneKey: 'structured-agent-session-' + session + ':other-pane' },
  worker: { dispatchId: 'ctx_aa', worktreeId: sub.worktreeId },
  projection: { dispatchId: 'ctx_aa', provider: { model: 'actual-model' }, host: { id: 'local' } }
}
const now = Date.parse('2026-01-01T09:00:00Z')
const meter = { tokens: 80, coverage: 'complete', costUsd: 1.6, costKind: 'actual' }
const spend = {
  botId: A,
  dispatchId: 'ctx_aa',
  orcaSessionId: 'orca_session_id:' + session,
  tokens: 40,
  coverage: 'partial'
}
const file = {
  schemaVersion: 1,
  day: '2026-01-01',
  timeZone: 'UTC',
  generatedAt: new Date(now).toISOString(),
  bots: [{ ...meter, botId: A, directTokens: 40, workerTokens: 40, rounds: 4 }],
  workers: [spend],
  total: meter
}
const readUsage = async () => parseArk(file, now)
function stub(handler: (a: string[]) => unknown) {
  return async <T>(args: string[]) => handler(args) as T
}
test('desktop joins dispatch to its session, reports actual and default separately, omits main chat, raw text, addresses and double counting', async () => {
  const read = stub((a) => {
    if (a[0] === 'worktree') return { worktrees: [home, sub, sub] }
    if (a[0] === 'orchestration') return detail
    if (a[1] === 'work') return { botName: 'qa', items: [dispatch] }
    return { bots: [local] }
  })
  const service = createOverview(read, readUsage)
  const v = await service.load()
  assert.equal(v.partial, false)
  const bot = v.bots[0]!
  assert.deepEqual(bot.actualAgents, ['claude'])
  assert.equal(bot.defaultAgent, 'codex')
  assert.equal(bot.main, 'running')
  assert.equal(running(bot), 1)
  assert.equal(bot.workers.length, 1)
  const w = bot.workers[0]!
  assert.equal(w.progress, 'Checked')
  assert.equal(w.model, 'actual-model')
  assert.equal(w.usage?.tokens, 40)
  assert.equal(bot.usage?.tokens, 80)
  assert.equal(bot.usage?.rounds, 4)
  assert.equal(v.ark?.total.tokens, 80)
  for (const secret of ['PRIVATE', session, A, 'ctx_aa']) assert.equal(JSON.stringify(v).includes(secret), false)
  const opened: string[] = []
  const list = async () => [{ hostId: 'local', id: sub.worktreeId }]
  const open = async (id: string) => {
    opened.push(id)
    return { opened: true }
  }
  assert.equal((await service.open(w.key, list, open)).opened, true)
  assert.equal((await service.open(sub.worktreeId, list, open)).opened, false)
  assert.equal((await service.open(w.key, async () => [], open)).opened, false)
  assert.equal(
    (
      await service.open(w.key, list, async () => {
        throw new Error('offline')
      })
    ).opened,
    false
  )
  assert.deepEqual(opened, [sub.worktreeId])
})
test('same-name bots stay on their own hosts, remote dispatch opens only the exact host-qualified workspace', async () => {
  const calls: string[][] = []
  const service = createOverview(
    stub((a) => {
      calls.push(a)
      if (a[0] === 'environment') return { environments: [{ id: 'id1', name: 'pair' }] }
      if (a[0] === 'worktree')
        return a.includes('pair')
          ? {
              worktrees: [
                home,
                {
                  ...sub,
                  botOwner: { botId: B },
                  identity: { key: 'wt2:local:INSTANCE', executionHostId: 'local', instanceId: 'INSTANCE' }
                }
              ]
            }
          : { worktrees: [home], hostScope: { omittedHostIds: ['runtime:id1'] } }
      if (a[0] === 'orchestration') return detail
      if (a[1] === 'work') return { botName: 'qa', items: a.includes('pair') ? [dispatch] : [] }
      return { bots: [local, remote] }
    }),
    readUsage
  )
  const v = await service.load()
  const [a, b] = v.bots
  assert.equal(running(a!), 0)
  assert.equal(running(b!), 1)
  assert.equal(b!.workers[0]?.host, 'pair')
  assert.equal(b!.workers[0]?.usage, null)
  assert.equal(b!.usage, null)
  assert.ok(calls.some((a) => a.includes(B) && a.includes('pair')))
  assert.equal(calls.filter((a) => a[0] === 'worktree' && a.includes('--environment')).length, 1)
  const target = { workspace: sub.worktreeId, host: 'runtime:id1' }
  assert.equal(targetWorkspace(target, [{ id: sub.worktreeId, hostId: 'runtime:other' }]), null)
  assert.equal(
    targetWorkspace(target, [
      { id: sub.worktreeId, hostId: 'local' },
      { id: sub.worktreeId, hostId: target.host }
    ]),
    null
  )
  const id = 'identity:wt2:runtime%3Aid1:INSTANCE'
  const opened: string[] = []
  const result = await service.open(
    b!.workers[0]!.key,
    async () => [
      { id, hostId: target.host },
      { id: sub.worktreeId, hostId: 'local' }
    ],
    async (value) => {
      opened.push(value)
      return { opened: true }
    }
  )
  assert.equal(result.opened, true)
  assert.deepEqual(opened, [id])
  const wrong = await service.open(
    b!.workers[0]!.key,
    async () => [
      { id: sub.worktreeId, hostId: target.host },
      { id: id + '-recreated', hostId: target.host }
    ],
    async (value) => {
      opened.push(value)
      return { opened: true }
    }
  )
  assert.equal(wrong.opened, false)
  assert.deepEqual(opened, [id])
})
test('under bot identity only its own list is requested. An authorized child can run inside the home itself', async () => {
  const asked: string[] = []
  const service = createOverview(
    stub((a) => {
      if (a[0] === 'worktree')
        return {
          worktrees: [
            { ...home, agents: [main, child] },
            { ...home, bot: 'other', worktreeId: 'folder:other', agents: [{ ...main, state: 'done', paneKey: 'm' }] }
          ]
        }
      if (a[1] === 'work') {
        asked.push(a[4]!)
        throw Error('denied')
      }
      return {
        bots: [
          { ...local, self: true },
          { ...remote, name: 'other', server: undefined }
        ]
      }
    }),
    readUsage
  )
  const v = await service.load()
  assert.deepEqual(asked, [A])
  assert.equal(v.bots[0]?.workers.length, 1)
  assert.equal(v.bots[0]?.workers[0]?.stateClock, true)
  assert.equal(v.bots[0]?.workers[0]?.usage?.tokens, 40)
  assert.equal(v.bots[1]?.partial, true)
  assert.equal(idle(v.bots[1]!), false)
})
test('unknown, waiting, failed and finished workers are distinct. Unverified work and ambiguous usage are never charged or treated as idle', async () => {
  const items = ['unverifiable', 'failed', 'completed', 'working'].map((state, i) => ({
    ...dispatch,
    state,
    dispatchId: 'ctx_' + i
  }))
  const read = stub((a) => {
    if (a[0] === 'worktree') return { worktrees: [home] }
    if (a[0] === 'orchestration') {
      const dispatchId = a[3]!
      return {
        dispatch: { id: dispatchId },
        worker: { dispatchId },
        observation: { agentWait: dispatchId === 'ctx_3' ? { waiting: true } : null }
      }
    }
    if (a[1] === 'work') return { botName: 'qa', items }
    return { bots: [local], unreachable: [{ name: 'gone' }] }
  })
  const duplicate = { ...spend, dispatchId: 'ctx_0' }
  const service = createOverview(read, async () =>
    parseArk({ ...file, bots: [...file.bots, ...file.bots], workers: [duplicate, duplicate] }, now)
  )
  const v = await service.load()
  const b = v.bots[0]!
  assert.equal(b.usage, null)
  assert.equal(v.partial, true)
  assert.equal(idle(b), false)
  assert.deepEqual(v.unreachable, ['gone'])
  assert.deepEqual(
    b.workers.map((w) => w.state),
    ['waiting', 'failed', 'unknown', 'done']
  )
  assert.equal(
    b.workers.every((w) => w.usage === null),
    true
  )
  assert.equal(running(b), 0)
})
test('failed hosts and unavailable Ark never erase valid tasks. Empty, missing and malformed lists differ', async () => {
  const missing = async () => parseArk(null)
  const read = stub((a) => {
    if (a[0] === 'worktree' || a[0] === 'orchestration') throw Error('offline')
    if (a[1] === 'work') return { botName: 'qa', items: [dispatch] }
    return { bots: [local] }
  })
  const v = await createOverview(read, missing).load()
  assert.equal(v.ark, null)
  assert.equal(v.partial, true)
  assert.equal(running(v.bots[0]!), 1)
  const empty = await createOverview(
    stub(() => ({ bots: [], worktrees: [] })),
    missing
  ).load()
  assert.equal(empty.partial, false)
  assert.equal(empty.bots.length, 0)
  await assert.rejects(
    createOverview(
      stub(() => ({})),
      missing
    ).load()
  )
})
test('blocks name-only matches and conflicting identifiers even when task and timestamps coincide', async () => {
  const v = await createOverview(
    stub((a) => {
      if (a[0] === 'worktree') return { worktrees: [home] }
      if (a[0] === 'orchestration') return { ...detail, worker: { ...detail.worker, dispatchId: 'wrong' } }
      if (a[1] === 'work') return { botName: 'qa', items: [{ ...dispatch, dispatchId: 'ctx_other' }] }
      return { bots: [local] }
    }),
    readUsage
  ).load()
  assert.equal(v.bots[0]!.workers[0]?.model, null)
  assert.equal(v.bots[0]!.workers[0]?.usage, null)
  assert.equal(v.bots[0]!.workers[0]?.host, null)
})
test('refresh requests coalesce, completed lookups are reused and UTF-8 payload is bounded', async () => {
  let calls = 0,
    details = 0
  const service = createOverview(
    stub((a) => {
      if (a[0] === 'worktree') return { worktrees: [] }
      if (a[0] === 'orchestration') {
        details++
        return detail
      }
      if (a[1] === 'work')
        return { botName: 'qa', items: [{ ...dispatch, state: 'completed', title: '界'.repeat(MAX_RPC_BYTES) }] }
      calls++
      return { bots: [local] }
    }),
    readUsage
  )
  const [v] = await Promise.all([service.load(), service.load(true)])
  await service.load()
  assert.equal(calls, 1)
  assert.equal(v.partial, true)
  assert.ok(utf8ByteLength(v) <= MAX_RPC_BYTES)
  await service.load(true)
  assert.equal(calls, 2)
  assert.equal(details, 1)
})
test('overview survives board serialization, sorts fees descending with unknown after real zero', () => {
  const view = toBoardDocView('overview', 'matrix')
  assert.equal(resolveTabState(parseBoardDoc(JSON.stringify({ view })).view).tab, 'overview')
  const usage = parseArk(file, now).summary!.total
  const rows = [{ usage: null }, { usage: { ...usage, costUsd: 0 } }, { usage }]
  assert.deepEqual(
    rows.sort(byCost).map((r) => r.usage?.costUsd ?? null),
    [1.6, 0, null]
  )
})
test('same-number and same-name decisions have separate keys. Changed questions and mismatched owners stop before mail', async () => {
  const item = { number: 8, title: 'Choose', question: { eventId: 'q' }, status: 'needs_you' }
  const runner = async (args: string[]) =>
    JSON.stringify({ ok: true, result: args[1] === 'list' ? { bots: [local, remote] } : { items: [item] } })
  const { board } = await loadOpenBoard(
    runner,
    async () => ({}),
    async () => []
  )
  assert.deepEqual(
    board.items.map((i) => i.source),
    ['local', 'pair']
  )
  const key = itemKey(board.items[0]!)
  assert.deepEqual(
    withAnswers(board, { [key]: { question: 'q', at: now } }).items.map((i) => i.status),
    ['waiting', 'needs_you']
  )
  const calls: string[][] = []
  const check = async (args: string[]) => {
    calls.push(args)
    return JSON.stringify({ ok: true, result: { item: { ...item, owner: { name: 'qa' } } } })
  }
  const answers = [{ question: 'Choose', reply: 'OK' }]
  assert.equal((await answerItem(check, 8, answers, null, 'pair', 'qa', 'older')).sent, false)
  assert.equal((await answerItem(check, 8, answers, null, 'pair', 'other', 'q')).sent, false)
  assert.equal(
    calls.every((c) => c[0] === 'bot' && c.includes('pair')),
    true
  )
})

test('a resumed child stays visible and cannot claim the completed dispatch’s usage twice', async () => {
  for (const lookup of ['available', 'unavailable', 'conflict']) {
    const v = await createOverview(
      stub((args) => {
        if (args[0] === 'worktree')
          return { worktrees: [home, { ...sub, agents: [{ ...child, taskTitle: 'New task' }] }] }
        if (args[0] === 'orchestration') {
          if (lookup === 'unavailable') throw Error('unavailable')
          if (lookup === 'conflict')
            return {
              ...detail,
              dispatch: { ...detail.dispatch, assigneePaneKey: 'structured-agent-session-' + B + ':other' }
            }
          return detail
        }
        if (args[1] === 'work')
          return { botName: 'qa', items: [{ ...dispatch, title: 'Old task', state: 'completed' }] }
        return { bots: [local] }
      }),
      readUsage
    ).load()
    const rows = v.bots[0]!.workers
    assert.deepEqual(
      rows.map((w) => [w.state, w.title, w.usage?.tokens ?? null]),
      [
        ['running', 'New task', null],
        ['done', 'Old task', lookup === 'conflict' ? null : 40]
      ],
      lookup
    )
  }
})

test('a new dispatch on the same session does not inherit an earlier dispatch bill', async () => {
  const v = await createOverview(
    stub((args) => {
      if (args[0] === 'worktree') return { worktrees: [home, sub] }
      if (args[0] === 'orchestration')
        return {
          ...detail,
          dispatch: { ...detail.dispatch, id: args[3] },
          worker: { ...detail.worker, dispatchId: args[3] },
          projection: { ...detail.projection, dispatchId: args[3] }
        }
      if (args[1] === 'work')
        return {
          botName: 'qa',
          items: [
            { ...dispatch, dispatchId: 'ctx_new' },
            { ...dispatch, state: 'completed' }
          ]
        }
      return { bots: [local] }
    }),
    readUsage
  ).load()
  assert.deepEqual(
    v.bots[0]!.workers.map((w) => [w.state, w.usage?.tokens ?? null]),
    [
      ['running', null],
      ['done', 40]
    ]
  )
  assert.equal(v.bots[0]!.usage?.tokens, 80)
  assert.equal(v.ark?.total.tokens, 80)
})

test('session-only attribution accepts both Orca address forms but rejects later states and reused sessions', async () => {
  for (const raw of [session, 'orca_session_id:' + session]) {
    for (const address of [session, 'orca_session_id:' + session]) {
      for (const mode of ['single', 'newer', 'reused']) {
        const record = { ...spend, orcaSessionId: raw }
        const workers = mode === 'reused' ? [record, { ...record, dispatchId: 'ctx_new' }] : [record]
        const v = await createOverview(
          stub((args) => {
            if (args[0] === 'worktree')
              return {
                worktrees: [
                  home,
                  {
                    ...sub,
                    agents: [{ ...child, orcaSessionId: address, stateStartedAt: now + (mode === 'newer' ? 1 : -1) }]
                  }
                ]
              }
            if (args[1] === 'work') throw Error('denied')
            return { bots: [local] }
          }),
          async () => parseArk({ ...file, workers }, now)
        ).load()
        assert.equal(v.bots[0]!.workers[0]!.usage?.tokens ?? null, mode === 'single' ? 40 : null)
      }
    }
  }
})

test('a dispatch address and its bare id identify a single charge even with no session lookup', async () => {
  const raw = 'ctx_000000000abc',
    address = 'dispatch:' + raw
  for (const [listId, fileId] of [
    [raw, address],
    [address, raw]
  ]) {
    const v = await createOverview(
      stub((args) => {
        if (args[0] === 'worktree') return { worktrees: [home] }
        if (args[0] === 'orchestration') throw Error('unavailable')
        if (args[1] === 'work') return { botName: 'qa', items: [{ ...dispatch, dispatchId: listId }] }
        return { bots: [local] }
      }),
      async () => parseArk({ ...file, workers: [{ ...spend, dispatchId: fileId }] }, now)
    ).load()
    assert.equal(v.bots[0]!.workers[0]!.usage?.tokens, 40)
  }
})

const workerId = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'
const otherId = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'
const origin = 'ctx_000000000001'
const previous = 'ctx_000000000002'
const current = 'ctx_000000000003'
const cumulative = { ...spend, scope: 'worker', workerId, originDispatchId: origin, dispatchId: previous }
const continued = { ...dispatch, id: workerId, dispatchId: current }
const original = { ...dispatch, id: workerId, dispatchId: origin, state: 'completed' }

async function resumeCase({
  workers = [cumulative],
  items = [continued],
  terminalOrigin = origin,
  prior = [origin, previous],
  sid = session,
  denied = false,
  noDetails = false,
  retry = false,
  agentRows = [home, sub]
}: {
  workers?: unknown[]
  items?: Array<typeof dispatch & { id?: string | undefined }>
  terminalOrigin?: string
  prior?: string[]
  sid?: string
  denied?: boolean
  noDetails?: boolean
  retry?: boolean
  agentRows?: unknown[]
} = {}) {
  const asked: string[] = []
  const report = parseArk({ ...file, workers }, now)
  const service = createOverview(
    stub((args) => {
      if (args[0] === 'worktree') return { worktrees: agentRows }
      if (args[1] === 'work') {
        if (denied) throw Error('denied')
        return { botName: 'qa', items }
      }
      if (args[0] === 'orchestration') {
        const id = args[3]!
        asked.push(id)
        if (noDetails) throw Error('denied')
        return {
          dispatch: {
            id,
            assigneePaneKey: 'structured-agent-session-' + sid + ':mock',
            followUpOf: prior.at(-1),
            retryOfDispatchId: retry ? previous : null
          },
          worker: { ...detail.worker, dispatchId: id },
          terminalResource: { ownerDispatchId: id, originDispatchId: terminalOrigin, priorOwnerDispatchIds: prior },
          projection: { ...detail.projection, dispatchId: id }
        }
      }
      return { bots: [local] }
    }),
    async () => report
  )
  const result = await service.load()
  assert.deepEqual(asked.sort(), denied ? [] : [...new Set(items.map((i) => i.dispatchId))].sort())
  assert.equal(result.ark?.total.tokens, 80)
  assert.equal(result.bots[0]?.usage?.tokens, 80)
  for (const raw of [workerId, otherId, session, current, origin, previous])
    assert.equal(JSON.stringify(result).includes(raw), false)
  return result.bots[0]!.workers
}

test('a daily worker total follows its unique entity across dispatch changes and appears once outside history', async () => {
  for (const opts of [
    { items: [original, continued] },
    { items: [continued, original], terminalOrigin: current, prior: [previous] },
    { workers: [{ ...cumulative, originDispatchId: undefined }], items: [continued, original] },
    { workers: [cumulative, { ...spend, dispatchId: origin }], items: [continued, original] },
    { workers: [{ ...cumulative, dispatchId: current }], items: [continued, original], noDetails: true }
  ]) {
    const rows = await resumeCase(opts)
    assert.deepEqual(
      rows.map((w) => [w.state, w.usage?.scope, w.usage?.tokens]),
      [
        ['running', 'worker', 40],
        ['done', undefined, undefined]
      ]
    )
  }
})

test('worker-scoped tokens never follow an unrelated dispatch, reused session, unverified chain or ps fallback', async () => {
  for (const opts of [
    { items: [{ ...continued, id: otherId, dispatchId: previous }] },
    { items: [{ ...continued, id: undefined, dispatchId: previous }] },
    { items: [continued, { ...original, id: otherId }] },
    { items: [continued, { ...continued, id: otherId }] },
    { items: [continued, { ...continued, dispatchId: previous }] },
    { items: [original] },
    { workers: [cumulative, cumulative] },
    { workers: [cumulative, { ...cumulative, workerId: otherId, dispatchId: 'ctx_other' }] },
    { workers: [{ ...cumulative, workerId: 'bad/path' }] },
    { workers: [{ ...cumulative, scope: 'something-else' }] },
    { workers: [{ ...cumulative, workerId: undefined }] },
    { terminalOrigin: 'ctx_conflict', prior: [] },
    { sid: B },
    { retry: true },
    { denied: true },
    { items: [] }
  ]) {
    const rows = await resumeCase(opts)
    assert.ok(
      rows.every((w) => w.usage === null),
      JSON.stringify(opts)
    )
  }
})

test('same task names can mix scoped and ordinary accounting, including costs, without exposing identifiers', async () => {
  const extra = { ...continued, id: otherId, dispatchId: 'ctx_other' }
  const rows = await resumeCase({
    items: [extra, continued],
    noDetails: true,
    agentRows: [home],
    workers: [
      { ...cumulative, costUsd: 0.04, costKind: 'actual' },
      { ...spend, orcaSessionId: B, dispatchId: 'ctx_other', tokens: 7, costUsd: 0.02, costKind: 'estimate' }
    ]
  })
  assert.deepEqual(
    rows.sort(byCost).map((w) => [w.usage?.scope, w.usage?.tokens, w.usage?.costKind]),
    [
      ['worker', 40, 'actual'],
      [undefined, 7, 'estimate']
    ]
  )
})
