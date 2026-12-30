// Cards glide to where an update puts them instead of jumping there. Places are read right before and right after
// Preact changes the page, and the way between is played with transform and opacity alone. The page itself is in its
// final state all along: reading and keys go on, a press works where it can only be meant for what it hits, and
// nothing here writes to the board or to Orca.
import { Component } from '../vendor/preact.mjs'

const GLIDE = 'glide'
/** Keeps a card that changes list, and the parts it lands in, above the rest while it flies. */
const LIFT = 'glide-lift'
const OUT = 'cubic-bezier(.22,1,.36,1)'
const SLIDE_MS = 420
const FLY_MS = 620
/** Cards that leave together take off one after another, so that each can be followed. */
const STAGGER_MS = 85
const STAGGERED = 8
/** How long everything holds still for a press at most, so that it ends on the card it began on. */
const PRESS_MS = 1000
/** A tap clicks only after the finger is up. */
const TAP_MS = 100
/** The hand is behind the eye: a press may be meant for a card that flew by up to this long ago. */
const GLANCE_MS = 250
/** It is not meant for a card that came under the pointer less than this long ago. */
const BLINK_MS = 100
/** What showed is remembered this long: a busy page comes to a press late, and judges it by the moment it was made. */
const MEMORY_MS = 1000
/** Farther than this outside the window nobody sees the motion. */
const MARGIN_PX = 200

/** What the page moves as one piece. A part can hold others; cards move inside the innermost. */
const PARTS =
  'main > :not(.announce, .modal-backdrop, .inbox-wrap, .lanes-wrap), .inbox-wrap > *, .lanes-wrap > *, .kcol'
const COUNTS = '.kcol-count, .group-count, .status-count b, .tab-badge'

type Point = { x: number; y: number }
/** Where a card shows and which list it is in, null while it still flies to one. */
export type Place = Point & { list: string | null }
/** `x` and `y`: how far from its new place the card starts. */
export type Move = Point & { key: string; kind: 'appear' | 'slide' | 'wrap' | 'fly'; delay: number }

/** What each card plays that an update put elsewhere. */
export function planMoves(
  before: ReadonlyMap<string, Place>,
  after: ReadonlyMap<string, Place>,
  height: number
): Move[] {
  const near = (y: number) => y > -MARGIN_PX && y < height + MARGIN_PX
  const moves: Move[] = []
  const takeoffs: { from: Place; move: Move }[] = []
  for (const [key, to] of after) {
    const from = before.get(key)
    if (!near(to.y) && !(from && near(from.y))) continue
    if (!from) {
      moves.push({ key, kind: 'appear', x: 0, y: 0, delay: 0 })
      continue
    }
    const x = from.x - to.x
    const y = from.y - to.y
    if (Math.abs(x) < 1 && Math.abs(y) < 1) continue
    // a row that went on to the start of the next line, or back to the end of the last, would cross all the others
    const wraps = x * y < 0 && Math.abs(x) > 40 && Math.abs(y) > 20
    const kind = from.list !== to.list ? 'fly' : wraps ? 'wrap' : 'slide'
    const move: Move = { key, kind, x, y, delay: 0 }
    moves.push(move)
    if (kind === 'fly' && from.list !== null) takeoffs.push({ from, move })
  }
  takeoffs.sort((a, b) => a.from.y - b.from.y || a.from.x - b.from.x)
  takeoffs.forEach(({ move }, at) => (move.delay = Math.min(at, STAGGERED) * STAGGER_MS))
  return moves
}

type Spot = Point & { el: HTMLElement; part: HTMLElement | null; rest: Point }
type Look = {
  scrolled: boolean
  cards: Map<string, Spot & Place & { open: boolean; top: number; bottom: number }>
  parts: Map<HTMLElement, Spot>
  counts: Map<HTMLElement, string | null>
}

const all = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)]
const partOf = (el: HTMLElement) => el.parentElement!.closest<HTMLElement>(PARTS)

const cards = () =>
  all('button.item[data-item-key]').map((button) => {
    const li = button.parentElement!
    return { key: button.dataset.itemKey!, li, list: `${li.parentElement!.ariaLabel} ${button.dataset.status}` }
  })

const box = (el: HTMLElement): Point => {
  const { left, top } = el.getBoundingClientRect()
  return { x: left, y: top }
}

/**
 * Where the page lays elements out, each read once: good until the page changes. Offsets, unlike boxes, leave out
 * what moves an element at the moment.
 */
