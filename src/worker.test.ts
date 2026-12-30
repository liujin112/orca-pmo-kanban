import { assert, test } from 'orca/testing'
import { loadBoard, openChat } from './worker'
import type { Board } from './protocol'
import { DAY, NOW, inLanguage, item } from './test-fixtures'

const envelope = (result: unknown) => JSON.stringify({ ok: true, result })

test('reads every bot, follows cursors, and names a bot that failed', async () => {
  const calls: string[][] = []
  const runner = async (args: string[]) => {
    calls.push(args)
    if (args[1] === 'list') return envelope({ bots: [{ name: 'Cofounder' }, { name: 'Broken' }, { name: 'Busy' }] })
    const bot = args[args.indexOf('--bot') + 1]
    if (bot === 'Broken') throw new Error('bot not found')
    if (bot === 'Busy') return envelope({ items: [], nextCursor: 'more' })
    if (!args.includes('--cursor'))
      return envelope({ items: [{ number: 1, status: 'needs_you', title: 'Un', createdAt: 1 }], nextCursor: 'c1' })
    return envelope({ items: [{ number: 2, status: 'done', title: 'Deux', createdAt: 2 }], nextCursor: null })
  }
  const board = await loadBoard(
    runner,
    async (names) => ({ [names[0]]: 'data:image/svg+xml;base64,AA' }),
    async () => []
  )
  assert.deepEqual(
    board.items.map((row) => [row.bot, row.number]),
    [['Cofounder', 1]]
  )
  assert.deepEqual(board.failures, [
    { bot: 'Broken', reason: 'bot not found' },
    { bot: 'Busy', reason: 'coupé à 500 cartes' }
  ])
  assert.deepEqual(board.avatars, { Cofounder: 'data:image/svg+xml;base64,AA' })
  assert.ok(calls.every((args) => args.at(-1) === '--json'))
  assert.ok(
    calls.every((args) => ['list', 'item'].includes(args[1]) && !['set', 'done', 'cancel', 'comment'].includes(args[2]))
  )
})

test("ties an item raised in a group's room to that group, and names the group's members", async () => {
  const runner = async (args: string[]) =>
    args[1] === 'list'
      ? envelope({
          bots: [
            { id: 'b1', name: 'Cofounder' },
            { id: 'b2', name: 'Release Manager' }
          ]
        })
      : envelope({
          items: [
            { number: 1, status: 'needs_you', title: 'Un', createdAt: 1, chat: { id: 'bot-group-member-1' } },
            { number: 2, status: 'needs_you', title: 'Deux', createdAt: 2, chat: { id: 'home' } }
          ]
        })
  const room = {
    id: 'g1',
    name: 'Dev Group',
    memberIds: ['b2', 'gone', 'b1'],
    workspaceId: 'w1',
    sessionIds: ['bot-group-member-1']
  }
  const empty = { ...room, id: 'g2', memberIds: ['gone'], sessionIds: [] }
  const board = await loadBoard(
    runner,
    async () => ({}),
    async () => [room, empty]
  )
  assert.deepEqual(board.groups, [{ id: 'g1', name: 'Dev Group', members: ['Release Manager', 'Cofounder'] }])
  assert.deepEqual(
    board.items.filter((row) => row.bot === 'Cofounder').map((row) => [row.number, row.groupId]),
    [
      [1, 'g1'],
      [2, null]
    ]
  )
})

test("a chat of a group's room opens the group's home, where Orca shows the room", async () => {
  const opened: string[] = []
  const room = { id: 'g1', name: 'Dev Group', memberIds: [], workspaceId: 'w1', sessionIds: ['bot-group-member-1'] }
  const runner = async () => envelope({ agents: [] })
  assert.deepEqual(await openChat(runner, async (id) => void opened.push(id), 'bot-group-member-1', [room]), {
    opened: true
  })
  assert.deepEqual(opened, ['w1'])
  // its home deleted, the chat opens where Orca still lists it
  const listed = async () => envelope({ agents: [{ orcaSessionId: 'bot-group-member-1', worktreeId: 'w2' }] })
  const refuseHome = async (id: string) => {
    if (id === 'w1') throw new Error('workspace not found')
    opened.push(id)
  }
  assert.deepEqual(await openChat(listed, refuseHome, 'bot-group-member-1', [room]), { opened: true })
  assert.deepEqual(opened, ['w1', 'w2'])
})

test("opens the workspace that holds the item's chat, and says so when it is gone", async () => {
  const runner = async () =>
    envelope({ agents: [{ orcaSessionId: 'chat-1', worktreeId: 'folder:abc' }, { orcaSessionId: 'other' }] })
  const opened: string[] = []
  const open = async (id: string) => void opened.push(id)
  assert.deepEqual(await openChat(runner, open, 'chat-1'), { opened: true })
  assert.deepEqual(opened, ['folder:abc'])
  assert.deepEqual(await openChat(runner, open, 'gone'), {
    opened: false,
    reason: "Ce chat n'est plus ouvert dans Orca"
  })
})

test("a snooze kept here holds until its date and wins over Orca's earlier one; an ended one is ignored", async () => {
  const { withSnoozes, waitingOnYou } = await import('./worker')
  const board = {
    loadedAt: NOW,
    failures: [],
    groups: [],
    avatars: {},
    snoozedHere: [],
    items: [item({ number: 1 }), item({ number: 2, snoozedUntil: NOW + DAY }), item({ number: 3 })]
  }
  const snoozed = withSnoozes(board, { '1': NOW + 2 * DAY, '2': NOW + 3 * DAY, '3': NOW - 1 }, NOW)
  assert.deepEqual(
    snoozed.items.map((row) => row.snoozedUntil),
    [NOW + 2 * DAY, NOW + 3 * DAY, null]
  )
  assert.deepEqual(snoozed.snoozedHere, [1, 2])
  assert.deepEqual(
    waitingOnYou(snoozed, NOW).map((row) => row.number),
    [3]
  )
  // the day comes: the item waits on you again
  assert.deepEqual(
    waitingOnYou(snoozed, NOW + 2 * DAY + 1).map((row) => row.number),
    [1, 3]
  )
})

test('the first read notifies nothing; later, one arrival names its bot and several are summed up', async () => {
  const { arrivals, notificationOf, attentionLine } = await import('./worker')
  const a = item({ number: 1, bot: 'Cofounder', title: 'Choisir' })
  const b = item({ number: 2, bot: 'Release Manager' })
  assert.deepEqual(arrivals(null, [a]), [])
  assert.deepEqual(arrivals(new Map([['Cofounder:1', 'Cofounder']]), [a, b]), [b])
  // each host numbers its own items: the same number on another one is news
  const twin = item({ number: 1, bot: 'Cofounder', source: 'build-mac' })
  assert.deepEqual(arrivals(new Map([['Cofounder:1', 'Cofounder']]), [a, twin]), [twin])
  assert.deepEqual(notificationOf([a]), { title: 'Cofounder a besoin de toi', body: '1 Choisir' })
  assert.deepEqual(notificationOf([a, b]), {
    title: "2 nouvelles cartes t'attendent",
    body: 'Cofounder, Release Manager'
  })
  assert.equal(notificationOf([]), null)
  assert.deepEqual(attentionLine([a, b]), {
    text: 'PMO 2',
    tone: 'warning',
    tooltip: "PMO Kanban : 2 cartes t'attendent chez 2 bots"
  })
  assert.equal(attentionLine([]).tone, 'neutral')
})

test('an unreadable bot keeps its items known, so its answer is no flood, and the count says it is a floor', async () => {
  const { nextKnown, arrivals, attentionLine } = await import('./worker')
  const a = item({ number: 1, bot: 'Cofounder' })
  const b = item({ number: 2, bot: 'Broken' })
  const known = nextKnown(
    new Map([
      ['Cofounder:1', 'Cofounder'],
      ['Broken:2', 'Broken']
    ]),
    [a],
    ['Broken']
  )
  assert.deepEqual([...known.keys()], ['Cofounder:1', 'Broken:2'])
  assert.deepEqual(arrivals(known, [a, b]), [])
  assert.deepEqual(attentionLine([a], ['Broken']), {
    text: 'PMO 1+',
    tone: 'warning',
    tooltip: "PMO Kanban : 1 carte t'attend\nBroken illisible"
  })
})

