import { assert, test } from 'orca/testing'
import { html } from '../vendor/preact.mjs'
import { Glide, isMeant, planMoves, type Frame, type Place, type Press } from './motion'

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

/** What the window showed, a frame every 16 ms: where its cards of 100 × 40 were. A `^` marks one that flies. */
const film = (...shots: Record<string, [x: number, y: number]>[]): Frame[] =>
  shots.map((cards, n) => {
    const shown = Object.entries(cards).map(([key, [left, top]]) => {
      const card = { flies: key.startsWith('^'), box: { left, top, right: left + 100, bottom: top + 40 } }
      return [key.replace('^', ''), card] as const
    })
    return { at: n * 16, moves: true, cards: new Map(shown) }
  })
const pressed = (key: string | undefined, y: number, at: number, inside = false): Press => ({
  key,
  x: 50,
  y,
  at,
  inside
})

test('a press where a card has just flown by means nothing there, even if no frame shows the two together', () => {
  const frames = film({ '^Atlas:1': [0, 0], 'Atlas:2': [0, 200] }, { '^Atlas:1': [0, 500], 'Atlas:2': [0, 200] })
  assert.equal(isMeant(frames, pressed('Atlas:2', 220, 30)), false)
  assert.equal(isMeant(frames, pressed('Atlas:2', 220, 30, true)), false)
  assert.equal(isMeant(frames, pressed(undefined, 300, 30)), false)
  assert.equal(isMeant(frames, { ...pressed(undefined, 300, 30), x: 150 }), true)
  // once the last frame has been there for a while
  assert.equal(isMeant(frames, pressed('Atlas:2', 220, 16 + 250)), true)
  assert.equal(isMeant([], pressed('Atlas:2', 220, 30)), true)
})

test('a press on a card that flies means that card, unless another has just flown by, but no button in it', () => {
  const frames = film({ '^Atlas:1': [0, 100], '^Atlas:2': [0, 0] }, { '^Atlas:1': [0, 200], '^Atlas:2': [0, 100] })
  assert.equal(isMeant(frames, pressed('Atlas:1', 239, 20)), true)
  assert.equal(isMeant(frames, pressed('Atlas:1', 239, 20, true)), false)
  assert.equal(isMeant(frames, pressed('Atlas:2', 120, 20)), false)
  // pressed in the first frame but judged after the card took off: it was alone there, one of two, or not there yet
  const late = film({ 'Atlas:1': [0, 100], 'Atlas:2': [0, 120] }, { '^Atlas:1': [0, 110], 'Atlas:2': [0, 120] })
  assert.equal(isMeant(late, pressed('Atlas:1', 112, 8)), true)
  assert.equal(isMeant(late, pressed('Atlas:1', 130, 8)), false)
  assert.equal(isMeant(late, pressed('Atlas:1', 145, 8)), false)
})

test('a press on a card that slides means it once it has been there for a moment, a button once that is still', () => {
  const slide = (...tops: number[]) => film(...tops.map((y) => ({ 'Atlas:1': [0, y] as [number, number] })))
  const slow = slide(110, 108, 106, 104, 102, 101, 100, 100)
  assert.equal(isMeant(slow, pressed('Atlas:1', 125, 112)), true)
  assert.equal(isMeant(slow, pressed('Atlas:1', 125, 112, true)), false)
  assert.equal(isMeant(slow, pressed('Atlas:1', 125, 200, true)), true)
  // a slow machine shows most of the way as one step: what counts is what was on the screen
  const step = slide(300, 100)
  assert.equal(isMeant(step, pressed('Atlas:1', 125, 16 + 99)), false)
  assert.equal(isMeant(step, pressed('Atlas:1', 125, 16 + 100)), true)
  // two cards that show through each other
  const both = film({ 'Atlas:1': [0, 100], 'Atlas:2': [0, 120] })
  assert.equal(isMeant(both, pressed('Atlas:1', 130, 5)), false)
  assert.equal(isMeant(both, pressed('Atlas:1', 110, 5)), true)
})

type Places = Record<string, [list: string, x: number, y: number]>
type Spot = { x: number; y: number }
type Timing = { id: string; duration: number; delay?: number; composite?: string }
type Motion = {
  id: string
  effect: { target: object; composite: string | undefined }
  playState: string
  currentTime: number
  pause: () => void
  play: () => void
  cancel: () => void
  /** Goes on by one frame. */
  step: () => void
  /** How far its card still is from its place. */
  shift: () => Spot
  letsThrough: boolean
}

