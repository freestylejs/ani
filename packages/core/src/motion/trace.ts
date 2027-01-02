/**
 * An item's movement as keyframes: the browser's own easings where they draw
 * it, and elsewhere as few cubics as stay within `limitOf` of it. What cannot
 * be told from numbers (styles an application draws, a color) is sampled.
 */
import {
    BASIS,
    BE1,
    BE2,
    BU,
    BW,
    type DampingRegime,
    EXP_SPLIT,
    QUERY,
    QUERY_POSITION,
    QUERY_SPEED,
    QUERY_V0,
    QUERY_X0,
    SERIES,
} from '~/physics/regime'
import { decimal } from '~/style/decimal'
import { camel, cssOf } from '~/style/keys'
import { AT, DUE, ENDS, EPSILON, type Lane, RATE, TO, V0, X0 } from './lane'
import { type Render, textsOf } from './look'
import type { Item, Shape } from './shape'

/** Seconds between two samples of a movement no curve is fitted to. */
const SAMPLE = 1 / 120
/** The shortest curve that is looked for, in seconds: anything shorter is drawn straight. */
const SHORTEST = 1 / 9600
/** A curve that is not near enough is looked for over this part of its time. */
const SHRINK = 0.6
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

/**
 * When an item shows nothing new any more, in seconds from now: after then
 * each number it moves stays nearer its goal than its keyframes are held to
 * (`limitOf`), and one drawn as an integer stays on its goal's, however long
 * the spring takes to come to rest. Up to its end where that cannot be told:
 * a number written as text, or one on no grid.
 */
export function shownLengthOf(item: Item): number {
    const { lanes, shape } = item
    const grids = gridsOf(shape)
    if (bounds === null || bounds.shape !== shape) bounds = boundsOf(shape)
    const { limits } = bounds
    let longest = 0
    for (let i = 0; i < lanes.length; i++) {
        const lane = lanes[i]!
        if (!lane.moving) continue
        // walked to its last leg first: that is the one that comes to rest
        const end = lane.end()
        const left =
            Math.min(end, shownOf(lane, grids[i]!, limits[i]!)) - timeOf(lane)
        // a lane held still shows nothing new for as long as it is held
        if (left > 0) longest = Math.max(longest, left / paceOf(lane))
    }
    return longest
}

/** The finest grid each lane is written on; 0 where one of its texts has none. */
function gridsOf(shape: Shape): readonly number[] {
    if (shape.grids !== null) return shape.grids
    const grids = new Array<number>(shape.count).fill(-1)
    for (const { parts, decode } of shape.declarations)
        for (const { lane, steps } of parts) {
            const grid = decode === null ? steps : 0
            const was = grids[lane]!
            grids[lane] =
                was < 0
                    ? grid
                    : grid === 0 || was === 0
                      ? 0
                      : Math.max(was, grid)
        }
    for (let i = 0; i < grids.length; i++) if (grids[i]! < 0) grids[i] = 0
    return (shape.grids = grids)
}

/**
 * When a lane's last leg, a spring, stays within `limit` of its goal, in its
 * own time: an integer, on its goal's. `Infinity` where that is not told.
 */
function shownOf(lane: Lane, grid: number, limit: number): number {
    const { block, base, how } = lane
    if (grid === 0 || how === null || how.spring === null)
        return Number.POSITIVE_INFINITY
    let margin = limit
    if (grid === 1) {
        const to = block[base + TO]!
        const k = Math.round(to)
        // how far the goal is from either edge of its integer
        margin = Math.min(to - (k - 0.5), k + 0.5 - to)
    }
    // a little less: the reading at either side of it is rounded
    margin *= 1 - 1e-6
    if (!(margin > 0 && margin < Number.POSITIVE_INFINITY))
        return Number.POSITIVE_INFINITY
    QUERY[QUERY_X0] = block[base + X0]!
    QUERY[QUERY_V0] = block[base + V0]!
    QUERY[QUERY_POSITION] = margin
    QUERY[QUERY_SPEED] = Number.MAX_VALUE
    return block[base + AT]! + how.spring.settleTime() / block[base + RATE]!
}

/**
 * The last keyframe of a movement cut where it shows nothing new: every
 * number where it comes to rest, the same text as the keyframe at its end.
 */
export function landedFrame(item: Item): Keyframe {
    const { lanes, shape } = item
    if (bounds === null || bounds.shape !== shape) bounds = boundsOf(shape)
    const values: number[] = []
    for (const lane of lanes)
        values.push(
            lane.moving ? lane.value(lane.end()) : lane.value(timeOf(lane))
        )
    return frameOf(shape, 1, 'linear', values)
}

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
    return (
        (render === null && !turn && item.shape.fitted
            ? alikeOf(item, from, until)
            : null) ??
        new Trace(item, render, index, from, until, phase).walk(turn)
    )
}

/* ───────────── a launch, as one curve of the browser's ───────────── */

/**
 * An item whose lanes were all let go at rest on one spring, drawn by the
 * spring itself as a CSS `linear()` easing between two keyframes: from where
 * it is to where it comes to rest. Each lane is at the same part of its way
 * at any time, so one curve draws them all, each at its size, and the curve
 * is worked out once for every launch of a page on that spring that is held
 * to as near; the browser reads two keyframes an element, not a dozen.
 *
 * Every lane stays within the limit its keyframes are held to (`limitOf`)
 * of the value, as the fitted curves do. A lane the value puts at rest while
 * the curve may still be further from there than that (its tolerance of rest
 * is half its limit or more) steps there at that very time, and so does every
 * lane where the item shows nothing new before the curve ends. It is one
 * animation, so the compositor takes it. Where the
 * curve never comes back, its progress tells the time: the effect is eased by
 * the curve, the same for every launch alike, and each step is a keyframe at
 * the progress the curve has then, so an element's own keyframes are short.
 * A curve that bounces is cut in time, each part of the way on its own piece,
 * and ends where the item shows nothing new.
 *
 * `null` where it is not a launch, where a goal is one the browser would draw
 * as another (an opacity past 1), or where the curve would take too many
 * points: the fitted curves draw those.
 */