test('an answer goes to the chat that owns the item, only while the item still waits on you', async () => {
  const { answerItem } = await import('./worker')
  const calls: string[][] = []
  let status = 'needs_you'
  const runner = async (args: string[]) => {
    calls.push(args)
    if (args[0] === 'bot')
      return envelope({
        item: {
          number: 62,
          status,
          title: 'Jeton Sentry',
          owner: { name: 'Security Officer' },
          question: { eventId: 'e1066' }
        }
      })
    return envelope({ sent: true })
  }
  assert.deepEqual(await answerItem(runner, 62, [{ question: 'Tu les changes ?', reply: '  Oui\u0007 ' }]), {
    sent: true,
    question: 'e1066',
    bot: 'Security Officer'
  })
  const send = calls.find((args) => args[0] === 'orchestration')!
  assert.deepEqual(send.slice(0, 10), [
    'orchestration',
    'send',
    '--from',
    'plugin:pmo-kanban',
    '--to',
    'bot:Security Officer',
    '--type',
    'handoff',
    '--item',
    '62'
  ])
  assert.match(send[send.indexOf('--body') + 1]!, /Question : Tu les changes \?\nRéponse : Oui\n/)
  calls.length = 0
  status = 'done'
  assert.deepEqual(await answerItem(runner, 62, [{ question: 'Q', reply: 'Oui' }]), {
    sent: false,
    reason: "La carte n'attend plus ta réponse"
  })
  assert.ok(calls.every((args) => args[0] !== 'orchestration'))
  assert.deepEqual(await answerItem(runner, 62, [{ question: 'Q', reply: '   ' }]), {
    sent: false,
    reason: 'Choisis ou écris une réponse'
  })
})

test('a question already answered from here is not answered twice, and a new question can be', async () => {
  const { answerItem } = await import('./worker')
  let question = 'e1066'
  const runner = async (args: string[]) =>
    args[0] === 'bot'
      ? envelope({
          item: { status: 'needs_you', title: 'T', owner: { name: 'Cofounder' }, question: { eventId: question } }
        })
      : envelope({ sent: true })
  assert.deepEqual(await answerItem(runner, 5, [{ question: 'Q', reply: 'Oui' }], 'e1066'), {
    sent: false,
    reason: "Tu as déjà répondu ; Cofounder ne l'a pas encore lu"
  })
  question = 'e2000'
  assert.equal((await answerItem(runner, 5, [{ question: 'Q', reply: 'Oui' }], 'e1066')).sent, true)
})

test('an answered card waits on its bot until the bot asks something else or moves it', async () => {
  const { withAnswers, waitingOnYou } = await import('./worker')
  const at = NOW - 60_000
  const board = {
    loadedAt: NOW,
    failures: [],
    groups: [],
    avatars: {},
    snoozedHere: [],
    items: [
      item({ number: 1, questionId: 'e1' }),
      item({ number: 2, questionId: 'e9' }),
      item({ number: 3, questionId: 'e3' })
    ]
  }
  const shown = withAnswers(board, { '1': { question: 'e1', at }, '2': { question: 'e2', at } })
  assert.deepEqual(
    shown.items.map((row) => [row.number, row.status, row.answeredAt]),
    [
      [1, 'waiting', at],
      [2, 'needs_you', null],
      [3, 'needs_you', null]
    ]
  )
  assert.match(shown.items[0]!.waitsOn!, /^que Cofounder lise ta réponse, envoyée à/)
  assert.deepEqual(
    waitingOnYou(shown, NOW).map((row) => row.number),
    [2, 3]
  )
})

test('on an English machine the bot gets its answer in English, and the status bar and notifications speak it', async () => {
  const { answerBody, answerItem, attentionLine, notificationOf, failedLine } = await import('./worker')
  await inLanguage('en', async () => {
    assert.equal(
      answerBody(62, 'Sentry token', [{ question: 'Rotate them?', reply: 'Yes' }]),
      [
        'Answer from your owner to item 62 "Sentry token", sent from the PMO Kanban panel.',
        '',
        'Question: Rotate them?\nAnswer: Yes',
        '',
        "Only you can write the item, so it still shows Needs you: first record this answer and move it on with orca bot item set 62 --status in-progress --comment '<the answer>', then carry on."
      ].join('\n')
    )
    assert.match(
      answerBody(5, 'T', [
        { question: 'A?', reply: 'x' },
        { question: 'B?', reply: 'y' }
      ]),
      /\n- A\?\n {2}Answer: x\n- B\?\n {2}Answer: y\n/
    )
    const calls: string[][] = []
    const runner = async (args: string[]) => {
      calls.push(args)
      return args[0] === 'bot'
        ? envelope({
            item: { status: 'needs_you', title: 'T', owner: { name: 'Cofounder' }, question: { eventId: 'e1' } }
          })
        : envelope({ sent: true })
    }
    await answerItem(runner, 5, [{ question: 'Q', reply: 'Yes' }])
    const send = calls.find((args) => args[0] === 'orchestration')!
    assert.equal(send[send.indexOf('--subject') + 1], 'Your answer to item 5')
    assert.deepEqual(await answerItem(runner, 5, [{ question: 'Q', reply: ' ' }]), {
      sent: false,
      reason: 'Pick or write an answer'
    })
    const a = item({ number: 1, bot: 'Cofounder', title: 'Pick' })
    const b = item({ number: 2, bot: 'Release Manager' })
    assert.deepEqual(attentionLine([a, b], ['Broken']), {
      text: 'PMO 2+',
      tone: 'warning',
      tooltip: 'PMO Kanban: 2 items need you across 2 bots\nBroken unreadable'
    })
    assert.equal(attentionLine([a]).tooltip, 'PMO Kanban: 1 item needs you')
    assert.equal(attentionLine([]).tooltip, 'PMO Kanban: nothing needs you')
    assert.equal(failedLine('timeout').tooltip, 'PMO Kanban: could not read the bots (timeout)')
    assert.deepEqual(notificationOf([a]), { title: 'Cofounder needs you', body: '1 Pick' })
    assert.equal(notificationOf([a, b])?.title, '2 new items need you')
  })
})

test('on a Korean machine the bot gets its answer in Korean, and the status bar and notifications speak it', async () => {
  const { answerBody, answerItem, attentionLine, notificationOf, failedLine, withAnswers } = await import('./worker')
  await inLanguage('ko', async () => {
    assert.equal(
      answerBody(62, 'Sentry token', [{ question: '교체할까요?', reply: '네' }]),
      [
        '항목 62 「Sentry token」에 대한 소유자의 답변입니다. PMO 칸반 패널에서 보냈습니다.',
        '',
        '질문: 교체할까요?\n답변: 네',
        '',
        "항목은 봇만 바꿀 수 있어서 아직 '나에게 필요'로 보입니다: 먼저 orca bot item set 62 --status in-progress --comment '<답변>'으로 이 답변을 기록하고 진행 중으로 옮긴 뒤 진행하세요."
      ].join('\n')
    )
    const waitingBoard = withAnswers(
      {
        loadedAt: NOW,
        failures: [],
        groups: [],
        avatars: {},
        snoozedHere: [],
        items: [item({ number: 1, bot: '매니저', questionId: 'e1' })]
      },
      { '1': { question: 'e1', at: NOW - 60_000 } }
    )
    assert.match(waitingBoard.items[0]!.waitsOn!, /^매니저의 내 답변 확인 \(.+ 전송\)$/)
    assert.match(
      answerBody(5, 'T', [
        { question: 'A?', reply: 'x' },
        { question: 'B?', reply: 'y' }
      ]),
      /\n- A\?\n {2}답변: x\n- B\?\n {2}답변: y\n/
    )
    const calls: string[][] = []
    const runner = async (args: string[]) => {
      calls.push(args)
      return args[0] === 'bot'
        ? envelope({
            item: { status: 'needs_you', title: 'T', owner: { name: '매니저' }, question: { eventId: 'e1' } }
          })
        : envelope({ sent: true })
    }
    await answerItem(runner, 5, [{ question: 'Q', reply: '네' }])
    const send = calls.find((args) => args[0] === 'orchestration')!
    assert.equal(send[send.indexOf('--subject') + 1], '항목 5에 대한 답변')
    assert.deepEqual(await answerItem(runner, 5, [{ question: 'Q', reply: ' ' }]), {
      sent: false,
      reason: '답변을 선택하거나 입력하세요.'
    })
    const a = item({ number: 1, bot: '매니저', title: 'Pick' })
    const b = item({ number: 2, bot: 'QA' })
    assert.deepEqual(attentionLine([a, b], ['Broken']), {
      text: 'PMO 2+',
      tone: 'warning',
      tooltip: 'PMO 칸반 · 답변이 필요한 항목 2개 · 봇 2개\n읽지 못한 봇: Broken'
    })
    assert.equal(attentionLine([a]).tooltip, 'PMO 칸반 · 답변이 필요한 항목 1개')
    assert.equal(attentionLine([]).tooltip, 'PMO 칸반 · 답변할 항목 없음')
    assert.equal(failedLine('timeout').tooltip, 'PMO 칸반 · 봇을 읽지 못했습니다 (timeout)')
    assert.deepEqual(notificationOf([a]), { title: '매니저에게 답변이 필요합니다', body: '1 Pick' })
    assert.equal(notificationOf([a, b])?.title, '답변할 새 항목 2개')
  })
})

