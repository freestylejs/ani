/**
 * What a definition says about each key: its steps, by when they start. Read
 * out of the tree once and remembered on the node; a pose never comes here.
 */
import { fail } from './fault'
import type { How } from './how'
import {
    alone,
    assertReachable,
    endless,
    isFields,
    Node,
    offsetOf,
    SELF,
    stepOf,
} from './node'

declare const __ANI_DEV__: boolean

/** One step of one key: at `at` seconds, go to `to`; `how` null is at once. */
export interface Step {
    readonly at: number
    readonly to: unknown
    readonly how: How | null
}

/** The steps of one key, and the turn it repeats for ever after them, if it does. */
export interface Plan {
    /** Every step goes to a number, so a one-number key takes the plan as it is. */
    readonly plain: boolean
    readonly steps: readonly Step[]
    readonly cycle: Cycle | null
}

export interface Cycle {
    readonly at: number
    readonly period: number
    readonly steps: readonly Step[]
}

export interface Read {
    /** The seconds the motion takes as written; springs settle after it. */
    readonly span: number
    readonly keys: readonly (readonly [key: string, plan: Plan])[]
}

/** Instants closer than this are one (float noise of added durations). */
const EPSILON = 1e-9

/** A node with time in it. */
export const node = (
    kind: Node['kind'],
    body: unknown,
    how?: How,
    amount?: unknown
): Node => new Node(kind, body, how, amount, read)

/** How long a motion takes as written. */
function spanOf(value: unknown, how: How): number {
    if (!(value instanceof Node)) return how.duration
    const { kind, body, amount } = value
    let longest = 0
    switch (kind) {
        case 'to': {
            const way = value.how ?? how
            if (body instanceof Node) return spanOf(body, way)
            if (!isFields(body)) return way.duration
            for (const key in body)
                longest = Math.max(longest, spanOf(body[key], way))
            return longest
        }
        case 'set':
            return 0
        case 'delay':
            return amount
        case 'loop':
            // no turns, or turns that take no time
            longest = amount === 0 ? 0 : spanOf(body, how)
            return longest === 0 ? 0 : longest * amount
        case 'sequence':
            for (const child of body) longest += spanOf(child, how)
            return longest
        default:
            body.forEach((child: unknown, i: number) => {
                const at =
                    kind === 'stagger' ? offsetOf(amount, i, body.length) : 0
                longest = Math.max(longest, at + spanOf(child, how))
            })
            return longest
    }
}

interface Flat extends Step {
    readonly key: string
}
interface FlatCycle {
    readonly at: number
    readonly period: number
    readonly steps: Flat[]
}

const isPose = (value: unknown): value is Node =>
    value instanceof Node &&
    (value.kind === 'to' || value.kind === 'set') &&
    isFields(value.body)

/** Of the values one `parallel` sends to a key at one instant, the last written is the one. */
function unlessLater(child: unknown, later: readonly unknown[]): unknown {
    if (!isPose(child)) return child
    const taken = later.filter(isPose)
    const kept = Object.entries(child.body).filter(
        ([key]) => !taken.some((pose) => key in pose.body)
    )
    return kept.length === Object.keys(child.body).length
        ? child
        : node(child.kind, Object.fromEntries(kept), child.how)
}

function flatten(
    value: unknown,
    key: string,
    at: number,
    how: How,
    out: Flat[],
    cycles: FlatCycle[]
): void {
    if (!(value instanceof Node)) {
        out.push({ key, at, to: value, how })
        return
    }
    const { kind, body, amount } = value
    switch (kind) {
        case 'to':
        case 'set': {
            const way = kind === 'set' ? null : (value.how ?? how)
            if (body instanceof Node) {
                flatten(body, key, at, way!, out, cycles)
                return
            }
            if (!isFields(body)) {
                out.push({ key, at, to: body, how: way })
                return
            }
            if (key !== SELF)
                fail(
                    'ANI_INVALID_CONFIG',
                    __ANI_DEV__
                        ? `"${key}" is one value, its motion names keys (${Object.keys(body).join(', ')}).`
                        : ''
                )
            for (const field in body)
                if (way === null)
                    out.push({ key: field, at, to: body[field], how: null })
                else flatten(body[field], field, at, way, out, cycles)
            return
        }
        case 'delay':
            return
        case 'loop': {
            const period = spanOf(body, how)
            if (amount > 0 && endless(body)) {
                // its first turn never ends
                flatten(body, key, at, how, out, cycles)
            } else if (amount === Number.POSITIVE_INFINITY) {
                const steps: Flat[] = []
                flatten(body, key, 0, how, steps, [])
                if (period > 0) cycles.push({ at, period, steps })
                else
                    for (const step of steps)
                        out.push({ ...step, at: step.at + at })
            } else {
                for (let i = 0; i < amount; i++)
                    flatten(body, key, at + i * period, how, out, cycles)
            }
            return
        }
        default: {
            let start = at
            body.forEach((child: unknown, i: number) => {
                flatten(
                    kind === 'parallel'
                        ? unlessLater(child, body.slice(i + 1))
                        : child,
                    key,
                    kind === 'stagger'
                        ? at + offsetOf(amount, i, body.length)
                        : start,
                    how,
                    out,
                    cycles
                )
                if (kind === 'sequence') start += spanOf(child, how)
            })
        }
    }
}

