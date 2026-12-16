import { assert, test } from 'orca/testing'
import { DEFAULT_BOARD_DOC, encodeBoardDoc, mergeBoardDoc, parseBoardDoc } from './board-doc'

test('parseBoardDoc and encodeBoardDoc round-trip valid board docs and default gracefully on invalid input', () => {
  assert.deepEqual(parseBoardDoc(''), DEFAULT_BOARD_DOC)
  assert.deepEqual(parseBoardDoc('{broken'), DEFAULT_BOARD_DOC)
  assert.deepEqual(parseBoardDoc(JSON.stringify({ view: 'unknown', showDone: 'yes' })), DEFAULT_BOARD_DOC)

  const custom = { version: 1 as const, view: 'kanban' as const, showDone: false }
  assert.deepEqual(parseBoardDoc(encodeBoardDoc(custom)), custom)
})

test('mergeBoardDoc preserves independent concurrent edits cleanly', () => {
  const base = { version: 1 as const, view: 'swimlanes' as const, showDone: true }
  const outside = { version: 1 as const, view: 'swimlanes' as const, showDone: false }
  const mine = { version: 1 as const, view: 'kanban' as const, showDone: true }
  assert.deepEqual(mergeBoardDoc(base, outside, mine), { version: 1, view: 'kanban', showDone: false })
})