test("a paired server's bots are read on that server, this computer's bots here", async () => {
  const calls: string[][] = []
  const runner = async (args: string[]) => {
    calls.push(args)
    if (args[1] === 'list')
      return envelope({
        bots: [{ name: 'Local' }, { name: 'Reviewer', server: { name: 'build-mac', on: 'build-mac' } }],
        unreachable: []
      })
    const bot = args[args.indexOf('--bot') + 1]
    const remote = args.includes('--environment')
    // as Orca answers: a server's bot is unknown to the other computer
    if ((bot === 'Reviewer') !== remote) throw new Error(`No bot named ${bot}`)
    return envelope({ items: [{ number: bot === 'Reviewer' ? 76 : 3, status: 'needs_you', title: 'T', createdAt: 1 }] })
  }
  const board = await loadBoard(
    runner,
    async () => ({}),
    async () => []
  )
  assert.deepEqual(board.failures, [])
  assert.deepEqual(
    board.items.map((row) => [row.bot, row.number]),
    [
      ['Local', 3],
      ['Reviewer', 76]
    ]
  )
  assert.deepEqual(board.servers, { Reviewer: 'build-mac' })
  const list = calls.find((args) => args.includes('Reviewer'))!
  assert.deepEqual(list.slice(-3), ['--environment', 'build-mac', '--json'])
  assert.ok(!calls.find((args) => args.includes('Local'))!.includes('--environment'))
  assert.ok(!calls[0]!.includes('--environment'))
})

test('an item, a chat or a bot of the last read names the server to ask', async () => {
  const { environmentOf } = await import('./worker')
  const board = {
    loadedAt: NOW,
    failures: [],
    avatars: {},
    snoozedHere: [],
    groups: [],
    servers: { Reviewer: 'build-mac' },
    items: [
      item({ number: 76, bot: 'Reviewer', chatId: 'chat-mac' }),
      item({ number: 3, bot: 'Local', chatId: 'chat-here' })
    ]
  }
  assert.equal(environmentOf(board, { number: 76 }), 'build-mac')
  assert.equal(environmentOf(board, { number: 3 }), null)
  assert.equal(environmentOf(board, { chatId: 'chat-mac' }), 'build-mac')
  assert.equal(environmentOf(board, { chatId: 'chat-here' }), null)
  // the panel's bot name wins over a number two servers could share
  assert.equal(environmentOf(board, { bot: 'Reviewer', number: 3 }), 'build-mac')
  assert.equal(environmentOf(board, { number: 999 }), null)
  assert.equal(environmentOf(null, { number: 76 }), null)
})

test("an item of a paired server's bot is shown and answered on that server", async () => {
  const { answerItem, showItem } = await import('./worker')
  const calls: string[][] = []
  const runner = async (args: string[]) => {
    calls.push(args)
    if (args[0] === 'bot')
      return envelope({
        item: { number: 76, status: 'needs_you', title: 'T', owner: { name: 'Reviewer' }, question: { eventId: 'e7' } }
      })
    return envelope({ sent: true })
  }
  await showItem(runner, 76, 'build-mac', 'Reviewer')
  assert.deepEqual(calls[0], ['bot', 'item', 'show', '76', '--environment', 'build-mac', '--json'])
  // every host numbers its own items: a card never shows another bot's item under the same number
  await assert.rejects(showItem(runner, 76, null, 'Cofounder'), /76 appartient ici à Reviewer/)
  calls.length = 0
  assert.deepEqual(await answerItem(runner, 76, [{ question: 'Q', reply: 'Oui' }], null, 'build-mac'), {
    sent: true,
    question: 'e7',
    bot: 'Reviewer'
  })
  assert.deepEqual(calls[0], ['bot', 'item', 'show', '76', '--environment', 'build-mac', '--json'])
  const send = calls.find((args) => args[0] === 'orchestration')!
  assert.equal(send[send.indexOf('--to') + 1], 'bot:Reviewer')
  assert.equal(send[send.indexOf('--type') + 1], 'handoff')
  assert.deepEqual(send.slice(-3), ['--on', 'build-mac', '--json'])
  // this computer's bot: no --on or --environment, as before
  calls.length = 0
  await answerItem(runner, 76, [{ question: 'Q', reply: 'Oui' }])
  assert.ok(calls.every((args) => !args.includes('--on') && !args.includes('--environment')))
})

test("a paired server's chat is found on that server and opened here, a Git worktree by this Orca's id for it", async () => {
  const calls: string[][] = []
  const runner = async (args: string[]) => {
    calls.push(args)
    return envelope({
      agents: [
        { orcaSessionId: 'bot-chat', worktreeId: 'folder:4034f436' },
        { orcaSessionId: 'worker-chat', worktreeId: 'repo-1::/Users/alice/projects/demo-app' }
      ]
    })
  }
  const opened: string[] = []
  const open = async (id: string) => void opened.push(id)
  const list = async () => [
    {
      id: 'identity:local|repo-9::/Users/alice/projects/demo-app',
      path: '/Users/alice/projects/demo-app',
      hostId: 'local'
    },
    {
      id: 'identity:runtime:470a|repo-1::/Users/alice/projects/demo-app',
      path: '/Users/alice/projects/demo-app',
      hostId: 'runtime:470a'
    }
  ]
  assert.deepEqual(await openChat(runner, open, 'bot-chat', [], 'build-mac', list), { opened: true })
  assert.deepEqual(calls[0], ['agent', 'list', '--environment', 'build-mac', '--json'])
  assert.deepEqual(await openChat(runner, open, 'worker-chat', [], 'build-mac', list), { opened: true })
  assert.deepEqual(opened, ['folder:4034f436', 'identity:runtime:470a|repo-1::/Users/alice/projects/demo-app'])
  // a worktree this Orca does not list is tried by the server's own id
  opened.length = 0
  await openChat(runner, open, 'worker-chat', [], 'build-mac', async () => [])
  assert.deepEqual(opened, ['repo-1::/Users/alice/projects/demo-app'])
})

test('Simplified Chinese (zh) worker messages, status bar tooltip, and notifications', async () => {
  const { answerBody, answerItem, attentionLine, notificationOf, failedLine, withAnswers } = await import('./worker')
  await inLanguage('zh', async () => {
    assert.equal(
      answerBody(18, '发布版本检查', [{ question: '现在发布吗？', reply: '立即发布' }]),
      [
        '来自所有者的回复，针对事项 18「发布版本检查」（由 PMO 看板面板发送）。',
        '',
        '问题：现在发布吗？\n回复：立即发布',
        '',
        "事项只有你能改，所以它现在仍显示「需要你」：请先用 orca bot item set 18 --status in-progress --comment '<回复内容>' 记下这条回复并把事项转为进行中，再据此继续推进。"
      ].join('\n')
    )
    const waitingBoard = withAnswers(
      {
        loadedAt: NOW,
        failures: [],
        groups: [],
        avatars: {},
        snoozedHere: [],
        items: [item({ number: 1, bot: 'frontend-bot', questionId: 'e1' })]
      },
      { '1': { question: 'e1', at: NOW - 60_000 } }
    )
    assert.match(waitingBoard.items[0]!.waitsOn!, /^等待 frontend-bot 读取你于 .+ 发送的回复$/)
    const runner = async (args: string[]) =>
      args[0] === 'bot'
        ? envelope({
            item: { status: 'needs_you', title: 'T', owner: { name: 'frontend-bot' }, question: { eventId: 'e1' } }
          })
        : envelope({ sent: true })
    assert.deepEqual(await answerItem(runner, 5, [{ question: 'Q', reply: ' ' }]), {
      sent: false,
      reason: '请选择或输入回复内容'
    })
    const a = item({ number: 1, bot: 'frontend-bot', title: 'UI 评审' })
    const b = item({ number: 2, bot: 'data-bot' })
    assert.deepEqual(attentionLine([a, b], ['infra-bot']), {
      text: 'PMO 2+',
      tone: 'warning',
      tooltip: 'PMO 看板：2 项待你处理 · 2 个机器人\ninfra-bot 读取失败'
    })
    assert.equal(attentionLine([]).tooltip, 'PMO 看板：暂无待处理事项')
    assert.equal(failedLine('timeout').tooltip, 'PMO 看板：无法读取机器人（timeout）')
    assert.deepEqual(notificationOf([a]), { title: 'frontend-bot 需要你的回复', body: '1 UI 评审' })
    assert.equal(notificationOf([a, b])?.title, '2 项新事项待你处理')
  })
})

