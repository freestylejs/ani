/**
 * The browser's engine. An item that moves is drawn by animations the browser
 * runs by itself, worked out from the same lanes the frame engine reads: the
 * curves it has are handed over as they are, and any other movement is fitted
 * with as few of its curves as keep within a tenth of a pixel of it.
 *
 * Nothing is worked out in the call that starts a motion. The next frame draws
 * everything that changed by then, once, and until then the browser goes on
 * with what it had.
 */

import type { Core, Engine, Stage, Staging } from './core'
import { report } from './fault'
import { DUE, EPSILON, type Lane, V0 } from './lane'
import type { Said } from './link'
import type { Render } from './look'
import { type Plan, samePlan } from './read'
import type { Drawn, Item, Shape } from './shape'
import {
    framesOf,
    landedFrame,
    launchOf,
    paceOf,
    shownLengthOf,
    timeOf,
} from './trace'
import { draw, viewsOf } from './views'

/** How much of a movement is worked out at once, in seconds: sampled, and fitted. */
const HORIZON = 10
const FAR_HORIZON = 60
/** How long an animation that only holds a look lasts, in ms: it is kept by its fill. */
const STILL = 1
/** How long after it shows nothing new an item takes to its look at rest, in ms. */
const LANDING = 1
/* ───────────── what is asked again and again ───────────── */

/** Everything the rest of an item's movement depends on. */
interface State {
    readonly numbers: readonly number[]
    /** Its shape, and each lane's way and plan. */
    readonly facts: readonly unknown[]
}

/** Something worked out once, and all it depends on. */
interface Baked extends State {
    readonly parts: readonly Part[]
    /** How long it stands before it moves, in seconds. */
    readonly wait: number
}

/** One animation of an item: a passage of its movement, or a turn that repeats for ever. */
interface Part {
    readonly frames: Keyframe[]
    readonly timing: KeyframeEffectOptions
    /** When it is over, in ms from its start. */
    readonly end: number
    /** Its movement goes on after it. */
    readonly more: boolean
    /** The styles that some of its keyframes lack. */
    readonly bare: readonly string[]
    /** What the browser has read of its keyframes, shared by every part that plays them. */
    readonly read: Read
}

/** Keyframes as the browser takes them: each part that plays them, later than another or not, reads them once. */
interface Read {
    /** One list for each animation it takes. */
    layers: Keyframe[][] | null
    /** Of each, an effect of no element that the others copy, once a second part plays it. */
    readonly templates: KeyframeEffect[]
    /** Of each, the one effect made so far, on its element: the second part makes the template of it. Held weakly: the element may go. */
    readonly firsts: (WeakRef<KeyframeEffect> | undefined)[]
}

const recent: Baked[] = []
const RECENT = 16

/** How long an item only waits, in seconds; 0 where some of it moves by now, or never ends. */
function waitOf(item: Item): number {
    let wait = Number.POSITIVE_INFINITY
    for (const lane of item.lanes) {
        if (!lane.moving) continue
        if (lane.how !== null || lane.plan === null || lane.plan.cycle !== null)
            return 0
        wait = Math.min(wait, dueOf(lane))
    }
    return wait > EPSILON ? wait : 0
}

/** Seconds until a lane's next step. */
const dueOf = (lane: Lane): number =>
    (lane.block[lane.base + DUE]! - timeOf(lane)) / paceOf(lane)

/** One that waits is as it is after `wait`: the rows of a staggered list move alike, each after its own. */
function stateOf(item: Item, wait: number, worn: boolean): State {
    const { shape, lanes } = item
    const numbers = item.block.slice(0, wait > 0 ? shape.count : undefined)
    const facts: unknown[] = [shape]
    // its styles that stand are among its keyframes, or not
    numbers.push(worn ? 1 : 0)
    for (const lane of lanes) {
        const { how, plan, rest, course } = lane
        numbers.push(
            wait > 0 ? dueOf(lane) - wait : timeOf(lane),
            // what its step leaves with
            lane.block[lane.base + V0]!,
            paceOf(lane),
            rest.position,
            rest.speed
        )
        facts.push(how, plan)
        if (plan !== null)
            // its own wait is told by when that step comes
            numbers.push(course!.part, course!.next, course!.turn)
    }
    return { numbers, facts }
}

/**
 * The movement of one that waited `was`, after `wait`: the same keyframes,
 * played that much later (or sooner, its own wait cut short). `null` where
 * more is to come.
 */
