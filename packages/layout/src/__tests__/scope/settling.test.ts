import { describe, expect, it, vi } from 'vitest'
import { DriveOutcome } from '../../drive_outcome'
import { FrameList } from '../../scope/execution/frame_list'
import { markInvalidated, Settling } from '../../scope/execution/settling'
import type {
    Drive,
    DriveHold,
    Geometry,
    Participant,
    Run,
} from '../../scope/model'
import type { Track } from '../../solve'

function participant(): Participant {
    return {
        element: {} as HTMLElement,
        drive: {
            saved: new Map([['translate', ['4px', 'important']]]),
            run: null,
            release: null,
        } as unknown as Drive,
        hold: null,
        ride: null,
        geometry: { a: { x: 1, y: 2, w: 3, h: 4 } } as Geometry,
        lastBox: null,
    } as Participant
}

function hold(owner: Participant, riders: Participant[] = []): DriveHold {
    const value = {
        owner,
        state: 'released',
        outcome: new DriveOutcome(),
        releaseTrack: {} as Track,
        rides: new Set(riders),
    } as DriveHold
    for (const rider of riders) rider.ride = value
    owner.hold = value
    return value
}

function run(...nodes: Participant[]): Run {
    const value: Run = {
        id: 1,
        nodes: new Set(nodes),
        all: new Set(nodes),
        snapped: [],
        resolve: vi.fn(),
        done: false,
        resolved: false,
        pending: null,
    }
    for (const p of nodes) p.drive!.run = value
    return value
}

function fixture(frame = { release: vi.fn() }) {
    const events: string[] = []
    const writes = {
        rememberResting: vi.fn(() => {
            events.push('remember')
        }),
        queueRestore: vi.fn(() => {
            events.push('restore')
        }),
        releaseInert: vi.fn(() => {
            events.push('inert')
        }),
    }
    const runs = {
        touch: vi.fn(() => {
            events.push('touch')
        }),
        resolveRun: vi.fn(() => {
            events.push('resolve')
        }),
    }
    const native = {
        stop: vi.fn(() => {
            events.push('stop')
        }),
    }
    const settling = new Settling(writes, runs, native, frame)
    return { settling, events, writes, runs, native, frame }
}

