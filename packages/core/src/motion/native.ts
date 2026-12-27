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
import type { Item } from './shape'
import { framesOf, paceOf, timeOf } from './trace'
import { draw, viewsOf } from './views'

/** How much of a movement is worked out at once, in seconds: sampled, and fitted. */
const HORIZON = 10
const FAR_HORIZON = 60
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
    /** The same, read by the browser already. */
    template: KeyframeEffect | null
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
function stateOf(item: Item, wait: number): State {
    const { shape, lanes } = item
    const numbers = item.block.slice(0, wait > 0 ? shape.count : undefined)
    const facts: unknown[] = [shape]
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

/** The movement of one that waited `was`, after `wait`; `null` where more is to come. */
function after(
    [part]: readonly Part[],
    was: number,
    wait: number
): readonly Part[] | null {
    const { frames, end, more } = part!
    const until = end / 1000
    const over = until - was + wait
    if (more || over > HORIZON) return null
    const later = frames.map((frame) => ({
        ...frame,
        // the first stands at 0, from where it waits
        offset: frame.offset! && (frame.offset! * until - was + wait) / over,
    }))
    return [passage(later, over * 1000, more)]
}

/** An animation up to `end`, in ms. */
const passage = (frames: Keyframe[], end: number, more: boolean): Part => ({
    frames,
    timing: { duration: end, fill: 'both' },
    end,
    more,
    template: null,
})

const sameState = (a: State, b: State): boolean =>
    a.numbers.length === b.numbers.length &&
    a.numbers.every((x, i) => x === b.numbers[i]) &&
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

/** Works out what draws an item for a binding. */
function bake(
    item: Item,
    render: Render | null,
    index: number
): readonly Part[] {
    if (render !== null) return passages(item, render, index)
    const wait = waitOf(item)
    const state = stateOf(item, wait)
    for (let i = 0; i < recent.length; i++) {
        const one = recent[i]!
        if (!sameState(one, state)) continue
        const parts =
            one.wait === wait ? one.parts : after(one.parts, one.wait, wait)
        if (parts !== null) return parts
    }
    const parts = passages(item, null, index)
    if (recent.unshift({ ...state, parts, wait }) > RECENT) recent.pop()
    return parts
}

/** An item's movement from now: up to its end, or up to where it only repeats itself, and then one turn of that. */
function passages(item: Item, render: Render | null, index: number): Part[] {
    const length = lengthOf(item)
    const loop = length === Number.POSITIVE_INFINITY ? loopOf(item) : null
    const parts: Part[] = []
    const most = render === null && item.shape.fitted ? FAR_HORIZON : HORIZON
    const until = loop === null ? Math.min(length, most) : loop[0]
    if (until > EPSILON)
        parts.push(
            passage(
                framesOf(item, render, index, 0, until, false),
                until * 1000,
                // the rest is worked out when it is near
                until < length && loop === null
            )
        )
    if (loop !== null) {
        const [from, turn] = loop
        parts.push({
            frames: framesOf(item, render, index, from, from + turn, true),
            timing: {
                duration: turn * 1000,
                delay: from * 1000,
                iterations: Number.POSITIVE_INFINITY,
                fill: from > EPSILON ? 'none' : 'backwards',
            },
            template: null,
            end: Number.POSITIVE_INFINITY,
            more: false,
        })
    }
    // back to now: what is worked out later starts from here
    for (const lane of item.lanes) if (lane.moving) lane.value(timeOf(lane))
    return parts
}

let copies: boolean | null = null
/** Whether the browser's own effects are there to be copied: a stand-in may not know how. */
const canCopy = (): boolean => {
    copies ??= String(KeyframeEffect).includes('[native code]')
    return copies
}

/**
 * Keyframes in the shape this browser reads faster: WebKit takes them one by
 * one in two thirds of the time it takes for a list a style, and Chromium the
 * other way round.
 */
function readable(frames: Keyframe[]): Keyframe[] | PropertyIndexedKeyframes {
    if (/^Apple/.test(navigator.vendor)) return frames
    const names = Object.keys(frames[0]!)
    const lists: Record<string, unknown[]> = {}
    for (const name of names) lists[name] = []
    for (const frame of frames) {
        // a style an application draws may come and go
        if (Object.keys(frame).length !== names.length) return frames
        for (const name of names) {
            if (!(name in frame)) return frames
            lists[name]!.push(frame[name])
        }
    }
    return lists as PropertyIndexedKeyframes
}

/** An animation of an element. A copy of an effect takes its keyframes as they were read. */
function animate(element: Element, part: Part): Animation {
    let effect: KeyframeEffect
    if (canCopy()) {
        part.template ??= new KeyframeEffect(
            null,
            readable(part.frames),
            part.timing
        )
        effect = new KeyframeEffect(part.template)
        effect.target = element
    } else
        effect = new KeyframeEffect(element, readable(part.frames), part.timing)
    return new Animation(effect, document.timeline)
}

/* ───────────── a stage ───────────── */

/** The stages that draw at the next frame. */
let waiting: BrowserStage[] | null = null

function frame(time: number): void {
    const stages = waiting!
    waiting = null
    for (const stage of stages) stage.frame(time)
}

/** A piece of a long movement is replaced this long before it ends, in seconds. */
const OVERLAP = 0.1
/** The longest a page can set an alarm for. */
const LONGEST = 0x7fff_ffff

class BrowserStage implements Stage {
    private readonly core: Core
    /** When its time 0 was, in ms of the page; `null` until the browser says. */
    private zero: number | null = null
    /** Its time when it was last asked, in seconds. */
    private seen = 0
    /** Its time in its first frame, until the browser says when that was. */
    private held = 0
    /** The animations of its first frame, which the browser gives one start. */
    private timers: Animation[] | null = null
    /** When the motion that waits for its first frame was asked for. */
    private asked: number | null = null
    private queued = false
    private alarm: ReturnType<typeof setTimeout> | undefined
    /** Movements drawn piece by piece: when each needs its next one. */
    private readonly pieces = new Map<Item, number>()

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
            else if (item.painters.length > 0) shown = true
            // nobody sees it
            else item.changed = false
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
        if (waiting === null) {
            waiting = []
            requestAnimationFrame(frame)
        }
        waiting.push(this)
    }

    /** Draws what changed. */
    frame(time: number): void {
        this.queued = false
        const { core } = this
        core.sync()
        if (core.runs.length === 0) return
        const fresh = this.zero === null && this.timers === null
        // the browser has not said yet when the others started
        if (this.zero === null && !fresh) return this.queue()
        core.sort()
        const started: Animation[] = []
        const ends: number[] = []
        let source: Item | null = null
        let render: Render | null = null
        let parts: readonly Part[] = []
        for (const item of core.items) {
            if (!item.changed) continue
            this.leave(item)
            item.changed = false
            const from = item.lead ?? item
            if (from.moving === 0) continue
            for (const { target, render: own, index } of item.painters)
                try {
                    if (
                        source !== from ||
                        render !== own ||
                        (own !== null && own.length !== 1)
                    )
                        parts = bake(from, own, index)
                    source = from
                    render = own
                    for (const part of parts) {
                        const animation = animate(
                            target as unknown as Element,
                            part
                        )
                        item.drawn ??= []
                        item.drawn.push(animation)
                        started.push(animation)
                        ends.push(part.end)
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
        if (fresh) this.play(started, ends, time)
        else
            for (const animation of started)
                animation.startTime = this.zero! + this.seen * 1000
        this.arm()
    }

    /** The first frame of all it draws. */
    private play(
        started: readonly Animation[],
        ends: readonly number[],
        time: number
    ): void {
        const asked = this.asked!
        this.asked = null
        // work after a call does not eat its motion: a first frame advances by one at most
        const held = Math.min(Math.max(0, time - asked), 1000 / 60)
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

    /** Wakes when the next timeline is over, or a piece has to follow another. */
    private arm(): void {
        clearTimeout(this.alarm)
        let next = Number.POSITIVE_INFINITY
        for (const run of this.core.runs) next = Math.min(next, run.remains)
        for (const at of this.pieces.values())
            next = Math.min(next, at - this.seen)
        if (next === Number.POSITIVE_INFINITY) return
        const since = this.now() - this.seen
        this.alarm = setTimeout(
            this.wake,
            Math.min(LONGEST, Math.max(0, (next - since) * 1000))
        )
    }

    private readonly wake = (): void => {
        this.core.sync()
        if (this.core.runs.length === 0) return
        let due = false
        for (const [item, at] of this.pieces)
            if (this.seen >= at) {
                this.pieces.delete(item)
                item.changed = true
                due = true
            }
        if (due) this.queue()
        // the others go on, and end, though no frame may come: the page may be hidden
        this.arm()
    }

    private leave(item: Item): void {
        item.changed = item.moving > 0
        this.pieces.delete(item)
        const { drawn } = item
        if (drawn === null) return
        item.drawn = null
        for (const animation of drawn) animation.cancel()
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
    const staging: Staging = { stage: (core) => new BrowserStage(core) }
    return staging as unknown as Engine
}