export function launchOf(item: Item, length: number): Launch | null {
    const { shape, lanes } = item
    if (bounds === null || bounds.shape !== shape) bounds = boundsOf(shape)
    const { limits } = bounds
    const grids = gridsOf(shape)
    let one: Lane | null = null
    let origin = 0
    let pass = 1
    let zero = 0
    let speed = 1
    const starts: number[] = []
    const goals: number[] = []
    // how far each goes, in limits of its own: the largest tells how near
    let largest = 0
    for (let i = 0; i < lanes.length; i++) {
        const lane = lanes[i]!
        const x = lane.value(timeOf(lane))
        starts.push(x)
        if (!lane.moving) {
            goals.push(x)
            continue
        }
        const { how, plan, run, block, base } = lane
        if (plan !== null || how === null || how.spring === null) return null
        if (grids[i] === 1 || block[base + V0] !== 0) return null
        if (one === null) {
            one = lane
            origin = block[base + AT]!
            pass = block[base + RATE]!
            zero = run!.at
            speed = run!.pace
            if (!(speed > 0)) return null
        } else if (
            run !== one.run ||
            how.spring !== one.how!.spring ||
            block[base + AT] !== origin ||
            block[base + RATE] !== pass
        )
            return null
        const to = block[base + TO]!
        // the browser draws its way, past where it takes a value, as the
        // value is: but not from one or to one it takes as another
        if (
            !freeOf(bounds, i) &&
            (outsideOf(bounds, x, i) || outsideOf(bounds, to, i))
        )
            return null
        goals.push(to)
        largest = Math.max(largest, Math.abs(block[base + X0]!) / limits[i]!)
    }
    if (one === null || !(largest > 0 && largest < 1e9)) return null
    const spring = one.how!.spring!
    const s0 = (zero - origin) * pass
    const rate = speed * pass
    const at = s0 > 0 ? spring.position(s0, 1, 0) : 1
    // near a turn the way left is too short to be told as a part of it
    if (!(Math.abs(at) > 0.05)) return null
    // the part of the way left the largest may be off by
    const curve = curveOf(spring, s0, rate, 1 / (largest * Math.abs(at)))
    if (curve === null) return null
    const until = Math.min(length, curve.until)
    if (!(until > EPSILON)) return null
    // where the value puts a lane at rest before the curve does
    const cuts: number[] = []
    const rests: number[] = []
    for (let i = 0; i < lanes.length; i++) {
        const lane = lanes[i]!
        // at rest, the value is within its tolerance; the curve, within a third
        // of the limit more: one nearer than half its limit needs no cut
        if (!lane.moving || !(lane.rest.position > limits[i]! / 2)) {
            rests.push(Number.POSITIVE_INFINITY)
            continue
        }
        const rest = (lane.settles() - timeOf(lane)) / speed
        rests.push(rest)
        if (rest < until - EPSILON && rest > EPSILON) cuts.push(rest)
    }
    const landed = landedFrame(item)
    // the browser's animation goes on to the curve's end, and is let go where
    // the item shows nothing new sooner: one easing for every launch alike
    const short = until < curve.until - EPSILON
    if (cuts.length === 0 && !short)
        return {
            frames: [frameOf(shape, 0, curve.easing, starts), landed],
            easing: null,
            length: curve.until,
            until,
        }
    cuts.sort((a, b) => a - b)
    // lanes that settle at once (a fade and a scale of one distance) cut once
    let kept = 0
    for (let k = 1; k < cuts.length; k++)
        if (cuts[k]! - cuts[kept]! > EPSILON) cuts[++kept] = cuts[k]!
    cuts.length = Math.min(cuts.length, kept + 1)
    /** Where each is at a progress `q` of the curve, those at rest by `t` at rest. */
    const placed = (q: number, t: number): number[] => {
        const out = starts.slice()
        for (let i = 0; i < lanes.length; i++)
            if (lanes[i]!.moving)
                out[i] =
                    rests[i]! <= t + EPSILON
                        ? goals[i]!
                        : starts[i]! + (goals[i]! - starts[i]!) * q
        return out
    }
    if (curve.monotone) {
        // a curve that never comes back: its progress tells the time, so the
        // keyframes are put at progresses, and the effect eases them all by
        // the one curve. A lane at rest goes there where the curve is then.
        const frames = [frameOf(shape, 0, 'linear', starts)]
        let before = -1
        for (const cut of cuts) {
            const q = curve.shown(cut)
            put(frames, frameOf(shape, q, 'linear', placed(q, before)))
            put(frames, frameOf(shape, q, 'linear', placed(q, cut)))
            before = cut
        }
        if (short) {
            const q = curve.shown(until)
            put(frames, frameOf(shape, q, 'linear', placed(q, before)))
            put(frames, { ...landed, offset: q })
        }
        put(frames, landed)
        return { frames, easing: curve.easing, length: curve.until, until }
    }
    // one that bounces: cut in time, each part of the way on its own piece of
    // the curve, ending where the item shows nothing new
    cuts.push(until)
    const whole = until === curve.until
    const frames: Keyframe[] = []
    let from = 0
    let p = 0
    // the first piece ends at a point of the curve, so that launches alike
    // share its easing, and a line goes on from there to the first cut
    /** The progresses between which every lane the browser takes only so far, still on its way at `t`, stays where it takes it. */
    const inside = (t: number): readonly [number, number] => {
        let least = Number.NEGATIVE_INFINITY
        let most = Number.POSITIVE_INFINITY
        for (let i = 0; i < lanes.length; i++) {
            if (!lanes[i]!.moving || freeOf(bounds!, i)) continue
            if (rests[i]! <= t + EPSILON) continue
            const way = goals[i]! - starts[i]!
            if (way === 0) continue
            const a = (bounds!.least![i]! - starts[i]!) / way
            const b = (bounds!.most[i]! - starts[i]!) / way
            least = Math.max(least, Math.min(a, b))
            most = Math.min(most, Math.max(a, b))
        }
        return [least, most]
    }
    const bridge = curve.before(cuts[0]!)
    const [least, most] = inside(0)
    const bridged =
        bridge > EPSILON &&
        bridge < cuts[0]! - EPSILON &&
        // a line the browser takes as it is
        [curve.shown(bridge), curve.at(cuts[0]!)].every(
            (q) => q >= least && q <= most
        )
    if (bridged) cuts.unshift(bridge)
    for (let k = 0; k < cuts.length; k++) {
        const to = cuts[k]!
        if (bridged && k === 1) {
            // the line: each on the curve at both ends
            const q = k === cuts.length - 1 && whole ? 1 : curve.at(to)
            put(frames, frameOf(shape, from / until, 'linear', placed(p, from)))
            put(frames, frameOf(shape, to / until, 'linear', placed(q, from)))
            from = to
            p = q
            continue
        }
        const q =
            k === cuts.length - 1 && whole
                ? 1
                : bridged && k === 0
                  ? curve.shown(to)
                  : curve.at(to)
        // a piece is told between the least and the most of its progress, so
        // a piece that comes back near where it was is not told larger
        // a lane the browser takes only so far that the whole piece is past:
        // it draws it at that end all the way, and it holds the piece to none
        const [lowest, highest] = curve.extent(from, to, p, q)
        const held = new Map<number, number>()
        let least = Number.NEGATIVE_INFINITY
        let most = Number.POSITIVE_INFINITY
        for (let i = 0; i < lanes.length; i++) {
            if (!lanes[i]!.moving || freeOf(bounds!, i)) continue
            if (rests[i]! <= from + EPSILON) continue
            const way = goals[i]! - starts[i]!
            if (way === 0) continue
            const a = (bounds!.least![i]! - starts[i]!) / way
            const b = (bounds!.most[i]! - starts[i]!) / way
            const low = Math.min(a, b)
            const high = Math.max(a, b)
            if (lowest >= high)
                held.set(i, a > b ? bounds!.least![i]! : bounds!.most[i]!)
            else if (highest <= low)
                held.set(i, a < b ? bounds!.least![i]! : bounds!.most[i]!)
            else {
                least = Math.max(least, low)
                most = Math.min(most, high)
            }
        }
        const piece = curve.between(from, to, p, q, least, most)
        if (piece === null) return null
        const { easing, lo, hi } = piece
        const first = placed(lo, from)
        const end = placed(hi, from)
        for (const [i, at] of held) first[i] = end[i] = at
        // told from ends it does not reach: a style the browser takes only so
        // far (an opacity) is drawn by the fitted curves
        for (let i = 0; i < lanes.length; i++)
            if (
                !freeOf(bounds, i) &&
                (outsideOf(bounds, first[i]!, i) ||
                    outsideOf(bounds, end[i]!, i))
            )
                return null
        put(frames, frameOf(shape, from / until, easing, first))
        put(frames, frameOf(shape, to / until, 'linear', end))
        from = to
        p = q
    }
    put(frames, landed)
    return { frames, easing: null, length: until, until }
}

/**
 * Puts a keyframe after the others. One at the same offset as the last, with
 * the same values, takes its place: that one would draw nothing.
 */
function put(frames: Keyframe[], frame: Keyframe): void {
    const last = frames[frames.length - 1]
    if (
        last !== undefined &&
        last.offset === frame.offset &&
        sameValues(last, frame)
    )
        frames.pop()
    frames.push(frame)
}

function sameValues(a: Keyframe, b: Keyframe): boolean {
    for (const name in a)
        if (name !== 'offset' && name !== 'easing' && a[name] !== b[name])
            return false
    for (const name in b)
        if (name !== 'offset' && name !== 'easing' && !(name in a)) return false
    return true
}

/**
 * A launch: its keyframes, the easing of the whole effect where they are put
 * at progresses of the curve (`null`: each keyframe eases its own way), and
 * how long the effect is; it is let go at `until`, which may be sooner.
 * Seconds from now.
 */
export interface Launch {
    readonly frames: Keyframe[]
    readonly easing: string | null
    readonly length: number
    readonly until: number
}