function after(
    parts: readonly Part[],
    was: number,
    wait: number
): readonly Part[] | null {
    const later = (wait - was) * 1000
    const moved: Part[] = []
    for (const part of parts) {
        const { end, more, timing } = part
        if (more || end / 1000 - was + wait > HORIZON) return null
        moved.push({
            ...part,
            timing: { ...timing, delay: (timing.delay ?? 0) + later },
            end: end + later,
        })
    }
    return moved
}

/** An animation up to `end`, in ms. */
const passage = (
    frames: Keyframe[],
    end: number,
    more: boolean,
    bare: readonly string[] = []
): Part => ({
    frames,
    bare,
    timing: { duration: end, fill: 'both' },
    end,
    more,
    read: { layers: null, templates: [], firsts: [] },
})

function sameNumbers(a: readonly number[], b: readonly number[]): boolean {
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
    return true
}

const sameState = (a: State, b: State): boolean =>
    a.numbers.length === b.numbers.length &&
    sameNumbers(a.numbers, b.numbers) &&
    a.facts.every(
        (x, i) =>
            x === b.facts[i] ||
            // plans that say the same, each made for its own call
            (i > 0 &&
                i % 2 === 0 &&
                samePlan(x as Plan | null, b.facts[i] as Plan | null))
    )

/* ───────────── loops ───────────── */

/**
 * From when an item only repeats itself, and how long a turn is: the browser
 * goes on with it by itself, for ever.
 */
function loopOf(item: Item): readonly [from: number, turn: number] | null {
    let turn = 0
    let first = 0
    for (const lane of item.lanes) {
        const cycle = lane.moving ? lane.plan?.cycle : null
        if (!cycle) continue
        const period = cycle.period / paceOf(lane)
        if (turn === 0) {
            turn = period
            first = (lane.course!.wait + cycle.at - timeOf(lane)) / paceOf(lane)
        } else if (Math.abs(period - turn) > EPSILON) return null
    }
    if (turn === 0) return null
    let from = 0
    for (const lane of item.lanes) {
        if (!lane.moving) continue
        const { plan, course } = lane
        const end = plan?.cycle ? course!.wait + plan.cycle.at : lane.end()
        from = Math.max(from, (end - timeOf(lane)) / paceOf(lane))
    }
    from = first + Math.ceil((from - first) / turn - 1e-6) * turn
    // a spring may take a few turns to repeat itself
    for (let k = 0; k < 4 && from < FAR_HORIZON; k++, from += turn) {
        const start = from
        if (
            item.lanes.every((lane) => {
                const at = timeOf(lane) + start * paceOf(lane)
                const next = at + turn * paceOf(lane)
                return (
                    Math.abs(lane.value(at) - lane.value(next)) <= 1e-6 &&
                    Math.abs(lane.velocity(at) - lane.velocity(next)) <= 1e-3
                )
            })
        )
            return [from, turn]
    }
    return null
}

/** Seconds until an item is over. */
function lengthOf(item: Item): number {
    let longest = 0
    for (const lane of item.lanes)
        if (lane.moving)
            longest = Math.max(
                longest,
                (lane.end() - timeOf(lane)) / paceOf(lane)
            )
    return longest
}

/* ───────────── what draws an item ───────────── */

/** An item as an element drawn with `ani.style` sees it: its own lanes, written another way. */
function viewOf(item: Item, look: Shape): Item {
    return Object.create(item, {
        shape: { value: look, enumerable: true },
    }) as Item
}

/** Works out what draws an item for a binding. */
function bake(
    item: Item,
    render: Render | null,
    index: number,
    phase: number,
    worn: boolean
): readonly Part[] {
    if (render !== null) return passages(item, render, index, phase)
    const wait = waitOf(item)
    const state = stateOf(item, wait, worn)
    for (let i = 0; i < recent.length; i++) {
        const one = recent[i]!
        if (!sameState(one, state)) continue
        const parts =
            one.wait === wait ? one.parts : after(one.parts, one.wait, wait)
        if (parts !== null) return parts
    }
    const parts = passages(item, null, index, 0)
    if (recent.unshift({ ...state, parts, wait }) > RECENT) recent.pop()
    return parts
}

/**
 * Keyframes over `end` ms that stop where the item shows nothing new, and the
 * look it comes to rest with just after: a step smaller than any keyframe may
 * be off. The new length.
 */
