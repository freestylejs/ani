/**
 * An item's movement as keyframes: the browser's own easings where they draw
 * it, and elsewhere as few cubics as stay within `limitOf` of it. What cannot
 * be told from numbers (styles an application draws, a color) is sampled.
 */
import { AT, DUE, ENDS, EPSILON, type Lane } from './lane'
import { type Declaration, type Render, textsOf } from './look'
import type { Item } from './shape'

/** Seconds between two samples of a movement no curve is fitted to. */
const SAMPLE = 1 / 120
/** The shortest curve that is looked for, in seconds: anything shorter is drawn straight. */
const SHORTEST = 1 / 9600
/** Just before an instant: a step that comes then has not come yet. */
const BEFORE = 1e-7

export type Frames = PropertyIndexedKeyframes | Keyframe[]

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
 */
export function framesOf(
    item: Item,
    render: Render | null,
    index: number,
    from: number,
    until: number,
    turn: boolean
): Frames {
    const { declarations, fitted } = item.shape
    if (render !== null) {
        const frames: Keyframe[] = []
        new Tracer(item, from, until, false, (offset, easing, values) => {
            const style = render(
                item.record((slot) => values[slot]!),
                index
            )
            const frame: Keyframe = { offset, easing }
            for (const name in style) frame[camel(name)] = style[name]
            frames.push(frame)
        }).trace(turn)
        return frames
    }
    const offsets: number[] = []
    const easings: string[] = []
    const texts: (string | number)[][] = declarations.map(() => [])
    new Tracer(item, from, until, fitted, (offset, easing, values) => {
        offsets.push(offset)
        easings.push(easing)
        textsOf(declarations, values).forEach((text, i) => {
            texts[i]!.push(text)
        })
    }).trace(turn)
    const frames: Record<string, unknown> = { offset: offsets, easing: easings }
    declarations.forEach(({ name }, i) => {
        frames[name] = texts[i]!
    })
    return frames as PropertyIndexedKeyframes
}

/** Walks an item's movement from one step to the next. */
class Tracer {
    private readonly lanes: readonly Lane[]
    private readonly count: number
    private readonly limits: readonly number[]
    /** What the browser takes, from and to; `null` when that is every number. */
    private readonly least: readonly number[] | null
    private readonly most: readonly number[] | null
    private readonly starts: readonly number[]
    private readonly paces: readonly number[]
    private readonly from: number
    private readonly span: number
    /** Whether curves may be fitted; else it is sampled. */
    private readonly fitted: boolean
    private readonly emit: (
        offset: number,
        easing: string,
        values: readonly number[]
    ) => void
    /** The values and speeds where a curve starts, and where it ends. */
    private readonly a: number[]
    private readonly b: number[]
    private readonly va: number[]
    private readonly vb: number[]

    constructor(
        item: Item,
        from: number,
        until: number,
        fitted: boolean,
        emit: Tracer['emit']
    ) {
        const { lanes, shape } = item
        const zeros = lanes.map(() => 0)
        this.lanes = lanes
        this.count = shape.count
        this.limits = limitsOf(shape.declarations, shape.count)
        const ranges = fitted ? rangesOf(shape.declarations, shape.count) : null
        this.least = ranges && ranges[0]
        this.most = ranges && ranges[1]
        this.starts = lanes.map(timeOf)
        this.paces = lanes.map(paceOf)
        this.from = from
        this.span = until - from
        this.fitted = fitted
        this.emit = emit
        this.a = zeros
        this.b = zeros.slice()
        this.va = zeros.slice()
        this.vb = zeros.slice()
    }