/** The curve of a launch: the easing of all of it, and its points, to be cut. */
interface Curve {
    readonly easing: string
    /** When it shows nothing new, in seconds from its start. */
    readonly until: number
    /** Whether its progress never comes back: each progress is at one time. */
    readonly monotone: boolean
    /** Its progress at `t` seconds. */
    at(t: number): number
    /** Its progress at `t` seconds as the browser draws it: between its points. */
    shown(t: number): number
    /** The time of its last point at `t` or before. */
    before(t: number): number
    /** The least and the most progress it has from `from` to `to`, whose progresses are `p` and `q`. */
    extent(
        from: number,
        to: number,
        p: number,
        q: number
    ): readonly [number, number]
    /** The easing from `from` to `to`, whose progresses are `p` and `q`. */
    between(
        from: number,
        to: number,
        p: number,
        q: number,
        least: number,
        most: number
    ): {
        readonly easing: string
        readonly lo: number
        readonly hi: number
    } | null
}

/** The curves of launches asked for, by spring and how near: a page has few. */
const curves = new WeakMap<DampingRegime, Map<string, Curve | null>>()
/** How many are kept for one spring. */
const CURVES = 16
/** The most points a curve may have: past that the fitted curves are shorter. */
const POINTS = 400
/** How many easings of a curve's parts are kept. */
const CUTS = 128
/** How much larger than the way between its ends a piece may be told. */
const WIDER = 4

/**
 * The curve of a launch from `s0` seconds into a spring's way, at `rate`
 * seconds of it a second, held to `near` of the part of the way left. `near`
 * is taken a little stricter, to a step of a fourth of a power of two, so
 * that launches alike share one.
 */
function curveOf(
    spring: DampingRegime,
    s0: number,
    rate: number,
    near: number
): Curve | null {
    const step = Math.floor(Math.log2(near) * 4)
    let kept = curves.get(spring)
    if (kept === undefined) curves.set(spring, (kept = new Map()))
    const key = `${s0},${rate},${step}`
    let curve = kept.get(key)
    if (curve !== undefined) return curve
    curve = makeCurve(spring, s0, rate, 2 ** (step / 4))
    if (kept.size >= CURVES) kept.clear()
    kept.set(key, curve)
    return curve
}

/** `10 ** places`, for `places` up to 9. */
const SCALES = [1, 10, 100, 1e3, 1e4, 1e5, 1e6, 1e7, 1e8, 1e9]

/** A number to `places` decimals as a page reads it: no exponent, no zeros at the end. */
function plain(x: number, places: number): string {
    const scale = SCALES[places]!
    const n = Math.round(Math.abs(x) * scale)
    // past that a fraction is not told exactly as an integer
    if (!(n < 2 ** 53)) return x.toFixed(places).replace(/\.?0+$/, '')
    const whole = Math.floor(n / scale)
    let part = n - whole * scale
    const sign = x < 0 && n > 0 ? '-' : ''
    if (part === 0) return `${sign}${whole}`
    let digits = places
    while (part % 10 === 0) {
        part /= 10
        digits--
    }
    return `${sign}${whole}.${String(part).padStart(digits, '0')}`
}

function makeCurve(
    spring: DampingRegime,
    s0: number,
    rate: number,
    near: number
): Curve | null {
    const at = s0 > 0 ? spring.position(s0, 1, 0) : 1
    const progress = (t: number): number => {
        const s = s0 + t * rate
        return 1 - (s > 0 ? spring.position(s, 1, 0) : 1) / at
    }
    // a line between two points, a line from a cut, and the rounding of a
    // point each take a part of what it may be off by
    const room = near / 3
    // when the way left stays within that for good: from there a line to rest fits
    QUERY[QUERY_X0] = 1
    QUERY[QUERY_V0] = 0
    QUERY[QUERY_POSITION] = room * Math.abs(at)
    QUERY[QUERY_SPEED] = Number.MAX_VALUE
    const end = spring.settleTime()
    if (!(end < Number.POSITIVE_INFINITY)) return null
    const until = (end - s0) / rate
    if (!(until > EPSILON)) return null
    const digits = Math.min(9, Math.max(2, Math.ceil(-Math.log10(room / 8))))
    const round = (x: number): number => Number(x.toFixed(digits))
    const { beta } = spring
    // a swing is drawn by several lines at least
    const widest =
        beta > 0 ? Math.min(until, (2 * Math.PI) / beta / rate / 8) : until
    const count = Math.ceil(until / widest)
    // each time as it is written, so that the progress is told at it exactly
    const written = (t: number): number =>
        (Math.round((t / until) * 1e6) / 1e6) * until
    const times = [0]
    const values = [0]
    let a = 0
    let qa = 0
    for (let k = 1; k <= count; k++) {
        const aim = written((until * k) / count)
        while (a < aim) {
            let b = aim
            for (;;) {
                const qb = b >= until ? 1 : round(progress(b))
                let fits = true
                for (const f of [0.25, 0.5, 0.75]) {
                    const t = a + (b - a) * f
                    if (Math.abs(progress(t) - (qa + (qb - qa) * f)) > room) {
                        fits = false
                        break
                    }
                }
                if (fits || b - a <= until * 1e-5) {
                    times.push(b)
                    values.push(qb)
                    a = b
                    qa = qb
                    break
                }
                b = written((a + b) / 2)
            }
            if (times.length > POINTS) return null
        }
    }
    const easingOf = (
        from: number,
        to: number,
        p: number,
        q: number
    ): string | null => {
        const span = q - p
        // a part that comes back where it was is told as no part of its way
        if (span === 0) return null
        const out = ['0']
        for (let i = 0; i < times.length; i++) {
            const t = times[i]!
            if (t <= from || t >= to) continue
            out.push(
                `${plain((values[i]! - p) / span, digits)} ${plain(((t - from) / (to - from)) * 100, 4)}%`
            )
        }
        out.push('1')
        return `linear(${out.join(', ')})`
    }
    /** The progresses a piece from `from` to `to` is told between: its ends, or where it goes much further, the least and the most it has. */
    const extentOf = (
        from: number,
        to: number,
        p: number,
        q: number
    ): readonly [number, number] => {
        let lo = Math.min(p, q)
        let hi = Math.max(p, q)
        for (let i = 0; i < times.length; i++) {
            const t = times[i]!
            if (t <= from || t >= to) continue
            lo = Math.min(lo, values[i]!)
            hi = Math.max(hi, values[i]!)
        }
        return [lo, hi]
    }
    const windowOf = (
        from: number,
        to: number,
        p: number,
        q: number
    ): readonly [number, number] => {
        const [lo, hi] = extentOf(from, to, p, q)
        return hi - lo <= WIDER * Math.abs(q - p) ? [p, q] : [lo, hi]
    }
    /**
     * A piece told between `lo` and `hi`, starting and ending where it is, so
     * that no rounding is made larger by a piece that comes back near where
     * it was.
     */
    const pieceOf = (
        from: number,
        to: number,
        p: number,
        q: number,
        lo: number,
        hi: number
    ): { easing: string; lo: number; hi: number } | null => {
        const span = hi - lo
        // a part that stands still is told as no part of its way
        if (span === 0) return null
        const out = [plain((p - lo) / span, digits)]
        for (let i = 0; i < times.length; i++) {
            const t = times[i]!
            if (t <= from || t >= to) continue
            out.push(
                `${plain((values[i]! - lo) / span, digits)} ${plain(((t - from) / (to - from)) * 100, 4)}%`
            )
        }
        out.push(plain((q - lo) / span, digits))
        return { easing: `linear(${out.join(', ')})`, lo, hi }
    }
    // launches of a page often go as far as another: their cuts are alike
    const cut = new Map<
        string,
        { easing: string; lo: number; hi: number } | null
    >()
    let monotone = true
    for (let i = 1; i < values.length; i++)
        // a flat would put a step where it starts, sooner than its time
        if (values[i]! <= values[i - 1]!) monotone = false
    return {
        easing: easingOf(0, until, 0, 1)!,
        until,
        monotone,
        at: progress,
        extent: extentOf,
        before(t) {
            let at = 0
            for (const time of times) if (time <= t) at = time
            return at
        },
        shown(t) {
            if (t <= 0) return 0
            if (t >= until) return 1
            let lo = 0
            let hi = times.length - 1
            while (hi - lo > 1) {
                const mid = (lo + hi) >> 1
                if (times[mid]! <= t) lo = mid
                else hi = mid
            }
            const a = times[lo]!
            const b = hi < times.length ? times[hi]! : until
            const qa = values[lo]!
            const qb = times[hi] === undefined || b >= until ? 1 : values[hi]!
            return b > a ? qa + ((qb - qa) * (t - a)) / (b - a) : qb
        },
        between(from, to, p, q, least, most) {
            let [lo, hi] = windowOf(from, to, p, q)
            // its keyframes stay where the browser takes them: past there
            // only what it draws goes, as the value does
            const wide = Math.abs(hi - lo)
            lo = Math.min(most, Math.max(least, lo))
            hi = Math.min(most, Math.max(least, hi))
            if (!(Math.abs(hi - lo) * WIDER >= wide)) return null
            const key = `${from},${to},${p},${q},${lo},${hi}`
            let piece = cut.get(key)
            if (piece !== undefined) return piece
            piece = pieceOf(from, to, p, q, lo, hi)
            if (cut.size >= CUTS) cut.clear()
            cut.set(key, piece)
            return piece
        },
    }
}

