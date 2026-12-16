import { assert, test } from 'orca/testing'
import {
  buildSwimlaneBuckets,
  matchSwimlane,
  parseSwimlanesJson,
  resolveEffectiveSwimlanes,
  resolveSwimlanesState,
  sanitizeLaneColor,
  serializeSwimlanes,
  UNASSIGNED_LANE_ID,
  validateSwimlaneConfigs
} from './swimlanes'
import { DAY, NOW, inLanguage, item } from './test-fixtures'

test('parseSwimlanesJson handles empty defaults, valid arrays, wrapper objects, and invalid input safely', () => {
  assert.deepEqual(parseSwimlanesJson(''), { lanes: [], error: null })
  assert.deepEqual(parseSwimlanesJson('   \n  '), { lanes: [], error: null })

  const badJson = parseSwimlanesJson('{broken')
  assert.deepEqual(badJson.lanes, [])
  assert.ok(badJson.error)

  const notArray = validateSwimlaneConfigs({ id: 'a', name: 'A' })
  assert.equal(notArray.ok, false)

  const missingName = validateSwimlaneConfigs([{ id: 'x', bots: ['frontend-bot'] }])
  assert.equal(missingName.ok, false)

  const badBots = validateSwimlaneConfigs([{ id: 'x', name: 'Product & UI', bots: [123] }])
  assert.equal(badBots.ok, false)

  const reserved = validateSwimlaneConfigs([{ id: UNASSIGNED_LANE_ID, name: 'Bad', bots: [] }])
  assert.equal(reserved.ok, false)

  const valid = parseSwimlanesJson(
    JSON.stringify([
      {
        id: 'product',
        name: 'Product & UI',
        color: 'blue',
        bots: ['frontend-bot', 'Frontend-Bot'],
        keywords: ['checkout', 'design', 'DESIGN']
      },
      {
        name: 'Data & ML',
        color: 'javascript:alert(1)',
        bots: ['data-bot']
      }
    ])
  )
  assert.equal(valid.error, null)
  assert.deepEqual(valid.lanes, [
    {
      id: 'product',
      name: 'Product & UI',
      color: 'blue',
      bots: ['frontend-bot'],
      keywords: ['checkout', 'design']
    },
    {
      id: 'data-ml',
      name: 'Data & ML',
      bots: ['data-bot']
    }
  ])

  // Round-trip serialize -> parse
  const exported = serializeSwimlanes(valid.lanes)
  assert.deepEqual(parseSwimlanesJson(exported), { lanes: valid.lanes, error: null })

  // Wrapper object accepted on import
  const wrapped = validateSwimlaneConfigs({ swimlanes: [{ name: 'Research', bots: ['research-bot'] }] })
  assert.equal(wrapped.ok, true)
  if (wrapped.ok) assert.equal(wrapped.lanes[0]!.id, 'research')
})

test('sanitizeLaneColor only allows safe palette tokens or hex colors', () => {
  assert.equal(sanitizeLaneColor('emerald'), 'emerald')
  assert.equal(sanitizeLaneColor('#3b82f6'), '#3b82f6')
  assert.equal(sanitizeLaneColor('#abc'), '#abc')
  assert.equal(sanitizeLaneColor('red; background: url(evil)'), undefined)
  assert.equal(sanitizeLaneColor('var(--evil)'), undefined)
})

test('matchSwimlane matches bots case-insensitively first, then falls back to title/chatTitle keywords', () => {
  const lanes = [
    { id: 'product', name: 'Product & UI', bots: ['frontend-bot'], keywords: ['design', 'ui'] },
    { id: 'data', name: 'Data & ML', bots: ['data-bot'], keywords: ['pipeline', 'eval'] }
  ]

  assert.equal(matchSwimlane({ bot: 'FRONTEND-BOT', title: 'pipeline failure', chatTitle: null }, lanes), 'product')
  assert.equal(matchSwimlane({ bot: 'infra-bot', title: 'Fix eval benchmark', chatTitle: null }, lanes), 'data')
  assert.equal(
    matchSwimlane({ bot: 'infra-bot', title: 'Weekly review', chatTitle: 'Design System Sync' }, lanes),
    'product'
  )
  assert.equal(matchSwimlane({ bot: 'infra-bot', title: 'Cluster maintenance', chatTitle: 'Ops' }, lanes), null)
})