test('done window fetches at most one bounded page per bot and filters to recent completed items', async () => {
  const calls: string[][] = []
  const runner = async (args: string[]) => {
    calls.push(args)
    if (args[1] === 'list')
      return envelope({
        bots: [{ name: 'frontend-bot' }, { name: 'data-bot', server: { name: 'build-box', on: 'build-box' } }]
      })
    const bot = args[args.indexOf('--bot') + 1]
    const isDone = args.includes('--status') && args[args.indexOf('--status') + 1] === 'done'
    if (isDone) {
      if (bot === 'data-bot') throw new Error('done endpoint timeout')
      return envelope({
        items: [
          { number: 101, status: 'done', title: 'Recent ship', createdAt: NOW - 10 * DAY, closedAt: NOW - 2 * DAY },
          { number: 102, status: 'done', title: 'Old ship', createdAt: NOW - 30 * DAY, closedAt: NOW - 12 * DAY },
          { number: 103, status: 'done', title: 'Updated recently', createdAt: NOW - 9 * DAY, updatedAt: NOW - DAY },
          { number: 104, status: 'canceled', title: 'Canceled item', createdAt: NOW - DAY, closedAt: NOW - DAY }
        ],
        nextCursor: 'should-not-paginate'
      })
    }
    return envelope({
      items: [{ number: bot === 'frontend-bot' ? 1 : 2, status: 'in_progress', title: 'Active task', createdAt: NOW }]
    })
  }
  const board = await loadBoard(
    runner,
    async () => ({}),
    async () => [],
    { doneWindowDays: 7, now: NOW }
  )
  // Open items still succeed even though data-bot's done fetch errored
  assert.deepEqual(board.failures, [])
  assert.equal(board.doneWindowDays, 7)
  assert.deepEqual(
    (board.doneItems ?? []).map((row) => row.number),
    [103, 101]
  )
  // Done fetching is strictly bounded to one page per bot (never follows nextCursor)
  const doneCalls = calls.filter((args) => args.includes('--status') && args.includes('done'))
  assert.equal(doneCalls.length, 2)
  assert.ok(doneCalls.every((args) => args.includes('--limit') && args[args.indexOf('--limit') + 1] === '30'))
  assert.ok(doneCalls.every((args) => !args.includes('--cursor')))
  const remoteDone = doneCalls.find((args) => args.includes('data-bot'))!
  assert.ok(remoteDone.includes('--environment') && remoteDone.includes('build-box'))

  // doneWindowDays = 0 disables Done fetching completely
  calls.length = 0
  const noDone = await loadBoard(
    runner,
    async () => ({}),
    async () => [],
    { doneWindowDays: 0, now: NOW }
  )
  assert.equal(calls.filter((args) => args.includes('--status')).length, 0)
  assert.deepEqual(noDone.doneItems, [])
})

test('a done history that cannot be read keeps what was listed, and a page cut inside the window says so', async () => {
  const { loadDoneItems, DONE_LIMIT } = await import('./worker')
  const bots = ['steady', 'flaky'].map((name) => ({ id: name, name, environment: null }))
  const row = (number: number, daysAgo: number) => ({
    number,
    status: 'done',
    title: `Shipped ${number}`,
    createdAt: NOW - 20 * DAY,
    closedAt: NOW - daysAgo * DAY,
    lastActivityAt: NOW - daysAgo * DAY
  })
  let down = false
  let steady = { items: [row(1, 1)], nextCursor: null as string | null }
  const read = async (previous?: Awaited<ReturnType<typeof loadDoneItems>>) =>
    loadDoneItems(
      async (args) => {
        if (!args.includes('flaky')) return envelope(steady)
        if (down) throw new Error('timed out')
        return envelope({ items: [row(2, 2), row(3, 6)] })
      },
      bots,
      7,
      [],
      [],
      down ? NOW + 2 * DAY : NOW,
      previous?.doneItems
    )
  const first = await read()
  assert.deepEqual(
    first.doneItems.map((one) => one.number),
    [1, 2, 3]
  )
  assert.deepEqual([first.failures, first.truncated], [undefined, undefined])
  down = true
  const second = await read(first)
  // two days later 3 has left the window; 2 is still known although its bot did not answer
  assert.deepEqual(
    second.doneItems.map((one) => one.number),
    [1, 2]
  )
  assert.deepEqual(second.failures, [{ bot: 'flaky', reason: 'timed out' }])
  // a full page that reaches past the window lists everything; one that ends inside it does not
  steady = { items: Array.from({ length: DONE_LIMIT }, (_, at) => row(100 + at, at)), nextCursor: 'more' }
  assert.equal((await read()).truncated, undefined)
  steady = { items: Array.from({ length: DONE_LIMIT }, (_, at) => row(100 + at, at / 10)), nextCursor: 'more' }
  assert.deepEqual((await read()).truncated, ['steady'])
})

test('a bot that cannot be read keeps its open items, and only the host that failed does', async () => {
  const { loadOpenBoard } = await import('./worker')
  let down = false
  const read = async (previous: Board['items'] = []) => {
    const { board } = await loadOpenBoard(
      async (args) => {
        if (args[1] === 'list')
          return envelope({
            bots: [{ name: 'steady' }, { name: 'twin' }, { name: 'twin', server: { on: 'build-box' } }]
          })
        const remote = args.includes('build-box')
        if (down && remote) throw new Error('timed out')
        const number = args.includes('steady') ? 1 : remote || !down ? 7 : 8
        return envelope({ items: [{ number, status: 'waiting', title: 'Open', createdAt: NOW }] })
      },
      async () => ({}),
      async () => [],
      { now: NOW, previous }
    )
    return board
  }
  const first = await read()
  down = true
  const second = await read(first.items)
  const third = await read(second.items)
  for (const board of [second, third]) {
    assert.deepEqual(
      board.items.map((one) => [one.bot, one.source, one.number]),
      [
        ['steady', undefined, 1],
        ['twin', 'local', 8],
        ['twin', 'build-box', 7]
      ]
    )
    assert.deepEqual(board.failures, [{ bot: 'twin', reason: 'timed out' }])
  }
})

test('loadWorkspaceHealth queries local + uncovered paired servers and degrades gracefully on error', async () => {
  const { loadWorkspaceHealth } = await import('./worker')
  const calls: string[][] = []
  const runner = async (args: string[]) => {
    calls.push(args)
    if (args.includes('--environment')) {
      return envelope({
        worktrees: [
          {
            workspaceKind: 'git',
            worktreeId: 'wt-remote-1',
            repo: 'ml-pipeline',
            branch: 'exp/eval',
            status: 'inactive',
            lastActivityAt: NOW - 3 * 3_600_000,
            agents: []
          }
        ]
      })
    }
    return envelope({
      worktrees: [
        {
          workspaceKind: 'git',
          worktreeId: 'wt-local-1',
          repo: 'web-app',
          branch: 'feat/kanban',
          status: 'working',
          agents: [{ orcaSessionId: 's1', state: 'working', agentType: 'claude', stateStartedAt: NOW - 600_000 }]
        }
      ],
      hostScope: { hostIds: ['local', 'already-covered'], omittedHostIds: ['remote-box'] }
    })
  }

  const health = await loadWorkspaceHealth(runner, ['already-covered', 'remote-box'], 3, NOW)
  assert.equal(health.activeWorkers, 1)
  assert.equal(health.idleWorktrees, 1)
  assert.equal(health.needsYouCount, 3)
  assert.equal(health.error, null)
  assert.equal(calls.length, 2)
  assert.ok(calls[1]!.includes('remote-box'))

  // Graceful fallback when CLI fails
  const broken = await loadWorkspaceHealth(
    async () => {
      throw new Error('worktree ps timed out')
    },
    [],
    2,
    NOW
  )
  assert.equal(broken.activeWorkers, 0)
  assert.equal(broken.idleWorktrees, 0)
  assert.equal(broken.needsYouCount, 2)
  assert.equal(broken.error, 'worktree ps timed out')
})

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

function memoryStorage(initial: Record<string, unknown> = {}) {
  const store = new Map<string, unknown>(Object.entries(initial))
  return {
    store,
    async get(key: string) {
      return store.get(key) ?? null
    },
    async set(key: string, value: unknown) {
      store.set(key, value)
    }
  }
}

