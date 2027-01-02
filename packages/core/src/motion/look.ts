/** What a value looks like, and what writes it on an element. */
import { noteOwnedWrite, noteWriter, releaseWriter } from '~/dev'
import { decimal } from '~/style/decimal'
import { camel, cssOf, formOf, quantize } from '~/style/keys'
import { FREE, type Reach, reachOf, within } from '~/style/reach'
import type { AniStyle } from './css'
import type { Codec, Key, Shape, Values } from './shape'

declare const __ANI_DEV__: boolean

/** What is written: styles by camelCase name, or by custom property. */
export type Drawing = Readonly<Record<string, string | number>>

/** One number of a declaration, and what is written around it. */
export interface Part extends Reach {
    readonly lane: number
    /** Where what it last wrote is kept: its lane, unless another part writes that lane too (`ani.style`). */
    readonly at: number
    readonly open: string
    readonly close: string
    /** Its grid, in steps per unit; 0: it is not rounded. */
    readonly steps: number
    /** The number last written, and its text: many elements move alike. */
    near: number
    text: string
}

/** One declaration, and the numbers it is made of. */
export interface Declaration {
    readonly name: string
    /** The numbers of a transform; of any other, the first is the value. */
    readonly parts: readonly Part[]
    /** Whether its one number is written as it is. */
    readonly bare: boolean
    /** What turns the numbers of its parts into text, for a value written as text. */
    readonly decode: ((numbers: ArrayLike<number>) => string) | null
}

/** The declarations of a value whose keys are written as styles: transform functions join into one, written last. */
export function compile(keys: readonly Key[]): readonly Declaration[] {
    const out: Declaration[] = []
    const transform: Part[] = []
    for (const { name, first, size, text } of keys) {
        if (text !== null) {
            // a length says its unit
            const reach =
                size === 1
                    ? reachOf(
                          camel(name),
                          '',
                          text.decode([0]).replace(/^[\d.]+/, '')
                      )
                    : FREE
            const parts = Array.from({ length: size }, (_, i) => ({
                ...reach,
                lane: first + i,
                at: first + i,
                steps: 0,
                open: '',
                close: '',
                near: Number.NaN,
                text: '',
            }))
            out.push({
                name,
                parts,
                bare: false,
                decode: decoder(text, size),
            })
            continue
        }
        const { open, close, steps, transform: joins } = formOf(name)
        const part = {
            ...reachOf(camel(name)),
            lane: first,
            at: first,
            open: joins && transform.length > 0 ? ` ${open}` : open,
            close,
            steps,
            near: Number.NaN,
            text: '',
        }
        if (joins) transform.push(part)
        else
            out.push({
                name,
                parts: [part],
                bare: close === '',
                decode: null,
            })
    }
    if (transform.length > 0)
        out.push({
            name: 'transform',
            parts: transform,
            bare: false,
            decode: null,
        })
    return out
}

/** Writes numbers as text. The last one is kept: many elements move alike. */
function decoder(codec: Codec, size: number) {
    const numbers = new Array<number>(size).fill(Number.NaN)
    let text = ''
    let stale = true
    return (values: ArrayLike<number>): string => {
        for (let i = 0; i < size; i++) {
            const x = values[i]!
            if (x === numbers[i]) continue
            numbers[i] = x
            stale = true
        }
        if (stale) text = codec.decode(numbers)
        stale = false
        return text
    }
}

/** A number after `open`. Of `-`, and a number below 0, it is the other way: CSS has no `--3px`. */
export const after = (open: string, x: number): string =>
    x < 0 && open.endsWith('-')
        ? open.slice(0, -1) + decimal(-x)
        : open + decimal(x)

/** `near`, on its grid, as one part of a declaration. */
function partOf(part: Part, near: number): string {
    if (near === part.near) return part.text
    part.near = near
    return (part.text = after(part.open, near) + part.close)
}