    trace(turn: boolean): void {
        const { from, span } = this
        const until = from + span
        let t = from
        this.values(t, this.a)
        while (t < until - EPSILON) {
            const next = Math.min(until, this.boundary(t))
            let easing = this.easing(t, next)
            // between numbers the browser does not take, its easing goes elsewhere
            if (easing !== '' && this.least !== null) {
                this.ends(next, this.b)
                if (this.outside(this.a) || this.outside(this.b)) easing = null
            }
            if (easing === '' || (this.fitted && easing !== null)) {
                this.key(t, easing || 'linear')
                this.ends(next, this.a)
            } else if (this.fitted) this.curves(t, next)
            else this.samples(t, next)
            t = next
            if (turn && t >= until - EPSILON) break
            // a step at this very instant is drawn as the jump it is
            this.values(t, this.b)
            if (this.jumps()) this.key(t, 'linear')
            this.move()
        }
        this.key(until, 'linear')
    }

    /** Draws `[t, until]` straight from sample to sample, from `a`. */
    private samples(t: number, until: number): void {
        const steps = Math.max(1, Math.ceil((until - t) / SAMPLE - 1e-6))
        for (let i = 1; i <= steps; i++) {
            this.key(t + ((i - 1) * (until - t)) / steps, 'linear')
            if (i === steps) this.ends(until, this.a)
            else this.values(t + (i * (until - t)) / steps, this.a)
        }
    }

    private values(t: number, out: number[]): void {
        const { lanes, starts, paces } = this
        for (let i = 0; i < this.count; i++)
            out[i] = lanes[i]!.value(starts[i]! + t * paces[i]!)
    }

    /** The values it arrives with at `t`, before a step that comes then. */
    private ends(t: number, out: number[]): void {
        const { lanes, starts, paces } = this
        for (let i = 0; i < this.count; i++) {
            const lane = lanes[i]!
            const at = starts[i]! + t * paces[i]!
            out[i] = lane.moving ? arrivalAt(lane, at) : lane.value(at)
        }
    }

    private speeds(t: number, out: number[]): void {
        const { lanes, starts, paces } = this
        for (let i = 0; i < this.count; i++) {
            const lane = lanes[i]!
            const speed = lane.velocity(starts[i]! + t * paces[i]!)
            // one that waits for its step has a speed, and does not move
            out[i] = lane.how === null ? 0 : speed * paces[i]!
        }
    }

    /** What was the end is the start now. */
    private move(): void {
        const { a, b } = this
        for (let i = 0; i < this.count; i++) a[i] = b[i]!
    }

    /** Whether the browser would not take some number as it is. */
    private outside(values: readonly number[]): boolean {
        return values.some((x, i) => this.clamp(x, i) !== x)
    }

    /** A number as the browser takes it: an opacity ends at 1, a width at 0. */
    private clamp(x: number, i: number): number {
        const { least, most } = this
        return least === null ? x : Math.min(most![i]!, Math.max(least[i]!, x))
    }

    private jumps(): boolean {
        const { a, b, limits } = this
        for (let i = 0; i < this.count; i++)
            if (Math.abs(a[i]! - b[i]!) > limits[i]!) return true
        return false
    }

    /** The next instant after `t` at which some lane goes another way. */
    private boundary(t: number): number {
        const { lanes, starts, paces } = this
        let next = Number.POSITIVE_INFINITY
        for (let i = 0; i < this.count; i++) {
            const at = starts[i]! + t * paces[i]!
            const turn = turnAfter(lanes[i]!, at)
            const time = (turn - starts[i]!) / paces[i]!
            if (time > t + EPSILON && time < next) next = time
        }
        return next
    }

    /** The browser's own easing that draws `[t, next]` exactly, if one does; `''` when nothing moves. */
    private easing(t: number, next: number): string | null {
        let css: string | null = null
        for (let i = 0; i < this.count; i++) {
            const start = this.starts[i]!
            const pace = this.paces[i]!
            const own = easingOver(
                this.lanes[i]!,
                start + t * pace,
                start + next * pace
            )
            // at rest it goes along with any
            if (own === '') continue
            if (own === null || (css !== null && css !== own)) return null
            css = own
        }
        return css ?? ''
    }