test('two-phase progressive refresh delivers open items immediately even when Done and Health hang or fail', async () => {
  const { createBoardController, HEALTH_TIMEOUT_MS, DONE_TIMEOUT_MS, OPEN_TIMEOUT_MS } = await import('./worker')
  const { MAX_POST_BYTES, MAX_RPC_BYTES } = await import('./payload')

  const doneGate = deferred<string>()
  const healthGate = deferred<string>()
  const timeouts: Record<string, number | undefined> = {}
  const boardPushes: unknown[] = []
  const donePushes: unknown[] = []
  const healthPushes: unknown[] = []

  const runner = async (args: string[], options?: { timeoutMs?: number }) => {
    if (args[0] === 'bot' && args[1] === 'list') {
      return envelope({
        bots: [
          { id: 'b1', name: 'frontend-bot' },
          { id: 'b2', name: 'data-bot' }
        ]
      })
    }
    if (args[0] === 'worktree' && args[1] === 'ps') {
      timeouts.health = options?.timeoutMs
      return healthGate.promise
    }
    if (args.includes('--status') && args.includes('done')) {
      timeouts.done = options?.timeoutMs
      return doneGate.promise
    }
    timeouts.open = options?.timeoutMs
    const bot = args[args.indexOf('--bot') + 1]
    return envelope({
      items: [{ number: bot === 'frontend-bot' ? 11 : 12, status: 'needs_you', title: `Open ${bot}`, createdAt: NOW }]
    })
  }

  const storage = memoryStorage()
  const controller = createBoardController({
    runner,
    avatars: async () => ({ 'frontend-bot': `data:image/png;base64,${'Z'.repeat(600_000)}` }),
    groups: async () => [],
    storage,
    onBoardChanged: (b) => boardPushes.push(b),
    onDoneChanged: (d) => donePushes.push(d),
    onHealthChanged: (h) => healthPushes.push(h),
    now: () => NOW
  })

  // Phase A resolves immediately BEFORE Done or Health settle!
  const board = await controller.getBoardForPanel()
  assert.deepEqual(
    board.items.map((row) => row.number),
    [11, 12]
  )
  assert.equal(board.doneItems, undefined)
  assert.equal(board.health, undefined)
  assert.equal(board.avatars['frontend-bot'], undefined)
  assert.ok(Buffer.byteLength(JSON.stringify(board), 'utf8') <= MAX_RPC_BYTES)
  assert.equal(timeouts.open, OPEN_TIMEOUT_MS)
  assert.equal(donePushes.length, 0)
  assert.equal(healthPushes.length, 0)

  // Now fail Health (simulating timeout) and resolve Done later
  healthGate.reject(new Error('orca timed out after 8000 ms'))
  doneGate.resolve(
    envelope({
      items: [{ number: 201, status: 'done', title: 'Shipped fix', createdAt: NOW - 2 * DAY, closedAt: NOW - DAY }]
    })
  )

  const [doneRes, healthRes] = await Promise.all([controller.getDoneForPanel(), controller.getHealthForPanel()])
  assert.equal(timeouts.done, DONE_TIMEOUT_MS)
  assert.equal(timeouts.health, HEALTH_TIMEOUT_MS)
  assert.ok(doneRes.doneItems.length >= 1)
  assert.equal(healthRes.health.activeWorkers, 0)
  assert.equal(healthRes.health.error, 'orca timed out after 8000 ms')
  assert.ok(boardPushes.every((p) => Buffer.byteLength(JSON.stringify(p), 'utf8') <= MAX_POST_BYTES))
  assert.ok(donePushes.every((p) => Buffer.byteLength(JSON.stringify(p), 'utf8') <= MAX_POST_BYTES))
  assert.ok(healthPushes.every((p) => Buffer.byteLength(JSON.stringify(p), 'utf8') <= MAX_POST_BYTES))
})

test('a board on screen is told once that Orca stopped answering, and again when it is back', async () => {
  const { createBoardController } = await import('./worker')
  let clock = NOW
  let down = false
  const pushes: { items: { number: number }[]; error?: string }[] = []
  const controller = createBoardController({
    runner: async (args) => {
      if (down) throw new Error('Orca is not reachable')
      if (args[1] === 'list') return envelope({ bots: [{ name: 'frontend-bot' }] })
      if (args.includes('--status') || args[0] === 'worktree') return envelope({ items: [], worktrees: [] })
      return envelope({ items: [{ number: 11, status: 'needs_you', title: 'Open', createdAt: NOW }] })
    },
    avatars: async () => ({}),
    groups: async () => [],
    storage: memoryStorage(),
    onBoardChanged: (board) => pushes.push(board),
    onDoneChanged: () => undefined,
    onHealthChanged: () => undefined,
    now: () => clock
  })
  const poll = async () => {
    clock += 45_000
    await controller.refreshBackground('poll')
  }
  await controller.getBoardForPanel()
  pushes.length = 0
  down = true
  await poll()
  await poll()
  down = false
  await poll()
  await poll()
  assert.deepEqual(
    pushes.map((push) => [push.items.length, push.error]),
    [
      [1, 'Orca is not reachable'],
      [1, undefined]
    ]
  )
})

test('an item that finished reaches Done before it leaves the open list, and a slow Done read holds nothing up', async () => {
  const { createBoardController } = await import('./worker')
  let clock = NOW
  let open = [1, 2, 3]
  let doneRead: Promise<unknown> = Promise.resolve()
  let doneCalls = 0
  const pushes: string[] = []
  const controller = createBoardController({
    runner: async (args) => {
      if (args[1] === 'list') return envelope({ bots: [{ name: 'frontend-bot' }] })
      if (args[0] === 'worktree') return envelope({ worktrees: [] })
      const status = args.includes('--status') ? 'done' : 'in_progress'
      if (status === 'done') {
        doneCalls++
        await doneRead
      }
      const numbers = status === 'done' ? [1, 2, 3].filter((number) => !open.includes(number)) : open
      const closed = status === 'done' ? { closedAt: clock } : {}
      return envelope({ items: numbers.map((number) => ({ number, status, title: 'T', createdAt: NOW, ...closed })) })
    },
    avatars: async () => ({}),
    groups: async () => [],
    storage: memoryStorage(),
    onBoardChanged: (board) => pushes.push(`open ${board.items.map((one) => one.number)}`),
    onDoneChanged: (done) => pushes.push(`done ${done.doneItems.map((one) => one.number)}`),
    onHealthChanged: () => undefined,
    now: () => clock,
    doneFirstMs: 20,
    panelActiveMs: 60_000,
    idlePollMs: 0
  })
  const poll = async () => {
    pushes.length = doneCalls = 0
    clock += 15_000
    await controller.refreshBackground('poll')
    return [...pushes]
  }
  await controller.getBoardForPanel()
  await controller.getDoneForPanel()
  assert.deepEqual([await poll(), doneCalls], [[], 0])
  open = [2, 3]
  assert.deepEqual([await poll(), doneCalls], [['done 1', 'open 2,3'], 1])
  const hangs = deferred<void>()
  doneRead = hangs.promise
  open = [3]
  assert.deepEqual([await poll(), doneCalls], [['open 3'], 1])
  hangs.resolve()
  await controller.getDoneForPanel(true)
  assert.equal(pushes.at(-1), 'done 2,1')
  // nobody looks: the status bar alone needs no Done
  clock += 60_000
  open = []
  assert.deepEqual([await poll(), doneCalls], [['open '], 0])
})

test('instant cached snapshot paint returns immediately while coalescing concurrent background refreshes', async () => {
  const { BOARD_CACHE_KEY, createBoardController } = await import('./worker')

  const cachedBoard = {
    items: [item({ number: 7, bot: 'frontend-bot', status: 'needs_you', title: 'Cached item' })],
    doneWindowDays: 7,
    failures: [],
    loadedAt: NOW - 60_000,
    allBots: ['frontend-bot'],
    groups: [],
    avatars: {},
    snoozedHere: [],
    servers: {}
  }
  const storage = memoryStorage({ [BOARD_CACHE_KEY]: cachedBoard })
  const listGate = deferred<string>()
  let listCalls = 0
  let openCalls = 0
  const pushedBoards: { items: { number: number }[]; refreshing?: boolean; fromCache?: boolean }[] = []

  const runner = async (args: string[]) => {
    if (args[0] === 'bot' && args[1] === 'list') {
      listCalls++
      return listGate.promise
    }
    if (args[0] === 'worktree') return envelope({ worktrees: [] })
    if (args.includes('--status')) return envelope({ items: [] })
    openCalls++
    return envelope({
      items: [{ number: 8, status: 'in_progress', title: 'Fresh item', createdAt: NOW }]
    })
  }

  const controller = createBoardController({
    runner,
    avatars: async () => ({}),
    groups: async () => [],
    storage,
    onBoardChanged: (b) => pushedBoards.push(b),
    onDoneChanged: () => undefined,
    onHealthChanged: () => undefined,
    now: () => NOW
  })

  // Concurrent panel opens + background event trigger while Phase A is blocked on listGate
  const [first, second] = await Promise.all([controller.getBoardForPanel(), controller.getBoardForPanel()])
  const bgPromise = controller.refreshBackground('event')

  // Panel got instant cached paint immediately!
  assert.equal(first.fromCache, true)
  assert.equal(first.refreshing, true)
  assert.deepEqual(
    first.items.map((r) => r.number),
    [7]
  )
  assert.equal(second.fromCache, true)
  assert.equal(listCalls, 1)

  // Now complete Phase A
  listGate.resolve(envelope({ bots: [{ id: 'b1', name: 'frontend-bot' }] }))
  await bgPromise

  // Coalesced into a single bot list + single open items read, and pushed fresh board with refreshing=false
  assert.equal(listCalls, 1)
  assert.equal(openCalls, 1)
  assert.ok(pushedBoards.length >= 1)
  const latestPush = pushedBoards.at(-1)!
  assert.equal(latestPush.refreshing, false)
  assert.equal(latestPush.fromCache, false)
  assert.deepEqual(
    latestPush.items.map((r) => r.number),
    [8]
  )
})

