/**
 * What a component says of a value, kept for the bindings of every framework:
 * where it goes, how it looks, and which elements show it. A binding says it
 * again whenever its state may have changed; only what differs does anything.
 */
import { firstOf } from './aims'
import { type Core, wayOf } from './core'
import type { Painter, Render, Style, Target } from './look'
import { Answers, answered, isFields, Node, same } from './node'
import { type Item, itemOf, type Shape } from './shape'

declare const __ANI_DEV__: boolean

/** What a binding takes beside the options of the value itself. */
export interface Said {
    /** Goes there when it says something else than before. */
    readonly to?: unknown
    readonly transition?: unknown
    /** Draws the element. */
    readonly render?: Render | undefined
    /** Draws several elements, each by its name. */
    readonly parts?: Readonly<Record<string, Render | undefined>> | undefined
}

/** What a binding calls, whatever stands behind it. */
export interface ComponentLink {
    /** The value, or the list, it speaks of. */
    readonly core: object
    /** Asks again where to go. A binding that watches what is read puts its own here. */
    again: () => void
    /** A render says `now`: elements it adds start as that says. */
    renders(now: object, initial: unknown): void
    /** `now` is what the page shows, before its elements are given. */
    commits(now: object): void
    /**
     * What the component says now, once its elements are there. `asked`: what
     * {@link plan} answered for it.
     */
    say(now: object, asked?: Asked): void
    /**
     * Where `now` goes, for whoever watches what it reads before the page
     * changes: nothing goes anywhere yet.
     */
    plan(now: object): Asked
    /** What a goal says now, for whoever watches what it reads. */
    ask(goal: unknown): Asked
    /** Goes there, when it says something else than before. */
    go(asked: Asked): void
    /** Whether functions answered where it went last: they may say something else the next time. */
    readonly asks: boolean
    /** The style an element starts with. */
    style(index?: number, name?: string): Style
    /** An element shows an item from now on. Returns what undoes it. */
    attach(target: Target, index?: number, name?: string): () => void
    /** Draws everything once more. */
    redraw(): void
    dispose(): void
}

type Drawer = Render | null

/** A goal, and what its functions answered for `count` items. */
export interface Asked {
    readonly goal: unknown
    readonly answers: unknown
    readonly count: number
}
const NOWHERE: Asked = { goal: undefined, answers: undefined, count: 0 }

const NO_FACES: readonly Face[] = []
const NOTHING: Style = /*@__PURE__*/ Object.freeze({})

/** Whether the items `only` names stand where `asked` says and nothing holds them: most components start like that. */
function standsAt(core: Core, { goal, answers }: Asked, only: number): boolean {
    if (core.busy) return false
    const { items, still, seed } = core
    const from = firstOf(only)
    // items that start alike and never moved stand where the first does
    const until =
        still && seed !== undefined && !(answers instanceof Answers)
            ? Math.min(from + 1, items.length)
            : items.length
    for (let i = from; i < until; i++) {
        let there = answers instanceof Answers ? answers.given[i] : goal
        while (
            there instanceof Node &&
            (there.kind === 'to' || (there.kind === 'each' && !core.one))
        )
            there = there.body
        if (!isFields(there)) return false
        const item = items[i]!
        for (const name in there) {
            const goes = there[name]
            if (goes === undefined) continue
            const key = item.shape.byName.get(name)
            if (key === undefined) return false
            const { first, size } = key
            const is = key.single ? item.block[first] : item.value[name]
            if (goes !== is && !same(goes, is)) return false
            for (let lane = first; !still && lane < first + size; lane++) {
                const run = item.lanes[lane]!.run
                if (run !== null && run.state !== 'ENDED') return false
            }
        }
    }
    return true
}

/** What an item looks like: as `render` says, or each key as the style of its name. */
export function lookOf(item: Item, render: Drawer, index: number): Style {
    if (render !== null) return Object.freeze({ ...render(item.value, index) })
    const { shape } = item
    // it is only drawn by its parts
    if (shape.unstyled !== undefined) return NOTHING
    return shape.look((item.lead ?? item).block).style
}

const startOf = (initial: unknown, index: number): Item =>
    itemOf(typeof initial === 'function' ? initial(index) : initial)

/** What a value that starts from `initial` looks like. */
export const styleOf = (
    initial: unknown,
    render: Drawer,
    index: number
): Style => lookOf(startOf(initial, index), render, index)

/** How one element of an item is drawn: by the part `name`, or by the value's own. */
interface Face {
    readonly name: string | undefined
    /** One function an element binds with, whatever the component gives by then; `null`: a style a key. */
    drawer: Drawer
    /** The styles elements start with. */
    starts: Style[] | null
}

/** What a component gives to draw a face. */
const givenOf = (said: Said, name: string | undefined): Render | undefined =>
    name === undefined ? said.render : said.parts?.[name]

/** Items that look alike are drawn once, unless the function asks which one it draws. */
function measured(drawer: Render, given: Render | undefined): Render {
    const value = given === undefined || given.length > 1 ? 2 : 1
    return drawer.length === value
        ? drawer
        : Object.defineProperty(drawer, 'length', { value, configurable: true })
}

/** An element is drawn by `render` from now on, in place of a style a key. */
function dress(
    painter: Painter,
    render: Render,
    { declarations }: Shape
): void {
    const { texts } = painter
    painter.render = render
    painter.sheeted = {}
    for (let i = 0; i < texts.length; i++)
        painter.sheeted[declarations[i]!.name] = texts[i]
    painter.names = texts.length
}

