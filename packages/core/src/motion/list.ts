import type { Aims } from './aims'
import { Core, type CoreOptions, unstyledError } from './core'
import { type AniStyle, styled } from './css'
import { fail, report, shown } from './fault'
import { STRAIGHT } from './how'
import { alike } from './lane'
import type { Painter, Render, Target } from './look'
import type { Run } from './run'
import type { Item } from './shape'
import type { Initial, ListOn, On, Options, ValuesOf } from './types'

declare const __ANI_DEV__: boolean

/**
 * Items that move by one definition. Those that move exactly alike are worked
 * out once and drawn from one look: a group costs what one item does, and a
 * write an element.
 */
export class List extends Core {
    /** Whether some item is drawn from another. */
    private paired = false
    /** Elements bound to items there are not yet. */
    private readonly early = new Set<Painter>()

    protected override alike(
        aims: Aims,
        a: number,
        b: number,
        n: number
    ): boolean {
        return startsAlike(aims, a, b, n)
    }

    get count(): number {
        return this.items.length
    }

    resize(count: number): void {
        assertCount(count)
        const { items, early } = this
        // it rests, and nobody asks: the items are all there is to it
        if (
            count > items.length &&
            early.size === 0 &&
            !this.busy &&
            this.listeners.length === 0
        )
            return this.grow(count)
        this.open()
        if (this.ones !== null && this.ones.length > count)
            this.ones.length = count
        while (items.length > count) {
            const item = items.pop()!
            // the lanes it shares are those of the items that stay
            item.own()
            // it stays as it is
            this.show(item)
            this.stage?.land(item)
            for (const lane of item.lanes) this.free(item, lane)
            this.forget(item)
            // an item that comes back finds its elements again
            for (let one = item.painter; one !== null; one = one.next)
                early.add(one)
        }
        this.grow(count)
        for (const painter of early) {
            const item = items[painter.index]
            if (item === undefined) continue
            early.delete(painter)
            // its look is made for the item it finds, whose keys may be others
            const { asked } = painter
            if (asked !== null) painter.look = styled(item.shape, asked)
            item.adopt(painter)
            const { unstyled } = item.shape
            if (unstyled !== undefined && painter.render === null)
                report(unstyledError(unstyled.name))
            this.touch(item)
        }
        this.settle()
    }

    protected override attach(painter: Painter, asked: AniStyle | null): void {
        if (painter.index < this.count) super.attach(painter, asked)
        else {
            painter.asked = asked
            this.early.add(painter)
        }
    }

    override unbind(painter: Painter): void {
        if (this.early.delete(painter)) painter.release()
        else super.unbind(painter)
    }

    override dispose(): void {
        super.dispose()
        this.early.clear()
    }

    timeline(motion: unknown, how?: unknown): Run {
        return this.prepare(motion, how)
    }

    scrub(motion: unknown, progress: () => number): Run {
        return this.prepare(motion, STRAIGHT).scrub(progress)
    }

    bind(targets: ArrayLike<Target>, render?: Render | AniStyle): () => void {
        const { length } = targets
        if (length > this.count) this.resize(length)
        const undo = Array.from(targets, (target, i) =>
            this.bindAt(i, target, render)
        )
        return () => {
            for (const one of undo) one()
        }
    }

    /** One item, as a value of its own. */
    at(index: number): unknown {
        this.assertItem(index)
        const ones = (this.ones ??= [])
        return (ones[index] ??= new One(this, index))
    }

    /** Each item as a value of its own, once asked for. */
    private ones: One[] | null = null

    protected override open(): void {
        super.open()
        if (!this.paired) return
        this.paired = false
        for (const item of this.items) {
            const { lead } = item
            if (lead === null) continue
            // its numbers again: the ones on the screen. Its lanes are as they
            // were when it began to move like its lead, and stay the copy its
            // lead's twins share until one of them is written (`Item.own`)
            const { block } = item
            const { count } = item.shape
            for (let i = 0; i < count; i++) block[i] = lead.block[i]!
            item.snapshot = lead.snapshot
            if (lead.dirty) this.touch(item)
            item.lead = null
            lead.twins = null
        }
    }

