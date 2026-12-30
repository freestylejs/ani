import type * as core from '@freestylejs/ani-core'
import type { Rng } from './rng.ts'

// Everything the runner generates is plain data: motions, subjects and
// operations are JSON, so a failing run replays from its op list alone.

export type Values = Record<string, number>
export type Ani = typeof core.ani

export type WaySpec =
    | { t: 'curve'; duration: number; ease: string | readonly number[] }
    | { t: 'spring'; duration: number; bounce: number }

export type MotionSpec =
    | { t: 'to' | 'set'; to: Values; way: WaySpec | null }
    | { t: 'delay'; seconds: number; child: MotionSpec }
    | { t: 'sequence' | 'parallel'; children: MotionSpec[] }
    | { t: 'stagger'; offset: number; children: MotionSpec[] }
    /** `count` 0: it never ends. */
    | { t: 'loop'; count: number; child: MotionSpec }

export type SubjectType = 'value' | 'list'

export interface SubjectSpec {
    type: SubjectType
    initial: Values
    /** How many items; 1 for a value. */
    count: number
    way: WaySpec | null
}

const PROPS = [
    'opacity',
    'width',
    'height',
    'top',
    'left',
    'translateX',
    'translateY',
    'rotate',
    'scale',
] as const

const RANGES: Record<string, readonly [number, number]> = {
    opacity: [0, 1],
    scale: [0.2, 2],
    rotate: [-180, 180],
}
const DEFAULT_RANGE = [-300, 300] as const
const EASES = ['linear', 'ease', 'in', 'out', 'inOut'] as const

function genProps(rng: Rng): string[] {
    const count = rng.int(1, 3)
    const pool: string[] = [...PROPS]
    const props: string[] = []
    for (let i = 0; i < count; i++)
        props.push(...pool.splice(rng.int(0, pool.length - 1), 1))
    return props
}

export function genValues(rng: Rng, props: readonly string[]): Values {
    const values: Values = {}
    for (const prop of props) {
        const [min, max] = RANGES[prop] ?? DEFAULT_RANGE
        values[prop] = rng.float(min, max)
    }
    return values
}

/** Some of the keys, at least one. */
export function subset(rng: Rng, props: readonly string[]): string[] {
    const some = props.filter(() => rng.chance(0.7))
    return some.length > 0 ? some : [rng.pick(props)]
}

export function genWay(rng: Rng): WaySpec | null {
    switch (rng.weighted([3, 4, 3])) {
        case 0:
            return null
        case 1:
            return {
                t: 'curve',
                duration: rng.float(0.01, 0.5),
                ease: rng.chance(0.5)
                    ? rng.pick(EASES)
                    : [
                          rng.float(0, 1),
                          rng.float(-0.5, 1.5),
                          rng.float(0, 1),
                          rng.float(-0.5, 1.5),
                      ],
            }
        default:
            return {
                t: 'spring',
                duration: rng.float(0.1, 1.5),
                bounce: rng.float(-0.9, 0.9),
            }
    }
}

const step = (rng: Rng, props: readonly string[]): MotionSpec => ({
    t: rng.chance(0.15) ? 'set' : 'to',
    to: genValues(rng, subset(rng, props)),
    way: genWay(rng),
})

/** A random small motion of `props`; one that never ends comes last or alone. */
export function genMotion(
    rng: Rng,
    props: readonly string[],
    depth = 0
): MotionSpec {
    if (depth >= 2 || rng.chance(0.4)) return step(rng, props)
    const child = () => genMotion(rng, props, depth + 1)
    switch (rng.weighted([4, 2, 2, 2, 2])) {
        case 0:
            return {
                t: 'sequence',
                children: Array.from({ length: rng.int(1, 3) }, child),
            }
        case 1:
        case 2: {
            // what goes on at once moves keys of its own
            const children = props.map((prop) =>
                genMotion(rng, [prop], depth + 1)
            )
            return rng.chance(0.5)
                ? { t: 'parallel', children }
                : { t: 'stagger', offset: rng.float(0, 0.1), children }
        }
        case 3:
            return { t: 'delay', seconds: rng.float(0, 0.3), child: child() }
        default:
            return {
                t: 'loop',
                count: depth === 0 && rng.chance(0.5) ? 0 : rng.int(1, 3),
                child: child(),
            }
    }
}

export function buildWay(ani: Ani, way: WaySpec): core.Transition {
    return way.t === 'spring'
        ? ani.spring({ duration: way.duration, bounce: way.bounce })
        : ani.curve({ duration: way.duration, ease: way.ease as core.Ease })
}

export function buildMotion(ani: Ani, spec: MotionSpec): core.Motion<any> {
    const all = (children: MotionSpec[]) =>
        children.map((child) => buildMotion(ani, child))
    switch (spec.t) {
        case 'set':
            return ani.set({ ...spec.to })
        case 'to':
            return spec.way === null
                ? ani.to({ ...spec.to })
                : ani.to({ ...spec.to }, buildWay(ani, spec.way))
        case 'delay':
            return ani.delay(spec.seconds, buildMotion(ani, spec.child))
        case 'sequence':
            return ani.sequence(all(spec.children))
        case 'parallel':
            return ani.parallel(all(spec.children))
        case 'stagger':
            return ani.stagger(all(spec.children), spec.offset)
        default:
            return spec.count === 0
                ? ani.loop(buildMotion(ani, spec.child))
                : ani.loop(buildMotion(ani, spec.child), spec.count)
    }
}

export function genSubject(rng: Rng): SubjectSpec {
    const type = rng.chance(0.65) ? 'value' : 'list'
    return {
        type,
        initial: genValues(rng, genProps(rng)),
        count: type === 'value' ? 1 : rng.int(2, 20),
        way: genWay(rng),
    }
}
