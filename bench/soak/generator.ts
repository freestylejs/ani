import type { Op, OpKind } from './ops.ts'
import type { Rng } from './rng.ts'
import {
    genMotion,
    genSubject,
    genValues,
    type SubjectType,
    subset,
} from './spec.ts'
import type { Subject, World } from './world.ts'

/** Frames of population churn (0 -> max -> 0, twice) before it holds at max. */
export const RAMP_FRAMES = 1000
const RAMP_PERIOD = 500
/** Frames the population needs after the ramp to be back at max. */
export const FILL_FRAMES = 40
const EVENT_ONE_IN = 200
const REDUCED_MOTION_FRAMES = 30
const MAX_BINDINGS = 4
const MAX_LISTENERS = 6
const MAX_OPS_PER_FRAME = 5

type RandomKind = Exclude<OpKind, 'frame' | 'advance' | 'hidden' | 'rm'>

const WEIGHTS: ReadonlyArray<readonly [RandomKind, number]> = [
    ['create', 3],
    ['to', 46],
    ['set', 6],
    ['stop', 3],
    ['pause', 6],
    ['play', 8],
    ['finish', 2],
    ['seek', 6],
    ['resize', 3],
    ['bind', 8],
    ['unbind', 4],
    ['sub', 6],
    ['unsub', 4],
    ['dispose', 3],
]
const WEIGHT_VALUES = WEIGHTS.map(([, weight]) => weight)

const ANY: readonly SubjectType[] = ['value', 'list']

/** Population wanted at `frame`: churn through the ramp, then hold at `max`. */
export function targetPopulation(frame: number, max: number): number {
    if (frame >= RAMP_FRAMES) return max
    const triangle = 1 - Math.abs((frame % RAMP_PERIOD) / (RAMP_PERIOD / 2) - 1)
    return Math.round(max * triangle)
}

/**
 * The run as a stream of ops. It reads the world between ops (population,
 * statuses, which bindings exist) and draws every random choice from `rng`.
 */