/** A declaration's text: from what each part keeps at its seat. */
function textOf(d: Declaration, seats: ArrayLike<number>): string | number {
    const { parts } = d
    const first = parts[0]!
    const x = seats[first.at]!
    if (d.decode !== null) return d.decode(parts.map(({ at }) => seats[at]!))
    if (d.bare) {
        // a keyframe with a fraction of an integer is dropped by the browser
        return first.steps === 1 ? Math.round(x) : x
    }
    // one that moves like the last is written like it; the texts of any other are nobody's to keep
    const alike = x === first.near
    let text = partOf(first, x)
    for (let i = 1; i < parts.length; i++) {
        const part = parts[i]!
        const y = seats[part.at]!
        text = alike
            ? text + partOf(part, y)
            : text + after(part.open, y) + part.close
    }
    return text
}

/** Shared by the elements that were not drawn yet: never written to. */
const NO_NUMBERS: number[] = []
const NO_TEXTS: readonly unknown[] = []

/** What an element is asked to have: an object with a `style`. */
export interface Target {
    readonly style: object
}

/** What some values look like. */
export interface Look {
    readonly values: readonly number[]
    /** What each part shows of them, at its seat. */
    readonly near: number[]
    readonly texts: readonly (string | number)[]
    /** The texts as an element says them. */
    readonly read: readonly string[]
    readonly style: Drawing
}

/** What a render function gives, before it is known what of it is CSS. */
export type Given = Readonly<Record<string, string | number | undefined>>

/** The styles an application draws from the values, in place of one a key. */
export type Render = (value: Values, index: number) => Given

interface Assignable {
    transform: unknown
    opacity: unknown
    [name: string]: unknown
    setProperty(name: string, value: string): void
}

/**
 * An element that shows an item. It is written only where a number moved on
 * its grid, and several that show the same numbers take the texts of one.
 */
/** Which part of a component's value each element shows, where that is one: few are. */
const parts = /*@__PURE__*/ new WeakMap<Painter, string>()

/** The part of a component's value `painter` shows. */
export const partShown = (painter: Painter): string | undefined =>
    parts.get(painter)

/** `painter` shows the part `name` of a component's value. */
export function showsPart(painter: Painter, name: string | undefined): void {
    if (name === undefined) parts.delete(painter)
    else parts.set(painter, name)
}

export class Painter {
    readonly target: Target
    /** Its style: the same object as long as the element lives, and asking costs. */
    readonly style: Assignable
    /** Which item of a list it shows. */
    readonly index: number
    render: Render | null
    /** How it draws its item where `ani.style` says, in place of a style a key. */
    look: Shape | null = null
    /** The `ani.style` it was bound with: its `look` is made of it for the item it shows. */
    asked: AniStyle | null = null
    /** The numbers it shows, on their grids. */
    private seen: number[] = NO_NUMBERS
    /** What it wrote: a text a declaration. */
    texts: readonly unknown[] = NO_TEXTS
    /** The look it opened with, until it shows another: its texts are everyone's. */
    private first: Look | null = null
    /**
     * How many styles `render` gave that it wrote; -1: none ever was. They
     * are kept in the order first written, each name with what it wrote: the
     * first two, all most renders give, in fields of their own, and the rest
     * in `more`, a name then its value. A render gives the same names frame
     * after frame, so each is found where it was last.
     */
    sheeted = -1
    private name0: string | null = null
    private said0: unknown = undefined
    private name1: string | null = null
    private said1: unknown = undefined
    private more: unknown[] | null = null
    /** The next element that shows the same item (`Item.painter`). */
    next: Painter | null = null

    constructor(target: Target, index: number, render: Render | null) {
        this.target = target
        this.style = target.style as Assignable
        this.index = index
        this.render = render
    }