function land(frames: Keyframe[], item: Item, end: number): number {
    const last = frames.at(-1)!
    const landed = landedFrame(item)
    let same = true
    for (const name in landed)
        if (name !== 'offset' && landed[name] !== last[name]) same = false
    if (same) {
        frames[frames.length - 1] = landed
        return end
    }
    const longer = end + LANDING
    for (const frame of frames) frame.offset = (frame.offset! * end) / longer
    frames.push(landed)
    return longer
}

/** An item's movement from now: up to its end, or up to where it only repeats itself, and then one turn of that. */
function passages(
    item: Item,
    render: Render | null,
    index: number,
    phase: number
): Part[] {
    const length = lengthOf(item)
    const loop = length === Number.POSITIVE_INFINITY ? loopOf(item) : null
    const parts: Part[] = []
    const most = render === null && item.shape.fitted ? FAR_HORIZON : HORIZON
    // what it draws once it shows nothing new is nothing: it ends there
    const shown =
        render === null && loop === null
            ? Math.min(length, shownLengthOf(item))
            : length
    const until = loop === null ? Math.min(shown, most) : loop[0]
    const launch =
        render === null && loop === null && item.shape.fitted && drawsLinear()
            ? launchOf(item, length)
            : null
    if (launch !== null) {
        const { frames, easing, length } = launch
        // the browser's animation is the whole curve: it is let go at `until`
        const timing: KeyframeEffectOptions = {
            duration: length * 1000,
            fill: 'both',
        }
        if (easing !== null) timing.easing = easing
        parts.push({
            ...passage(frames, launch.until * 1000, false),
            timing,
        })
    } else if (loop === null && !(shown > EPSILON) && length > EPSILON) {
        // all it shows from now on is where it comes to rest
        const last = landedFrame(item)
        parts.push(passage([{ ...last, offset: 0 }, last], STILL, false))
    } else if (until > EPSILON) {
        const frames = framesOf(item, render, index, 0, until, false, phase)
        let end = until * 1000
        // then, at once, as it is when it comes to rest, to the letter
        if (until === shown && shown < length) end = land(frames, item, end)
        parts.push(
            passage(
                frames,
                end,
                // the rest is worked out when it is near
                until < shown && loop === null,
                render === null ? [] : bareOf(frames)
            )
        )
    }
    if (loop !== null) {
        const [from, turn] = loop
        const frames = framesOf(item, render, index, from, from + turn, true)
        parts.push({
            frames,
            bare: render === null ? [] : bareOf(frames),
            timing: {
                duration: turn * 1000,
                delay: from * 1000,
                iterations: Number.POSITIVE_INFINITY,
                fill: from > EPSILON ? 'none' : 'backwards',
            },
            read: { layers: null, templates: [], firsts: [] },
            end: Number.POSITIVE_INFINITY,
            more: false,
        })
    }
    // back to now: what is worked out later starts from here
    for (const lane of item.lanes) if (lane.moving) lane.value(timeOf(lane))
    return parts
}

/** Whether a function of the application draws one of its elements. */
function drawsItself(item: Item): boolean {
    for (let one = item.painter; one !== null; one = one.next)
        if (one.render !== null) return true
    return false
}

/** Whether the browser draws an easing of CSS `linear()`, as the page's `CSS` said last. */
let linear: { readonly of: unknown; readonly is: boolean } | null = null
function drawsLinear(): boolean {
    const css = typeof CSS === 'object' ? CSS : null
    if (linear?.of !== css)
        linear = {
            of: css,
            is:
                css !== null &&
                typeof css.supports === 'function' &&
                css.supports(
                    'animation-timing-function',
                    'linear(0, 0.5 25%, 1)'
                ),
        }
    return linear.is
}

/** Whether the browser's own effects are there to be copied, as the page's `KeyframeEffect` said last: a stand-in may not know how. */
let copies: { readonly of: unknown; readonly is: boolean } | null = null
function canCopy(): boolean {
    if (copies?.of !== KeyframeEffect)
        copies = {
            of: KeyframeEffect,
            is: String(KeyframeEffect).includes('[native code]'),
        }
    return copies.is
}

/**
 * Keyframes in the shape this browser reads faster: WebKit takes them one by
 * one in two thirds of the time it takes for a list a style, and Chromium the
 * other way round.
 */