/**
 * The keyframes of an item whose lanes were all let go at rest on one spring:
 * a launch. They are at one part of their way at any time, each at its size,
 * so what `Trace` asks of each lane is told once for all of them, by the same
 * steps. `null` where some lane is not so, or goes where the browser does not
 * take it.
 */
function alikeOf(item: Item, from: number, until: number): Keyframe[] | null {
    const { shape, lanes } = item
    const count = lanes.length
    if (bounds === null || bounds.shape !== shape) bounds = boundsOf(shape)
    const { limits } = bounds
    let one: Lane | null = null
    let origin = 0
    let pass = 1
    let zero = 0
    let speed = 1
    let past = 0
    /** Whether the browser takes every number on their way. */
    let inside = true
    let values: number[] = []
    /** When each lane is in its place, from now. */
    const ends: number[] = []
    /** How far each goes, and how far in limits of its own. */
    const ways: number[] = []
    const sizes: number[] = []
    const goals: number[] = []
    const drifts: number[] = []
    for (let i = 0; i < count; i++) {
        const lane = lanes[i]!
        const { how, plan, run, block, base } = lane
        if (!lane.moving) {
            const x = lane.value(timeOf(lane))
            values.push(x)
            goals.push(x)
            ends.push(Number.NEGATIVE_INFINITY)
            ways.push(0)
            sizes.push(0)
            drifts.push(0)
            continue
        }
        if (plan !== null || how === null || how.spring === null) return null
        if (bounds.whole?.[i]) return null
        if (one === null) {
            const { alpha, beta, slowRate } = how.spring
            // one that creeps in is the sum of two
            if (slowRate !== alpha) return null
            one = lane
            origin = block[base + AT]!
            pass = block[base + RATE]!
            zero = run!.at
            speed = run!.pace
            past = beta === 0 ? 0 : Math.exp((-alpha * Math.PI) / beta)
        } else if (
            run !== one.run ||
            how.spring !== one.how!.spring ||
            block[base + AT] !== origin ||
            block[base + RATE] !== pass
        )
            return null
        const x0 = block[base + X0]!
        const to = block[base + TO]!
        const size = Math.abs(x0) / limits[i]!
        if (
            x0 === 0 ||
            block[base + V0] !== 0 ||
            // past that a rounding shows in what is told of a limit
            !(size + Math.abs(to) / limits[i]! < 1e6)
        )
            return null
        if (
            !freeOf(bounds, i) &&
            (outsideOf(bounds, to + x0 * (1 - 1e-12), i) ||
                outsideOf(bounds, to - x0 * past, i))
        )
            inside = false
        values.push(lane.read(zero + from * speed))
        goals.push(to)
        const end = (lane.settles() - zero) / speed
        const apart = (4 * EPSILON) / Math.min(1, speed)
        // which of two comes first is a matter of rounding
        for (let n = 0; n < i; n++)
            if (ends[n] !== end && Math.abs(ends[n]! - end) < apart) return null
        ends.push(end)
        ways.push(x0)
        sizes.push(size)
        drifts.push(how.spring.alpha * x0)
    }
    if (one === null) return null
    const spring = one.how!.spring!
    const { alpha, beta } = spring
    const clock = new Clock(zero, speed, origin, pass)
    const frames: Keyframe[] = []
    const length = until - from
    let next = values.slice()
    /** The lanes on their way. */
    let live: number[] = []
    let t = from
    while (t < until - EPSILON) {
        live = []
        // when the first of them is there
        let last = until
        let widest = 0
        let largest = 0
        let second = 0
        let foremost = -1
        let loose = 0
        let bulk = 1
        for (let i = 0; i < count; i++) {
            const end = ends[i]!
            if (!(end > t + EPSILON)) continue
            live.push(i)
            if (end < last) last = end
            const size = sizes[i]!
            const way = Math.abs(ways[i]!)
            loose = Math.max(loose, lanes[i]!.rest.position / way)
            bulk = Math.max(bulk, 1 + Math.abs(goals[i]!) / way)
            if (size > widest && freeOf(bounds, i)) widest = size
            if (size > largest) {
                second = largest
                largest = size
                foremost = i
            } else if (size > second) second = size
        }
        // nothing moves up to the end
        if (foremost < 0) {
            frames.push(frameOf(shape, (t - from) / length, 'linear', values))
            break
        }
        if (!(second < largest * (1 - DOUBT))) foremost = -1
        let step = last - t
        let since = t
        while (t < last - EPSILON) {
            step = Math.min(step, last - t)
            let to = t
            let easing: string | null = null
            for (;;) {
                step = strideOf(
                    spring,
                    clock,
                    t,
                    since,
                    step,
                    last,
                    widest,
                    largest,
                    loose,
                    bulk
                )
                // one that is near enough is said below 0
                let sure = step < 0
                if (sure) step = -step
                to = t + step
                const lands = to >= last - EPSILON
                if (lands) to = last
                const at = clock.of(to)
                let u = swayedU
                let w = swayedW
                let e = swayedE
                if (
                    swayedAt !== at ||
                    swayed !== spring ||
                    !(beta * at >= SERIES && alpha * at <= EXP_SPLIT)
                ) {
                    spring.position(at, 0, 0)
                    u = BASIS[BU]!
                    w = BASIS[BW]!
                    // the two parts of it, one after the other
                    e = BASIS[BE1]!
                    if (BASIS[BE2] !== 1) return null
                }
                const now = zero + to * speed + EPSILON
                for (let n = 0; n < live.length; n++) {
                    const i = live[n]!
                    const goal = goals[i]!
                    next[i] =
                        lands && now >= lanes[i]!.block[lanes[i]!.base + ENDS]!
                            ? goal
                            : goal + (ways[i]! * u + drifts[i]! * w) * e
                }
                const taken =
                    inside ||
                    !(
                        anyOutside(bounds, live, values) ||
                        anyOutside(bounds, live, next)
                    )
                sure = sure && taken
                if (sure && !Number.isNaN(easeIn)) {
                    easing = cubic(easeIn, easeOut)
                    break
                }
                // the lane that goes furthest tells how
                let lead = sure ? foremost : -1
                if (lead < 0) {
                    let reach = 0
                    for (let n = 0; n < live.length; n++) {
                        const i = live[n]!
                        const far =
                            Math.abs(
                                clampOf(bounds, next[i]!, i) -
                                    clampOf(bounds, values[i]!, i)
                            ) / limits[i]!
                        if (far > reach) {
                            reach = far
                            lead = i
                        }
                    }
                    if (lead < 0) return null
                }
                const x0 = ways[lead]!
                const span = to - t
                const go = next[lead]! - values[lead]!
                const early = clock.of(since)
                const y1 =
                    ((early > 0 ? spring.velocity(early, x0, 0) * pass : 0) *
                        speed *
                        span) /
                    (3 * go)
                const y2 =
                    1 -
                    (spring.velocity(clock.of(to - BEFORE), x0, 0) *
                        pass *
                        speed *
                        span) /
                        (3 * go)
                if (
                    Math.abs(y1) < 50 &&
                    Math.abs(y2) < 50 &&
                    (sure ||
                        holds(
                            lanes,
                            live,
                            bounds,
                            ways,
                            goals,
                            values,
                            next,
                            spring,
                            clock,
                            t,
                            span,
                            y1,
                            y2,
                            taken
                        ))
                ) {
                    easing = cubic(y1, y2)
                    break
                }
                if (step <= SHORTEST) break
                step = Math.max(SHORTEST, step * SHRINK)
            }
            frames.push(
                frameOf(shape, (t - from) / length, easing ?? 'linear', values)
            )
            // the speed it ends with
            since = to - BEFORE
            t = Math.min(last, t + step)
            const shown = values
            values = next
            next = shown
            step *= 1.6
        }
        t = last
        for (let n = 0; n < live.length; n++) next[live[n]!] = values[live[n]!]!
    }
    frames.push(frameOf(shape, (until - from) / length, 'linear', values))
    return frames
}