test('empty custom swimlanes gracefully fall back to Orca bot groups and ungrouped bots', () => {
  const groups = [{ id: 'g1', name: 'Core Team', members: ['frontend-bot', 'data-bot'] }]
  const effective = resolveEffectiveSwimlanes([], groups, ['frontend-bot', 'data-bot', 'research-bot', 'infra-bot'])
  assert.equal(effective.mode, 'auto')
  assert.deepEqual(
    effective.lanes.map((lane) => [lane.name, lane.bots]),
    [
      ['Core Team', ['frontend-bot', 'data-bot']],
      ['infra-bot', ['infra-bot']],
      ['research-bot', ['research-bot']]
    ]
  )

  const custom = resolveEffectiveSwimlanes([{ id: 'platform', name: 'Platform', bots: ['infra-bot'] }], groups, [
    'frontend-bot',
    'infra-bot'
  ])
  assert.equal(custom.mode, 'custom')
  assert.equal(custom.lanes.length, 1)
  assert.equal(custom.lanes[0]!.id, 'platform')
})

test('buildSwimlaneBuckets groups open and done items, tracks per-lane counts, and adds localized Unassigned lane', async () => {
  const lanes = [
    { id: 'product', name: 'Product & UI', color: 'blue', bots: ['frontend-bot'] },
    { id: 'data', name: 'Data & ML', color: 'emerald', bots: ['data-bot'] }
  ]
  const open = [
    item({ number: 1, bot: 'frontend-bot', status: 'needs_you', title: 'Approve header' }),
    item({ number: 2, bot: 'frontend-bot', status: 'in_progress', title: 'Build table' }),
    item({ number: 3, bot: 'infra-bot', status: 'waiting', title: 'Wait for DNS' })
  ]
  const done = [
    item({ number: 4, bot: 'frontend-bot', status: 'done', title: 'Ship icons', closedAt: NOW - DAY }),
    item({ number: 5, bot: 'data-bot', status: 'done', title: 'Clean dataset', closedAt: NOW - 2 * DAY })
  ]

  await inLanguage('zh', () => {
    const buckets = buildSwimlaneBuckets(open, done, lanes, true)
    assert.deepEqual(
      buckets.map((b) => [b.id, b.name, b.counts]),
      [
        ['product', 'Product & UI', { needsYou: 1, inProgress: 1, waiting: 0, planned: 0, done: 1, total: 3 }],
        ['data', 'Data & ML', { needsYou: 0, inProgress: 0, waiting: 0, planned: 0, done: 1, total: 1 }],
        [UNASSIGNED_LANE_ID, '未分组', { needsYou: 0, inProgress: 0, waiting: 1, planned: 0, done: 0, total: 1 }]
      ]
    )
  })
})

test('resolveSwimlanesState reconciles storage edits and swimlanesJson setting without crashing on bad JSON', () => {
  // Fresh install
  assert.deepEqual(resolveSwimlanesState(null, ''), {
    lanes: [],
    settingError: null,
    shouldPersist: false,
    lastSettingJson: ''
  })

  // Setting provided -> applied and persisted
  const settingJson = JSON.stringify([{ id: 'research', name: 'Research', bots: ['research-bot'] }])
  const fromSetting = resolveSwimlanesState(null, settingJson)
  assert.equal(fromSetting.settingError, null)
  assert.equal(fromSetting.shouldPersist, true)
  assert.equal(fromSetting.lanes[0]!.name, 'Research')

  // User edits in modal while setting remains unchanged -> modal edits preserved
  const modalSaved = {
    lanes: [{ id: 'platform', name: 'Platform', bots: ['infra-bot'] }],
    lastSettingJson: settingJson
  }
  const preserved = resolveSwimlanesState(modalSaved, settingJson)
  assert.equal(preserved.shouldPersist, false)
  assert.equal(preserved.lanes[0]!.name, 'Platform')

  // Invalid JSON in setting -> non-fatal error, existing lanes kept
  const broken = resolveSwimlanesState(modalSaved, '{invalid')
  assert.ok(broken.settingError)
  assert.equal(broken.lanes[0]!.name, 'Platform')
  assert.equal(broken.shouldPersist, false)
})