let apple: boolean | null = null
function readable(frames: Keyframe[]): Keyframe[] | PropertyIndexedKeyframes {
    apple ??= /^Apple/.test(navigator.vendor)
    if (apple) return frames
    const lists: Record<string, unknown[]> = {}
    // each of them has every style
    for (const name in frames[0]!) {
        const list: unknown[] = []
        for (let i = 0; i < frames.length; i++) list.push(frames[i]![name])
        lists[name] = list
    }
    return lists as PropertyIndexedKeyframes
}

/** What every browser moves on a thread of its own, however busy the page is. */
export const ACCELERATED =
    /^(?:transform|opacity|filter|backdropFilter|translate|scale|rotate)$/
/** What some do; one that does takes it by itself only. */
const PAINTED = /^(?:clipPath|backgroundColor)$/

const absent = (frame: Keyframe, name: string): boolean =>
    frame[name] === undefined || frame[name] === ''

/** The styles that some of the keyframes wear and others do not. */
function bareOf(frames: Keyframe[]): string[] {
    const names = new Set<string>()
    for (const frame of frames) for (const name in frame) names.add(name)
    const bare = [...names].filter((name) =>
        frames.some((frame) => absent(frame, name))
    )
    return bare.filter((name) => {
        if (frames.some((frame) => !absent(frame, name))) return true
        for (const frame of frames) delete frame[name]
        return false
    })
}

/** What an element shows of a style with none of its own: what its page gives it. */
function beneath(element: Element, names: readonly string[]): string[] {
    const { style } = element as HTMLElement
    if (typeof getComputedStyle !== 'function') return []
    const kept = names.map((name) => textOf(style, name))
    const wear = (texts: readonly string[] | null) =>
        names.forEach((name, i) => {
            const text = texts?.[i] ?? ''
            if (name.startsWith('--')) style.setProperty(name, text)
            else (style as unknown as Record<string, string>)[name] = text
        })
    wear(null)
    const shown = getComputedStyle(element)
    const texts = names.map((name) => textOf(shown, name))
    wear(kept)
    return texts
}

const textOf = (style: CSSStyleDeclaration, name: string): string =>
    (name.startsWith('--')
        ? style.getPropertyValue(name)
        : (style as unknown as Record<string, string>)[name]) ?? ''

/**
 * Keyframes with every style in each of them. One that is worn only on its way
 * (a clip, a press) is, where it is not, what the page gives the element: a
 * browser would draw a line over the keyframes that lack it.
 */
function dressed(
    frames: Keyframe[],
    names: readonly string[],
    element: Element
): Keyframe[] {
    const bare = beneath(element, names)
    const out = frames.map((frame) => ({ ...frame }))
    names.forEach((name, i) => {
        // a property of the application's own may have no value at all
        const none = bare[i] || (name.startsWith('--') ? 'initial' : '')
        // nobody says what is beneath: as it is nearest
        let near = out.find((frame) => !absent(frame, name))![name]
        for (const frame of out)
            if (absent(frame, name)) frame[name] = none || near
            else near = frame[name]
    })
    return out
}

/** Which animation a style goes into. */
const layerOf = (name: string): number =>
    ACCELERATED.test(name) ? 0 : PAINTED.test(name) ? 1 : 2

/** Whether one thread draws every style of the keyframes, each of which has all of them. */
function alike(frames: Keyframe[]): boolean {
    let kind = -1
    for (const name in frames[0]!) {
        if (name === 'offset' || name === 'easing') continue
        const at = layerOf(name)
        if (kind >= 0 && at !== kind) return false
        kind = at
    }
    return true
}

/**
 * Keyframes apart by what draws them. A browser gives an animation to its
 * other thread only when it can move all of its styles there: one width among
 * them, and the transform beside it is drawn by the page too.
 *
 * `worn`: the element wears its look as it is now, so a style that stands
 * needs no animation. All but `bare`: those it does not wear now, or not then.
 */
function layersOf(
    frames: Keyframe[],
    worn: boolean,
    bare: readonly string[]
): Keyframe[][] {
    // what one thread draws stays together
    if (!worn && alike(frames)) return [frames]
    const names = new Set<string>()
    for (const frame of frames) for (const name in frame) names.add(name)
    names.delete('offset')
    names.delete('easing')
    const moves = [...names].filter(
        (name) =>
            bare.includes(name) ||
            frames.some((frame) => frame[name] !== frames[0]![name])
    )
    const kinds = [...new Set(moves.map(layerOf))]
    if (!worn && kinds.length < 2) return [frames]
    const last = Math.max(...kinds)
    return kinds.map((kind) => {
        const own = worn
            ? moves.filter((name) => layerOf(name) === kind)
            : [...names].filter((name) => {
                  const at = layerOf(name)
                  // one that stands goes along with any
                  return (kinds.includes(at) ? at : last) === kind
              })
        return frames.map(({ offset, easing, ...frame }) => {
            const layer: Keyframe = { offset: offset!, easing: easing! }
            for (const name of own) layer[name] = frame[name]
            return layer
        })
    })
}