/**
 * How near a cubic over `span` from `t` keeps to lanes that are alike: `values`
 * at its start and `next` at its end, `y1` and `y2` its inner progresses. It is
 * told of all of them at once; where a rounding decides, each tells for itself.
 */
function holds(
    lanes: readonly Lane[],
    live: readonly number[],
    limits: Bounds,
    ways: readonly number[],
    goals: readonly number[],
    values: readonly number[],
    next: readonly number[],
    spring: DampingRegime,
    clock: Clock,
    t: number,
    span: number,
    y1: number,
    y2: number,
    /** Whether the browser takes the numbers at both ends. */
    taken: boolean
): boolean {
    const s = clock.of(t)
    const length = span * clock.rate
    const x = swayAt(spring, s)
    const go = swayAt(spring, s + length) - x
    // those that are in their place by then go there, the others with the spring
    let wide = 0
    let large = 0
    let landing = 0
    let landed = 0
    for (let n = 0; n < live.length; n++) {
        const i = live[n]!
        const size = Math.abs(ways[i]!) / limits.limits[i]!
        const free = freeOf(limits, i)
        if (next[i] === goals[i]) {
            if (size > landed) landed = size
            if (free && size > landing) landing = size
        } else {
            if (size > large) large = size
            if (free && size > wide) wide = size
        }
    }
    const probes = probesOver(span)
    for (let k = 0; k < probes; k++) {
        const u = probeAt(k, probes)
        const p = progressAt(u, y1, y2)
        const real = swayAt(spring, s + u * length)
        if (taken) {
            const off = Math.abs(x + go * p - real)
            const far = Math.abs(x - x * p - real)
            if (off * wide > 1 + DOUBT || far * landing > 1 + DOUBT)
                return false
            if (off * large < 1 - DOUBT && far * landed < 1 - DOUBT) continue
        }
        const time = clock.zero + (t + u * span) * clock.speed
        for (let n = 0; n < live.length; n++) {
            const i = live[n]!
            const start = clampOf(limits, values[i]!, i)
            const drawn = start + (clampOf(limits, next[i]!, i) - start) * p
            const at = lanes[i]!.read(time)
            const miss = clampOf(limits, drawn, i) - clampOf(limits, at, i)
            if (!(Math.abs(miss) <= limits.limits[i]!)) return false
        }
    }
    return true
}

/** Whether the browser takes any number a lane may have. */
const freeOf = ({ least }: Bounds, i: number): boolean =>
    least === null || least[i] === Number.NEGATIVE_INFINITY

const outsideOf = (limits: Bounds, x: number, i: number): boolean =>
    clampOf(limits, x, i) !== x

function anyOutside(
    limits: Bounds,
    live: readonly number[],
    values: readonly number[]
): boolean {
    for (let n = 0; n < live.length; n++)
        if (outsideOf(limits, values[live[n]!]!, live[n]!)) return true
    return false
}

/** A keyframe that shows `values`. */
function frameOf(
    shape: Shape,
    offset: number,
    easing: string,
    values: readonly number[]
): Keyframe {
    const { declarations } = shape
    const frame: Keyframe = {
        offset: Math.min(1, Math.max(0, offset)),
        easing,
    }
    const texts = textsOf(declarations, values)
    // by the names Web Animations knows styles by
    for (let i = 0; i < texts.length; i++)
        frame[camel(declarations[i]!.name)] = texts[i]!
    return frame
}

/** A number as the browser takes it: an opacity ends at 1, a width at 0. */
const clampOf = ({ least, most }: Bounds, x: number, i: number): number =>
    least === null || least[i] === Number.NEGATIVE_INFINITY
        ? x
        : Math.min(most[i]!, Math.max(least[i]!, x))

const none = (count: number): number[] => {
    const out: number[] = []
    for (let i = 0; i < count; i++) out.push(0)
    return out
}

/** One movement on its way to be keyframes. */
class Trace {
    private readonly item: Item
    private readonly render: Render | null
    private readonly index: number
    private readonly from: number
    private readonly until: number
    private readonly phase: number
    private readonly frames: Keyframe[] = []
    /** Whether curves may be fitted; else it is sampled. */
    private readonly fitted: boolean
    private readonly limits: readonly number[]
    private readonly most: readonly number[]
    /** `null` where the browser takes every number. */
    private readonly least: readonly number[] | null
    /** Which are written as integers; `null`: none. */
    private readonly whole: readonly boolean[] | null
    /** The time of each lane at 0, and its seconds in a second of now. */
    private readonly starts: number[] = []
    private readonly paces: number[] = []
    /** The values where a curve starts, where it ends, and between. */
    private readonly a: number[]
    private readonly b: number[]
    private readonly real: number[]
    /** Where a curve starts as the browser takes it, and how far it goes. */
    private readonly starting: number[]
    private readonly going: number[]
    /** The lanes that go somewhere up to the next turn; the others stand. */
    private live: number[] = []
    /**
     * The spring all of `live` are on, from one instant: where it is at a time
     * is worked out once for them. `null`: each is read by itself.
     */
    private spring: DampingRegime | null = null
    /** What each of `live` puts in that: its `x0`, its `v0 + alpha * x0`, and where it goes. */
    private sways: number[] = []
    private drifts: number[] = []
    private goals: number[] = []
    /** How long that is on its way at 0, and its seconds in a second of now. */
    private origin = 0
    private pass = 1
    private zero = 0
    private speed = 1
    /** Whether the browser takes any number each of `live` may have. */
    private free: boolean[] = []
    /**
     * Of lanes that all set off from rest: how far the one that shows most
     * goes, in limits of its own, of those that are `free` and of all. They
     * draw one curve then, each at its size. 0: they do not.
     */
    private widest = 0
    private largest = 0
    /** How far one of them may be from its place and be there, as a part of its way. */
    private loose = 0
    /** How large the numbers of one of them are, as a part of its way. */
    private bulk = 1
    /** Which of them that is, where no other comes near; else -1. */
    private foremost = -1
    /** Whether the browser takes every number on their way. */
    private inside = true
    /** Which lane was asked last how fast it is, when, and what it said. */
    private pacer = -1
    private paced = 0
    private pace = 0
    /** The next sample, counting from the frame at `phase`. */
    private beat = 0

    constructor(
        item: Item,
        render: Render | null,
        index: number,
        from: number,
        until: number,
        phase: number
    ) {
        this.item = item
        this.render = render
        this.index = index
        this.from = from
        this.until = until
        this.phase = phase
        const { shape, lanes } = item
        this.fitted = render === null && shape.fitted
        if (bounds === null || bounds.shape !== shape) bounds = boundsOf(shape)
        this.limits = bounds.limits
        this.most = bounds.most
        this.least = this.fitted ? bounds.least : null
        this.whole = bounds.whole
        for (let i = 0; i < lanes.length; i++) {
            this.starts.push(timeOf(lanes[i]!))
            this.paces.push(paceOf(lanes[i]!))
        }
        this.a = none(lanes.length)
        this.b = none(lanes.length)
        this.real = none(lanes.length)
        this.starting = none(lanes.length)
        this.going = none(lanes.length)
    }

    /** What time it is for a lane at `t`. */
    private timeAt(i: number, t: number): number {
        return this.starts[i]! + t * this.paces[i]!
    }

    /** How long the spring of `live` is on its way at `t`. */
    private jointly(t: number): number {
        return (this.zero + t * this.speed - this.origin) * this.pass
    }

    /** A number as the browser takes it: an opacity ends at 1, a width at 0. */
    private clamp(x: number, i: number): number {
        const { least } = this
        return least === null || least[i] === Number.NEGATIVE_INFINITY
            ? x
            : Math.min(this.most[i]!, Math.max(least[i]!, x))
    }

    private outside(x: number, i: number): boolean {
        return this.clamp(x, i) !== x
    }

