/** The keys of a value, and one item of them: its numbers and its lanes. */
import { fail, MOTION, shown } from './fault'
import { LANE_SIZE, Lane, type Rest } from './lane'
import {
    compile,
    type Declaration,
    type Look,
    type Painter,
    type Part,
    textsOf,
} from './look'

const NO_PARTS: readonly Part[] = []

/** The parts that write a lane another part wrote already: each is given a seat of its own (`ani.style`). */
function extrasOf(declarations: readonly Declaration[]): Part[] {
    const out: Part[] = []
    for (const { parts } of declarations)
        for (const part of parts) if (part.at !== part.lane) out.push(part)
    return out
}

import type { Plan, Step } from './read'

/**
 * Whether the browser draws every number between two keyframes as they move:
 * one shown in two places is as far from its goal in both, so each place takes
 * as much of it, and as an integer in both or in neither.
 */
function evenly(declarations: readonly Declaration[]): boolean {
    const first: Part[] = []
    for (const { parts, decode } of declarations)
        for (const part of parts) {
            const { lane, least, most, even, steps } = part
            const other = (first[lane] ??= part)
            if (
                decode !== null ||
                !even ||
                other.least !== least ||
                other.most !== most ||
                (other.steps === 1) !== (steps === 1)
            )
                return false
        }
    return true
}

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
    /** The text read last, and its numbers: many elements go to the same. */
    said: string | null
    meant: readonly number[]
}

/** The numbers of a text. They are nobody's to change. */
function numbersOf(key: Key, codec: Codec, text: string): readonly number[] {
    if (text !== key.said) {
        key.meant = codec.encode(text)
        key.said = text
    }
    return key.meant
}

/** The keys of a value. Values that start with the same keys share one. */
export class Shape {
    readonly keys: readonly Key[]
    readonly byName: ReadonlyMap<string, Key>
    /** How many numbers all its keys take. */
    readonly count: number
    /** Every key is one number. */
    readonly plain: boolean
    /** How it is written when nobody says: each key as the style of its name. */
    readonly declarations: readonly Declaration[]
    /** How many numbers an element that shows it keeps: one a part, where two styles write one lane. */
    readonly seats: number
    /** The parts that keep theirs past `count`. */
    readonly extras: readonly Part[]
    /** Whether the browser's curves can draw it: a text (a color) goes a way of its own between two instants, as some numbers do (`Reach.even`), a custom property none. */
    readonly fitted: boolean
    /** A key no style is written from, unless a function says how. */
    readonly unstyled: Key | undefined
    /** For each of its numbers, whether it moves only what the browser has a thread for, once it was asked. */
    light: readonly boolean[] | null = null
    /** The finest grid each number is written on (`trace.ts`), once asked. */
    grids: readonly number[] | null = null
    private last: Look | null = null
    /** Every key at 0, in order: a plain value's snapshot is a copy of it (one hidden class), then its numbers. */
    readonly template: Record<string, number> | null
    /** The numbers of an item whose lanes rest, once there was one. */
    resting: readonly number[] | null = null