    /** Shows `values`. */
    draw(shape: Shape, values: readonly number[]): void {
        if (this.texts === NO_TEXTS) return this.open(shape, values)
        const { first } = this
        // its texts are another's (`copy`): its own numbers are behind
        const copied = first === null && this.seen === NO_NUMBERS
        if (first !== null) {
            let i = 0
            while (i < shape.count && values[i] === first.values[i]) i++
            // one that waits for its turn
            if (i === shape.count) return
            this.seen = first.near.slice()
            this.own()
        } else if (this.seen === NO_NUMBERS)
            this.seen = new Array<number>(shape.seats).fill(Number.NaN)
        const { declarations } = shape
        const { seen } = this
        const texts = this.texts as unknown[]
        for (let i = 0; i < declarations.length; i++) {
            const d = declarations[i]!
            const { parts } = d
            let text: string | number
            if (parts.length === 1 && d.decode === null) {
                // most have one number
                const part = parts[0]!
                const { lane, at, steps } = part
                const near = quantize(within(part, values[lane]!), steps)
                if (near === seen[at]) continue
                seen[at] = near
                text = d.bare ? near : partOf(part, near)
            } else {
                let changed = false
                for (let p = 0; p < parts.length; p++) {
                    const part = parts[p]!
                    const { lane, at, steps } = part
                    const value = within(part, values[lane]!)
                    const near = steps === 0 ? value : quantize(value, steps)
                    if (near === seen[at]) continue
                    seen[at] = near
                    changed = true
                }
                if (!changed) continue
                text = textOf(d, seen)
            }
            if (copied && text === texts[i]) continue
            texts[i] = text
            write(this, d.name, text)
        }
    }

    /** Shows `values` first: what many elements start with is worked out once. */
    private open(shape: Shape, values: readonly number[]): void {
        const { declarations } = shape
        const look = shape.look(values)
        const { texts, read } = look
        this.texts = texts
        this.first = look
        const { style } = this
        for (let i = 0; i < declarations.length; i++) {
            const { name } = declarations[i]!
            const text = texts[i]!
            // a component's page starts with it, and asking costs less than writing
            const there =
                (name === 'transform' && style.transform === read[i]) ||
                (name === 'opacity' && style.opacity === read[i])
            if (!there) write(this, name, text)
            else if (__ANI_DEV__) {
                noteWriter(this.target, this, name)
                noteOwnedWrite(this.target, name)
            }
        }
    }

    private own(): void {
        this.first = null
        this.texts = this.texts.slice()
    }

    /** Shows what another shows. */
    copy(shape: Shape, from: Painter): void {
        const { declarations } = shape
        if (this.texts === NO_TEXTS)
            this.texts = new Array<unknown>(declarations.length).fill(undefined)
        else if (this.first !== null) this.own()
        const texts = this.texts as unknown[]
        for (let i = 0; i < declarations.length; i++) {
            const text = from.texts[i]
            if (texts[i] === text) continue
            texts[i] = text
            write(this, declarations[i]!.name, text)
        }
        // its own numbers are behind from now on: `draw` tells by them
        this.seen = NO_NUMBERS
    }

    /** Shows styles the application drew. */
    sheet(style: Given): void {
        if (this.sheeted < 0) this.sheeted = 0
        let given = 0
        // where the next name was last
        let next = 0
        for (const name in style) {
            const said = style[name]
            if (said === undefined) continue
            given++
            const value = cssOf(name, said)
            let at =
                next < this.sheeted && this.nameAt(next) === name
                    ? next
                    : this.find(name)
            if (at < 0) {
                at = this.sheeted++
                this.put(at, name, value)
                write(this, name, value)
            } else if (this.saidAt(at) !== value) {
                this.put(at, name, value)
                write(this, name, value)
            }
            next = at + 1
        }
        if (given === this.sheeted) return
        // what it no longer says is the page's again
        const count = this.sheeted
        let kept = 0
        for (let i = 0; i < count; i++) {
            const name = this.nameAt(i)!
            if (style[name] === undefined) {
                write(this, name, '')
                continue
            }
            if (kept < i) this.put(kept, name, this.saidAt(i))
            kept++
        }
        this.cut(kept)
    }