export class Link implements ComponentLink {
    readonly core: Core
    /** Whether the application may change what it said in place: a proxy that is watched. */
    readonly live: boolean
    /** Asks again where to go: the number of its items is another. A binding that watches what is read does it there. */
    again(): void {
        this.go(this.ask(this.said.to))
    }
    said: Said
    /** What the render that goes on says: the page it makes may never be shown. */
    private draft: Said
    /** What was said before, until it is acted on. */
    private before: Said | null = null
    /** Where it went last. */
    protected asked = NOWHERE
    private faces: readonly Face[] = NO_FACES
    constructor(value: unknown, said: object, live = false) {
        this.core = value as Core
        this.said = said
        this.draft = said
        this.live = live
    }

    /* ───────────── what it says ───────────── */

    /** A render says `now`: elements it adds start as that says. */
    renders(now: object, initial: unknown): void {
        this.draft = now
        if (typeof initial === 'function') this.core.initial = initial
    }

    /** `now` is what the page shows, before its elements are given. */
    commits(now: object): void {
        const said: Said = now
        if (said === this.said) return
        this.before ??= this.said
        this.said = said
        this.draft = said
        for (const face of this.faces) {
            const { name, drawer } = face
            const given = givenOf(said, name)
            if (drawer !== null) measured(drawer, given)
            else if (given !== undefined) {
                face.drawer = this.drawerOf(name, given)
                for (const { painters, shape } of this.core.items)
                    for (const painter of painters)
                        if (painter.render === null)
                            dress(painter, face.drawer, shape)
            }
        }
    }

    /** What the component says now, once its elements are there. */
    say(now: object, asked?: Asked): void {
        this.commits(now)
        const { core, said, before } = this
        this.before = null
        if (core.disposed) return
        if (before !== null) {
            if (said.transition !== before.transition)
                core.how = wayOf(said.transition)
            if (
                (said.render !== before.render ||
                    said.parts !== before.parts) &&
                // what the browser draws is worked out anew only for another look
                !core.stage?.looksLike(before, said, this.asked.count, same)
            )
                core.redraw()
        }
        this.go(
            // elements that came since are asked for too
            asked?.count === this.counts ? asked : this.ask(said.to)
        )
    }

    plan(now: object): Asked {
        return this.ask((now as Said).to)
    }

    get asks(): boolean {
        return this.asked.goal !== this.asked.answers
    }

    /** How many items its functions are asked for. */
    protected get counts(): number {
        return 1
    }

    /** What `goal` says now. Whoever watches knows then what of the application it reads. */
    ask(goal: unknown): Asked {
        const { asked, counts: count, live } = this
        // the very same, and it asks nothing
        if (goal === asked.goal && count === asked.count && !this.asks && !live)
            return asked
        const answers = answered(goal, count, live)
        // values are kept as they are now
        return { goal: live && isFields(goal) ? answers : goal, answers, count }
    }

    /** Goes there, when it says something else than before. */
    go(asked: Asked): void {
        const { asked: before } = this
        this.asked = asked
        if (asked !== before && !same(asked.answers, before.answers))
            this.send(asked, -1)
    }

    /** Sends the items `only` names where they do not stand yet. */
    protected send(asked: Asked, only: number): void {
        const { core } = this
        const { goal } = asked
        if (
            goal !== undefined &&
            !core.disposed &&
            !standsAt(core, asked, only)
        )
            core.to(goal, undefined, only)
    }

    /* ───────────── how it looks ───────────── */

    private drawerOf(name: string | undefined, given: Render): Render {
        const { core } = this
        return measured((value, index) => {
            const now = givenOf(this.said, name)
            if (now !== undefined) return now(value, index)
            // it was taken away: a part draws nothing, a value each key
            return name === undefined
                ? lookOf(core.items[index]!, null, index)
                : NOTHING
        }, given)
    }

    face(name: string | undefined): Face {
        const { faces, draft } = this
        for (let i = 0; i < faces.length; i++)
            if (faces[i]!.name === name) return faces[i]!
        const given = givenOf(draft, name)
        const face: Face = {
            name,
            drawer: given === undefined ? null : this.drawerOf(name, given),
            starts: null,
        }
        this.faces = faces.length === 0 ? [face] : [...faces, face]
        return face
    }

    /** The style an element starts with, before the value draws it: also what a server sends. */
    style(index = 0, name?: string): Style {
        const { core } = this
        const face = this.face(name)
        const { drawer, starts } = face
        const each = typeof core.initial === 'function'
        // one that starts like the others and is not asked for by its index
        const at = each || (drawer !== null && drawer.length > 1) ? index : 0
        const known = starts?.[at]
        if (known !== undefined) return known
        // before anything was said, a value still is as it starts
        const item =
            core.one && this.asked === NOWHERE
                ? core.items[0]!
                : startOf(core.initial, at)
        const style = lookOf(item, givenOf(this.draft, name) ?? null, at)
        // an array written out takes the room it needs, one that grows more
        if (starts === null && at === 0) face.starts = [style]
        else (face.starts ??= [])[at] = style
        return style
    }

    /** Items from `count` on are gone: others may come in their place. */
    protected forget(count: number): void {
        for (const { starts } of this.faces)
            if (starts !== null && starts.length > count) starts.length = count
    }

    /* ───────────── its elements ───────────── */

    /** An element shows an item from now on. Returns what undoes it. */
    attach(target: Target, index = 0, name?: string): () => void {
        const { core } = this
        // a component that comes back attaches its elements before it has a new value
        if (core.disposed) return () => undefined
        const painter = core.hang(index, target, this.face(name).drawer)
        return () => core.unbind(painter)
    }

    redraw(): void {
        this.core.redraw()
    }

    dispose(): void {
        this.core.dispose()
    }
}