    /** A number as a keyframe says it, which is where a curve starts and ends. */
    private said(x: number, i: number): number {
        const taken = this.clamp(x, i)
        return this.whole?.[i] ? Math.round(taken) : taken
    }

    /** The values it arrives with at `t`, before a step that comes then. */
    private ends(t: number, out: number[]): void {
        const { lanes } = this.item
        for (let i = 0; i < lanes.length; i++) {
            const lane = lanes[i]!
            const at = this.timeAt(i, t)
            out[i] = lane.moving ? arrivalAt(lane, at) : lane.value(at)
        }
    }

    /** Finds which lanes go somewhere from `t` to the next turn. */
    private legs(t: number): void {
        const { lanes } = this.item
        const live: number[] = []
        for (let i = 0; i < lanes.length; i++) {
            const lane = lanes[i]!
            if (
                lane.moving &&
                lane.how !== null &&
                !lane.over(this.timeAt(i, t))
            )
                live.push(i)
        }
        this.live = live
        this.spring = null
        this.widest = 0
        if (live.length > 0) this.join(lanes, live)
    }

    /** Finds whether `live` are on one spring from one instant, and how alike. */
    private join(lanes: readonly Lane[], live: readonly number[]): void {
        const first = lanes[live[0]!]!
        const { spring } = first.how!
        // one that creeps in is the sum of two
        if (spring === null || spring.slowRate !== spring.alpha) return
        const origin = first.block[first.base + AT]!
        const pass = first.block[first.base + RATE]!
        const { limits, least, whole } = this
        const { alpha, beta } = spring
        const free: boolean[] = []
        const sways: number[] = []
        const drifts: number[] = []
        const goals: number[] = []
        let widest = 0
        let largest = 0
        let loose = 0
        let bulk = 1
        let second = 0
        let foremost = -1
        let inside = true
        let alike = true
        // how far past its place it swings, as a part of its way
        const past = beta === 0 ? 0 : Math.exp((-alpha * Math.PI) / beta)
        for (let n = 0; n < live.length; n++) {
            const i = live[n]!
            const { block, base, how, run, rest } = lanes[i]!
            if (
                run !== first.run ||
                how!.spring !== spring ||
                block[base + AT] !== origin ||
                block[base + RATE] !== pass
            )
                return
            const x0 = block[base + X0]!
            const v0 = block[base + V0]!
            const to = block[base + TO]!
            sways.push(x0)
            drifts.push(v0 + alpha * x0)
            goals.push(to)
            const any = least === null || least[i] === Number.NEGATIVE_INFINITY
            free.push(any)
            loose = Math.max(loose, rest.position / Math.abs(x0))
            bulk = Math.max(bulk, 1 + Math.abs(to / x0))
            const size = Math.abs(x0) / limits[i]!
            if (any) widest = Math.max(widest, size)
            else if (
                this.outside(to + x0 * (1 - 1e-12), i) ||
                this.outside(to - x0 * past, i)
            )
                inside = false
            if (size > largest) {
                second = largest
                largest = size
                foremost = i
            } else second = Math.max(second, size)
            // past that a rounding shows in what is told of a limit
            if (
                v0 !== 0 ||
                !(size + Math.abs(to) / limits[i]! < 1e6) ||
                // it goes from one integer to another, not at its size
                whole?.[i]
            )
                alike = false
        }
        this.spring = spring
        this.origin = origin
        this.pass = pass
        this.zero = this.starts[live[0]!]!
        this.speed = this.paces[live[0]!]!
        this.free = free
        this.sways = sways
        this.drifts = drifts
        this.goals = goals
        this.widest = alike ? widest : 0
        this.largest = largest
        this.loose = loose
        this.bulk = bulk
        this.foremost = second < largest * (1 - DOUBT) ? foremost : -1
        this.inside = inside
    }

    /** Where `live` are at `t`, between two turns: as each lane says it. */
    private reads(t: number, out: number[]): void {
        const { live, spring, sways, drifts, goals } = this
        if (spring === null) {
            const { lanes } = this.item
            for (let n = 0; n < live.length; n++) {
                const i = live[n]!
                out[i] = lanes[i]!.read(this.timeAt(i, t))
            }
            return
        }
        spring.position(this.jointly(t), 0, 0)
        const bu = BASIS[BU]!
        const bw = BASIS[BW]!
        const e1 = BASIS[BE1]!
        const e2 = BASIS[BE2]!
        for (let n = 0; n < live.length; n++)
            out[live[n]!] =
                goals[n]! + (sways[n]! * bu + drifts[n]! * bw) * e1 * e2
    }

    /** How fast one of `live` is at `t`, a second of now. */
    private paceAt(i: number, t: number): number {
        // one curve sets off as the one before it ended
        if (this.pacer === i && this.paced === t) return this.pace
        this.pacer = i
        this.paced = t
        return (this.pace =
            this.item.lanes[i]!.velocity(this.timeAt(i, t)) * this.paces[i]!)
    }

    /** A keyframe at `t`, with the values of `a`. */
    private key(t: number, easing: string): void {
        const { a, from, item, render } = this
        const frame: Keyframe = {
            offset: Math.min(1, Math.max(0, (t - from) / (this.until - from))),
            easing,
        }
        if (render === null) {
            const { declarations } = item.shape
            const texts = textsOf(declarations, a)
            for (let i = 0; i < texts.length; i++)
                frame[camel(declarations[i]!.name)] = texts[i]!
        } else {
            const style = render(
                item.record((slot) => a[slot]!),
                this.index
            )
            for (const name in style) {
                const said = style[name]
                // the name Web Animations knows a style by
                if (said !== undefined) frame[camel(name)] = cssOf(name, said)
            }
        }
        this.frames.push(frame)
    }

    private timeOfBeat(): number {
        return this.from + this.phase + this.beat * SAMPLE
    }

    /**
     * Draws `[t, next]` straight from sample to sample. They keep one beat,
     * the frames', whatever turns come between: an application may well draw
     * something else at the very instant one lane turns, and no frame is then.
     * Where nothing moves (`stands`) the first and the last of them do.
     */
    private samples(t: number, next: number, stands: boolean): void {
        this.legs(t)
        if (stands) {
            const last =
                Math.ceil((next - EPSILON - this.from - this.phase) / SAMPLE) -
                1
            if (this.timeOfBeat() < next - EPSILON) {
                this.key(this.timeOfBeat(), 'linear')
                if (last > this.beat) {
                    this.beat = last
                    this.key(this.timeOfBeat(), 'linear')
                }
                this.beat++
            }
            return
        }
        for (; this.timeOfBeat() < next - EPSILON; this.beat++) {
            this.reads(this.timeOfBeat(), this.a)
            this.key(this.timeOfBeat(), 'linear')
        }
        this.ends(next, this.a)
    }

    /** Whether the browser takes the numbers of `live` as they are at `t`. */
    private within(t: number): boolean {
        if (this.inside) return true
        const { live, sways, goals, free } = this
        const x = swayAt(this.spring!, this.jointly(t))
        for (let n = 0; n < live.length; n++)
            if (!free[n] && this.outside(goals[n]! + sways[n]! * x, live[n]!))
                return false
        return true
    }

    /**
     * One progress for every number of the item over `[t, next]`: the cubic
     * with the ends and end speeds of the number that goes furthest. `since`:
     * when its speed at `t` is read. `sure`: it is known to be near enough.
     */
    private near(
        t: number,
        next: number,
        since: number,
        sure: boolean
    ): string | null {
        const { a, b, live, limits, starting, going, whole } = this
        const span = next - t
        let lead = sure ? this.foremost : -1
        if (lead < 0) {
            let reach = 0
            for (let n = 0; n < live.length; n++) {
                const i = live[n]!
                starting[i] = this.said(a[i]!, i)
                going[i] = this.said(b[i]!, i) - starting[i]!
                const far = Math.abs(going[i]!) / limits[i]!
                if (far > reach) {
                    reach = far
                    lead = i
                }
            }
        }
        // even where nothing goes anywhere: it may do so in between
        let y1 = 1 / 3
        let y2 = 2 / 3
        if (lead >= 0) {
            const go = whole?.[lead] ? going[lead]! : b[lead]! - a[lead]!
            y1 = (this.paceAt(lead, since) * span) / (3 * go)
            y2 = 1 - (this.paceAt(lead, next - BEFORE) * span) / (3 * go)
            // it turns around in between: a progress of a few times its way only
            if (!(Math.abs(y1) < 50 && Math.abs(y2) < 50)) return null
        }
        if (
            !sure &&
            !(this.widest > 0
                ? this.keepsAlike(t, next, y1, y2)
                : this.keeps(t, span, y1, y2))
        )
            return null
        if (lead < 0) return 'linear'
        return cubic(y1, y2)
    }