test('Done & Health TTL caching, forced refresh coalescing, doneWindowDays=0 skip, and idle poll throttling', async () => {
  const { createBoardController } = await import('./worker')

  let clock = NOW
  let listCalls = 0
  let doneCalls = 0
  let healthCalls = 0
  const runner = async (args: string[]) => {
    if (args[0] === 'bot' && args[1] === 'list') {
      listCalls++
      return envelope({ bots: [{ id: 'b1', name: 'frontend-bot' }] })
    }
    if (args[0] === 'worktree') {
      healthCalls++
      return envelope({ worktrees: [] })
    }
    if (args.includes('--status') && args.includes('done')) {
      doneCalls++
      return envelope({
        items: [{ number: 99, status: 'done', title: 'Done task', createdAt: clock - DAY, closedAt: clock - 1000 }]
      })
    }
    return envelope({
      items: [{ number: 1, status: 'needs_you', title: 'Open task', createdAt: clock }]
    })
  }

  const controller = createBoardController({
    runner,
    avatars: async () => ({}),
    groups: async () => [],
    storage: memoryStorage(),
    onBoardChanged: () => undefined,
    onDoneChanged: () => undefined,
    onHealthChanged: () => undefined,
    now: () => clock,
    freshMs: 15_000,
    doneTtlMs: 90_000,
    healthTtlMs: 45_000,
    idlePollMs: 120_000,
    panelActiveMs: 60_000
  })

  // Initial load + Phase B
  await controller.getBoardForPanel()
  await Promise.all([controller.getDoneForPanel(), controller.getHealthForPanel()])
  assert.equal(listCalls, 1)
  assert.equal(doneCalls, 1)
  assert.equal(healthCalls, 1)

  // Within TTL (10s later): Done and Health return from cache with ZERO CLI calls
  clock += 10_000
  await Promise.all([controller.getDoneForPanel(), controller.getHealthForPanel()])
  assert.equal(doneCalls, 1)
  assert.equal(healthCalls, 1)

  // Past Health TTL (50s total), still within Done TTL (90s): only Health re-fetches
  clock += 40_000
  await Promise.all([controller.getDoneForPanel(), controller.getHealthForPanel()])
  assert.equal(doneCalls, 1)
  assert.equal(healthCalls, 2)

  // Past Done TTL (100s total): Done re-fetches
  clock += 50_000
  await controller.getDoneForPanel()
  assert.equal(doneCalls, 2)

  // Explicit refresh + immediate forced panel RPCs coalesce without duplicate Done/Health calls
  clock += 5_000
  await controller.refreshForPanel()
  await Promise.all([controller.getDoneForPanel(true), controller.getHealthForPanel(true)])
  assert.equal(doneCalls, 3)
  assert.equal(healthCalls, 3)

  // Setting doneWindowDays=0 skips Done CLI calls completely
  controller.setDoneWindowDays(0)
  const disabled = await controller.getDoneForPanel(true)
  assert.equal(disabled.doneWindowDays, 0)
  assert.deepEqual(disabled.doneItems, [])
  assert.equal(doneCalls, 3)

  // When panel goes idle (> panelActiveMs), background poll skips Phase B and respects idlePollMs
  clock += 70_000 // > 60s panelActiveMs, but only 70s since last Phase A (< 120s idlePollMs)
  const beforeList = listCalls
  await controller.refreshBackground('poll')
  assert.equal(listCalls, beforeList) // gentle idle poll skipped!

  clock += 60_000 // 130s since last Phase A (> 120s idlePollMs), panel still idle
  await controller.refreshBackground('poll')
  assert.equal(listCalls, beforeList + 1) // Phase A ran for status bar
  assert.equal(healthCalls, 3) // Phase B skipped while no panel is active!
})

test('P0 answering: single & multi-question local/paired items use waking --type handoff with --on primary, fall back to --environment on refusal, and never fake success', async () => {
  const { answerItem, withAnswers } = await import('./worker')

  await inLanguage('en', async () => {
    // 1. Multi-question answer on paired remote server tries --on first and falls back to --environment on refusal
    const calls: string[][] = []
    const runner = async (args: string[]) => {
      calls.push(args)
      if (args[0] === 'bot') {
        return envelope({
          item: {
            number: 42,
            status: 'needs_you',
            title: 'Overnight eval config',
            owner: { name: 'data-bot' },
            question: { eventId: 'e420' }
          }
        })
      }
      if (args.includes('--on')) {
        throw new Error("unknown option '--on'; use --environment gpu-box instead")
      }
      return envelope({ sent: true, messageId: 'msg_ok_1' })
    }

    const res = await answerItem(
      runner,
      42,
      [
        { question: 'Which dataset split?', reply: 'val-v2' },
        { question: 'Enable checkpoint upload?', reply: 'Yes' }
      ],
      null,
      'gpu-box'
    )
    assert.deepEqual(res, { sent: true, question: 'e420', bot: 'data-bot' })
    const sendCalls = calls.filter((c) => c[0] === 'orchestration')
    assert.equal(sendCalls.length, 2)
    // First attempt used --type handoff + --on gpu-box (CLI ground truth)
    assert.equal(sendCalls[0]![sendCalls[0]!.indexOf('--type') + 1], 'handoff')
    assert.equal(sendCalls[0]![sendCalls[0]!.indexOf('--on') + 1], 'gpu-box')
    assert.ok(!sendCalls[0]!.includes('--environment'))
    // Fallback used --type handoff + --environment gpu-box (no --on)
    assert.equal(sendCalls[1]![sendCalls[1]!.indexOf('--type') + 1], 'handoff')
    assert.equal(sendCalls[1]![sendCalls[1]!.indexOf('--environment') + 1], 'gpu-box')
    assert.ok(!sendCalls[1]!.includes('--on'))
    const body = sendCalls[1]![sendCalls[1]!.indexOf('--body') + 1]!
    assert.match(body, /- Which dataset split\?\n {2}Answer: val-v2/)
    assert.match(body, /- Enable checkpoint upload\?\n {2}Answer: Yes/)

    // 2. Receipt saying refused / recordedOnly must NOT pretend { sent: true } or blindly retry
    let refusedSendCalls = 0
    const refusedRunner = async (args: string[]) => {
      if (args[0] === 'bot') {
        return envelope({
          item: {
            number: 42,
            status: 'needs_you',
            title: 'T',
            owner: { name: 'data-bot' },
            question: { eventId: 'e420' }
          }
        })
      }
      refusedSendCalls++
      return envelope({ sent: false, refused: true, reason: 'bot chat closed' })
    }

    assert.deepEqual(await answerItem(refusedRunner, 42, [{ question: 'Q', reply: 'A' }], null, 'gpu-box'), {
      sent: false,
      reason: 'bot chat closed'
    })
    assert.equal(refusedSendCalls, 1)

    // 3. Cross-host composite key prevents local #12 and paired-server #12 collisions in withAnswers
    const crossHostBoard = {
      loadedAt: NOW,
      failures: [],
      groups: [],
      avatars: {},
      snoozedHere: [],
      items: [
        item({ number: 12, bot: 'frontend-bot', status: 'needs_you', questionId: 'e1' }),
        item({ number: 12, bot: 'data-bot', status: 'needs_you', questionId: 'e1' })
      ]
    }
    const applied = withAnswers(crossHostBoard, { 'data-bot:12': { question: 'e1', at: NOW - 10_000 } })
    assert.equal(applied.items[0]!.status, 'needs_you')
    assert.equal(applied.items[1]!.status, 'waiting')
  })
})

