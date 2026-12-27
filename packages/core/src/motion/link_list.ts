/** What a component says of a list: its items are as many as its elements, and a late one catches up. */
import { type Asked, Link, type Said } from './link'
import type { List } from './list'
import type { Target } from './look'
import { type Answers, same } from './node'

interface SaidOfList extends Said {
    /** How many items there are; without it, as many as there are elements. */
    readonly count?: number | undefined
}

export class ListLink extends Link {
    private readonly list: List
    /** How many it has, where the component says so. */
    private count: number | undefined
    /** How many items went where it says: later ones have still to. */
    private reached = 0
    /** How many elements show each item. */
    private readonly shown: number[] = []
    private waits = false

    constructor(value: unknown, said: object, live = false) {
        super(value, said, live)
        this.list = value as List
        this.count = (said as SaidOfList).count
    }

    override say(said: SaidOfList, asked?: Asked): void {
        const { list } = this
        this.count = said.count
        if (!list.disposed && said.count !== undefined) this.fit(said.count)
        super.say(said, asked)
    }

    override plan(said: SaidOfList): Asked {
        const { count } = this
        this.count = said.count
        try {
            return super.plan(said)
        } finally {
            this.count = count
        }
    }

    protected override get counts(): number {
        const { count, shown, list } = this
        if (count !== undefined) return count
        // no element was given: its items are the application's
        let { length } = shown
        if (length === 0) return list.count
        while (length > 0 && !shown[length - 1]) length--
        return length
    }

    private fit(count: number): void {
        const { list } = this
        if (count === list.count) return
        list.resize(count)
        this.reached = Math.min(this.reached, count)
        this.forget(count)
    }

    override go(asked: Asked): void {
        const { list, asked: before } = this
        this.asked = asked
        if (list.disposed) return
        const { goal, answers, count } = asked
        // what left is asked for no more
        if (count < list.count) this.fit(count)
        const { reached } = this
        this.reached = count
        if (count === 0) return
        // a function says it of each item: those it says something else of go there
        if (typeof goal === 'function' && typeof before.goal === 'function') {
            const now = (answers as Answers).given
            const was = (before.answers as Answers).given
            const others: number[] = []
            for (let i = 0; i < reached; i++)
                if (!same(now[i], was[i])) others.push(i)
            if (others.length < reached) {
                for (const i of others) list.to(goal(i, count), undefined, i)
                this.late(asked, reached)
                return
            }
        } else if (reached > 0 && same(answers, before.answers)) {
            this.late(asked, reached)
            return
        }
        this.send(asked, -1)
    }

    /** Items that came later go where the others went, each in its turn among them. */
    private late(asked: Asked, reached: number): void {
        if (reached < asked.count) this.send(asked, -1 - reached)
    }

    override attach(target: Target, index = 0, name?: string): () => void {
        const { list, shown } = this
        if (list.disposed) return super.attach(target, index, name)
        shown[index] = (shown[index] ?? 0) + 1
        if (this.count === undefined && index >= list.count)
            list.resize(index + 1)
        this.recount()
        const painter = list.hang(index, target, this.face(name).drawer)
        let attached = true
        return () => {
            if (!attached) return
            attached = false
            list.unbind(painter)
            shown[index]!--
            this.recount()
        }
    }

    /** Counts its elements again, once all of a change of the page were moved. */
    private recount(): void {
        if (this.waits) return
        this.waits = true
        queueMicrotask(() => {
            this.waits = false
            const { list, shown, counts } = this
            if (list.disposed) return
            while (shown.length > 0 && !shown.at(-1)) shown.pop()
            if (this.count === undefined && counts < list.count)
                this.fit(counts)
            list.heard?.()
            if (counts !== this.asked.count) this.again()
        })
    }
}
