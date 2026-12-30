/**
 * An item's movement as keyframes: the browser's own easings where they draw
 * it, and elsewhere as few cubics as stay within `limitOf` of it. What cannot
 * be told from numbers (styles an application draws, a color) is sampled.
 */
import { BASIS, BE1, BE2, BU, BW, type DampingRegime } from '~/physics/regime'
import { decimal } from '~/style/decimal'
import { camel, cssOf } from '~/style/keys'
import { AT, DUE, ENDS, EPSILON, type Lane, RATE, TO, V0, X0 } from './lane'
import { type Render, textsOf } from './look'
import type { Item, Shape } from './shape'

/** Seconds between two samples of a movement no curve is fitted to. */
const SAMPLE = 1 / 120
/** The shortest curve that is looked for, in seconds: anything shorter is drawn straight. */
const SHORTEST = 1 / 9600
/** Just before an instant: a step that comes then has not come yet. */
const BEFORE = 1e-7

/** How far a drawn number may be from the real one, in its own unit. */
const limitOf = (close: string, name: string): number =>
    close.startsWith('px')
        ? 0.1
        : close.startsWith('deg')
          ? 0.01
          : name === 'opacity'
            ? 0.001
            : 0.0001

/** A lane that does not move stands at one time of its timeline. */
export const timeOf = (lane: Lane): number => lane.run?.at ?? 0
export const paceOf = (lane: Lane): number => (lane.moving ? lane.run!.pace : 0)

/** A plan is walked, but for one that is at its end for good. */
const planned = (lane: Lane, t: number): boolean =>
    lane.plan !== null && t !== Number.POSITIVE_INFINITY

/** The value a lane arrives with at `t`, before a step that takes it then. */
function arrivalAt(lane: Lane, t: number): number {
    if (planned(lane, t)) lane.walk(t - 10 * EPSILON)
    return lane.read(t)
}

/** The next instant after `t` at which another step takes a lane, or its leg is over. */
function turnAfter(lane: Lane, t: number): number {
    if (planned(lane, t)) lane.walk(t)
    const due = lane.block[lane.base + DUE]!
    const ends = lane.settles()
    return ends > t + EPSILON ? Math.min(due, ends) : due
}

/**
 * The browser's easing that draws a lane over `[from, until]`, up to its next
 * turn. `''`: it stands still, `null`: there is none.
 */
function easingOver(lane: Lane, from: number, until: number): string | null {
    if (planned(lane, from)) lane.walk(from)
    const { block, base, how } = lane
    if (how === null || lane.over(from)) return ''
    const { css } = how
    if (css === 'linear') return css
    return css !== null &&
        Math.abs(block[base + AT]! - from) <= EPSILON &&
        Math.abs(block[base + ENDS]! - until) <= EPSILON
        ? css
        : null
}

/**
 * Keyframes over `[from, until]`, in seconds from now. `turn`: they are drawn
 * over and over, so the last instant is the one before the next turn.
 *
 * `phase`: when the first of the frames to come is, which samples are drawn
 * for: what a page shows then is what was asked for that time, not between.
 *
 * It walks the item's movement from one step to the next. Between two of them
 * every lane is on one leg.
 */