/**
 * The animations of an element. A copy of an effect takes its keyframes as
 * they were read, and is given its own delay: every part that plays the same
 * keyframes, later than another or not, has them read once. Keyframes that
 * one part alone plays are one effect, on its element, as they always were.
 */
function animate(element: Element, part: Part, worn: boolean): Animation[] {
    const { read, timing, bare } = part
    // what is beneath is each element's own
    const own = bare.length > 0
    const layers = own
        ? layersOf(dressed(part.frames, bare, element), true, bare)
        : (read.layers ??= layersOf(part.frames, worn, bare))
    const { templates, firsts } = read
    return layers.map((frames, i) => {
        let effect: KeyframeEffect
        let template = templates[i]
        const first = template === undefined ? firsts[i]?.deref() : undefined
        if (own || !canCopy()) {
            effect = new KeyframeEffect(element, readable(frames), timing)
        } else if (template === undefined && first === undefined) {
            effect = new KeyframeEffect(element, readable(frames), timing)
            firsts[i] = new WeakRef(effect)
        } else {
            if (template === undefined) {
                // of no element: the one the first was made for may go
                template = new KeyframeEffect(first!)
                template.target = null
                templates[i] = template
                firsts[i] = undefined
            }
            effect = new KeyframeEffect(template)
            effect.target = element
            const delay = timing.delay ?? 0
            if (template.getTiming().delay !== delay)
                effect.updateTiming({ delay })
        }
        return new Animation(effect, document.timeline)
    })
}

/* ───────────── a stage ───────────── */

/** The stages that draw at the next frame. */
let waiting: BrowserStage[] | null = null
/** What is to happen before they do. */
let before: (() => void) | null = null

function frame(time: number): void {
    const stages = waiting
    if (stages === null) return
    waiting = null
    // taken first: what runs may ask for the frame after this one
    const run = before
    before = null
    run?.()
    // what the page says is read before anything is written
    const unfit = stages.filter(
        (stage) => stage.core.stage === stage && !stage.fits()
    )
    for (const { core } of unfit) core.reclaim()
    for (const stage of stages) stage.frame(time)
}

/**
 * What the frame was asked of: a page given another since asks it again. Both
 * may then call back in one tick; the second draws only what the first asked
 * for, at the same time, which moves nothing.
 */
let askedOf: typeof requestAnimationFrame | null = null

/** Has the next frame ask for the stages that wait. */
function ask(): BrowserStage[] {
    if (waiting === null || askedOf !== requestAnimationFrame) {
        waiting ??= []
        askedOf = requestAnimationFrame
        requestAnimationFrame(frame)
    }
    return waiting
}

/** Runs `fn` before the next frame draws. One at a time. */
export function beforeFrame(fn: () => void): void {
    ask()
    before = fn
}

/**
 * A hand that puts values in place more often than this, in ms, has the item:
 * what else of it moves is drawn frame by frame until the hand rests.
 */
const REST = 50
/** A piece of a long movement is replaced this long before it ends, in seconds. */
const OVERLAP = 0.1
/** The longest a page can set an alarm for. */
const LONGEST = 0x7fff_ffff

export class BrowserStage implements Stage {
    readonly core: Core
    /** Whether its elements wear what does not move, so that only what does is animated. */
    protected readonly worn: boolean = false
    /** Whether one sent somewhere again and again is drawn by hand too, not only one put in place. */
    protected readonly rushed: boolean = true
    /** When its time 0 was, in ms of the page; `null` until the browser says. */
    private zero: number | null = null
    /** Its time when it was last asked, in seconds. */
    private seen = 0
    /** Its time in its first frame, until the browser says when that was. */
    private held = 0
    /** When its first frame was, in ms of the page, while the browser has not said. */
    private played = 0
    /** The animations of its first frame, which the browser gives one start. */
    private timers: Animation[] | null = null
    /** When the motion that waits for its first frame was asked for. */
    private asked: number | null = null
    private queued = false
    private alarm: ReturnType<typeof setTimeout> | undefined
    /** When the alarm wakes it, in seconds of its time. */
    private alarmAt = Number.POSITIVE_INFINITY
    /** Movements drawn piece by piece: when each needs its next one. */
    private readonly pieces = new Map<Item, number>()
    /** When a hand last put a value of an item in place, in ms of the page. */
    private readonly hands = new Map<Item, number>()
    /** When each item was last sent somewhere, in ms of the page, where that may be a hand (`rushed`). */
    private readonly sends = new Map<Item, number>()
    /** Items sent somewhere twice within `REST`: a third time so soon is a hand. */
    private readonly streaks = new Set<Item>()
    /** Items a hand took (`follow`) that no frame has drawn yet: the next one draws them by hand. */
    private readonly taken = new Set<Item>()
    /** Animations it cancelled, which nothing may start again. */
    private readonly dropped = new WeakSet<Drawn>()
    /** What draws each item it drew, until it leaves it. */
    private readonly drawings = new Map<Item, Drawn[]>()