    /** Draws `[t, until]` with as few curves as keep near enough, from `a`. */
    private curves(t: number, until: number): void {
        const { a, b, va, vb } = this
        let step = until - t
        this.speeds(t, va)
        while (t < until - EPSILON) {
            step = Math.min(step, until - t)
            let easing: string | null = null
            for (;;) {
                const end = t + step >= until - EPSILON
                const next = end ? until : t + step
                this.ends(next, b)
                this.speeds(next - BEFORE, vb)
                easing = this.near(t, next)
                if (easing !== null || step <= SHORTEST) break
                step = Math.max(SHORTEST, step * 0.6)
            }
            this.key(t, easing ?? 'linear')
            t = Math.min(until, t + step)
            for (let i = 0; i < this.count; i++) {
                a[i] = b[i]!
                va[i] = vb[i]!
            }
            step *= 1.6
        }
    }

    /**
     * One progress for every number of the item over `[t, next]`: the cubic
     * with the ends and end speeds of the number that goes furthest.
     */
    private near(t: number, next: number): string | null {
        const { a, b, va, vb, limits, count, lanes, starts, paces } = this
        const span = next - t
        let lead = -1
        let reach = 0
        for (let i = 0; i < count; i++) {
            const far =
                Math.abs(this.clamp(b[i]!, i) - this.clamp(a[i]!, i)) /
                limits[i]!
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
            const at = t + u * span
            for (let i = 0; i < count; i++) {
                const real = lanes[i]!.value(starts[i]! + at * paces[i]!)
                const start = this.clamp(a[i]!, i)
                const drawn = start + (this.clamp(b[i]!, i) - start) * p
                const off = this.clamp(drawn, i) - this.clamp(real, i)
                if (!(Math.abs(off) <= limits[i]!)) return null
            }
        }
        if (lead < 0) return 'linear'
        return `cubic-bezier(.333333,${round(y1)},.666667,${round(y2)})`
    }

    /** A keyframe at `t`, with the values of `a`. */
    private key(t: number, easing: string): void {
        const offset = Math.min(1, Math.max(0, (t - this.from) / this.span))
        const { a } = this
        this.emit(
            offset,
            easing,
            this.least === null ? a : a.map((x, i) => this.clamp(x, i))
        )
    }
}

function limitsOf(
    declarations: readonly Declaration[],
    count: number
): readonly number[] {
    const limits = new Array<number>(count).fill(0.0001)
    for (const { name, parts } of declarations)
        for (const { lane, close } of parts) limits[lane] = limitOf(close, name)
    return limits
}

/** Lengths CSS takes from 0 on. */
const UPWARD =
    /^(?:min|max)?(?:width|height|inlineSize|blockSize)$|^padding|^(?:border|outline|columnRule).*Width$|Radius$|^(?:font|perspective$|flex|strokeWidth|lineHeight)|gap$|Basis$/i

/** From where to where the browser takes each number, where some of them has a limit. */
function rangesOf(
    declarations: readonly Declaration[],
    count: number
): readonly [least: number[], most: number[]] | null {
    let least: number[] | null = null
    const most = new Array<number>(count).fill(Number.POSITIVE_INFINITY)
    for (const { name, parts } of declarations) {
        const opaque = name === 'opacity'
        if (!opaque && !UPWARD.test(name)) continue
        least ??= new Array<number>(count).fill(Number.NEGATIVE_INFINITY)
        least[parts[0]!.lane] = 0
        if (opaque) most[parts[0]!.lane] = 1
    }
    return least && [least, most]
}

/** The name Web Animations knows a style by. */
const camel = (name: string): string =>
    name.startsWith('--')
        ? name
        : name.replace(/-(.)/g, (_, letter: string) => letter.toUpperCase())

/** How often a fitted curve is held against the movement: at least so many times, and so many seconds apart. */
const PROBES = 5
const PROBE = 1 / 60
/** Where, from 0 to 1. The middle first: it is most often wrong there. */
const probeAt = (k: number, probes: number): number => {
    const middle = probes >> 1
    return (((k + middle) % probes) + 0.5) / probes
}

const round = (y: number): number => Math.round(y * 1e5) / 1e5