/** By start, in the written order where two start together (the sort is stable). */
const byStart = (a: Step, b: Step): number =>
    Math.round(a.at / EPSILON) - Math.round(b.at / EPSILON)

/** Of two steps that take a key at one instant, the later written one is the one. */
const winners = (steps: readonly Step[]): Step[] =>
    steps.filter((step, i) => {
        const next = steps[i + 1]
        return !(
            step.how !== null &&
            step.how.duration > 0 &&
            next !== undefined &&
            Math.abs(next.at - step.at) <= EPSILON
        )
    })

/** The steps of a definition, per key. */
export function read(value: Node, how: How): Read {
    if (value.memo !== null && value.memoHow === how) return value.memo
    const steps: Flat[] = []
    const cycles: FlatCycle[] = []
    flatten(value, SELF, 0, how, steps, cycles)
    steps.sort(byStart)
    const byKey = new Map<string, { steps: Step[]; cycle: Cycle | null }>()
    const planOf = (key: string) => {
        let plan = byKey.get(key)
        if (plan === undefined) {
            plan = { steps: [], cycle: null }
            byKey.set(key, plan)
        }
        return plan
    }
    for (const step of steps) planOf(step.key).steps.push(step)
    for (const { at, period, steps: turn } of cycles) {
        turn.sort(byStart)
        for (const key of new Set(turn.map((step) => step.key))) {
            const plan = planOf(key)
            if (
                plan.cycle !== null ||
                plan.steps.some(
                    (step) => step.at + (step.how?.duration ?? 0) > at + EPSILON
                )
            )
                fail(
                    'ANI_UNREACHABLE_NODE',
                    __ANI_DEV__
                        ? `${key === SELF ? 'the value' : `"${key}"`} is moved by an endless loop and by another motion.`
                        : '',
                    RangeError
                )
            plan.cycle = {
                at,
                period,
                steps: winners(turn.filter((step) => step.key === key)),
            }
        }
    }
    const plain = (step: Step) => typeof step.to === 'number'
    const keys = [...byKey].map(
        ([key, { steps: all, cycle }]): readonly [string, Plan] => {
            const kept = winners(all)
            return [
                key,
                {
                    plain:
                        kept.every(plain) &&
                        (cycle === null || cycle.steps.every(plain)),
                    steps: kept,
                    cycle,
                },
            ]
        }
    )
    value.memoHow = how
    value.memo = { span: spanOf(value, how), keys }
    return value.memo
}

/**
 * A definition that staggers a list somewhere inside, as one definition an
 * item: each waits its turn, and at the end for the others. Items before
 * `from` take no part: the first of the rest waits for no one.
 */
export function deal(
    value: unknown,
    count: number,
    how: How,
    from = 0
): unknown[] {
    const items = <T>(make: (index: number) => T): T[] =>
        Array.from({ length: count }, (_, i) => make(i))
    if (!(value instanceof Node) || value.deal === null)
        return items(() => value)
    const { kind, body, amount } = value
    const way = value.how ?? how
    if (kind === 'each') {
        const wait = (time: number) =>
            node('delay', null, undefined, Math.max(0, time))
        const motions = items((i) =>
            typeof body === 'function'
                ? alone(stepOf(body(i, count), 'stagger()'))
                : (body as Node)
        )
        const turns = items((i) => offsetOf(amount, i, count))
        const first = from > 0 ? Math.min(...turns.slice(from)) : 0
        const starts = turns.map((turn) => turn - first)
        const ends = motions.map(
            (motion, i) => starts[i]! + spanOf(motion, way)
        )
        const total = Math.max(0, ...ends.slice(from))
        return items((i) =>
            node(
                'sequence',
                total === Number.POSITIVE_INFINITY
                    ? [wait(starts[i]!), motions[i]]
                    : [wait(starts[i]!), motions[i], wait(total - ends[i]!)]
            )
        )
    }
    if (!Array.isArray(body)) {
        const dealt = deal(body, count, way, from)
        return items((i) => node(kind, dealt[i], value.how, amount))
    }
    const children = body.map((child) => deal(child, count, way, from))
    return items((i) => {
        const mine = children.map((child) => child[i])
        if (kind === 'sequence') assertReachable(mine)
        return node(kind, mine, value.how, amount)
    })
}

/** Whether two plans, written apart, are the same steps. */
export function samePlan(a: Plan | null, b: Plan | null): boolean {
    if (a === b) return true
    if (a === null || b === null) return false
    const { cycle } = a
    const other = b.cycle
    return (
        sameSteps(a.steps, b.steps) &&
        (cycle === other ||
            (cycle !== null &&
                other !== null &&
                cycle.at === other.at &&
                cycle.period === other.period &&
                sameSteps(cycle.steps, other.steps)))
    )
}

function sameSteps(a: readonly Step[], b: readonly Step[]): boolean {
    if (a.length !== b.length) return false
    for (let i = 0; i < a.length; i++) {
        const x = a[i]!
        const y = b[i]!
        if (x.at !== y.at || x.how !== y.how || x.to !== y.to) return false
    }
    return true
}