/** A page in miniature that runs the real code: cards of 100 × 40, a frame every 16 ms and a hand that presses. */
function onPage(places: Places, play: (page: ReturnType<typeof setUp>) => void): void {
  const { window, document, requestAnimationFrame, setTimeout, clearTimeout } = globalThis
  const { now } = performance
  const page = setUp(places)
  try {
    play(page)
  } finally {
    // the code under test keeps track of the page until nothing moves any more
    page.run(3000)
    page.close()
    Object.assign(globalThis, { window, document, requestAnimationFrame, setTimeout, clearTimeout })
    performance.now = now
  }
}

function setUp(places: Places) {
  let clock = 0
  let paint: (() => void) | undefined
  let timer: { at: number; run: () => void } | undefined
  const listeners: Record<string, (event: object) => void> = {}
  /** The card that the code under test has opened itself. */
  let opened: string | null = null

  let motions: Motion[] = []
  function startMotion(target: object, frames: unknown, { id, duration, delay = 0, composite }: Timing): Motion {
    const [, x = 0, y = 0] = /translate\((-?[\d.]+)px,(-?[\d.]+)px\)/.exec(JSON.stringify(frames)) ?? []
    let time = 0
    let state = 'running'
    const motion: Motion = {
      id,
      effect: { target, composite },
      letsThrough: JSON.stringify(frames).includes('"pointerEvents":"none"'),
      get playState() {
        return state
      },
      get currentTime() {
        return time
      },
      // as in a browser, a pause waits for the next frame unless the time is set
      set currentTime(at: number) {
        time = at
        if (state === 'pausing') state = 'paused'
      },
      pause: () => (state = 'pausing'),
      play: () => (state = 'running'),
      cancel: () => (motions = motions.filter((one) => one !== motion)),
      step() {
        if (state !== 'paused') time += 16
        if (state === 'pausing') state = 'paused'
        if (time >= delay + duration) motion.cancel()
      },
      shift() {
        const left = 1 - Math.min(1, Math.max(0, time - delay) / duration)
        return { x: Number(x) * left, y: Number(y) * left }
      }
    }
    motions.push(motion)
    return motion
  }

  function newCard(key: string) {
    const own = () => motions.filter((one) => one.effect.target === li)
    const closest = (selector: string): object | null => (selector === 'li:has(> .item)' ? li : null)
    const item = {
      dataset: { itemKey: key, status: '' },
      closest: (selector: string) => (selector === 'button, a, label' ? item : closest(selector)),
      matches: (selector: string) => selector === '.item',
      click: () => (opened = key),
      get parentElement() {
        return li
      }
    }
    const reply = {
      closest: (selector: string) =>
        selector === 'button, a, label' ? reply : selector === '.quickbar' ? { parentElement: li } : closest(selector),
      matches: () => false
    }
    const li = {
      key,
      item,
      reply,
      isConnected: true,
      offsetParent: null,
      offsetHeight: 40,
      parentElement: { ariaLabel: places[key]![0], closest: () => null },
      get offsetLeft() {
        return places[key]![1]
      },
      get offsetTop() {
        return places[key]![2]
      },
      getBoundingClientRect() {
        const shifts = own().map((one) => one.shift())
        const left = shifts.reduce((sum, { x }) => sum + x, li.offsetLeft)
        const top = shifts.reduce((sum, { y }) => sum + y, li.offsetTop - view.scrollY)
        return { left, top, right: left + 100, bottom: top + 40 }
      },
      querySelector: (selector: string) => (selector === '.item' ? item : null),
      getAnimations: own,
      animate: (frames: unknown, timing: Timing) => startMotion(li, frames, timing),
      flies: () => own().some((one) => one.id === 'glide-lift')
    }
    return li
  }
  let cards = new Map(Object.keys(places).map((key) => [key, newCard(key)]))

  /** What the browser finds at a point: a card that flies is above the others. */
  const cardAt = ({ x, y }: Spot) =>
    [...cards.values()]
      .filter((li) => {
        const { left, top, right, bottom } = li.getBoundingClientRect()
        return x >= left && x <= right && y >= top && y <= bottom && !li.getAnimations().some((one) => one.letsThrough)
      })
      .sort((a, b) => Number(b.flies()) - Number(a.flies()))[0]

  const view = {
    innerWidth: 800,
    innerHeight: 900,
    scrollX: 0,
    scrollY: 0,
    scrollBy: (_x: number, y: number) => (view.scrollY += y),
    addEventListener: (type: string, listener: (event: object) => void) => (listeners[type] = listener),
    removeEventListener: (type: string) => delete listeners[type]
  }
  Object.assign(globalThis, {
    window: view,
    document: {
      hidden: false,
      body: { clientWidth: 800 },
      getAnimations: () => motions,
      querySelectorAll: (selector: string) =>
        selector === 'button.item[data-item-key]' ? [...cards.values()].map((li) => li.item) : []
    },
    requestAnimationFrame: (run: () => void) => ((paint = run), 1),
    setTimeout: (run: () => void, ms: number) => (timer = { at: clock + ms, run }),
    clearTimeout: () => (timer = undefined)
  })
  performance.now = () => clock

  const glide = new Glide({ on: true, view: [], hold: { current: null } })
  glide.componentDidMount()

  const page = {
    close: () => glide.componentWillUnmount(),
    opened: () => opened,
    scroll: (by: number) => view.scrollBy(0, by),
    update(to: Places): void {
      const before = glide.getSnapshotBeforeUpdate(glide.props)
      const from = places
      places = to
      cards = new Map(
        Object.keys(to).map((key) => [key, from[key]?.[0] === to[key]![0] ? cards.get(key)! : newCard(key)])
      )
      glide.componentDidUpdate(glide.props, null, before)
    },
    run(ms: number): void {
      const end = clock + ms
      while (clock < end) {
        clock += 16
        for (const one of motions) one.step()
        const due = paint
        paint = undefined
        due?.()
        if (timer && timer.at <= clock) {
          const { run } = timer
          timer = undefined
          run()
        }
      }
    },
    /** A point on a card as it shows, its middle unless told how far down. */
    on(key: string, down = 20): Spot {
      const { left, top } = cards.get(key)!.getBoundingClientRect()
      return { x: left + 50, y: top + down }
    },
    fire(type: string, at: Spot, { inside = false, detail = 0, late = 0 } = {}): string | null {
      const card = cardAt(at)
      const target = card ? (inside ? card.reply : card.item) : { closest: () => null }
      let stopped = false
      const stops = { preventDefault: () => (stopped = true), stopImmediatePropagation: () => {} }
      listeners[type]?.({ type, detail, target, clientX: at.x, clientY: at.y, timeStamp: clock - late, ...stops })
      return stopped || !card ? null : card.key
    },
    /** Which card a press opens, if any. As with a finger, the click goes to what is there once the press ends. */
    press(at: Spot, { inside = false, held = 48, late = 0 } = {}): string | null {
      page.fire('pointerdown', at, { inside, late })
      page.run(held)
      page.fire('pointerup', at, { inside })
      const down = page.fire('mousedown', at, { inside, detail: 1 })
      const click = page.fire('click', at, { inside, detail: 1 })
      assert.equal(down, click)
      return click
    }
  }
  return page
}