    /** What it wrote, as though a render had given the texts it shows. */
    sheetAs(declarations: readonly Declaration[]): void {
        const { texts } = this
        this.cut(0)
        for (let i = 0; i < texts.length; i++) {
            const { name } = declarations[i]!
            // a name said twice is kept once, with what was said last
            const at = this.find(name)
            this.put(at < 0 ? this.sheeted++ : at, name, texts[i])
        }
    }

    private nameAt(i: number): string | null {
        if (i === 0) return this.name0
        if (i === 1) return this.name1
        return this.more![2 * i - 4] as string
    }

    private saidAt(i: number): unknown {
        if (i === 0) return this.said0
        if (i === 1) return this.said1
        return this.more![2 * i - 3]
    }

    /** Keeps `name`, and what was written there, at `i`: one it has, or the next. */
    private put(i: number, name: string, said: unknown): void {
        if (i === 0) {
            this.name0 = name
            this.said0 = said
        } else if (i === 1) {
            this.name1 = name
            this.said1 = said
        } else {
            const more = (this.more ??= [])
            more[2 * i - 4] = name
            more[2 * i - 3] = said
        }
    }

    private find(name: string): number {
        for (let i = 0; i < this.sheeted; i++)
            if (this.nameAt(i) === name) return i
        return -1
    }

    /** Keeps the first `count`. */
    private cut(count: number): void {
        if (count < 2) {
            this.name1 = null
            this.said1 = undefined
            if (count < 1) {
                this.name0 = null
                this.said0 = undefined
            }
        }
        if (this.more !== null) {
            if (count <= 2) this.more = null
            else this.more.length = 2 * count - 4
        }
        this.sheeted = count
    }

    /** Writes what it shows and the page does not: a render of its owner may have written there. */
    again({ declarations }: Shape): void {
        const { style, sheeted, texts } = this
        if (sheeted >= 0) {
            for (let i = 0; i < sheeted; i++) {
                const name = this.nameAt(i)!
                const said = this.saidAt(i)
                if (style[name] !== said) write(this, name, said)
            }
        } else if (texts !== NO_TEXTS)
            for (let i = 0; i < declarations.length; i++) {
                const { name } = declarations[i]!
                if (style[name] !== `${texts[i]}`) write(this, name, texts[i])
            }
    }

    /** The element is no longer its own to write. */
    release(): void {
        if (__ANI_DEV__) releaseWriter(this.target, this)
    }
}

function write(painter: Painter, name: string, value: unknown): void {
    const { style } = painter
    if (__ANI_DEV__) {
        noteWriter(painter.target, painter, name)
    }
    // the two nearly every motion writes, each at a store of its own
    if (name === 'transform') style.transform = value
    else if (name === 'opacity') style.opacity = value
    // assigning a custom property does nothing
    else if (name.includes('-')) style.setProperty(name, String(value))
    else style[name] = value
    if (__ANI_DEV__) noteOwnedWrite(painter.target, name)
}

/**
 * The texts of `values`, a declaration each; `near` takes what each part shows
 * of them. `exact`: not on their grids.
 */
export function textsOf(
    declarations: readonly Declaration[],
    values: readonly number[],
    near: number[] = [],
    exact = false
): (string | number)[] {
    const texts = new Array<string | number>(declarations.length)
    for (let i = 0; i < declarations.length; i++) {
        const d = declarations[i]!
        const { parts } = d
        for (let p = 0; p < parts.length; p++) {
            const part = parts[p]!
            const { lane, at, steps } = part
            const value = within(part, values[lane]!)
            near[at] = exact || steps === 0 ? value : quantize(value, steps)
        }
        texts[i] = textOf(d, near)
    }
    return texts
}