    constructor(core: Core) {
        this.core = core
    }

    passed(): number {
        const now = this.now()
        const passed = now - this.seen
        this.seen = now
        return passed
    }

    private now(): number {
        if (this.zero === null) {
            const start = this.started()
            // it stands until the browser shows its first frame
            if (start === null) return Math.max(this.seen, this.held)
            this.zero = start
            this.timers = null
        }
        return Math.max(this.seen, (performance.now() - this.zero) / 1000)
    }

    /** When its time 0 was, once the browser has shown its first frame. */
    private started(): number | null {
        const { timers } = this
        if (timers === null) return null
        // one that was cancelled is never given a start
        while (timers.length > 0 && timers[0]!.playState === 'idle')
            timers.shift()
        if (timers.length === 0) return performance.now() - this.held * 1000
        const { startTime } = timers[0]!
        return typeof startTime === 'number' ? startTime : null
    }

    draw(): void {
        const { core } = this
        const stands = this.zero === null && this.timers === null
        /** Something is to be drawn again; something goes on as it was. */
        let shown = false
        let goesOn = core.runs.some((run) => run.at > 0)
        for (const item of core.items) {
            if (item.moving === 0) continue
            if (!item.changed) goesOn = true
            else if (item.painter !== null) shown = true
            // nobody sees it
            else item.changed = 0
        }
        if (shown && (stands || !goesOn)) {
            // nothing holds its time any more: it stands until the first frame
            if (!stands) this.rest()
            this.asked ??= core.origin ?? performance.now()
        } else if (!shown && stands) {
            // it only counts
            this.asked = null
            this.zero = performance.now() - this.seen * 1000
        }
        core.origin = null
        if (shown) this.queue()
        else this.arm()
    }

    private queue(): void {
        if (this.queued) return
        this.queued = true
        ask().push(this)
    }

    /** Whether the page leaves what it is about to draw to it. */
    fits(): boolean {
        return true
    }

    /** Draws what changed. */
    frame(time: number): void {
        this.queued = false
        const { core, worn } = this
        // the clock has it again
        if (core.stage !== this) return
        core.sync()
        if (core.runs.length === 0) return
        const fresh = this.zero === null && this.timers === null
        // the browser has not said yet when the others started: a hand does not wait for it
        if (this.zero === null && !fresh) {
            if (!this.startNow(time)) return this.queue()
            core.sync()
        }
        core.sort()
        core.shown = true
        // work after a call does not eat its motion: a first frame advances by one at most
        const held = fresh
            ? Math.min(Math.max(0, time - this.asked!), 1000 / 60)
            : 0
        /** What a hand has, drawn once the rest is baked. */
        const hand: Item[] = []
        const started: Animation[] = []
        const ends: number[] = []
        let source: Item | null = null
        let render: Render | null = null
        let drawn: Shape | null = null
        let parts: readonly Part[] = []
        for (const item of core.items) {
            const from = item.lead ?? item
            if (this.inHand(item, time)) {
                if (from.moving > 0) hand.push(from)
                continue
            }
            if (!item.changed) continue
            this.leave(item)
            item.changed = 0
            if (from.moving === 0) continue
            // what an application draws may wear a style at rest only, or change with no number
            if ((worn && item.lead === null) || drawsItself(item))
                core.show(from)
            for (
                let painter = item.painter;
                painter !== null;
                painter = painter.next
            ) {
                const { target, render: own, index, look } = painter
                try {
                    if (
                        source !== from ||
                        render !== own ||
                        drawn !== look ||
                        (own !== null && own.length !== 1)
                    )
                        parts = bake(
                            look === null ? from : viewOf(from, look),
                            own,
                            index,
                            (held / 1000) % (1 / 120),
                            worn
                        )
                    source = from
                    render = own
                    drawn = look
                    let drawing = this.drawings.get(item)
                    if (drawing === undefined)
                        this.drawings.set(item, (drawing = []))
                    for (const part of parts) {
                        for (const animation of animate(
                            target as unknown as Element,
                            part,
                            worn || own !== null
                        )) {
                            drawing.push(animation)
                            started.push(animation)
                            ends.push(part.end)
                        }
                        if (part.more)
                            this.pieces.set(
                                item,
                                this.seen + part.end / 1000 - OVERLAP
                            )
                    }
                } catch (error) {
                    source = null
                    report(error)
                }
            }
        }
        if (fresh && hand.length > 0) {
            // a hand draws as of now: what was baked starts from the same moment,
            // and the time of its start is known at once (nothing waits for it)
            this.held = held / 1000
            if (held > 0) core.sync()
            this.begin(started, ends, held, time)
        } else if (fresh) this.play(started, ends, held, time)
        else
            for (const animation of started)
                animation.startTime = this.zero! + this.seen * 1000
        for (const item of hand) core.show(item)
        this.arm(hand.length > 0)
    }