const FLIGHT = 620
const before: Places = {
  'Willow:529': ['doing', 0, 0],
  'Marble:528': ['doing', 0, 300],
  'Pebble:500': ['done', 0, 700]
}
const after: Places = { ...before, 'Willow:529': ['done', 0, 700], 'Pebble:500': ['done', 0, 750] }
const finished = (ms: number, play: Parameters<typeof onPage>[1]) =>
  onPage(before, (page) => {
    page.update(after)
    page.run(ms)
    play(page)
  })

test('pressing a card on its way to Done opens that card, at any moment and wherever it is hit', () => {
  for (let ms = 0; ms <= FLIGHT + 64; ms += 16)
    for (const [down, held] of [
      [2, 16],
      [20, 160],
      [38, 900]
    ] as const)
      finished(ms, (page) => {
        assert.equal(page.press(page.on('Willow:529', down), { held }), 'Willow:529', `${ms} ms, held for ${held}`)
      })
})

test('a hand that comes late never opens what the card flew over, nor presses a button in it', () => {
  for (let ms = 0; ms <= FLIGHT; ms += 16)
    for (const late of [16, 64, 128, 240])
      for (const inside of [false, true])
        finished(ms, (page) => {
          const seen = page.on('Willow:529')
          page.run(late)
          const opened = page.press(seen, { inside })
          assert.ok(opened === null || opened === 'Willow:529', `${ms} ms, ${late} late: ${opened}`)
        })
})