test('PMO proposals RPCs: non-blocking discovery, dispatch with paired env auto-resolution, dismiss/restore, and <=128 KiB cap', async () => {
  const { createBoardController, PMO_DISMISSED_KEY, PMO_DISPATCHED_KEY } = await import('./worker')
  const { MAX_PROPOSALS_BYTES } = await import('./payload')

  const showGate = deferred<string>()
  const calls: string[][] = []
  const proposalPushes: unknown[] = []
  const storage = memoryStorage()

  const feedJson = JSON.stringify({
    version: 1,
    generatedAt: '2026-12-16T17:30:00Z',
    windowLabel: 'Tonight Proposals',
    summary: 'Prepared 1 overnight run',
    alerts: [{ level: 'info', text: 'Cluster ready' }],
    proposals: [
      {
        id: 'prop-1',
        category: 'gpu',
        usesGpu: true,
        title: 'Run benchmark suite',
        goal: 'Measure throughput',
        bot: 'Data-Bot',
        eta: '2h',
        deliverable: 'Benchmark summary',
        prompt: 'Execute benchmark suite and report results.'
      }
    ]
  })

  const runner = async (args: string[]) => {
    calls.push(args)
    if (args[0] === 'bot' && args[1] === 'list') {
      return envelope({
        bots: [
          { id: 'b1', name: 'infra-bot' },
          { id: 'b2', name: 'data-bot', server: { name: 'gpu-box', on: 'gpu-box' } }
        ]
      })
    }
    if (args[0] === 'bot' && args[1] === 'item' && args[2] === 'list') {
      const bot = args[args.indexOf('--bot') + 1]
      if (args.includes('--status')) return envelope({ items: [] })
      return envelope({
        items:
          bot === 'infra-bot'
            ? [{ number: 77, status: 'in_progress', title: '[PMO] Tonight Batch', createdAt: NOW, updatedAt: NOW }]
            : [{ number: 5, status: 'needs_you', title: 'Approve config', createdAt: NOW }]
      })
    }
    if (args[0] === 'bot' && args[1] === 'item' && args[2] === 'show') {
      return showGate.promise
    }
    if (args[0] === 'worktree') return envelope({ worktrees: [] })
    if (args[0] === 'orchestration' && args[1] === 'send') {
      return envelope({ sent: true, messageId: 'msg_dispatch_1' })
    }
    return envelope({})
  }

  const controller = createBoardController({
    runner,
    avatars: async () => ({}),
    groups: async () => [],
    storage,
    onBoardChanged: () => undefined,
    onDoneChanged: () => undefined,
    onHealthChanged: () => undefined,
    onProposalsChanged: (p) => proposalPushes.push(p),
    now: () => NOW
  })

  // Phase A board.load returns immediately even while PMO item show is blocked on showGate!
  const board = await controller.getBoardForPanel()
  assert.equal(board.items.length, 2)

  // Now resolve PMO item show
  showGate.resolve(
    envelope({
      item: { description: `\`\`\`pmo-proposals\n${feedJson}\n\`\`\`` },
      events: []
    })
  )

  const proposalsPayload = await controller.getProposalsForPanel()
  assert.equal(proposalsPayload.feed?.proposals.length, 1)
  assert.equal(proposalsPayload.feed?.source, 'item')
  assert.equal(proposalsPayload.feed?.sourceRef, 'infra-bot#77')
  assert.ok(Buffer.byteLength(JSON.stringify(proposalsPayload), 'utf8') <= MAX_PROPOSALS_BYTES)

  // Dispatch proposal with different casing ('Data-Bot' -> resolves 'data-bot' + paired env 'gpu-box'!)
  const dispatchRes = await controller.dispatchProposalById({
    id: 'prop-1',
    bot: 'Data-Bot',
    title: 'Run benchmark suite',
    prompt: 'Execute benchmark suite and report results.'
  })
  assert.equal(dispatchRes.dispatched, true)
  const sendCall = calls.find((c) => c[0] === 'orchestration')!
  assert.deepEqual(sendCall, [
    'orchestration',
    'send',
    '--from',
    'plugin:pmo-kanban',
    '--to',
    'bot:data-bot',
    '--type',
    'handoff',
    '--subject',
    'Run benchmark suite',
    '--body',
    'Execute benchmark suite and report results.',
    '--on',
    'gpu-box',
    '--json'
  ])
  const storedDispatched = (await storage.get(PMO_DISPATCHED_KEY)) as Record<string, { bot: string }>
  assert.equal(storedDispatched['prop-1']?.bot, 'data-bot')

  // Dismiss and restore persist cleanly in pmo:dismissed
  const dismissed = await controller.dismissProposal('prop-1')
  assert.deepEqual(dismissed.dismissed, ['prop-1'])
  assert.deepEqual(await storage.get(PMO_DISMISSED_KEY), ['prop-1'])

  const restored = await controller.restoreProposal('prop-1')
  assert.deepEqual(restored.dismissed, [])
  assert.deepEqual(await storage.get(PMO_DISMISSED_KEY), [])
  assert.ok(proposalPushes.every((p) => Buffer.byteLength(JSON.stringify(p), 'utf8') <= MAX_PROPOSALS_BYTES))
})

test('PMO 3-part briefing RPC: parses inProgress/followUps with empty proposals and persists followup:<id> dismissals', async () => {
  const { createBoardController, PMO_DISMISSED_KEY } = await import('./worker')
  const { followUpDismissKey } = await import('./proposals')
  const { MAX_PROPOSALS_BYTES } = await import('./payload')

  const storage = memoryStorage()
  const briefingJson = JSON.stringify({
    version: 1,
    generatedAt: '2026-12-16T19:00:00Z',
    windowLabel: 'Evening Briefing',
    summary: 'All mainlines healthy; one follow-up pending.',
    alerts: [],
    inProgress: [
      {
        id: 'm1',
        mainline: 'Data Pipeline',
        status: 'on_track',
        summary: 'Stage 2 validation finished with expected throughput.',
        bot: 'data-bot'
      }
    ],
    followUps: [
      {
        id: 'f1',
        kind: 'next',
        title: 'Publish release checklist',
        detail: 'Confirm version tag and update docs once CI turns green.',
        bot: 'infra-bot',
        source: 'After #74 completed'
      }
    ],
    proposals: []
  })

  const runner = async (args: string[]) => {
    if (args[0] === 'bot' && args[1] === 'list') {
      return envelope({ bots: [{ id: 'b1', name: 'infra-bot' }] })
    }
    if (args[0] === 'bot' && args[1] === 'item' && args[2] === 'list') {
      if (args.includes('--status')) return envelope({ items: [] })
      return envelope({
        items: [{ number: 88, status: 'in_progress', title: '[PMO] Evening Briefing', createdAt: NOW, updatedAt: NOW }]
      })
    }
    if (args[0] === 'bot' && args[1] === 'item' && args[2] === 'show') {
      return envelope({
        item: { description: `\`\`\`pmo-proposals\n${briefingJson}\n\`\`\`` },
        events: []
      })
    }
    if (args[0] === 'worktree') return envelope({ worktrees: [] })
    return envelope({})
  }

  const controller = createBoardController({
    runner,
    avatars: async () => ({}),
    groups: async () => [],
    storage,
    onBoardChanged: () => undefined,
    onDoneChanged: () => undefined,
    onHealthChanged: () => undefined,
    now: () => NOW
  })

  await controller.getBoardForPanel()
  const payload = await controller.getProposalsForPanel(true)
  assert.equal(payload.feed?.proposals.length, 0)
  assert.equal(payload.feed?.inProgress?.length, 1)
  assert.equal(payload.feed?.followUps?.length, 1)
  assert.equal(payload.feed?.inProgress?.[0]?.mainline, 'Data Pipeline')
  assert.equal(payload.feed?.followUps?.[0]?.source, 'After #74 completed')
  assert.ok(Buffer.byteLength(JSON.stringify(payload), 'utf8') <= MAX_PROPOSALS_BYTES)

  const key = followUpDismissKey('f1')
  const dismissed = await controller.dismissProposal(key)
  assert.deepEqual(dismissed.dismissed, [key])
  assert.deepEqual(await storage.get(PMO_DISMISSED_KEY), [key])

  const restored = await controller.restoreProposal(key)
  assert.deepEqual(restored.dismissed, [])
  assert.deepEqual(await storage.get(PMO_DISMISSED_KEY), [])
})

test('item show follows nextCursor with --after, so the detail and the [PMO] feed read the newest events', async () => {
  const { createBoardController, MAX_EVENT_PAGES, showItem, showItemRaw } = await import('./worker')
  const fence = (label: string, at: string) =>
    `\`\`\`pmo-proposals\n${JSON.stringify({ version: 1, generatedAt: at, windowLabel: label, proposals: [] })}\n\`\`\``
  const calls: string[][] = []
  // three pages, oldest first, as `orca bot item show` returns them (50 a page in Orca)
  const pages: Record<string, { events: unknown[]; nextCursor: string | null }> = {
    first: {
      events: [
        {
          kind: 'commented',
          at: 1,
          actor: { kind: 'bot' },
          data: { text: `old\n${fence('Old', '2026-12-01T00:00:00Z')}` }
        }
      ],
      nextCursor: 'e50'
    },
    e50: {
      events: [{ kind: 'commented', at: 2, actor: { kind: 'bot' }, data: { text: 'middle' } }],
      nextCursor: 'e99'
    },
    e99: {
      events: [
        {
          kind: 'commented',
          at: 3,
          actor: { kind: 'bot' },
          data: { text: `newest\n${fence('New', '2026-12-16T00:00:00Z')}` }
        }
      ],
      nextCursor: null
    }
  }
  const runner = async (args: string[]) => {
    calls.push(args)
    if (args[0] === 'bot' && args[1] === 'list')
      return envelope({ bots: [{ id: 'b1', name: 'hub', server: { on: 'box' } }] })
    if (args[0] === 'bot' && args[1] === 'item' && args[2] === 'list') {
      if (args.includes('--status')) return envelope({ items: [] })
      return envelope({
        items: [{ number: 7, status: 'planned', title: '[PMO] board', createdAt: NOW, updatedAt: NOW }]
      })
    }
    if (args[0] === 'bot' && args[1] === 'item' && args[2] === 'show') {
      const after = args.includes('--after') ? args[args.indexOf('--after') + 1]! : 'first'
      return envelope({ item: { description: '' }, ...pages[after] })
    }
    if (args[0] === 'worktree') return envelope({ worktrees: [] })
    return envelope({})
  }

  const raw = await showItemRaw<{ events?: { at?: unknown }[] }>(runner, 7, 'box', 1000)
  assert.deepEqual(
    raw.events?.map((event) => event.at),
    [1, 2, 3]
  )
  assert.deepEqual(calls[1], ['bot', 'item', 'show', '7', '--after', 'e50', '--environment', 'box', '--json'])

  // the detail's latest comment is the newest one, not the last of the first page
  const detail = await showItem(runner, 7, 'box')
  assert.match(detail.explanation ?? '', /^newest/)

  // the [PMO] feed on the last page wins over the stale one on the first page
  const controller = createBoardController({
    runner,
    avatars: async () => ({}),
    groups: async () => [],
    storage: memoryStorage(),
    onBoardChanged: () => undefined,
    onDoneChanged: () => undefined,
    onHealthChanged: () => undefined,
    now: () => NOW
  })
  await controller.getBoardForPanel()
  const proposals = await controller.getProposalsForPanel(true)
  assert.equal(proposals.feed?.windowLabel, 'New')

  // a runaway cursor stops after MAX_EVENT_PAGES pages
  let looped = 0
  await showItemRaw(
    async () => {
      looped++
      return envelope({ events: [], nextCursor: 'again' })
    },
    7,
    null,
    1000
  )
  assert.equal(looped, MAX_EVENT_PAGES)
})