    constructor(
        initial: { readonly [key: string]: unknown } | null,
        drawn?: {
            readonly shape: Shape
            readonly declarations: readonly Declaration[]
        }
    ) {
        if (drawn !== undefined) {
            // the fields in the same order as below: one hidden class for every shape a frame draws
            const { shape, declarations } = drawn
            this.keys = shape.keys
            this.byName = shape.byName
            this.count = shape.count
            this.plain = shape.plain
            this.template = shape.template
            this.declarations = declarations
            this.seats = shape.count + extrasOf(declarations).length
            this.extras = extrasOf(declarations)
            this.unstyled = undefined
            this.fitted =
                shape.keys.every(({ text }) => text === null) &&
                evenly(declarations)
            return
        }
        initial = initial!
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
            const key: Key = {
                name,
                first: count,
                size,
                text,
                single,
                said: null,
                meant: [],
            }
            count += size
            return key
        })
        this.byName = new Map(this.keys.map((key) => [key.name, key]))
        this.count = count
        this.plain = plain
        let template: Record<string, number> | null = null
        if (plain) {
            template = {}
            for (const key of this.keys) template[key.name] = 0
        }
        this.template = template
        this.declarations = compile(this.keys)
        this.seats = count
        this.extras = NO_PARTS
        this.unstyled = this.keys.find(
            (key) => !key.single && key.text === null
        )
        this.fitted = evenly(this.declarations)
    }

    /**
     * The same keys, written as `declarations` say (`ani.style`): a shape an
     * element is drawn with, never one an item has.
     */
    drawnAs(declarations: readonly Declaration[]): Shape {
        return new Shape(null, { shape: this, declarations })
    }

    /** What `values` look like. Most elements start alike, so the last look is kept. */
    look(values: readonly number[]): Look {
        const { declarations, count, last } = this
        if (last !== null) {
            let i = 0
            while (i < count && last.values[i] === values[i]) i++
            if (i === count) return last
        }
        const near = new Array<number>(this.seats).fill(0)
        const texts = textsOf(declarations, values, near)
        const style: Record<string, string | number> = {}
        for (let i = 0; i < declarations.length; i++)
            style[declarations[i]!.name] = texts[i]!
        this.last = {
            values: values.slice(0, count),
            near,
            texts,
            read: texts.map(String),
            style: Object.freeze(style),
        }
        return this.last
    }
}

const isText = (value: unknown): value is Written =>
    typeof value === 'object' && value !== null && 'codec' in value

const SHAPES = /*@__PURE__*/ new Map<string, Shape>()
const SHAPE_LIMIT = 256

/** What was asked for last: a component's elements start with the same keys. */
let latest: Shape | null = null

/** Whether `initial` starts with the very keys of `shape`, each one number. */
function fits(shape: Shape, initial: Values): boolean {
    const { keys, plain } = shape
    if (!plain) return false
    let i = 0
    for (const name in initial)
        if (
            i === keys.length ||
            keys[i++]!.name !== name ||
            typeof initial[name] !== 'number'
        )
            return false
    return i === keys.length
}

function shapeOf(initial: { readonly [key: string]: unknown }): Shape {
    if (latest !== null && fits(latest, initial)) return latest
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
    latest = shape
    return shape
}

/** Values by key, as the application reads and writes them. */
export type Values = Readonly<Record<string, unknown>>

/** Something that draws an item until it is cancelled. */
export interface Drawn {
    cancel(): void
}

const NO_LANES: readonly Lane[] = []

