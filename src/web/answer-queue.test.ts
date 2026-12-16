import { assert, test } from 'orca/testing'
import { createUndoQueue, itemKey, type TimerApi } from './answer-queue'
import { item } from '../test-fixtures'

function fakeTimers() {
  let nextId = 1
  const scheduled = new Map<number, { fn: () => void; ms: number }>()
  const api: TimerApi = {
    setTimeout(fn, ms) {
      const id = nextId++
      scheduled.set(id, { fn, ms })
      return id as unknown as ReturnType<typeof setTimeout>
    },
    clearTimeout(handle) {
      scheduled.delete(handle as unknown as number)
    }
  }
  const flushAll = () => {
    const entries = [...scheduled.entries()]
    scheduled.clear()
    for (const [, entry] of entries) entry.fn()
  }
  return { api, scheduled, flushAll }
}

test('single- and multi-question undo timer survives simulated Phase B board pushes and delivers on expiry', async () => {
  const { api, flushAll } = fakeTimers()
  const delivered: { key: string; answers: { question: string; reply: string }[] }[] = []

  const queue = createUndoQueue<{ answers: { question: string; reply: string }[] }>({
    undoMs: 4_000,
    timers: api,
    deliver: async (key, payload) => {
      delivered.push({ key, answers: payload.answers })
      return { ok: true }
    }
  })

  const remoteItem = item({ bot: 'research-bot', number: 12, questionId: null })
  const localItem = item({ bot: 'frontend-bot', number: 12, questionId: 'e1' })
  // Composite keys prevent local #12 and paired-server #12 from colliding
  assert.notEqual(itemKey(remoteItem), itemKey(localItem))

  const twoAnswers = [
    { question: 'Target dataset?', reply: 'v2-clean' },
    { question: 'Run overnight?', reply: 'Yes' }
  ]

  assert.equal(queue.schedule(itemKey(remoteItem), { answers: twoAnswers }, remoteItem.questionId), true)
  assert.equal(queue.get(itemKey(remoteItem), null)?.state, 'pending')
  assert.equal(queue.pendingCount(), 1)

  // Simulate Phase B `board.done.changed`, `board.health.changed`, and `board.changed` arriving
  // (including questionId hydrating from null -> 'e77') during the 4s undo window:
  assert.equal(queue.get(itemKey(remoteItem), 'e77')?.state, 'pending')
  assert.equal(queue.pendingCount(), 1)
  assert.equal(delivered.length, 0)

  // Fire timer -> delivers both answers
  flushAll()
  await Promise.resolve()
  await Promise.resolve()

  assert.equal(delivered.length, 1)
  assert.deepEqual(delivered[0], { key: 'research-bot:12', answers: twoAnswers })
  assert.equal(queue.get(itemKey(remoteItem), 'e77')?.state, 'sent')
})

test('undo cancels before send, sendNow sends immediately, and failures surface real errors without faking sent', async () => {
  const { api, flushAll } = fakeTimers()
  let shouldFail = true
  let calls = 0

  const queue = createUndoQueue<{ text: string }>({
    undoMs: 4_000,
    timers: api,
    deliver: async () => {
      calls++
      if (shouldFail) return { ok: false, reason: 'paired server unreachable' }
      return { ok: true }
    }
  })

  // Undo before timeout prevents delivery
  queue.schedule('frontend-bot:5', { text: 'Approve' }, 'e5')
  assert.equal(queue.undo('frontend-bot:5'), true)
  flushAll()
  await Promise.resolve()
  assert.equal(calls, 0)
  assert.equal(queue.get('frontend-bot:5', 'e5'), undefined)

  // Send now with failing backend -> surfaces real error, NEVER fakes 'sent'
  queue.schedule('frontend-bot:5', { text: 'Approve' }, 'e5')
  const failed = await queue.sendNow('frontend-bot:5')
  assert.deepEqual(failed, { ok: false, reason: 'paired server unreachable' })
  assert.deepEqual(queue.get('frontend-bot:5', 'e5')?.state, { error: 'paired server unreachable' })
  assert.equal(queue.pendingCount(), 0)

  // Retry after error succeeds
  shouldFail = false
  assert.equal(queue.schedule('frontend-bot:5', { text: 'Approve' }, 'e5'), true)
  const ok = await queue.sendNow('frontend-bot:5')
  assert.deepEqual(ok, { ok: true })
  assert.equal(queue.get('frontend-bot:5', 'e5')?.state, 'sent')

  // Brand-new question id supersedes older 'sent' entry
  assert.equal(queue.get('frontend-bot:5', 'e99'), undefined)
  assert.equal(queue.schedule('frontend-bot:5', { text: 'Follow-up' }, 'e99'), true)
})
