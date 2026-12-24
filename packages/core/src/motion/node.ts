/**
 * What a definition is made of. A node is a plain, unchanging value: it knows
 * no element, no clock and no motion that is playing.
 */
import { fail, OFFSET, shown } from './fault'
import { How, seconds } from './how'
import type { Read } from './read'

declare const __ANI_DEV__: boolean

type Kind =
    | 'to'
    | 'set'
    | 'delay'
    | 'sequence'
    | 'parallel'
    | 'stagger'
    | 'loop'
    | 'each'

type Dealer = (node: Node, count: number, how: How) => unknown[]

/**
 * A definition as the engine reads it. `body` is what it holds (values, a
 * node, or nodes), `amount` what a kind counts in: seconds of a delay, turns
 * of a loop, the offset of a stagger.
 */
export class Node {
    readonly kind: Kind
    readonly body: any
    readonly how: How | undefined
    readonly amount: any
    /**
     * What reads its steps out of it, `null` for a pose, which needs none.
     * Carried by the node, so an app that only sends poses ships no reader.
     */
    readonly read: ((node: Node, how: How) => Read) | null
    /** It holds a stagger over the items of a list: this deals it out, one motion an item. */
    readonly deal: Dealer | null
    /** What was read, for the default way it was read with: read once, however often it plays. */
    memo: Read | null = null
    memoHow: How | null = null

    constructor(
        kind: Kind,
        body: unknown,
        how: How | undefined,
        amount: unknown,
        reader: ((node: Node, how: How) => Read) | null,
        dealer: Dealer | null = dealerIn(body)
    ) {
        this.kind = kind
        this.body = body
        this.how = how
        this.amount = amount
        this.read = reader
        this.deal = dealer
    }
}

function dealerIn(body: unknown): Dealer | null {
    if (body instanceof Node) return body.deal
    if (Array.isArray(body))
        for (const child of body)
            if (child instanceof Node && child.deal !== null) return child.deal
    return null
}

/** Values that name keys, as opposed to one value, a motion or a way. */
export const isFields = (
    value: unknown
): value is { readonly [key: string]: unknown } =>
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    !(value instanceof Node) &&
    !(value instanceof How)

function assertLeaf(value: unknown, what: string): void {
    if (typeof value === 'string') return
    for (const n of Array.isArray(value) ? value : [value]) {
        if (typeof n !== 'number')
            fail(
                'ANI_INVALID_NODE',
                __ANI_DEV__
                    ? `${what} must be a number, a string or an array of numbers, received ${shown(n)}.`
                    : ''
            )
        if (!Number.isFinite(n))
            fail(
                'ANI_INVALID_NODE',
                __ANI_DEV__ ? `${what} must be finite.` : '',
                RangeError
            )
    }
}

/** The values of a definition, checked and copied: a later change of the object given changes nothing. */
export function owned(value: unknown, what: string, motions: boolean): unknown {
    if (!isFields(value)) {
        assertLeaf(value, what)
        return leaf(value)
    }
    for (const key in value) {
        const field = value[key]
        if (field === undefined) continue
        if (!(field instanceof Node)) assertLeaf(field, `${what}.${key}`)
        else if (!motions || field.deal !== null)
            fail(
                motions ? 'ANI_INVALID_CONFIG' : 'ANI_INVALID_NODE',
                __ANI_DEV__
                    ? motions
                        ? `${what}.${key} is one value: ani.stagger(motion, ...) goes around the whole motion.`
                        : `${what}.${key} must be a value: a motion goes in ani.to(...).`
                    : ''
            )
    }
    return copied(value)
}

/** Values by key, that nobody else holds. */
export function copied(
    values: Readonly<Record<string, unknown>>
): Readonly<Record<string, unknown>> {
    const out: Record<string, unknown> = {}
    // a key left open names nothing
    for (const key in values)
        if (values[key] !== undefined) out[key] = leaf(values[key])
    return Object.freeze(out)
}

const leaf = (value: unknown): unknown =>
    Array.isArray(value) ? Object.freeze(value.slice()) : value

export const pose = (value: unknown, how?: How): Node =>
    new Node('to', value, how, undefined, null)

export const stepOf = (value: unknown, what: string): Node =>
    value instanceof Node ? value : pose(owned(value, what, true))

/** Whether a motion never ends. */
export function endless(value: unknown): boolean {
    if (!(value instanceof Node)) return false
    const { kind, body, amount } = value
    if (kind === 'loop' && amount === Number.POSITIVE_INFINITY) return true
    if (kind === 'loop' && amount === 0) return false
    if (body instanceof Node) return endless(body)
    if (kind === 'to' || kind === 'set')
        return isFields(body) && Object.values(body).some(endless)
    return Array.isArray(body) && body.some(endless)
}

/** Rejects a step that comes after one that never ends. */
export function assertReachable(steps: readonly unknown[]): void {
    for (let i = 0; i < steps.length - 1; i++)
        if (endless(steps[i]))
            fail(
                'ANI_UNREACHABLE_NODE',
                __ANI_DEV__
                    ? `sequence() [${i + 1}] can never run: [${i}] is endless.`
                    : '',
                RangeError
            )
}

/** The motion a stagger over a list deals to one item: it staggers no list itself. */
export function alone(value: Node): Node {
    if (value.deal !== null)
        fail(
            'ANI_INVALID_NODE',
            __ANI_DEV__
                ? 'a stagger over a list holds no other stagger over it.'
                : ''
        )
    return value
}

/** Whether two definitions are written alike (a binding asks on every render). */
export function same(a: unknown, b: unknown): boolean {
    if (Object.is(a, b)) return true
    if (
        typeof a !== 'object' ||
        typeof b !== 'object' ||
        a === null ||
        b === null ||
        a.constructor !== b.constructor
    )
        return false
    if (a instanceof Node) {
        const other = b as Node
        return (
            a.kind === other.kind &&
            same(a.body, other.body) &&
            same(a.how, other.how) &&
            same(a.amount, other.amount)
        )
    }
    // ways written alike are one object, but for a curve of the app's own
    if (a instanceof How) {
        const other = b as How
        return (
            a.type === other.type &&
            a.duration === other.duration &&
            same(a.shape, other.shape)
        )
    }
    const one = a as { readonly [key: string]: unknown }
    const two = b as { readonly [key: string]: unknown }
    const names = Object.keys(one)
    return (
        names.length === Object.keys(two).length &&
        names.every((name) => same(one[name], two[name]))
    )
}

/** The key of a motion that names none: `ani.sequence([1.1, 1])`, used as a field. */
export const SELF = ''

/** When item `index` of `count` starts. */
export function offsetOf(
    offset: unknown,
    index: number,
    count: number
): number {
    return typeof offset === 'function'
        ? seconds(offset(index, count), OFFSET)
        : (offset as number) * index
}