    /**
     * Whether a hand has an item: one put in place, or sent somewhere (where
     * `rushed`), again sooner than `REST` after the last time. What it moves would be worked out
     * anew for every frame it touches, and never be a frame old: it is drawn as
     * the clock would, and the browser has it back once the hand rests.
     */
    private inHand(item: Item, time: number): boolean {
        const { hands } = this
        // taken: by hand from its first frame, however late that comes
        if (this.taken.delete(item) && item.changed === 2 && item.moving > 0) {
            hands.set(item, time)
            this.leave(item)
            item.changed = 0
            this.queue()
            return true
        }
        const last = hands.get(item)
        if (item.changed) {
            if (
                item.moving === 0 ||
                (item.changed < 2 && !this.rushes(item, time))
            ) {
                hands.delete(item)
                return false
            }
            hands.set(item, time)
            // sent somewhere again so soon: a hand, from this frame on
            if (
                item.changed === 2 &&
                (last === undefined || time - last > REST)
            )
                return false
            this.leave(item)
            item.changed = 0
        } else {
            // the first time it was handed to the browser as it is
            if (last === undefined || this.drawings.has(item)) return false
            if (time - last > REST) {
                hands.delete(item)
                item.changed = 1
                return false
            }
        }
        this.queue()
        return true
    }

    take(item: Item): void {
        this.taken.add(item)
    }

    /**
     * Whether an item sent somewhere now is one a hand sends, where that is a
     * hand (`rushed`): the last two times were each sooner than `REST` after
     * the one before. Twice alone is baked twice, as it was. Whatever changes
     * where it goes counts: a send, and a bind, a seek or a play too.
     */
    private rushes(item: Item, time: number): boolean {
        if (!this.rushed) return false
        const { sends, streaks } = this
        const soon = this.soon(item, time)
        sends.set(item, time)
        if (!soon) {
            streaks.delete(item)
            return false
        }
        if (streaks.has(item)) return true
        streaks.add(item)
        return false
    }

    /** Whether it was sent somewhere sooner than `REST` before `time`. */
    private soon(item: Item, time: number): boolean {
        const last = this.sends.get(item)
        return last !== undefined && time - last <= REST
    }

    /**
     * Where a hand has an item while the browser has not said when the first
     * frame's animations started: they start when that frame was, said now.
     */
    private startNow(time: number): boolean {
        const { core, timers } = this
        if (
            timers === null ||
            !core.items.some((item) => this.drawsByHand(item, time))
        )
            return false
        this.zero = this.played - this.held * 1000
        for (const animation of timers)
            if (animation.playState !== 'idle') animation.startTime = this.zero
        this.timers = null
        return true
    }

    /** Whether this frame draws the item by hand: `inHand` without its changes. */
    private drawsByHand(item: Item, time: number): boolean {
        if (item.moving === 0) return false
        if (this.taken.has(item)) return item.changed === 2
        if (item.changed === 1)
            return (
                this.rushed && this.streaks.has(item) && this.soon(item, time)
            )
        const last = this.hands.get(item)
        if (last === undefined || time - last > REST) return false
        return item.changed === 2 || !this.drawings.has(item)
    }