describe('scope/settling', () => {
    it('releases the strong frame index before clearing the hold and releases its riders', () => {
        const p = participant()
        const rider = participant()
        const h = hold(p, [rider])
        const frame = new FrameList({ syncElapsed: vi.fn() }, { waapi: false })
        frame.hold(p)
        const framePort = {
            release: vi.fn((owner: Participant) => {
                expect(owner.hold).toBe(h)
                frame.release(owner)
            }),
        }
        const f = fixture(framePort)

        expect(frame.holding.has(p)).toBe(true)
        f.settling.invalidateHold(p)

        expect(framePort.release).toHaveBeenCalledExactlyOnceWith(p)
        expect(frame.holding.has(p)).toBe(false)
        expect(p.hold).toBeNull()
        expect(h.releaseTrack).toBeNull()
        expect(h.rides.size).toBe(0)
        expect(rider.ride).toBeNull()
        expect(rider.drive).toBeNull()
    })

    it('invalidates the hold and detaches its rider before settling both drives in restore order', async () => {
        const f = fixture()
        const p = participant()
        const rider = participant()
        const prior = hold(participant(), [p])
        const idle = participant()
        idle.drive = null
        const h = hold(p, [rider, idle])
        const d = p.drive!
        const riderDrive = rider.drive!
        const r = run(p)
        const riderRun = run(rider)
        const mark = vi.spyOn(h.outcome, 'settle')
        d.release = vi.fn(() => {
            expect(p.drive).toBe(d)
            f.events.push('release owner')
        })
        riderDrive.release = vi.fn(() => {
            expect(h.state).toBe('invalidated')
            expect(h.releaseTrack).toBeNull()
            expect(p.hold).toBeNull()
            expect(rider.ride).toBeNull()
            expect(prior.rides.has(p)).toBe(false)
            f.events.push('release rider')
        })
        f.writes.rememberResting.mockImplementation(() => {
            expect(rider.drive).toBeNull()
            f.events.push('remember')
        })

        f.settling.settle(p)
        expect(f.events).toEqual([
            'touch',
            'stop',
            'resolve',
            'release rider',
            'remember',
            'restore',
            'inert',
            'touch',
            'stop',
            'resolve',
            'release owner',
            'remember',
            'restore',
            'inert',
        ])
        expect(mark).toHaveBeenCalledExactlyOnceWith('invalidated')
        expect(await h.outcome.completion()).toBe('invalidated')
        expect(h.rides.size).toBe(0)
        expect(idle.ride).toBeNull()
        expect(p.ride).toBeNull()
        expect(p.drive).toBeNull()
        expect(p.lastBox).toBe(p.geometry?.a)
        expect(rider.lastBox).toBe(rider.geometry?.a)
        expect(f.runs.touch.mock.calls).toEqual([[rider], [p]])
        expect(f.native.stop.mock.calls).toEqual([[rider], [p]])
        expect(f.runs.resolveRun.mock.calls).toEqual([
            [riderRun, 'ended', riderRun.snapped],
            [r, 'ended', r.snapped],
        ])
        expect(f.writes.rememberResting.mock.calls).toEqual([
            [rider.element, riderDrive.saved],
            [p.element, d.saved],
        ])
        expect(f.writes.queueRestore.mock.calls).toEqual([
            [rider.element, riderDrive],
            [p.element, d],
        ])
        expect(f.writes.releaseInert.mock.calls).toEqual([
            [rider.element, riderDrive],
            [p.element, d],
        ])
        f.settling.settle(p)
        expect(f.runs.touch).toHaveBeenCalledTimes(2)
    })

    it('finishes a run only after its final node and preserves the finished drive run link', () => {
        const f = fixture()
        const p = participant()
        const q = participant()
        const r = run(p, q)
        f.settling.finishRunNode(p)
        expect([...r.nodes]).toEqual([q])
        expect(p.drive?.run).toBe(r)
        expect(f.runs.resolveRun).not.toHaveBeenCalled()
        f.settling.finishRunNode(q)
        expect(r.nodes.size).toBe(0)
        expect(q.drive?.run).toBe(r)
        expect(f.runs.resolveRun).toHaveBeenCalledExactlyOnceWith(
            r,
            'ended',
            r.snapped
        )
    })

    it('clears cancelled node links and reports disposed only for the last node', () => {
        const f = fixture()
        const p = participant()
        const q = participant()
        const r = run(p, q)
        const first = p.drive!
        f.settling.settle(p, true)
        expect([...r.nodes]).toEqual([q])
        expect(first.run).toBeNull()
        expect(f.runs.resolveRun).not.toHaveBeenCalled()
        const d = q.drive!
        f.settling.settle(q, true)
        expect(q.drive).toBeNull()
        expect(d.run).toBeNull()
        expect(r.nodes.size).toBe(0)
        expect(f.runs.resolveRun).toHaveBeenCalledExactlyOnceWith(
            r,
            'disposed',
            r.snapped
        )
    })

    it('settles the drive that exists after invalidation callbacks, not a stale drive', () => {
        const f = fixture()
        const p = participant()
        const rider = participant()
        hold(p, [rider])
        const before = p.drive!
        before.saved.set('scale', ['2', ''])
        const replacement = participant().drive!
        replacement.saved.set('scale', ['3', ''])
        rider.drive!.release = () => {
            p.drive = replacement
        }
        f.settling.settle(p)
        expect(p.drive).toBeNull()
        expect(f.writes.queueRestore).toHaveBeenLastCalledWith(
            p.element,
            replacement
        )
        expect(f.writes.queueRestore).not.toHaveBeenCalledWith(
            p.element,
            before
        )
    })

    it('preserves a decided hold outcome while invalidating a drive-less participant', async () => {
        const f = fixture()
        const p = participant()
        p.drive = null
        const h = hold(p)
        h.outcome.settle('interrupted')
        markInvalidated(h)
        expect(h.state).toBe('invalidated')
        f.settling.settle(p)
        expect(p.hold).toBeNull()
        expect(h.releaseTrack).toBeNull()
        expect(await h.outcome.completion()).toBe('interrupted')
        expect(f.events).toEqual([])
    })
})
