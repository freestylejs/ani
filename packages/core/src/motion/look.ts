/** What a value looks like, and what writes it on an element. */
import { noteOwnedWrite, noteWriter, releaseWriter } from '~/dev'
import { decimal } from '~/style/decimal'
import { cssOf, formOf, quantize } from '~/style/keys'
import type { AniStyle } from './css'
import type { Codec, Key, Shape, Values } from './shape'

declare const __ANI_DEV__: boolean

/** What is written: styles by camelCase name, or by custom property. */
export type Drawing = Readonly<Record<string, string | number>>

/** One number of a declaration, and what is written around it. */
export interface Part {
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
    /** What turns numbers into text, for a value written as text. */
    readonly decode: ((values: ArrayLike<number>) => string) | null
}

/** The declarations of a value whose keys are written as styles: transform functions join into one, written last. */
export function compile(keys: readonly Key[]): readonly Declaration[] {
    const out: Declaration[] = []
    const transform: Part[] = []
    for (const { name, first, size, text } of keys) {
        if (text !== null) {
            const parts = Array.from({ length: size }, (_, i) => ({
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
                decode: decoder(text, first, size),
            })
            continue
        }
        const { open, close, steps, transform: joins } = formOf(name)
        const part = {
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

/** Writes the text at `first` of an item's numbers. The last one is kept: many elements move alike. */
function decoder(codec: Codec, first: number, size: number) {
    const numbers = new Array<number>(size).fill(Number.NaN)
    let text = ''
    let stale = true
    return (values: ArrayLike<number>): string => {
        for (let i = 0; i < size; i++) {
            const x = values[first + i]!
            if (x === numbers[i]) continue
            numbers[i] = x
            stale = true
        }
        if (stale) text = codec.decode(numbers)
        stale = false
        return text
    }
}

/** The numbers a declaration's parts keep, put back at their lanes for a decoder. */
function lanesOf(d: Declaration, seats: ArrayLike<number>): number[] {
    const out: number[] = []
    for (const { lane, at } of d.parts) out[lane] = seats[at]!
    return out
}

/** `near`, on its grid, as one part of a declaration. */
function partOf(part: Part, near: number): string {
    if (near === part.near) return part.text
    part.near = near
    return (part.text = part.open + decimal(near) + part.close)
}

/** A declaration's text: from numbers on their grids, or, for keyframes, from the ones between. */
export function textOf(
    d: Declaration,
    values: ArrayLike<number>,
    seats = false
): string | number {
    const { parts } = d
    const first = parts[0]!
    if (d.decode !== null) return d.decode(seats ? lanesOf(d, values) : values)
    if (d.bare) {
        const value = values[seats ? first.at : first.lane]!
        // a keyframe with a fraction of an integer is dropped by the browser
        return first.steps === 1 ? Math.round(value) : value
    }
    const x = values[seats ? first.at : first.lane]!
    // one that moves like the last is written like it; the texts of any other are nobody's to keep
    const alike = x === first.near
    let text = partOf(first, x)
    for (let i = 1; i < parts.length; i++) {
        const part = parts[i]!
        const y = values[seats ? part.at : part.lane]!
        text = alike
            ? text + partOf(part, y)
            : text + part.open + decimal(y) + part.close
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
    /** The values on their grids. */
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
export class Painter {
    readonly target: Target
    /** Its style: the same object as long as the element lives, and asking costs. */
    readonly style: Assignable
    /** Which item of a list it shows. */
    readonly index: number
    render: Render | null
    /** How it draws its item where `ani.style` says, in place of a style a key. */
    look: Shape | null = null
    /** The `ani.style` it was bound with: its item may come later. */
    asked: AniStyle | null = null
    /** Which part of a component's value it shows, where that is one. */
    part: string | undefined = undefined
    /** The numbers it shows, on their grids. */
    private seen: number[] = NO_NUMBERS
    /** What it wrote: a text a declaration. */
    texts: readonly unknown[] = NO_TEXTS
    /** The look it opened with, until it shows another: its texts are everyone's. */
    private first: Look | null = null
    /** Whether its texts are another's: its own numbers are behind. */
    private copied = false
    /** What it wrote of the styles `render` gave, by name. */
    sheeted: Record<string, unknown> | null = null
    /** How many those are. */
    names = 0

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
        if (first !== null) {
            let i = 0
            while (i < shape.count && values[i] === first.values[i]) i++
            // one that waits for its turn
            if (i === shape.count) return
            this.seen = first.near.slice()
            for (const { lane, at } of shape.extras)
                this.seen[at] = first.near[lane]!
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
                const near = quantize(values[lane]!, steps)
                if (near === seen[at]) continue
                seen[at] = near
                text = d.bare ? near : partOf(part, near)
            } else {
                let changed = false
                for (let p = 0; p < parts.length; p++) {
                    const { lane, at, steps } = parts[p]!
                    const value = values[lane]!
                    const near = steps === 0 ? value : quantize(value, steps)
                    if (near === seen[at]) continue
                    seen[at] = near
                    changed = true
                }
                if (!changed) continue
                text = textOf(d, seen, shape.seats !== shape.count)
            }
            if (this.copied && text === texts[i]) continue
            texts[i] = text
            write(this, d.name, text)
        }
        this.copied = false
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
        this.copied = true
        this.seen = NO_NUMBERS
    }

    /** Shows styles the application drew. */
    sheet(style: Given): void {
        this.sheeted ??= {}
        const { sheeted } = this
        let given = 0
        for (const name in style) {
            const said = style[name]
            if (said === undefined) continue
            given++
            const value = cssOf(name, said)
            if (sheeted[name] === value) continue
            if (!(name in sheeted)) this.names++
            sheeted[name] = value
            write(this, name, value)
        }
        if (given === this.names) return
        // what it no longer says is the page's again
        for (const name in sheeted) {
            if (style[name] !== undefined) continue
            delete sheeted[name]
            this.names--
            write(this, name, '')
        }
    }

    /** Writes what it shows and the page does not: a render of its owner may have written there. */
    again({ declarations }: Shape): void {
        const { style, sheeted, texts } = this
        if (sheeted !== null) {
            for (const name in sheeted)
                if (style[name] !== sheeted[name])
                    write(this, name, sheeted[name])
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

/** The texts of `values`, a declaration each; `near` takes them on their grids. */
export function textsOf(
    declarations: readonly Declaration[],
    values: readonly number[],
    near = values.slice()
): (string | number)[] {
    const texts = new Array<string | number>(declarations.length)
    for (let i = 0; i < declarations.length; i++) {
        const d = declarations[i]!
        const { parts } = d
        for (let p = 0; p < parts.length; p++) {
            const { lane, steps } = parts[p]!
            if (steps !== 0) near[lane] = quantize(near[lane]!, steps)
        }
        texts[i] = textOf(d, near)
    }
    return texts
}