    override sort(): void {
        // until lanes go other ways, what moves alike goes on doing so
        if (!this.paired) this.pair()
        super.sort()
    }

    private pair(): void {
        let lead: Item | null = null
        for (const item of this.items) {
            if (item.moving === 0) continue
            if (lead === null || !movesLike(item, lead)) {
                lead = item
                // a frame moves the lanes of a lead: they are its own
                item.own()
                continue
            }
            item.lead = lead
            // the twins of a lead keep one copy of lanes, nobody else's: the
            // first one's, as they are now. A frame does not move them; one
            // that is written while it is a twin takes its own (`Item.own`)
            if (lead.twins === null) {
                item.own()
                lead.twins = [item]
            } else {
                const first = lead.twins[0]!
                item.lanes = first.lanes
                item.block = first.block
                item.shared = first.shared = true
                lead.twins.push(item)
            }
            this.paired = true
        }
    }
}

/** One item of a list. */
class One {
    readonly to: (goal: unknown, how?: unknown) => Run
    readonly timeline: (motion: unknown, how?: unknown) => Run
    readonly scrub: (motion: unknown, progress: () => number) => Run
    readonly set: (values: unknown) => void
    readonly follow: (goal: unknown, how?: unknown) => void
    private readonly list: List
    private readonly index: number

    constructor(list: List, index: number) {
        this.list = list
        this.index = index
        this.to = (goal, how) => list.to(goal, how, index)
        this.timeline = (motion, how) => list.prepare(motion, how, index)
        this.scrub = (motion, progress) =>
            list.prepare(motion, STRAIGHT, index).scrub(progress)
        this.set = (values) => list.set(values, index)
        this.follow = (goal, how) => list.follow(goal, how, index)
    }

    get value(): unknown {
        return this.list.valueAt(this.index)
    }

    /** One number of this item, as it is now: nothing is made to read it. */
    get(name: string): number {
        return this.list.readAt(this.index, name)
    }

    get velocity(): unknown {
        return this.list.velocityAt(this.index)
    }

    get target(): unknown {
        return this.list.targetAt(this.index)
    }
}

function assertCount(count: number): number {
    if (Number.isInteger(count) && count >= 0) return count
    fail(
        'ANI_INVALID_OPTIONS',
        __ANI_DEV__
            ? `a list has 0 or more items, received ${shown(count)}.`
            : '',
        RangeError
    )
}

const movesLike = (a: Item, b: Item): boolean =>
    a.shape === b.shape &&
    a.moving === b.moving &&
    a.lanes.every((lane, i) => alike(lane, b.lanes[i]!))

/** Values that move by one definition, each in its turn. */
export function list<const I extends Initial, E extends On = undefined>(
    initial: I | ((index: number) => I),
    options: Options<ValuesOf<I>, E> & { readonly count?: number } = {}
): ListOn<E, ValuesOf<I>> {
    return new List(
        initial,
        assertCount(options.count ?? 0),
        options as CoreOptions,
        false
    ) as unknown as ListOn<E, ValuesOf<I>>
}

/**
 * Whether the `n` entries of an item from `b` on start its lanes as those
 * from `a` on start another's alike: the same keys, goals, ways, waits and
 * speeds. A plan is the very one; a step after a wait is a plan made for it
 * (`stepPlan`), so it is never alike.
 */
function startsAlike(aims: Aims, a: number, b: number, n: number): boolean {
    const { keys, goals, hows, waits, speeds } = aims
    for (let i = 0; i < n; i++) {
        const p = a + i
        const q = b + i
        const how = hows[p]
        if (
            keys[p] !== keys[q] ||
            how !== hows[q] ||
            waits[p] !== waits[q] ||
            !sameGoal(speeds[p], speeds[q])
        )
            return false
        if (how === null ? goals[p] !== goals[q] : waits[p] !== 0) return false
        if (!sameGoal(goals[p], goals[q])) return false
    }
    return true
}

/** Whether two goals (or speeds) are the same numbers. */
function sameGoal(a: unknown, b: unknown): boolean {
    if (a === b) return true
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length)
        return false
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
    return true
}