export function framesOf(
    item: Item,
    render: Render | null,
    index: number,
    from: number,
    until: number,
    turn: boolean,
    phase = 0
): Keyframe[] {
    const { shape, lanes } = item
    const { declarations, count } = shape
    /** Whether curves may be fitted; else it is sampled. */
    const fitted = render === null && shape.fitted
    if (bounds === null || bounds[0] !== shape) bounds = boundsOf(shape)
    const [, limits, most] = bounds
    /** `null` where the browser takes every number. */
    const least = fitted ? bounds[3] : null
    const starts = lanes.map(timeOf)
    const paces = lanes.map(paceOf)
    const frames: Keyframe[] = []

    /** The values where a curve starts, where it ends, and between. */
    const a = lanes.map(() => 0)
    const b = a.slice()
    const real = a.slice()
    /** Where a curve starts as the browser takes it, and how far it goes. */
    const starting = a.slice()
    const going = a.slice()
    /** The speeds where a curve starts, and where it ends. */
    const va = a.slice()
    const vb = a.slice()
    /** The lanes that go somewhere up to the next turn; the others stand. */
    let live: number[] = []
    /**
     * The spring all of `live` are on, from one instant: where it is at a time
     * is worked out once for them. `null`: each is read by itself.
     */
    let spring: DampingRegime | null = null
    /** What each of `live` puts in that: its `x0`, its `v0 + alpha * x0`, and where it goes. */
    let sways: number[] = []
    let drifts: number[] = []
    let goals: number[] = []
    /** When it set off, and the time of its lanes: they share both. */
    let origin = 0
    let pass = 1
    let zero = 0
    let speed = 1
    /** Whether the browser takes any number each of `live` may have. */
    let free: boolean[] = []

    /** What time it is for a lane at `t`. */
    const timeAt = (i: number, t: number): number => starts[i]! + t * paces[i]!

    /** A number as the browser takes it: an opacity ends at 1, a width at 0. */
    const clamp = (x: number, i: number): number =>
        least === null || least[i] === -Infinity
            ? x
            : Math.min(most[i]!, Math.max(least[i]!, x))
    const outside = (x: number, i: number): boolean => clamp(x, i) !== x

    /** The values it arrives with at `t`, before a step that comes then. */
    const ends = (t: number, out: number[]): void => {
        for (let i = 0; i < count; i++) {
            const lane = lanes[i]!
            const at = timeAt(i, t)
            out[i] = lane.moving ? arrivalAt(lane, at) : lane.value(at)
        }
    }

    /** Finds which lanes go somewhere from `t` to the next turn. */
    const legs = (t: number): void => {
        live = []
        for (let i = 0; i < count; i++) {
            const lane = lanes[i]!
            if (lane.moving && lane.how !== null && !lane.over(timeAt(i, t)))
                live.push(i)
        }
        const first = lanes[live[0] ?? 0]!
        spring = first.how && first.how.spring
        if (
            spring !== null &&
            (live.length === 0 ||
                // one that creeps in is the sum of two
                spring.slowRate !== spring.alpha ||
                live.some((i) => {
                    const { block, base, how, run } = lanes[i]!
                    return (
                        run !== first.run ||
                        how!.spring !== spring ||
                        block[base + AT] !== first.block[first.base + AT] ||
                        block[base + RATE] !== first.block[first.base + RATE]
                    )
                }))
        )
            spring = null
        free = live.map((i) => least === null || least[i] === -Infinity)
        if (spring === null) return
        const { alpha } = spring
        const { block, base } = first
        origin = block[base + AT]!
        pass = block[base + RATE]!
        zero = starts[live[0]!]!
        speed = paces[live[0]!]!
        sways = []
        drifts = []
        goals = []
        for (const i of live) {
            const lane = lanes[i]!
            const x0 = lane.block[lane.base + X0]!
            sways.push(x0)
            drifts.push(lane.block[lane.base + V0]! + alpha * x0)
            goals.push(lane.block[lane.base + TO]!)
        }
    }

    /** Where `live` are at `t`, between two turns, or how fast: as each lane says it. */
    const reads = (t: number, out: number[], fast: boolean): void => {
        const all = live
        const joint = spring
        for (let k = 0; k < all.length; k++) {
            const i = all[k]!
            const lane = lanes[i]!
            const at = timeAt(i, t)
            if (joint === null) {
                out[i] = fast ? lane.velocity(at) * paces[i]! : lane.read(at)
                continue
            }
            const { block, base } = lane
            const rate = block[base + RATE]!
            if (k === 0) joint.position((at - block[base + AT]!) * rate, 0, 0)
            const { alpha, omega2 } = joint
            const x0 = block[base + X0]!
            const v0 = block[base + V0]!
            const x = fast ? v0 : x0
            const v = fast ? -omega2 * x0 - 2 * alpha * v0 : v0
            const now =
                (x * BASIS[BU]! + (v + alpha * x) * BASIS[BW]!) *
                BASIS[BE1]! *
                BASIS[BE2]!
            out[i] = fast ? now * rate * paces[i]! : block[base + TO]! + now
        }
    }

    /** A keyframe at `t`, with the values of `a`. */
    const key = (t: number, easing: string): void => {
        const frame: Keyframe = {
            offset: Math.min(1, Math.max(0, (t - from) / (until - from))),
            easing,
        }
        if (render === null) {
            const texts = textsOf(
                declarations,
                least === null ? a : a.map(clamp)
            )
            for (let i = 0; i < texts.length; i++)
                frame[declarations[i]!.name] = texts[i]!
        } else {
            const style = render(
                item.record((slot) => a[slot]!),
                index
            )
            for (const name in style) {
                const said = style[name]
                // the name Web Animations knows a style by
                if (said !== undefined) frame[camel(name)] = cssOf(name, said)
            }
        }
        frames.push(frame)
    }

    /** The next sample, counting from the frame at `phase`. */
    let beat = 0
    const timeOfBeat = (): number => from + phase + beat * SAMPLE
    /**
     * Draws `[t, next]` straight from sample to sample. They keep one beat,
     * the frames', whatever turns come between: an application may well draw
     * something else at the very instant one lane turns, and no frame is then.
     * Where nothing moves (`stands`) the first and the last of them do.
     */
    const samples = (t: number, next: number, stands: boolean): void => {
        legs(t)
        if (stands) {
            const last = Math.ceil((next - EPSILON - from - phase) / SAMPLE) - 1
            if (timeOfBeat() < next - EPSILON) {
                key(timeOfBeat(), 'linear')
                if (last > beat) {
                    beat = last
                    key(timeOfBeat(), 'linear')
                }
                beat++
            }
            return
        }
        for (; timeOfBeat() < next - EPSILON; beat++) {
            reads(timeOfBeat(), a, false)
            key(timeOfBeat(), 'linear')
        }
        ends(next, a)
    }

    /**
     * One progress for every number of the item over `[t, next]`: the cubic
     * with the ends and end speeds of the number that goes furthest.
     */
    const near = (t: number, next: number): string | null => {
        const all = live
        const joint = spring
        const span = next - t
        let lead = -1
        let reach = 0
        for (let k = 0; k < all.length; k++) {
            const i = all[k]!
            starting[i] = clamp(a[i]!, i)
            going[i] = clamp(b[i]!, i) - starting[i]!
            const far = Math.abs(going[i]!) / limits[i]!
            if (far > reach) {
                reach = far
                lead = i
            }
        }
        const go = lead < 0 ? 1 : b[lead]! - a[lead]!
        // even where nothing goes anywhere: it may do so in between
        const y1 = lead < 0 ? 1 / 3 : (va[lead]! * span) / (3 * go)
        const y2 = lead < 0 ? 2 / 3 : 1 - (vb[lead]! * span) / (3 * go)
        // it turns around in between: a progress of a few times its way only
        if (!(Math.abs(y1) < 50 && Math.abs(y2) < 50)) return null
        const probes = Math.max(PROBES, Math.ceil(span / PROBE))
        for (let k = 0; k < probes; k++) {
            const u = probeAt(k, probes)
            const v = 1 - u
            const p = 3 * u * v * (v * y1 + u * y2) + u * u * u
            const time = t + u * span
            if (joint === null) {
                reads(time, real, false)
                for (const i of all) {
                    const drawn = starting[i]! + going[i]! * p
                    const off = clamp(drawn, i) - clamp(real[i]!, i)
                    if (!(Math.abs(off) <= limits[i]!)) return null
                }
                continue
            }
            joint.position((zero + time * speed - origin) * pass, 0, 0)
            const bu = BASIS[BU]!
            const bw = BASIS[BW]!
            const e1 = BASIS[BE1]!
            const e2 = BASIS[BE2]!
            for (let n = 0; n < all.length; n++) {
                const i = all[n]!
                const now =
                    goals[n]! + (sways[n]! * bu + drifts[n]! * bw) * e1 * e2
                const drawn = starting[i]! + going[i]! * p
                const off = free[n]
                    ? drawn - now
                    : clamp(drawn, i) - clamp(now, i)
                if (!(Math.abs(off) <= limits[i]!)) return null
            }
        }
        if (lead < 0) return 'linear'
        return `cubic-bezier(.333333,${decimal(round(y1))},.666667,${decimal(round(y2))})`
    }

    /** Draws `[t, last]` with as few curves as keep near enough, from `a`. */
    const curves = (t: number, last: number): void => {
        let step = last - t
        legs(t)
        reads(t, va, true)
        while (t < last - EPSILON) {
            step = Math.min(step, last - t)
            let easing: string | null = null
            for (;;) {
                const end = t + step >= last - EPSILON
                const next = end ? last : t + step
                if (end) ends(next, b)
                else reads(next, b, false)
                reads(next - BEFORE, vb, true)
                easing = near(t, next)
                if (easing !== null || step <= SHORTEST) break
                step = Math.max(SHORTEST, step * 0.6)
            }
            key(t, easing ?? 'linear')
            t = Math.min(last, t + step)
            for (const i of live) {
                a[i] = b[i]!
                va[i] = vb[i]!
            }
            step *= 1.6
        }
    }

    for (let i = 0; i < count; i++) a[i] = lanes[i]!.value(timeAt(i, from))
    let t = from
    // before the first of the frames
    if (!fitted && phase > EPSILON) key(t, 'linear')
    while (t < until - EPSILON) {
        // the next instant at which some lane goes another way
        let next = until
        for (let i = 0; i < count; i++) {
            const turns = turnAfter(lanes[i]!, timeAt(i, t))
            const time = (turns - starts[i]!) / paces[i]!
            if (time > t + EPSILON && time < next) next = time
        }
        // the browser's own easing that draws all of it exactly, if one does; '' when nothing moves
        let easing: string | null = ''
        for (let i = 0; i < count && easing !== null; i++) {
            const own = easingOver(lanes[i]!, timeAt(i, t), timeAt(i, next))
            // at rest it goes along with any
            if (own !== '')
                easing = easing === '' || easing === own ? own : null
        }
        // between numbers the browser does not take, its easing goes elsewhere
        if (easing !== '' && least !== null) {
            ends(next, b)
            if (a.some(outside) || b.some(outside)) easing = null
        }
        if (!fitted) samples(t, next, easing === '')
        else if (easing !== null) {
            key(t, easing || 'linear')
            ends(next, a)
        } else curves(t, next)
        t = next
        if (turn && t >= until - EPSILON) break
        // a step at this very instant is drawn as the jump it is
        let jumps = false
        for (let i = 0; i < count; i++) {
            b[i] = lanes[i]!.value(timeAt(i, t))
            if (Math.abs(a[i]! - b[i]!) > limits[i]!) jumps = true
        }
        if (jumps) key(t, 'linear')
        for (let i = 0; i < count; i++) a[i] = b[i]!
        if (jumps && !fitted) key(t, 'linear')
    }
    key(until, 'linear')
    return frames
}