    /** Whether that cubic is near enough to lanes that are alike: `keeps`, for less. */
    private keepsAlike(
        t: number,
        next: number,
        y1: number,
        y2: number
    ): boolean {
        const span = next - t
        if (!(this.within(t) && this.within(next)))
            return this.keeps(t, span, y1, y2)
        const { a, b, live, limits, sways, goals } = this
        const spring = this.spring!
        const s = this.jointly(t)
        const length = span * this.speed * this.pass
        const x = swayAt(spring, s)
        const go = swayAt(spring, s + length) - x
        // how far its ends are from where the spring is: a lane that is over is at its place
        let snap = 0
        for (let n = 0; n < live.length; n++) {
            const i = live[n]!
            const x0 = sways[n]!
            const off = a[i]! - goals[n]! - x0 * x
            const end = b[i]! - goals[n]! - x0 * (x + go)
            snap = Math.max(
                snap,
                Math.max(Math.abs(off), Math.abs(end)) / limits[i]!
            )
        }
        snap = 2 * snap * Math.max(1, Math.abs(y1), Math.abs(y2)) + DOUBT
        const yes = (1 - snap) / this.largest
        const no = (1 + snap) / this.widest
        const probes = probesOver(span)
        for (let k = 0; k < probes; k++) {
            const u = probeAt(k, probes)
            const p = progressAt(u, y1, y2)
            const off = Math.abs(x + go * p - swayAt(spring, s + u * length))
            if (off > no) return false
            // each lane tells for itself
            if (!(off < yes) && !this.keepsAt(t + u * span, p)) return false
        }
        return true
    }

    /** Whether that cubic is near enough to each lane at every probe. */
    private keeps(t: number, span: number, y1: number, y2: number): boolean {
        const probes = probesOver(span)
        for (let k = 0; k < probes; k++) {
            const u = probeAt(k, probes)
            if (!this.keepsAt(t + u * span, progressAt(u, y1, y2))) return false
        }
        return true
    }

    /** Whether each lane at `t` is near enough to this progress of its way. */
    private keepsAt(t: number, p: number): boolean {
        const { live, limits, real, starting, going } = this
        this.reads(t, real)
        for (let n = 0; n < live.length; n++) {
            const i = live[n]!
            const drawn = starting[i]! + going[i]! * p
            const off = this.clamp(drawn, i) - this.clamp(real[i]!, i)
            if (!(Math.abs(off) <= limits[i]!)) return false
        }
        return true
    }

    /** Draws `[t, last]` with as few curves as keep near enough, from `a`. */
    private curves(t: number, last: number): void {
        const { a, b } = this
        let step = last - t
        let since = t
        this.legs(t)
        const { live, spring, widest, largest } = this
        const clock = new Clock(this.zero, this.speed, this.origin, this.pass)
        while (t < last - EPSILON) {
            step = Math.min(step, last - t)
            let next: number
            let easing: string | null
            for (;;) {
                let sure = false
                if (widest > 0) {
                    step = strideOf(
                        spring!,
                        clock,
                        t,
                        since,
                        step,
                        last,
                        widest,
                        largest,
                        this.loose,
                        this.bulk
                    )
                    // one that is near enough is said below 0
                    if (step < 0) {
                        step = -step
                        sure = this.within(t) && this.within(t + step)
                    }
                }
                next = t + step
                if (next >= last - EPSILON) {
                    next = last
                    sure = false
                    this.ends(next, b)
                } else this.reads(next, b)
                easing =
                    sure && !Number.isNaN(easeIn)
                        ? cubic(easeIn, easeOut)
                        : this.near(t, next, since, sure)
                if (easing !== null || step <= SHORTEST) break
                step = Math.max(SHORTEST, step * SHRINK)
            }
            this.key(t, easing ?? 'linear')
            // the speed it ends with
            since = next - BEFORE
            t = Math.min(last, t + step)
            for (let n = 0; n < live.length; n++) a[live[n]!] = b[live[n]!]!
            step *= 1.6
        }
    }

    /** The next instant after `t` at which some lane goes another way. */
    private turnOf(t: number): number {
        const { lanes } = this.item
        let next = this.until
        for (let i = 0; i < lanes.length; i++) {
            const turns = turnAfter(lanes[i]!, this.timeAt(i, t))
            const time = (turns - this.starts[i]!) / this.paces[i]!
            if (time > t + EPSILON && time < next) next = time
        }
        return next
    }

    /** The browser's own easing that draws all of it exactly, if one does; `''` when nothing moves. */
    private ownOf(t: number, next: number): string | null {
        const { lanes } = this.item
        let easing = ''
        for (let i = 0; i < lanes.length; i++) {
            const own = easingOver(
                lanes[i]!,
                this.timeAt(i, t),
                this.timeAt(i, next)
            )
            // at rest it goes along with any
            if (own === '') continue
            if (own === null || (easing !== '' && easing !== own)) return null
            easing = own
        }
        // between numbers the browser does not take, its easing goes elsewhere
        if (easing !== '' && this.least !== null) {
            const { a, b } = this
            this.ends(next, b)
            for (let i = 0; i < a.length; i++)
                if (this.outside(a[i]!, i) || this.outside(b[i]!, i))
                    return null
        }
        return easing
    }

    /** All of it. `turn`: as `framesOf` has it. */
    walk(turn: boolean): Keyframe[] {
        const { a, b, until, fitted, limits } = this
        const { lanes } = this.item
        let t = this.from
        for (let i = 0; i < lanes.length; i++)
            a[i] = lanes[i]!.value(this.timeAt(i, t))
        // before the first of the frames
        if (!fitted && this.phase > EPSILON) this.key(t, 'linear')
        while (t < until - EPSILON) {
            const next = this.turnOf(t)
            const easing = this.ownOf(t, next)
            if (!fitted) this.samples(t, next, easing === '')
            else if (easing === null) this.curves(t, next)
            else {
                this.key(t, easing || 'linear')
                this.ends(next, a)
            }
            t = next
            if (turn && t >= until - EPSILON) break
            // a step at this very instant is drawn as the jump it is
            let jumps = false
            for (let i = 0; i < lanes.length; i++) {
                b[i] = lanes[i]!.value(this.timeAt(i, t))
                if (Math.abs(a[i]! - b[i]!) > limits[i]!) jumps = true
            }
            if (jumps) this.key(t, 'linear')
            for (let i = 0; i < lanes.length; i++) a[i] = b[i]!
            if (jumps && !fitted) this.key(t, 'linear')
        }
        this.key(until, 'linear')
        return this.frames
    }
}

/**
 * What the browser and the eye take of each number of a shape: how far it may
 * be drawn from the real one, and up from where to where the browser takes it
 * (`least` is `null` where it takes any).
 */
interface Bounds {
    readonly shape: Shape
    readonly limits: readonly number[]
    readonly most: readonly number[]
    readonly least: readonly number[] | null
    /** Which are written as integers; `null`: none. */
    readonly whole: readonly boolean[] | null
}

/** Those of the shape drawn last: the items of a page mostly share one. */
let bounds: Bounds | null = null

function boundsOf(shape: Shape): Bounds {
    const { declarations, count } = shape
    const limits = new Array<number>(count).fill(Number.POSITIVE_INFINITY)
    const most = new Array<number>(count).fill(Number.POSITIVE_INFINITY)
    let least: number[] | null = null
    let whole: boolean[] | null = null
    for (const { name, parts } of declarations) {
        for (const part of parts) {
            const { lane, close, steps } = part
            // an integer is drawn as the nearest one: no more than the next
            const limit = steps === 1 ? 0.75 : limitOf(close, name)
            if (steps === 1) (whole ??= [])[lane] = true
            // one shown in two places is held to the finer
            limits[lane] = Math.min(limits[lane]!, limit)
            if (part.least === Number.NEGATIVE_INFINITY) continue
            least ??= new Array<number>(count).fill(Number.NEGATIVE_INFINITY)
            least[lane] = part.least
            most[lane] = part.most
        }
    }
    // one nothing shows
    for (let i = 0; i < count; i++)
        if (limits[i] === Number.POSITIVE_INFINITY) limits[i] = 0.0001
    return { shape, limits, most, least, whole }
}

