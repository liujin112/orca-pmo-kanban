import { assert, test } from 'orca/testing'
import { html } from '../vendor/preact.mjs'
import { planMoves, type Place } from './motion'

const HEIGHT = 900
const at = (list: string | null, x: number, y: number): Place => ({ list, x, y })
const plan = (before: Record<string, Place>, after: Record<string, Place>) =>
  planMoves(new Map(Object.entries(before)), new Map(Object.entries(after)), HEIGHT)

test('an update that moves nothing plays nothing', () => {
  const same = { 'Atlas:1': at('waiting', 10, 40), 'Atlas:2': at('waiting', 10.4, 120) }
  assert.deepEqual(plan(same, { ...same, 'Atlas:2': at('waiting', 10, 120.3) }), [])
})

test('a finished item flies to Done, the others close the gap, a new one appears', () => {
  const moves = plan(
    { 'Atlas:1': at('doing', 300, 40), 'Atlas:2': at('doing', 300, 140) },
    { 'Atlas:1': at('done', 10, 600), 'Atlas:2': at('doing', 300, 40), 'Atlas:3': at('waiting', 10, 40) }
  )
  assert.deepEqual(moves, [
    { key: 'Atlas:1', kind: 'fly', x: 290, y: -560, delay: 0 },
    { key: 'Atlas:2', kind: 'slide', x: 0, y: 100, delay: 0 },
    { key: 'Atlas:3', kind: 'appear', x: 0, y: 0, delay: 0 }
  ])
})

test('items that finish together take off one after another from the top, and never wait long', () => {
  const keys = Array.from({ length: 12 }, (_, n) => `Atlas:${n}`)
  const before = Object.fromEntries(keys.map((key, n) => [key, at('doing', 300, n * 50)]))
  // Done lists the last one first
  const after = Object.fromEntries([...keys].reverse().map((key, n) => [key, at('done', 10, n * 50)]))
  const delays = new Map(plan(before, after).map((move) => [move.key, move.delay]))
  assert.deepEqual(
    keys.map((key) => delays.get(key)),
    [0, 85, 170, 255, 340, 425, 510, 595, 680, 680, 680, 680]
  )
})

test('an item that is still flying goes on at once when its goal moves', () => {
  const [move] = plan({ 'Atlas:1': at(null, 150, 300) }, { 'Atlas:1': at('done', 10, 650) })
  assert.deepEqual(move, { key: 'Atlas:1', kind: 'fly', x: 140, y: -350, delay: 0 })
})

test('an item that wraps to the next line of its list does not cross the others', () => {
  // the first line became taller as well: what stays in its line goes right and down
  const kinds = plan(
    { 'Atlas:1': at('done', 700, 40), 'Atlas:2': at('done', 10, 40), 'Atlas:3': at('done', 10, 90) },
    { 'Atlas:1': at('done', 10, 210), 'Atlas:2': at('done', 350, 40), 'Atlas:3': at('done', 350, 210) }
  ).map((move) => move.kind)
  assert.deepEqual(kinds, ['wrap', 'slide', 'slide'])
})

test('only what the window shows moves', () => {
  const before = { 'Atlas:1': at('done', 10, 4000), 'Atlas:2': at('done', 10, 3000), 'Atlas:3': at('doing', 10, 100) }
  const after = {
    'Atlas:1': at('done', 10, 4060),
    'Atlas:2': at('done', 10, 500),
    'Atlas:3': at('done', 10, 5000),
    'Atlas:4': at('done', 10, 6000)
  }
  assert.deepEqual(
    plan(before, after).map((move) => move.key),
    ['Atlas:2', 'Atlas:3']
  )
})

test('the same number on two hosts is two items', () => {
  const local = JSON.stringify(['local', 'Atlas', 7])
  const remote = JSON.stringify(['build-box', 'Atlas', 7])
  const moves = plan(
    { [local]: at('doing', 300, 40), [remote]: at('doing', 300, 140) },
    { [local]: at('doing', 300, 40), [remote]: at('done', 10, 600) }
  )
  assert.deepEqual(
    moves.map((move) => move.key),
    [remote]
  )
})

test('the static parts of a template are made anew, for a kept one holds on to every removed card', () => {
  const dot = () => html`<p><span class="dot"></span></p>`
  const child = (vnode: unknown) => (vnode as { props: { children: unknown } }).props.children
  assert.notEqual(child(dot()), child(dot()))
  assert.notEqual(dot(), dot())
})