function layout() {
  const known = new Map<HTMLElement, Point>()
  const offset = (el: HTMLElement): Point => {
    let at = known.get(el)
    if (!at) {
      const up = el.offsetParent as HTMLElement | null
      const from = up ? offset(up) : { x: 0, y: 0 }
      at = { x: from.x + (up?.clientLeft ?? 0) + el.offsetLeft, y: from.y + (up?.clientTop ?? 0) + el.offsetTop }
      known.set(el, at)
    }
    return at
  }
  /** Its place in the window, or in the part that holds it, once nothing moves. */
  return (el: HTMLElement, part: HTMLElement | null = null): Point => {
    const own = offset(el)
    const from = part ? offset(part) : { x: window.scrollX, y: window.scrollY }
    return { x: own.x - from.x, y: own.y - from.y }
  }
}
type Layout = ReturnType<typeof layout>

export const restTop = (el: HTMLElement): number => layout()(el).y

const running = () => document.getAnimations().filter((one) => one.id === GLIDE || one.id === LIFT)
const lifted = (going: Animation[]) =>
  new Set(going.filter((one) => one.id === LIFT).map((one) => (one.effect as KeyframeEffect).target))

function look(): Look {
  note()
  const flying = lifted(running())
  const place = layout()
  const spot = (el: HTMLElement) => {
    const part = partOf(el)
    return { el, part, rest: place(el, part), ...box(el) }
  }
  return {
    scrolled: window.scrollY > 0,
    cards: new Map(
      cards().map(({ key, li, list }) => {
        const top = place(li).y
        const open = li.querySelector('.detail') !== null
        return [key, { ...spot(li), top, bottom: top + li.offsetHeight, list: flying.has(li) ? null : list, open }]
      })
    ),
    parts: new Map(all(PARTS).map((part) => [part, spot(part)])),
    counts: new Map(all(COUNTS).map((count) => [count, count.textContent]))
  }
}

function stop(el: HTMLElement): void {
  for (const one of el.getAnimations()) if (one.id === GLIDE) one.cancel()
}

/** Puts everything at its place at once, such as before the page scrolls to a card. */
export function settle(): void {
  for (const one of running()) one.cancel()
}

type Box = { left: number; top: number; right: number; bottom: number }
/** What the window showed from a moment on, until the next frame. */
export type Frame = { at: number; moves: boolean; cards: ReadonlyMap<string, { flies: boolean; box: Box }> }
/** `key` is the card it hits, if any, and `inside` tells that it hits something in that card and not the card itself. */
export type Press = Point & { at: number; key: string | undefined; inside: boolean }

const covers = ({ left, top, right, bottom }: Box, { x, y }: Point) =>
  x >= left && x <= right && y >= top && y <= bottom
const around = (a: Box, b: Box): Box => ({
  left: Math.min(a.left, b.left),
  top: Math.min(a.top, b.top),
  right: Math.max(a.right, b.right),
  bottom: Math.max(a.bottom, b.bottom)
})

/** Whether a press can only be meant for what it hits, going by what the person has just seen there. */
export function isMeant(frames: readonly Frame[], press: Press): boolean {
  const since = (ms: number) => frames.filter((_, at) => !frames[at + 1] || frames[at + 1]!.at > press.at - ms)
  const flewBy = since(GLANCE_MS).some(({ cards }, at, all) =>
    [...cards].some(([key, { flies, box }]) => {
      // from one frame to the next a card can go farther than it is high
      const was = all[at - 1]?.cards.get(key)
      return key !== press.key && (flies || was?.flies) && covers(was ? around(was.box, box) : box, press)
    })
  )
  if (flewBy) return false
  const lately = since(BLINK_MS)
  const under = ({ cards }: Frame) => [...cards].filter(([, { box }]) => covers(box, press))
  // a card that flies is itself all the way, though not for a press from before it came, which a busy page gets to late;
  // and what is inside it has only just come under the pointer
  if (lately.some(({ cards }) => press.key !== undefined && cards.get(press.key)?.flies)) {
    const shown = under(since(0)[0]!)
    return !press.inside && shown.some(([key, { flies }]) => key === press.key && (flies || shown.length === 1))
  }
  // of cards that slide, the one it hits has been there for a while and alone; what is inside has not moved at all
  const there = lately.map(under)
  if (there.some((cards) => cards.length > 1 || cards[0]?.[0] !== press.key)) return false
  const [first, ...later] = there.flatMap((cards) => cards.map(([, { box }]) => box))
  const still = later.every(({ left, top }) => Math.abs(left - first!.left) + Math.abs(top - first!.top) < 1)
  return still || !press.inside
}

let frames: Frame[] = []
let watching = 0
/** How far updates have scrolled the window, which keeps what is being read in place. */
let kept = 0
/** How far the person has scrolled. That moves no card: places are noted and compared without it. */
const ownScroll = () => window.scrollY - kept