/** How often a fitted curve is held against the movement: at least so many times, and so many seconds apart. */
const PROBES = 5
const PROBE = 1 / 60
const probesOver = (span: number): number =>
    Math.max(PROBES, Math.ceil(span / PROBE))
/** Where, from 0 to 1. The middle first: it is most often wrong there. */
const probeAt = (k: number, probes: number): number => {
    const middle = probes >> 1
    return (((k + middle) % probes) + 0.5) / probes
}

const round = (y: number): number => Math.round(y * 1e5) / 1e5

/** An easing whose time runs evenly, over two progresses. */
const cubic = (y1: number, y2: number): string =>
    `cubic-bezier(.333333,${decimal(round(y1))},.666667,${decimal(round(y2))})`

/** Where a spring let go at rest is, `s` seconds later, as a part of its way. */
const swayAt = ({ alpha, beta }: DampingRegime, s: number): number =>
    Math.exp(-alpha * s) *
    (beta === 0
        ? 1 + alpha * s
        : Math.cos(beta * s) + (alpha * Math.sin(beta * s)) / beta)

/** The progress of a curve of evenly run time over `y1` and `y2`, at `u`. */
const progressAt = (u: number, y1: number, y2: number): number => {
    const v = 1 - u
    return 3 * u * v * (v * y1 + u * y2) + u * u * u
}

/** How close to its limit a curve is not told of by `strideOf`, as a part of it. */
const DOUBT = 1e-6

/** The progress of the curve `strideOf` told of: its two inner points, or `NaN`. */
let easeIn = 0
let easeOut = 0

/**
 * How far to go from `s`, a time of a spring let go at rest, with one curve:
 * the first step of `step` and those `SHRINK` as long after it that is near
 * enough at every probe, below 0. Lanes on it differ in size only, so what
 * `near` finds of each is told from the size that shows most, without reading
 * one of them. Above 0: a step this cannot tell of, for `near` to try. That is
 * one up to the end (`left`), one within `DOUBT` of a limit, or the shortest.
 *
 * `ago`: how long before `s` the speed it sets off with is read. `rate`:
 * seconds of the spring in a second of its timeline, which `step`
 * counts. `widest` is of what the browser takes any number of, and refuses a
 * step; `largest` is of all, and allows one. `loose`: how far a lane may be
 * from its place and be there, and `bulk` how large its numbers are, as parts
 * of its way.
 */
function strideOf(
    spring: DampingRegime,
    clock: Clock,
    t: number,
    since: number,
    step: number,
    last: number,
    widest: number,
    largest: number,
    loose: number,
    bulk: number
): number {
    const { alpha, beta, omega2 } = spring
    const { rate } = clock
    const s = clock.of(t)
    // it mostly sets off where the last one ended
    if (swayed !== spring || swayedAt !== s) swayTo(spring, s)
    const x = swayedX
    const v = later(alpha, omega2, x, swayedV, (t - since) * rate)
    const no = (1 + DOUBT) / widest
    const yes = (1 - DOUBT) / largest
    while (step > SHORTEST) {
        const length = step * rate
        swayTo(spring, clock.of(t + step))
        const y = swayedX
        const w = later(alpha, omega2, y, swayedV, BEFORE * rate)
        const go = y - x
        const c1 = (v * length) / 3
        const back = (w * length) / 3
        const way = Math.abs(go)
        if (!(Math.abs(c1) < 49 * way && Math.abs(go - back) < 49 * way))
            return step
        // the probe in the middle tells of most that are too long
        const probes = probesOver(step)
        const u = ((probes >> 1) + 0.5) / probes
        const r = 1 - u
        const now = u * (3 * r * (r * c1 + u * (go - back)) + u * u * go)
        const off = Math.abs(x + now - swayAt(spring, s + u * length))
        if (step >= last - EPSILON - t) {
            // a lane that is over then is at its place instead
            const slip = (loose * (Math.abs(c1) + Math.abs(back))) / (go * go)
            if (
                !(loose < way / 2) ||
                !(off > no + way * slip + loose * (Math.abs(now / go) + slip))
            )
                return step
        } else if (!(off > no)) {
            const far = strays(
                spring,
                s,
                length,
                probes,
                x,
                go,
                c1,
                go - back,
                yes,
                no,
                off < yes
            )
            if (far === 0) return step
            if (far < 0) {
                easeIn = c1 / go
                easeOut = 1 - back / go
                // what a rounding makes of them is the same for every lane
                if (
                    !(
                        way >
                        1e-4 * bulk * (1 + Math.abs(easeIn) + Math.abs(easeOut))
                    ) ||
                    !(clear(easeIn) && clear(easeOut))
                )
                    easeIn = Number.NaN
                return -step
            }
        }
        step = Math.max(SHORTEST, step * SHRINK)
    }
    return step
}

/** What time it is for a spring when it is `t` from now. */
class Clock {
    /** Its seconds in a second of now. */
    readonly rate: number
    constructor(
        readonly zero: number,
        readonly speed: number,
        readonly origin: number,
        readonly pass: number
    ) {
        this.rate = speed * pass
    }

    of(t: number): number {
        return (this.zero + t * this.speed - this.origin) * this.pass
    }
}

/** The spring `swayTo` was asked of last, when, and what it said. */
let swayed: DampingRegime | null = null
let swayedAt = 0
let swayedX = 0
let swayedV = 0
/** The parts of that: a cosine, a sine over how fast it swings, and what they fade by. */
let swayedU = 0
let swayedW = 0
let swayedE = 0

/** Where a spring let go at rest is, `s` seconds later, and how fast. */
function swayTo(spring: DampingRegime, s: number): void {
    const { alpha, beta } = spring
    const e = Math.exp(-alpha * s)
    let u = 1
    let w = s
    if (beta !== 0) {
        const turn = beta * s
        u = Math.cos(turn)
        w = Math.sin(turn) / beta
    }
    swayedU = u
    swayedW = w
    swayedE = e
    swayedX = e * (u + alpha * w)
    swayedV = -e * spring.omega2 * w
    swayedAt = s
    swayed = spring
}

/** The speed `v` of a spring at `x`, as it was `ago`, an instant before. */
function later(
    alpha: number,
    omega2: number,
    x: number,
    v: number,
    ago: number
): number {
    const push = -omega2 * x - 2 * alpha * v
    return v - ago * (push - 0.5 * ago * (-omega2 * v - 2 * alpha * push))
}

/** Whether a number is far enough from where it would be rounded the other way. */
const clear = (y: number): boolean => {
    const part = Math.abs(y) * 1e5
    return Math.abs(part - Math.floor(part) - 0.5) > 1e-4
}

/**
 * How a cubic over `length` from `s` keeps to a spring let go at rest, a part
 * of its way: from `x`, over `x + c1` and `x + c2`, to `x + go`. Below 0: it is
 * within `yes` of it at every probe. Above 0: it is past `no` at one. 0:
 * neither.
 */
function strays(
    spring: DampingRegime,
    s: number,
    length: number,
    probes: number,
    x: number,
    go: number,
    c1: number,
    c2: number,
    yes: number,
    no: number,
    /** Whether it is within `yes` in the middle, where it is no further than `no`. */
    middle: boolean
): number {
    const { alpha, beta } = spring
    let told = middle ? -1 : 0
    let k = (probes >> 1) + 1
    for (let left = probes; left > 1; left--) {
        const u = (k + 0.5) / probes
        const r = 1 - u
        const at = s + u * length
        const real =
            Math.exp(-alpha * at) *
            (beta === 0
                ? 1 + alpha * at
                : Math.cos(beta * at) + (alpha * Math.sin(beta * at)) / beta)
        const off = Math.abs(
            x + u * (3 * r * (r * c1 + u * c2) + u * u * go) - real
        )
        if (off > no) return 1
        if (!(off < yes)) told = 0
        if (++k === probes) k = 0
    }
    return told
}