    /** The first frame, where a hand draws: what was baked starts at `time - held`, said at once. */
    private begin(
        started: readonly Animation[],
        ends: readonly number[],
        held: number,
        time: number
    ): void {
        this.asked = null
        this.timers = null
        this.zero = time - held
        for (let i = 0; i < started.length; i++) {
            const animation = started[i]!
            // one landed meanwhile (it ended within `held`) stays cancelled
            if (this.dropped.has(animation)) continue
            // one that is over by now would start again
            if (held >= ends[i]!) {
                animation.currentTime = held
                animation.pause()
            } else animation.startTime = this.zero
        }
    }

    /** The first frame of all it draws. */
    private play(
        started: readonly Animation[],
        ends: readonly number[],
        held: number,
        time: number
    ): void {
        this.played = time
        this.asked = null
        const timers: Animation[] = []
        for (let i = 0; i < started.length; i++) {
            const animation = started[i]!
            animation.currentTime = held
            // one that is over by now would start again
            if (held >= ends[i]!) animation.pause()
            else {
                animation.play()
                timers.push(animation)
            }
        }
        this.timers = timers
        this.held = held / 1000
    }

    /**
     * Wakes when the next timeline is over, or a piece has to follow another.
     * One set for sooner stays: waking early costs a look, and a hand that
     * sends it somewhere every frame would set one every frame. Where a hand
     * draws (`soon`), the next frame looks anyway: how long each timeline
     * still is, worked out anew for every aim, is looked at only once the
     * hand has rested, and no later, though no frame comes.
     */
    private arm(soon = false): void {
        if (soon) {
            // no later than that: a piece of another goes on, and a page that
            // is hidden lands what ends
            const at = this.seen + REST / 1000
            if (this.alarmAt <= at) return
            clearTimeout(this.alarm)
            this.alarmAt = at
            this.alarm = setTimeout(this.wake, REST)
            return
        }
        let next = Number.POSITIVE_INFINITY
        for (const run of this.core.runs) next = Math.min(next, run.remains)
        for (const at of this.pieces.values())
            next = Math.min(next, at - this.seen)
        // asked, its time starts where the browser's did
        const since = this.now() - this.seen
        const at = this.seen + next
        if (at >= this.alarmAt) return
        clearTimeout(this.alarm)
        this.alarmAt = at
        if (next === Number.POSITIVE_INFINITY) return
        this.alarm = setTimeout(
            this.wake,
            Math.min(LONGEST, Math.max(0, (next - since) * 1000))
        )
    }

    private readonly wake = (): void => {
        this.alarmAt = Number.POSITIVE_INFINITY
        // the clock has it again
        if (this.core.stage !== this) return
        this.core.sync()
        if (this.core.runs.length === 0) return
        let due = false
        for (const [item, at] of this.pieces)
            if (this.seen >= at) {
                this.pieces.delete(item)
                item.changed = 1
                due = true
            }
        if (due) this.queue()
        // the others go on, and end, though no frame may come: the page may be hidden
        this.arm()
    }

    private leave(item: Item): void {
        this.taken.delete(item)
        item.changed = item.moving > 0 ? 1 : 0
        this.pieces.delete(item)
        if (item.moving === 0) {
            this.hands.delete(item)
            this.sends.delete(item)
            this.streaks.delete(item)
        }
        const drawn = this.drawings.get(item)
        if (drawn === undefined) return
        this.drawings.delete(item)
        for (const animation of drawn) {
            animation.cancel()
            this.dropped.add(animation)
        }
    }

    land(item: Item): void {
        this.leave(item)
        if (item.twins !== null) for (const twin of item.twins) this.leave(twin)
    }

    looksLike(
        before: Said,
        now: Said,
        count: number,
        same: (a: unknown, b: unknown) => boolean
    ): boolean {
        const { core } = this
        const views = viewsOf(core, count)
        return same(draw(before, views, same), draw(now, views, same))
    }

    rest(): void {
        clearTimeout(this.alarm)
        this.alarmAt = Number.POSITIVE_INFINITY
        this.zero = null
        this.timers = null
        this.asked = null
        this.seen = 0
        this.held = 0
    }
}

/** The browser draws: a motion goes on while the page is busy. */
export const browser: Engine = /*@__PURE__*/ staged()

function staged(): Engine {
    const staging: Staging = {
        stage: (core) => new BrowserStage(core),
        chooser: null,
    }
    return staging as unknown as Engine
}