/** An item at rest where `initial` says. */
export function itemOf(initial: Values): Item {
    const shape = shapeOf(initial)
    const block: number[] = []
    for (const key of shape.keys) {
        const { name, size, text, single } = key
        const value = initial[name]
        const numbers = single
            ? null
            : text === null
              ? (value as readonly number[])
              : numbersOf(key, text, (value as Written).value)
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
    shape: Shape
    /** None until something is to move (`wake`). */
    lanes: readonly Lane[] = NO_LANES
    /** The values first, always as they are now; then each lane's own numbers. */
    block: number[]
    /** The first element that shows it: each names the next (`Painter.next`). */
    painter: Painter | null = null
    /** How many of its lanes move. */
    moving = 0
    /** Whether it changed since the last paint. */
    dirty = false
    /**
     * Whether its lanes went other ways since an engine last drew it: 0 not,
     * 1 somewhere, 2 last to where a value was put in place.
     */
    changed: 0 | 1 | 2 = 0
    /** Its values as an object, until one changes. */
    snapshot: Values | null = null
    /** The items that move exactly like this one: they are drawn from it. */
    twins: Item[] | null = null
    /** The item this one is drawn from. */
    lead: Item | null = null
    /**
     * Whether its lanes and block may be another item's too: the twins of a
     * lead keep one copy (`List.pair`), and items that were started alike go
     * on keeping the one copy (`Core.enter`). It takes one of its own before
     * they are written (`own`).
     */
    shared = false

    /** `block`: its numbers. Items that start alike share them until one is to move. */
    constructor(shape: Shape, block: number[]) {
        this.shape = shape
        this.block = block
    }

    /** Gives it numbers and lanes of its own: something is to move. */
    wake(core: { restOf(key: string): Rest }): void {
        const { shape } = this
        const { keys, count, resting } = shape
        // lanes that rest differ in where they do: those of the first are everyone's
        const block =
            resting === null
                ? // doubles from the start: a first integer would have it made twice
                  new Array<number>(count * (1 + LANE_SIZE)).fill(0.5)
                : resting.slice()
        const lanes = new Array<Lane>(count)
        for (let k = 0; k < keys.length; k++) {
            const { name, first, size } = keys[k]!
            const rest = core.restOf(name)
            for (let slot = first; slot < first + size; slot++) {
                const x = this.block[slot]!
                const lane = new Lane(
                    block,
                    slot,
                    count + slot * LANE_SIZE,
                    rest
                )
                lanes[slot] = lane
                block[slot] = x
                if (resting === null) lane.hold(x, 0)
                else lane.stand(x)
            }
        }
        shape.resting ??= block.slice()
        this.lanes = lanes
        this.block = block
    }

    /**
     * Lanes and a block of its own, as they are: they are to be written, and
     * no other item is to see it. One it shares keeps them.
     */
    own(): void {
        if (!this.shared) return
        this.shared = false
        const block = this.block.slice()
        const shared = this.lanes
        const lanes = new Array<Lane>(shared.length)
        for (let k = 0; k < shared.length; k++)
            lanes[k] = shared[k]!.copy(block)
        this.lanes = lanes
        this.block = block
    }

    /** Its values, as they are now. */
    get value(): Values {
        const from = this.lead ?? this
        let snapshot = from.snapshot
        if (snapshot === null) {
            snapshot =
                from.shape.template === null
                    ? from.record((slot) => from.block[slot]!)
                    : from.plainValue(from.shape.template)
            from.snapshot = snapshot
        }
        return snapshot
    }

    /**
     * Its values for a render function to read: an object of the render's
     * own, which nobody else reads and so need not be frozen (freezing one
     * every frame costs).
     */
    get drawable(): Values {
        const from = this.lead ?? this
        const { template } = from.shape
        return template === null
            ? from.record((slot) => from.block[slot]!, false, false)
            : from.plainValue(template, false)
    }

    /** `record` of its values for a shape whose every key is one number, without a function per slot. */
    private plainValue(
        template: Record<string, number>,
        frozen = true
    ): Values {
        const out: Record<string, number> = { ...template }
        const { keys } = this.shape
        const { block } = this
        const n = keys.length
        // a store of its own for each of the first keys: each sees one name
        if (n > 0) out[keys[0]!.name] = block[keys[0]!.first]!
        if (n > 1) out[keys[1]!.name] = block[keys[1]!.first]!
        for (let k = 2; k < n; k++) {
            const key = keys[k]!
            out[key.name] = block[key.first]!
        }
        return (frozen ? Object.freeze(out) : out) as unknown as Values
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
            return numbersOf(key, key.text, value)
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

    /** An element shows it from now on, after those that do. */
    adopt(painter: Painter): void {
        painter.next = null
        let last = this.painter
        if (last === null) {
            this.painter = painter
            return
        }
        while (last.next !== null) last = last.next
        last.next = painter
    }

    /** Whether the element shows it. */
    holds(painter: Painter): boolean {
        for (let one = this.painter; one !== null; one = one.next)
            if (one === painter) return true
        return false
    }

    /**
     * An element no longer shows it. The one let go still names the one
     * after it: a loop over them that is at it goes on. Whether it did.
     */
    drop(painter: Painter): boolean {
        if (this.painter === painter) {
            this.painter = painter.next
            return true
        }
        for (let one = this.painter; one !== null; one = one.next)
            if (one.next === painter) {
                one.next = painter.next
                return true
            }
        return false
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
    record(of: (slot: number) => number, raw = false, frozen = true): Values {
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
        return frozen ? Object.freeze(out) : out
    }
}