export function* generate(
    rng: Rng,
    world: World,
    max: number
): Generator<Op, never, undefined> {
    let hidden = false
    let reducedMotionOffAt = -1

    const pickFrom = (types: readonly SubjectType[]): Subject | null => {
        let total = 0
        for (const type of types) total += world.byType[type].length
        if (total === 0) return null
        let roll = rng.int(0, total - 1)
        for (const type of types) {
            const list = world.byType[type]
            if (roll < list.length) return list[roll]!
            roll -= list.length
        }
        return null
    }

    // A few draws to land on a subject the op can act on; the last one wins.
    const pickWhere = (
        types: readonly SubjectType[],
        fits: (sub: Subject) => boolean
    ): Subject | null => {
        let sub: Subject | null = null
        for (let i = 0; i < 4; i++) {
            sub = pickFrom(types)
            if (sub === null || fits(sub)) return sub
        }
        return sub
    }

    /** An item of a list, or all of it. */
    const item = (sub: Subject): number | null =>
        sub.type === 'list' && rng.chance(0.3) ? rng.int(0, 19) : null

    const create = (): Op => ({
        k: 'create',
        id: world.nextId++,
        watched: rng.chance(0.8),
        spec: genSubject(rng),
    })

    const dispose = (): Op[] => {
        const sub = pickFrom(ANY)
        if (sub === null) return []
        const ops: Op[] = [{ k: 'dispose', s: sub.id }]
        // holding at max: the object that leaves is replaced at once
        if (world.frameNo >= RAMP_FRAMES) ops.push(create())
        return ops
    }

    const unbind = (sub: Subject): Op[] => {
        const ids = [...sub.bindings.keys()]
        if (ids.length === 0) return []
        return [{ k: 'unbind', s: sub.id, b: rng.pick(ids) }]
    }

    const unsub = (sub: Subject): Op[] => {
        const ids = [...sub.listeners.keys()].filter((id) => id !== 0)
        if (ids.length === 0) return []
        return [{ k: 'unsub', s: sub.id, l: rng.pick(ids) }]
    }

    const operate = (kind: RandomKind): Op[] => {
        switch (kind) {
            case 'create':
                return world.population < max ? [create()] : []
            case 'dispose':
                return dispose()
            case 'to': {
                const sub = pickFrom(ANY)
                if (sub === null) return []
                const at = item(sub)
                const motion = genMotion(rng, sub.props)
                return [
                    {
                        k: 'to',
                        s: sub.id,
                        motion,
                        // a speed is of a key that moves first
                        velocity:
                            motion.t === 'to' && rng.chance(0.3)
                                ? Object.fromEntries(
                                      subset(rng, Object.keys(motion.to)).map(
                                          (key) => [key, rng.float(-500, 500)]
                                      )
                                  )
                                : null,
                        stagger:
                            sub.type === 'list' &&
                            at === null &&
                            rng.chance(0.5)
                                ? rng.float(0, 0.05)
                                : null,
                        at,
                        line: world.nextId++,
                    },
                ]
            }
            case 'set': {
                const sub = pickFrom(ANY)
                if (sub === null) return []
                const to = genValues(rng, subset(rng, sub.props))
                return [{ k: 'set', s: sub.id, to, at: item(sub) }]
            }
            case 'stop': {
                const sub = pickFrom(ANY)
                return sub === null ? [] : [{ k: 'stop', s: sub.id }]
            }
            case 'pause':
            case 'play':
            case 'finish':
            case 'seek': {
                const sub = pickWhere(ANY, (s) => s.lines.size > 0)
                if (sub === null || sub.lines.size === 0) return []
                const line = rng.pick([...sub.lines.keys()])
                return [
                    kind === 'seek'
                        ? {
                              k: kind,
                              s: sub.id,
                              line,
                              time: rng.float(-0.1, 1.5),
                          }
                        : { k: kind, s: sub.id, line },
                ]
            }
            case 'resize': {
                const sub = pickFrom(['list'])
                if (sub === null) return []
                return [{ k: 'resize', s: sub.id, count: rng.int(0, 20) }]
            }
            case 'bind': {
                const sub = pickFrom(ANY)
                if (sub === null) return []
                if (sub.bindings.size >= MAX_BINDINGS) return unbind(sub)
                const many =
                    sub.type === 'list' && rng.chance(0.5)
                        ? rng.int(1, 20)
                        : null
                return [
                    {
                        k: 'bind',
                        s: sub.id,
                        b: world.nextId++,
                        at:
                            sub.type === 'list' && many === null
                                ? rng.int(0, 19)
                                : 0,
                        many,
                    },
                ]
            }
            case 'unbind': {
                const sub = pickWhere(ANY, (s) => s.bindings.size > 0)
                return sub === null ? [] : unbind(sub)
            }
            case 'sub': {
                const sub = pickFrom(ANY)
                if (sub === null) return []
                if (sub.listeners.size >= MAX_LISTENERS) return unsub(sub)
                return [
                    {
                        k: 'sub',
                        s: sub.id,
                        l: world.nextId++,
                        seed: rng.int(0, 2 ** 31 - 1),
                    },
                ]
            }
            case 'unsub': {
                const sub = pickWhere(ANY, (s) => s.listeners.size > 1)
                return sub === null ? [] : unsub(sub)
            }
            default:
                return []
        }
    }

    for (let frame = 0; ; frame++) {
        // population control: walk toward the target in bounded steps
        const target = targetPopulation(frame, max)
        const step = Math.max(1, Math.ceil(max / 25))
        const gap = target - world.population
        for (let i = 0; i < Math.min(Math.abs(gap), step); i++) {
            if (gap > 0) yield create()
            else yield* dispose().slice(0, 1)
        }

        const count = rng.int(0, MAX_OPS_PER_FRAME)
        for (let i = 0; i < count; i++) {
            const kind = WEIGHTS[rng.weighted(WEIGHT_VALUES)]![0]
            yield* operate(kind)
        }

        yield { k: 'frame' }

        if (frame === reducedMotionOffAt) yield { k: 'rm', on: false }
        if (rng.chance(1 / EVENT_ONE_IN)) {
            const event = rng.int(0, 2)
            if (event === 0) {
                yield { k: 'advance', ms: 2000 }
            } else if (event === 1) {
                hidden = !hidden
                yield { k: 'hidden', on: hidden }
            } else {
                const on = !world.reducedMotion
                if (on) reducedMotionOffAt = frame + REDUCED_MOTION_FRAMES
                yield { k: 'rm', on }
            }
        }
    }
}
