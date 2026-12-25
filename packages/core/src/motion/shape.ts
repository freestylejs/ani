/** The keys of a value, and one item of them: its numbers and its lanes. */
import { fail, MOTION, shown } from './fault'
import { LANE_SIZE, Lane, type Rest } from './lane'
import {
    compile,
    type Declaration,
    type Painter,
    type Style,
    textsOf,
} from './look'
import type { Plan, Step } from './read'
import type { Run } from './run'

declare const __ANI_DEV__: boolean

/** Turns a text into the numbers it moves by, and back. */
export interface Codec {
    encode(value: string): number[]
    decode(numbers: readonly number[]): string
}

declare const TEXT: unique symbol
/** A value written as text: `ani.color('#36f')`, `ani.length('50%')`. */
export interface AniText {
    readonly [TEXT]: true
}

/** What an `AniText` is. */
export interface Written {
    /** The same for texts that share their codec. */
    readonly kind: string
    readonly codec: Codec
    readonly value: string
}

export interface Key {
    readonly name: string
    /** Its numbers in the item's block: `size` of them from `first`. */
    readonly first: number
    readonly size: number
    readonly text: Codec | null
    /** It is written as one number, not as text or an array. */
    readonly single: boolean
}

/** What an element shows of the keys it is styled by. */
interface Look {
    readonly values: readonly number[]
    readonly texts: readonly (string | number)[]
    readonly style: Style
}

/** The keys of a value. Values that start with the same keys share one. */
export class Shape {
    readonly keys: readonly Key[]
    readonly byName: ReadonlyMap<string, Key>
    /** How many numbers all its keys take. */
    readonly count: number
    /** The numbers an element shows before it was drawn. */
    readonly unseen: readonly number[]
    /** Every key is one number. */
    readonly plain: boolean
    /** How it is written when nobody says: each key as the style of its name. */
    readonly declarations: readonly Declaration[]
    /** Whether the browser's curves can draw it: a text (a color) goes a way of its own between two instants, a custom property none. */
    readonly fitted: boolean
    private last: Look | null = null

    constructor(initial: { readonly [key: string]: unknown }) {
        let count = 0
        let plain = true
        this.keys = Object.keys(initial).map((name) => {
            const value = initial[name]
            const text = isText(value) ? value.codec : null
            const single = text === null && !Array.isArray(value)
            const size =
                text === null
                    ? single
                        ? 1
                        : (value as readonly number[]).length
                    : text.encode((value as Written).value).length
            if (!single) plain = false
            const key = { name, first: count, size, text, single }
            count += size
            return key
        })
        this.byName = new Map(this.keys.map((key) => [key.name, key]))
        this.count = count
        this.unseen = Array.from({ length: count }, () => Number.NaN)
        this.plain = plain
        this.declarations = compile(this.keys)
        this.fitted = this.keys.every(
            ({ name, text }) => text === null && !name.startsWith('--')
        )
    }

    /** What `values` look like. Most elements start alike, so the last look is kept. */
    look(values: readonly number[]): Look {
        const { declarations, count, last } = this
        if (last !== null) {
            let i = 0
            while (i < count && last.values[i] === values[i]) i++
            if (i === count) return last
        }
        const texts = textsOf(declarations, values)
        const style: Record<string, string | number> = {}
        for (let i = 0; i < declarations.length; i++)
            style[declarations[i]!.name] = texts[i]!
        this.last = {
            values: values.slice(0, count),
            texts,
            style: Object.freeze(style),
        }
        return this.last
    }

    /** A key no style is written from, unless a function says how. */
    get unstyled(): Key | undefined {
        return this.keys.find((key) => !key.single && key.text === null)
    }
}

const isText = (value: unknown): value is Written =>
    typeof value === 'object' && value !== null && 'codec' in value

const SHAPES = /*@__PURE__*/ new Map<string, Shape>()
const SHAPE_LIMIT = 256

function shapeOf(initial: { readonly [key: string]: unknown }): Shape {
    let signature = ''
    for (const name in initial) {
        const value = initial[name]
        signature += name
        if (Array.isArray(value)) signature += `\u0001${value.length}`
        else if (isText(value)) signature += `\u0001${value.kind}`
        signature += '\u0000'
    }
    let shape = SHAPES.get(signature)
    if (shape === undefined) {
        shape = new Shape(initial)
        if (SHAPES.size >= SHAPE_LIMIT) SHAPES.clear()
        SHAPES.set(signature, shape)
    }
    return shape
}

/** Values by key, as the application reads and writes them. */
export type Values = Readonly<Record<string, unknown>>

/** Something that draws an item until it is cancelled. */
export interface Drawn {
    cancel(): void
}

const NONE: readonly Painter[] = []
const NO_LANES: readonly Lane[] = []

/** An item at rest where `initial` says. */
export function itemOf(initial: Values): Item {
    const shape = shapeOf(initial)
    const block: number[] = []
    for (const { name, size, text, single } of shape.keys) {
        const value = initial[name]
        const numbers = single
            ? null
            : text === null
              ? (value as readonly number[])
              : text.encode((value as Written).value)
        for (let i = 0; i < size; i++) {
            const x = numbers === null ? (value as number) : numbers[i]!
            if (!Number.isFinite(x))
                fail(
                    'ANI_INVALID_CONFIG',
                    __ANI_DEV__
                        ? `"${name}" must start from a finite number, ani.color(...) or ani.length(...), received ${shown(value)}.`
                        : '',
                    RangeError
                )
            block.push(x)
        }
    }
    return new Item(shape, block)
}