test('what a card flew over can be pressed again soon after', () => {
  finished(FLIGHT + 320, (page) => {
    assert.equal(page.press(page.on('Marble:528')), 'Marble:528')
    assert.equal(page.press(page.on('Marble:528'), { inside: true }), 'Marble:528')
  })
})

test('a press that ends on another card, or finds one that has only just come, opens nothing', () => {
  // everything waits for a press, though not for ever: here the card flies on, and another one is under the pointer
  finished(272, (page) => assert.equal(page.press(page.on('Willow:529'), { held: 1600 }), null))
  for (const [ms, opened] of [
    [32, null],
    [160, 'Marble:528']
  ] as const)
    onPage({ 'Willow:529': ['doing', 0, 0] }, (page) => {
      page.update({ 'Marble:528': ['doing', 0, 0] })
      page.run(ms)
      assert.equal(page.press(page.on('Marble:528')), opened)
    })
})

test('no card moves on the screen without the page, so a press finds what shows even while the page is busy', () => {
  finished(16, () => {
    const moving = document.getAnimations().filter(({ id }) => id === 'glide')
    // one card flies, and one makes room for it
    assert.equal(moving.length, 2)
    // the browser goes on by itself with motion of any other kind
    for (const { effect } of moving) assert.equal((effect as KeyframeEffect).composite, 'add')
  })
})

test('a press that a busy page comes to late is judged by what had shown when it was made', () => {
  // the card was over Marble:528 until 283 ms, and the page looks at a press from 360 ms only at 560
  finished(560, (page) => assert.equal(page.press(page.on('Marble:528'), { late: 200 }), null))
  // it came there between 240 and 256 ms, and opens only if it had by the time of the press
  for (const [late, opened] of [
    [16, 'Willow:529'],
    [32, null]
  ] as const)
    finished(272, (page) => assert.equal(page.press(page.on('Marble:528'), { late }), opened))
})

test('a card can be pressed right after the person scrolls to it, or an update scrolls along with it', () => {
  const far: Places = { 'Cobalt:530': ['doing', 300, 1000] }
  onPage({ ...before, ...far }, (page) => {
    page.update({ ...after, ...far })
    page.run(96)
    page.scroll(400)
    assert.equal(page.press(page.on('Cobalt:530')), 'Cobalt:530')
  })
  onPage({ 'Atlas:1': ['doing', 0, 0], 'Atlas:2': ['doing', 0, 500] }, (page) => {
    page.scroll(300)
    const read = page.on('Atlas:2')
    page.update({ 'Atlas:2': ['doing', 0, 400] })
    assert.deepEqual(page.on('Atlas:2'), read)
    assert.equal(page.press(read), 'Atlas:2')
  })
})

test('a tap on a card whose buttons show up under the finger opens the card and presses no button', () => {
  for (const [from, to, opened] of [
    ['Marble:528', 'Marble:528', 'Marble:528'],
    ['Marble:528', 'Pebble:500', null]
  ] as const)
    onPage(before, (page) => {
      page.fire('pointerdown', page.on(from))
      page.fire('pointerup', page.on(from))
      for (const type of ['mousedown', 'click'])
        assert.equal(page.fire(type, page.on(to), { inside: true, detail: 1 }), null)
      assert.equal(page.opened(), opened)
    })
  // a button that is left before it is let go does nothing
  onPage(before, (page) => {
    page.fire('pointerdown', page.on('Marble:528'), { inside: true })
    assert.equal(page.fire('click', page.on('Marble:528'), { detail: 1 }), null)
    assert.equal(page.opened(), null)
  })
})

test('keys and screen readers, whose clicks count no presses, work at any moment', () => {
  for (let ms = 0; ms <= FLIGHT; ms += 16)
    finished(ms, (page) => {
      const at = { x: 50, y: 320 }
      // a finger that goes on to scroll leaves no click behind
      page.fire('pointerdown', at)
      page.fire('pointercancel', at)
      assert.notEqual(page.fire('click', at), null)
    })
})

test('the static parts of a template are made anew, for a kept one holds on to every removed card', () => {
  const dot = () => html`<p><span class="dot"></span></p>`
  const child = (vnode: unknown) => (vnode as { props: { children: unknown } }).props.children
  assert.notEqual(child(dot()), child(dot()))
  assert.notEqual(dot(), dot())
})