test('a proposal goes out once, even when the sidebar and the wide board both dispatch it', async () => {
  const { createBoardController, PMO_DISPATCHED_KEY } = await import('./worker')
  const sendGate = deferred<string>()
  let sends = 0
  const runner = async (args: string[]) => {
    if (args[0] === 'bot' && args[1] === 'list') return envelope({ bots: [{ id: 'b1', name: 'gpu-bot' }] })
    if (args[0] === 'bot' && args[1] === 'item') return envelope({ items: [] })
    if (args[0] === 'orchestration' && args[1] === 'send') {
      sends++
      return sendGate.promise
    }
    return envelope({})
  }
  const storage = memoryStorage()
  let now = NOW
  const controller = createBoardController({
    runner,
    avatars: async () => ({}),
    groups: async () => [],
    storage,
    onBoardChanged: () => undefined,
    onDoneChanged: () => undefined,
    onHealthChanged: () => undefined,
    now: () => now
  })
  await controller.getBoardForPanel()
  const input = { id: 'p-1', bot: 'gpu-bot', title: 'Run eval', prompt: 'Run the eval.' }

  const fromSidebar = controller.dispatchProposalById(input)
  const fromWideBoard = controller.dispatchProposalById(input)
  sendGate.resolve(envelope({ sent: true }))
  const [a, b] = await Promise.all([fromSidebar, fromWideBoard])
  assert.equal(sends, 1)
  assert.deepEqual(a, { dispatched: true, dispatchedAt: NOW })
  assert.deepEqual(b, a)

  // a later click gets the stored receipt instead of a second handoff
  now = NOW + 60_000
  assert.deepEqual(await controller.dispatchProposalById(input), { dispatched: true, dispatchedAt: NOW })
  assert.equal(sends, 1)
  assert.equal(((await storage.get(PMO_DISPATCHED_KEY)) as Record<string, { at: number }>)['p-1']?.at, NOW)
})

test('pmo-kanban.openFromTasks opens PMO Kanban non-blocking when interceptTasksView is true/default, or delegates to view.tasks when false', async () => {
  const { createPanelOpener, handleOpenFromTasks } = await import('./worker')

  // 1. interceptTasksView = true: opens PMO Kanban immediately without awaiting slow CLI spawn
  const slowOpen = deferred<void>()
  let openCalls = 0
  const hostCalls: { action: string }[] = []
  const logs: string[] = []

  await handleOpenFromTasks({
    getSetting: async (key) => {
      assert.equal(key, 'interceptTasksView')
      return true
    },
    openPanel: () => {
      openCalls++
      return slowOpen.promise
    },
    runCommand: async (params) => {
      hostCalls.push(params)
      return { ran: true }
    },
    onLog: (msg) => logs.push(msg)
  })
  assert.equal(openCalls, 1)
  assert.equal(hostCalls.length, 0)
  // Async failure from non-blocking openPanel is caught and logged (never unhandled rejection)
  slowOpen.reject(new Error('no_workspace'))
  await new Promise((resolve) => setTimeout(resolve, 0))
  assert.equal(logs.length, 1)
  assert.match(logs[0]!, /no_workspace/)

  // 2. Unset / failed setting read defaults to true (opens PMO Kanban)
  await handleOpenFromTasks({
    getSetting: async () => undefined,
    openPanel: () => {
      openCalls++
    },
    runCommand: async (params) => {
      hostCalls.push(params)
      return { ran: true }
    }
  })
  assert.equal(openCalls, 2)
  assert.equal(hostCalls.length, 0)

  // 3. interceptTasksView = false: delegates to built-in view.tasks via commands.run and does NOT open panel
  await handleOpenFromTasks({
    getSetting: async (key) => {
      assert.equal(key, 'interceptTasksView')
      return false
    },
    openPanel: () => {
      openCalls++
    },
    runCommand: async (params) => {
      hostCalls.push(params)
      return { ran: true }
    }
  })
  assert.equal(openCalls, 2)
  assert.deepEqual(hostCalls, [{ action: 'view.tasks' }])

  // 4. createPanelOpener caches pluginKey across opens and refreshes once if key changes
  const cliCalls: string[][] = []
  let activeKey = 'liujin112.pmo-kanban'
  const opener = createPanelOpener(async (args) => {
    cliCalls.push(args)
    if (args[0] === 'plugin' && args[1] === 'list') {
      return envelope({ plugins: [{ pluginKey: activeKey }] })
    }
    if (args[0] === 'plugin' && args[1] === 'open' && args[2] !== activeKey) {
      throw new Error('plugin not found')
    }
    return envelope({ opened: true })
  })

  await opener.open()
  await opener.open()
  // Second open reused cached key (only 1 `plugin list` call total)
  assert.equal(cliCalls.filter((c) => c[1] === 'list').length, 1)
  assert.equal(cliCalls.filter((c) => c[1] === 'open').length, 2)
  assert.deepEqual(cliCalls.at(-1), ['plugin', 'open', 'liujin112.pmo-kanban', '--panel', 'pmo-kanban', '--json'])

  // If plugin key changes (e.g. switched to local dev install), retries discovery once
  activeKey = 'local.pmo-kanban'
  await opener.open()
  assert.equal(cliCalls.filter((c) => c[1] === 'list').length, 2)
  assert.deepEqual(cliCalls.at(-1), ['plugin', 'open', 'local.pmo-kanban', '--panel', 'pmo-kanban', '--json'])
})

test('paired-server proposal dispatch tries --on first and falls back to --environment on refusal', async () => {
  const { dispatchProposal } = await import('./worker')

  // 1. Primary --on succeeds in a single call
  const primaryCalls: string[][] = []
  const primaryRes = await dispatchProposal(
    async (args) => {
      primaryCalls.push(args)
      return envelope({ sent: true })
    },
    {
      id: 'prop-on',
      bot: 'data-bot',
      title: 'Run eval',
      prompt: 'Execute eval benchmark.',
      environment: 'gpu-box'
    }
  )
  assert.deepEqual(primaryRes, { dispatched: true })
  assert.equal(primaryCalls.length, 1)
  assert.equal(primaryCalls[0]![primaryCalls[0]!.indexOf('--on') + 1], 'gpu-box')
  assert.ok(!primaryCalls[0]!.includes('--environment'))

  // 2. When --on is refused by host, automatically falls back to --environment
  const fallbackCalls: string[][] = []
  const fallbackRes = await dispatchProposal(
    async (args) => {
      fallbackCalls.push(args)
      if (args.includes('--on')) {
        return envelope({ sent: false, refused: true, reason: '--on is not supported on this host' })
      }
      return envelope({ sent: true })
    },
    {
      id: 'prop-fallback',
      bot: 'data-bot',
      title: 'Run eval',
      prompt: 'Execute eval benchmark.',
      environment: 'gpu-box'
    }
  )
  assert.deepEqual(fallbackRes, { dispatched: true })
  assert.equal(fallbackCalls.length, 2)
  assert.equal(fallbackCalls[0]![fallbackCalls[0]!.indexOf('--on') + 1], 'gpu-box')
  assert.ok(!fallbackCalls[0]!.includes('--environment'))
  assert.equal(fallbackCalls[1]![fallbackCalls[1]!.indexOf('--environment') + 1], 'gpu-box')
  assert.ok(!fallbackCalls[1]!.includes('--on'))

  // 3. Unrelated runtime failure (e.g. timeout) does NOT double-send via fallback
  const timeoutCalls: string[][] = []
  const timeoutRes = await dispatchProposal(
    async (args) => {
      timeoutCalls.push(args)
      throw new Error('orca timed out after 15000 ms')
    },
    {
      id: 'prop-timeout',
      bot: 'data-bot',
      title: 'Run eval',
      prompt: 'Execute eval benchmark.',
      environment: 'gpu-box'
    }
  )
  assert.deepEqual(timeoutRes, { dispatched: false, reason: 'orca timed out after 15000 ms' })
  assert.equal(timeoutCalls.length, 1)
})