/** One set of keys that move: a value has one, a list one an item. */
export class Item {
    readonly shape: Shape
    /** None until something is to move (`wake`). */
    lanes: readonly Lane[] = NO_LANES
    /** The values first, always as they are now; then each lane's own numbers. */
    block: number[]
    /** The elements that show it. */
    painters: readonly Painter[] = NONE
    /** How many of its lanes move. */
    moving = 0
    /** Until when nothing of it changes, on the time of `sleeper`: a frame passes it by. */
    wakes = Number.NEGATIVE_INFINITY
    sleeper: Run | null = null
    /** Whether it changed since the last paint. */
    dirty = false
    /** Whether its lanes went other ways since an engine last drew it. */
    changed = false
    /** What draws it, when an engine does. */
    drawn: Drawn[] | null = null
    /** Its values as an object, until one changes. */
    snapshot: Values | null = null
    /** The items that move exactly like this one: they are drawn from it. */
    twins: Item[] | null = null
    /** The item this one is drawn from. */
    lead: Item | null = null

    /** `block`: its numbers. Items that start alike share them until one is to move. */
    constructor(shape: Shape, block: number[]) {
        this.shape = shape
        this.block = block
    }

    /** Gives it numbers and lanes of its own: something is to move. */
    wake(restOf: (key: string) => Rest): void {
        const { shape, block: starts } = this
        const { keys, count } = shape
        const block = new Array<number>(count * (1 + LANE_SIZE)).fill(0.5)
        const lanes: Lane[] = new Array(count)
        for (let k = 0; k < keys.length; k++) {
            const { name, first, size } = keys[k]!
            const rest = restOf(name)
            for (let slot = first; slot < first + size; slot++) {
                const x = starts[slot]!
                block[slot] = x
                const lane = new Lane(
                    block,
                    slot,
                    count + slot * LANE_SIZE,
                    rest
                )
                lane.hold(x, 0)
                lanes[slot] = lane
            }
        }
        this.block = block
        this.lanes = lanes
    }

    /** Its values, as they are now. */
    get value(): Values {
        const from = this.lead ?? this
        from.snapshot ??= from.record((slot) => from.block[slot]!)
        return from.snapshot
    }

    key(name: string, what: string): Key {
        return (
            this.shape.byName.get(name) ??
            fail(
                'ANI_INVALID_CONFIG',
                __ANI_DEV__
                    ? `${what} names "${name}", which this value does not have (keys: ${this.shape.keys.map((key) => key.name).join(', ')}).`
                    : ''
            )
        )
    }

    /** A value as written, as the numbers of its key. */
    numbers(
        key: Key,
        value: unknown,
        what: string
    ): number | readonly number[] {
        if (typeof value === 'number' && key.single) {
            if (Number.isFinite(value)) return value
            fail(
                'ANI_INVALID_NODE',
                __ANI_DEV__ ? `${what}.${key.name} must be finite.` : '',
                RangeError
            )
        }
        if (typeof value === 'string' && key.text !== null)
            return key.text.encode(value)
        if (
            Array.isArray(value) &&
            !key.single &&
            key.text === null &&
            value.length === key.size &&
            value.every(Number.isFinite)
        )
            return value
        fail(
            'ANI_INVALID_CONFIG',
            __ANI_DEV__
                ? `"${key.name}" is ${key.text === null ? (key.single ? 'a number' : `${key.size} numbers`) : 'text'} here, ${what} gives ${shown(value)}${key.single && typeof value === 'string' ? ': declare it with ani.color(...) or ani.length(...) to write it as text' : ''}.`
                : ''
        )
    }

    /** Finds until when it stands still. */
    rest(): void {
        let run: Run | null = null
        let until = Number.POSITIVE_INFINITY
        for (const lane of this.lanes) {
            if (!lane.moving) continue
            run ??= lane.run
            until = lane.run === run ? Math.min(until, lane.waits()) : -until
            if (until < 0) break
        }
        this.wakes = until
        this.sleeper = run
    }

    /** A plan as this key's numbers. */
    plan(key: Key, plan: Plan): Plan {
        if (key.single && plan.plain) return plan
        const own = (step: Step): Step => ({
            ...step,
            to: this.numbers(key, step.to, MOTION),
        })
        const { steps, cycle } = plan
        return {
            plain: false,
            steps: steps.map(own),
            cycle: cycle && { ...cycle, steps: cycle.steps.map(own) },
        }
    }

    /** Something of each lane, by key. `raw`: a text's numbers stay numbers. */
    record(of: (slot: number) => number, raw = false): Values {
        const out: Record<string, unknown> = {}
        for (const { name, first, size, text, single } of this.shape.keys) {
            if (single) {
                out[name] = of(first)
                continue
            }
            const numbers = Array.from({ length: size }, (_, i) =>
                of(first + i)
            )
            out[name] = text !== null && !raw ? text.decode(numbers) : numbers
        }
        return Object.freeze(out)
    }
}