/** Adds what the window shows now and drops what no press looks back to. */
function note(): void {
  const at = performance.now()
  const going = running()
  const flying = lifted(going)
  const by = ownScroll()
  const shown = cards().map(({ key, li }) => {
    const { left, top, right, bottom } = li.getBoundingClientRect()
    return [key, { flies: flying.has(li), box: { left, top: top + by, right, bottom: bottom + by } }] as const
  })
  frames.push({ at, moves: going.length > 0, cards: new Map(shown) })
  while (frames[1] && frames[1].at < at - MEMORY_MS) frames.shift()
}

/** Notes every frame while something moves, and as long after that as a press may look back. */
function watch(): void {
  note()
  if (!frames.some(({ moves }) => moves)) frames = []
  watching = frames.length ? requestAnimationFrame(watch) : 0
}

let frozen: Animation[] = []
let thawing: ReturnType<typeof setTimeout> | undefined
/** What the press that is under way began on, undefined once it has led to a click. */
let pressed: Element | null | undefined

/** Stops all motion where it shows. A pause alone waits for the next frame, and a card has flown on by then. */
function freeze(): void {
  frozen = running()
  for (const one of frozen) {
    const { currentTime } = one
    one.pause()
    one.currentTime = currentTime
  }
}

function thawIn(ms: number): void {
  clearTimeout(thawing)
  thawing = setTimeout(() => frozen.splice(0).forEach((one) => one.playState === 'paused' && one.play()), ms)
}

const controlOf = (el: Element) => el.closest('button, a, label') ?? el

/** What a press is for, null when the person may have seen something else there. */
function goalOf({ target, clientX: x, clientY: y, timeStamp: at }: PointerEvent): Element | null {
  const control = controlOf(target as Element)
  // a dialog and a menu lie above every flight
  if (control.closest('.modal-backdrop, .menu')) return control
  const card = control.closest('li:has(> .item)')?.querySelector<HTMLElement>('.item')
  const press = { x, y: y + ownScroll(), at, key: card?.dataset.itemKey, inside: !!card && card !== control }
  return isMeant(frames, press) ? control : null
}

const PRESS_EVENTS = ['pointerdown', 'pointerup', 'pointercancel', 'mousedown', 'click']

/** Lets a press do something only where it began: with a finger the browser looks again once it is up. */
function followPress(event: Event): void {
  const { type, target, detail } = event as MouseEvent
  if (type === 'pointerdown') {
    freeze()
    thawIn(PRESS_MS)
    pressed = goalOf(event as PointerEvent)
  } else if (type === 'pointerup' || type === 'pointercancel') thawIn(TAP_MS)
  // keys and screen readers click without a press, which leaves `detail` at 0
  else if (detail && pressed !== undefined) {
    const began = pressed as HTMLElement | null
    if (type === 'click') pressed = undefined
    if (controlOf(target as Element) === began) return
    event.preventDefault()
    event.stopImmediatePropagation()
    // a card brings its quick buttons out only once the finger is up: the press was for the card
    const card = (target as Element).closest('.quickbar')?.parentElement
    if (type === 'click' && began?.matches('.item') && began.parentElement === card) began.click()
  }
}

/**
 * What changes above a scrolled window must not push what is being read: at least one card in view keeps its
 * place. Browsers do so by themselves, but not while something moves.
 */
function keepScroll({ scrolled, cards }: Look, place: Layout): void {
  if (!scrolled) return
  const shifts = [...cards.values()]
    .filter(({ el, top, bottom }) => el.isConnected && bottom > 0 && top < window.innerHeight)
    .map(({ el, top }) => place(el).y - top)
  window.scrollBy(0, shifts.sort((a, b) => Math.abs(a) - Math.abs(b))[0] ?? 0)
}

const appear = (el: Element) =>
  el.animate({ opacity: [0, 1], transform: ['translateY(-8px)', 'none'] }, { id: GLIDE, duration: 300, easing: OUT })

/** Left to the page by `add`: the browser would slide on while the page is busy, which then misjudges a press. */
const slide = (el: Element, { x, y }: Point) =>
  el.animate(
    { transform: [`translate(${x}px,${y}px)`, 'none'] },
    { id: GLIDE, duration: SLIDE_MS, easing: OUT, composite: 'add' }
  )