/** Lengths CSS takes from 0 on. */
const UPWARD =
    /^(?:min|max)?(?:width|height|inlineSize|blockSize)$|^padding|^(?:border|outline|columnRule).*Width$|Radius$|^(?:font|perspective$|flex|strokeWidth|lineHeight)|gap$|Basis$/i

/**
 * What the browser and the eye take of each number of a shape: how far it may
 * be drawn from the real one, and up from where to where the browser takes it
 * (`least` is `null` where it takes any).
 */
type Bounds = readonly [
    shape: Shape,
    limits: readonly number[],
    most: readonly number[],
    least: readonly number[] | null,
]

/** Those of the shape drawn last: the items of a page mostly share one. */
let bounds: Bounds | null = null

function boundsOf(shape: Shape): Bounds {
    const { declarations, count } = shape
    const limits = new Array<number>(count).fill(0.0001)
    const most = new Array<number>(count).fill(Number.POSITIVE_INFINITY)
    let least: number[] | null = null
    for (const { name, parts } of declarations) {
        // an integer is drawn as the nearest one
        for (const { lane, close, steps } of parts)
            limits[lane] = steps === 1 ? 0.5 : limitOf(close, name)
        const opaque = name === 'opacity'
        if (!opaque && !UPWARD.test(name)) continue
        least ??= new Array<number>(count).fill(-Number.POSITIVE_INFINITY)
        least[parts[0]!.lane] = 0
        if (opaque) most[parts[0]!.lane] = 1
    }
    return [shape, limits, most, least]
}

/** How often a fitted curve is held against the movement: at least so many times, and so many seconds apart. */
const PROBES = 5
const PROBE = 1 / 60
/** Where, from 0 to 1. The middle first: it is most often wrong there. */
const probeAt = (k: number, probes: number): number => {
    const middle = probes >> 1
    return (((k + middle) % probes) + 0.5) / probes
}

const round = (y: number): number => Math.round(y * 1e5) / 1e5
