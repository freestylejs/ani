import type { LayoutGroup, LayoutReport } from '@freestylejs/ani-layout'
import { describe, expect, it } from 'vitest'
import { FlushSchedule } from '../flush_schedule'

const NO_CHANGE: LayoutReport = { status: 'no-change', snapped: [] }

/** A scope whose core group logs every capture, flush and update. */
class FakeScope {
    readonly log: string[] = []
    members = 0
    group: LayoutGroup | null = null
    created = 0

    get capturable(): boolean {
        return this.members > 0 || this.group !== null
    }

    live(): LayoutGroup {
        if (this.group) return this.group
        const id = ++this.created
        const log = this.log
        this.group = {
            capture: () => {
                log.push(`capture#${id}`)
            },
            flush: () => {
                log.push(`flush#${id}`)
                return Promise.resolve(NO_CHANGE)
            },
            update: (fn: () => void) => {
                log.push(`update#${id}`)
                fn()
                return Promise.resolve(NO_CHANGE)
            },
        } as unknown as LayoutGroup
        return this.group
    }
}

const microtask = () => Promise.resolve()

function setup() {
    const scope = new FakeScope()
    const schedule = new FlushSchedule(scope)
    return { scope, schedule }
}

describe('FlushSchedule: one phase, one owed-capture rule (§7.3)', () => {
    it('a render captures and the commit flushes once in a microtask', async () => {
        const { scope, schedule } = setup()
        scope.members = 1
        schedule.touch()
        schedule.commit()
        schedule.commit()
        expect(schedule.phase).toBe('flush-queued')
        expect(scope.log).toEqual(['capture#1'])
        await microtask()
        expect(scope.log).toEqual(['capture#1', 'flush#1'])
        expect(schedule.phase).toBe('idle')
    })

    it('a first render that knows no participant captures nothing', () => {
        const { scope, schedule } = setup()
        schedule.touch()
        expect(scope.log).toEqual([])
        expect(scope.group).toBeNull()
    })

    it('a created group owes its capture: taken immediately before its first flush', async () => {
        const { scope, schedule } = setup()
        scope.members = 1
        scope.live()
        schedule.owe()
        expect(schedule.phase).toBe('mount-pending')
        schedule.commit()
        await microtask()
        expect(scope.log).toEqual(['capture#1', 'flush#1'])
        expect(schedule.phase).toBe('idle')
    })

    it('L8: a flush queued before the first registration still runs after the capture it owes', async () => {
        const { scope, schedule } = setup()
        // an AnimatePresence commits the scope before any participant registers
        schedule.commit()
        // the first participant's ref creates the group; its commit finds the
        // flush already queued
        scope.members = 1
        scope.live()
        schedule.owe()
        schedule.commit()
        expect(schedule.phase).toBe('flush-queued')
        await microtask()
        expect(scope.log).toEqual(['capture#1', 'flush#1'])
    })

    it('K14: a render after the commit, before its flush, captures after that flush', async () => {
        const { scope, schedule } = setup()
        scope.members = 1
        schedule.touch()
        schedule.commit()
        schedule.touch()
        expect(scope.log).toEqual(['capture#1'])
        await microtask()
        expect(scope.log).toEqual(['capture#1', 'flush#1', 'capture#1'])
    })

    it('a commit clears a render it commits: no capture after the flush', async () => {
        const { scope, schedule } = setup()
        scope.members = 1
        scope.live()
        schedule.commit()
        schedule.touch()
        schedule.commit()
        await microtask()
        expect(scope.log).toEqual(['flush#1'])
    })

    it('update(fn): the queued flush runs first with its owed capture; nothing survives the update', async () => {
        const { scope, schedule } = setup()
        scope.members = 1
        scope.live()
        schedule.owe()
        schedule.commit()
        await schedule.update(() => {
            // the commit inside the update queues a flush the update makes void
            schedule.commit()
        })
        expect(schedule.phase).toBe('idle')
        await microtask()
        expect(scope.log).toEqual(['capture#1', 'flush#1', 'update#1'])
    })

    it('risk 4: a re-created group voids the queued flush and owes the re-added registrations a capture', async () => {
        const { scope, schedule } = setup()
        scope.members = 1
        schedule.touch()
        schedule.commit()
        // the LayoutGroup's options changed: a new core group, members re-added
        scope.group = null
        scope.live()
        schedule.reset(true)
        expect(schedule.phase).toBe('mount-pending')
        // the group's own layout effect commits after the re-creation
        schedule.commit()
        await microtask()
        await microtask()
        expect(scope.log).toEqual(['capture#1', 'capture#2', 'flush#2'])
    })

    it('dispose: a queued flush is void and nothing is owed', async () => {
        const { scope, schedule } = setup()
        scope.members = 1
        scope.live()
        schedule.owe()
        schedule.commit()
        scope.group = null
        scope.members = 0
        schedule.reset(false)
        expect(schedule.phase).toBe('idle')
        await microtask()
        expect(scope.log).toEqual([])
    })

    it('a flush queued for a scope without a group keeps the owed capture', async () => {
        const { scope, schedule } = setup()
        schedule.owe()
        schedule.commit()
        await microtask()
        expect(scope.log).toEqual([])
        expect(schedule.phase).toBe('mount-pending')
        scope.members = 1
        scope.live()
        schedule.commit()
        await microtask()
        expect(scope.log).toEqual(['capture#1', 'flush#1'])
    })

    it('a commit inside the flush queues the next flush', async () => {
        const scope = new FakeScope()
        scope.members = 1
        const schedule = new FlushSchedule(scope)
        const group = scope.live()
        let reentered = false
        const flush = group.flush.bind(group)
        ;(group as { flush: LayoutGroup['flush'] }).flush = () => {
            const report = flush()
            if (!reentered) {
                reentered = true
                expect(schedule.phase).toBe('flushing')
                schedule.commit()
            }
            return report
        }
        schedule.commit()
        await microtask()
        expect(schedule.phase).toBe('flush-queued')
        await microtask()
        expect(scope.log).toEqual(['flush#1', 'flush#1'])
        expect(schedule.phase).toBe('idle')
    })
})