function fly(li: HTMLElement, { x, y, delay }: Move, from: HTMLElement | null): void {
  const timing = { duration: FLY_MS, delay, fill: 'backwards' as const }
  // its way is its own, and it waits for its turn where it was: what the parts around it still slide is undone
  for (let part = partOf(li); part; part = partOf(part))
    for (const one of part.getAnimations()) {
      if (one.id !== GLIDE) continue
      const { transform } = (one.effect as KeyframeEffect).getKeyframes()[0]!
      const undo = String(new DOMMatrix(String(transform)).inverse())
      const options = { ...one.effect!.getTiming(), id: GLIDE, composite: 'add' as const }
      li.animate({ transform: [undo, 'none'] }, options).currentTime = one.currentTime
    }
  li.animate(
    {
      transform: [`translate(${x}px,${y}px)`, `translate(${x * 0.4}px,${y * 0.4 - 6}px) scale(1.025)`, 'none']
    },
    { ...timing, id: GLIDE, composite: 'add', easing: 'cubic-bezier(.3,.1,.2,1)' }
  )
  // opaque over what it crosses, whose clicks it takes; it fades into its own look as it lands
  const above = {
    zIndex: 6,
    backgroundColor: 'var(--surface)',
    borderRadius: '8px',
    boxShadow: '0 10px 26px rgba(0,0,0,.28)'
  }
  li.animate([above, { ...above, offset: 0.6 }], { ...timing, id: LIFT })
  // the parts it was not in before come forward with it
  for (let part = partOf(li); part && !part.contains(from); part = partOf(part))
    part.animate({ zIndex: [1, 1] }, { ...timing, id: LIFT })
}

function glide(before: Look, place: Layout): void {
  // what an update leaves where it was goes on with the motion it is in
  const stays = (el: HTMLElement, was: Spot | undefined) => {
    if (was?.el !== el) return false
    const now = place(el, partOf(el))
    return Math.abs(now.x - was.rest.x) < 1 && Math.abs(now.y - was.rest.y) < 1
  }
  // the outer parts come first: the boxes of what they hold then include their motion, which that rides along with
  for (const part of all(PARTS)) {
    const was = before.parts.get(part)
    if (!was) {
      if (!part.querySelector('li')) appear(part)
    } else if (!stays(part, was)) {
      stop(part)
      const to = box(part)
      slide(part, { x: was.x - to.x, y: was.y - to.y })
    }
  }
  const now = cards()
  const moved = now.filter(({ key, li }) => !stays(li, before.cards.get(key)))
  for (const { li } of moved) stop(li)
  const lis = new Map(moved.map(({ key, li }) => [key, li]))
  const after = new Map(
    moved.map(({ key, li, list }) => {
      const flies = before.cards.get(key)?.list !== list
      return [key, { ...(flies ? place(li) : box(li)), list }]
    })
  )
  for (const move of planMoves(before.cards, after, window.innerHeight)) {
    const li = lis.get(move.key)!
    if (move.kind === 'fly') fly(li, move, before.cards.get(move.key)!.part)
    else if (move.kind === 'slide') slide(li, move)
    else if (move.kind === 'wrap') li.animate({ opacity: [0, 1] }, { id: GLIDE, duration: 320, easing: OUT })
    else appear(li)
  }
  for (const { key, li } of now) {
    const detail = li.querySelector('.detail')
    if (detail && before.cards.get(key)?.open === false) appear(detail)
  }
  for (const [count, was] of before.counts)
    if (count.isConnected && count.textContent !== was)
      count.animate(
        { opacity: [0.2, 1], transform: ['translateY(60%)', 'none'] },
        { id: GLIDE, duration: 260, easing: OUT }
      )
  if (!watching) watching = requestAnimationFrame(watch)
}

type Props = {
  on: boolean
  /** What the person looks at and what has been read for it. A change in it shows at once: only news glides. */
  view: readonly unknown[]
  /** Runs once after the next update, before places are read: keeps an opened card under the pointer. */
  hold: { current: (() => void) | null }
}

const windowSize = () => `${window.innerWidth}×${window.innerHeight}`

/** Must be the first child of `<main>`: Preact updates children in order, so this one reads the page before it changes. */
export class Glide extends Component<Props> {
  /** The window the page was last drawn for: what a new size moves is no news either. */
  size = windowSize()
  /** Where the window was scrolled to before the update. */
  scrollY = 0

  componentDidMount(): void {
    for (const type of PRESS_EVENTS) window.addEventListener(type, followPress, true)
  }

  componentWillUnmount(): void {
    for (const type of PRESS_EVENTS) window.removeEventListener(type, followPress, true)
  }

  getSnapshotBeforeUpdate(was: Props): Look | null {
    this.scrollY = window.scrollY
    const { on, view } = this.props
    const seen = document.body.clientWidth > 0 && !document.hidden && this.size === windowSize()
    return on && seen && view.every((choice, at) => choice === was.view[at]) ? look() : null
  }

  componentDidUpdate(_was: Props, _state: unknown, before: Look | null): void {
    this.size = windowSize()
    const hold = this.props.hold.current
    this.props.hold.current = null
    const place = layout()
    if (hold) hold()
    else if (before) keepScroll(before, place)
    kept += window.scrollY - this.scrollY
    if (before) glide(before, place)
    else settle()
  }

  render() {
    return null
  }
}
