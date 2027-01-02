// @vitest-environment jsdom

import { timing } from '@freestylejs/ani-core/adapter'
import { describe, expect, it, vi } from 'vitest'
import { createManualClock } from '../../../../core/src/testing/index'
import type { Box } from '../../geometry'
import { type Motion, resolveMotion } from '../../motion'
import { FrameList } from '../../scope/execution/frame_list'
import { FrameStepper } from '../../scope/execution/frame_stepper'
import { Settling } from '../../scope/execution/settling'
import { refreshHolds } from '../../scope/flush/apply/holds'
import type { FlushDecision } from '../../scope/flush/pass'
import type {
    DriveHold,
    FrameNode,
    Geometry,
    Participant,
} from '../../scope/model'
import {
    type BoxVelocity,
    createTrack,
    type Track,
    trackOrigin,
    trackSize,
} from '../../solve'
import { createRectModel } from '../rect_model'
import {
    box,
    capture,
    frameNode,
    geometry,
    heldParticipant,
    participant,
} from './flush_sample_fixtures'

const linear = resolveMotion([
    { type: 'timing', duration: 2, delay: 0.4, timing: timing.linear() },
])
type Reduced = 'none' | 'jump' | 'clamp'
const zero: BoxVelocity = { x: 0, y: 0, w: 0, h: 0 }

function trackTo(b: Box, a: Box, v: BoxVelocity | null = null): Track {
    const track = createTrack(b, a, v, 0.5, 0.5, true, linear, null)
    if (typeof track === 'string') throw new Error(track)
    return track
}

function fixture(list: Participant[]) {
    const log: string[] = []
    const state = {
        runtime: 'animate' as 'animate' | 'snap',
        reduced: 'none' as Reduced,
        motion: linear as Motion,
        offsets: [4, 6] as [number, number],
    }
    const entry = {
        topology: { list, index: new Map(list.map((p, i) => [p, i])) },
        scratch: { geometry: list.map((p): Geometry | null => p.geometry) },
        fresh: capture() as ReturnType<typeof capture> | null,
    }
    const read = {
        anyHold: true,
        unowned: list.map((): string | null => null),
        velocity: new Map<Participant, BoxVelocity>(),
        frozen: new Map<Participant, FrameNode>(),
        nodes: list.map(
            (): { presented: Box | null; optionsChanged: boolean } | null => ({
                presented: null,
                optionsChanged: false,
            })
        ),
    }
    const decision: Pick<FlushDecision, 'snapped'> = { snapped: [] }
    const runtime = {
        get mode() {
            log.push('runtime')
            return state.runtime
        },
    }
    const heldReads = {
        readLayoutOffset: vi.fn((element: HTMLElement): [number, number] => {
            const p = list.find((p) => p.element === element)!
            log.push(`offset:${p.order}`)
            return state.offsets
        }),
    }
    const config = {
        get reducedMode() {
            log.push(`reduced:${state.reduced}`)
            return state.reduced
        },
        clock: {
            now: vi.fn(() => {
                log.push('now')
                return 42
            }),
        },
        motionOf: vi.fn((p: Participant, reduced: Reduced) => {
            log.push(`motion:${p.order}:${reduced}`)
            return state.motion
        }),
    }
    const settling = {
        invalidateHold: vi.fn((p: Participant) => {
            log.push(`invalidate:${p.order}`)
            if (p.hold) p.hold.state = 'invalidated'
            p.hold = null
        }),
        settle: vi.fn((p: Participant) => {
            log.push(`settle:${p.order}`)
            p.drive = null
        }),
    }
    const stepper = {
        finishHold: vi.fn((hold: DriveHold, result: 'ended') => {
            log.push(`finish:${hold.owner.order}:${result}`)
            hold.outcome.settle(result)
            hold.owner.hold = null
            hold.owner.drive = null
        }),
    }
    const diagnostics = {
        diagnose: vi.fn(
            (
                code: string,
                _action: string,
                detail: {
                    element: HTMLElement
                    reason: string
                    springSettleMs?: number | null
                }
            ) => {
                log.push(
                    `diagnose:${code}:${list.find((p) => p.element === detail.element)!.order}`
                )
            }
        ),
    }
    const apply = () =>
        refreshHolds(entry, read, decision, {
            runtime,
            heldReads,
            config,
            settling,
            stepper,
            diagnostics,
        })
    return {
        entry,
        read,
        decision,
        state,
        runtime,
        heldReads,
        config,
        settling,
        stepper,
        diagnostics,
        log,
        apply,
    }
}

function one() {
    const { p, hold } = heldParticipant(17)
    const f = fixture([p])
    return { ...f, p, hold }
}

function release(
    f: ReturnType<typeof one>,
    state: 'released' | 'cancelled' = 'released'
) {
    f.hold.state = state
    f.hold.releaseTrack = trackTo(box(-120, -40), box(), {
        x: 20,
        y: -5,
        w: 0,
        h: 0,
    })
    f.hold.releaseTarget = box()
    f.hold.releaseElapsed = 0.7
    f.hold.releaseOrigin = 71
    f.p.drive!.track = f.hold.releaseTrack
    f.p.drive!.elapsed = 0.7
    f.p.drive!.origin = 71
    return f.hold.releaseTrack
}

describe('refreshHolds (A7)', () => {
    it('rechecks runtime snap even with no planned holds; diagnoses, invalidates, settles only live holds', () => {
        const a = heldParticipant(7)
        const b = heldParticipant(9)
        const c = heldParticipant(11)
        b.hold.state = 'invalidated'
        c.p.drive = null
        const f = fixture([a.p, b.p, c.p])
        f.state.runtime = 'snap'
        f.read.anyHold = false
        const report = f.decision.snapped
        report.push({ element: a.p.element, reason: 'disabled' })
        f.apply()
        expect(f.log).toEqual([
            'runtime',
            'diagnose:runtime-disabled:7',
            'invalidate:7',
            'settle:7',
            'diagnose:runtime-disabled:11',
            'invalidate:11',
        ])
        expect(f.diagnostics.diagnose).toHaveBeenNthCalledWith(
            1,
            'runtime-disabled',
            'snap',
            { element: a.p.element, reason: 'disabled' }
        )
        expect(a.p.hold).toBeNull()
        expect(a.p.drive).toBeNull()
        expect(b.p.hold).toBe(b.hold)
        expect(f.decision.snapped).toBe(report)
        expect(report).toEqual([{ element: a.p.element, reason: 'disabled' }])
        expect(f.heldReads.readLayoutOffset).not.toHaveBeenCalled()
    })

    it('does not read a hold invalidated since O2, or a participant that never held', () => {
        const f = one()
        f.hold.state = 'invalidated'
        f.entry.topology.list.push(participant(29))
        f.apply()
        expect(f.log).toEqual(['runtime'])
        expect(f.decision.snapped).toEqual([])
        expect(f.hold).toMatchObject({
            shiftX: 5,
            shiftY: -7,
            layoutLeft: 4,
            layoutTop: 6,
        })
    })

    it('does not perform the adoption pass when the earlier anyHold flag is false', () => {
        const f = one()
        f.read.anyHold = false
        f.apply()
        expect(f.log).toEqual(['runtime'])
        expect(f.hold.shiftX).toBe(5)
    })

    it.each([
        false,
        true,
    ])('adopts offsets (changed=%s), resets shift, then clears old rides before the policy read', (changed) => {
        const f = one()
        const rider = participant(55)
        f.hold.rides.add(rider)
        if (changed) f.state.offsets = [31, -82]
        f.heldReads.readLayoutOffset.mockImplementationOnce(() => {
            f.log.push('offset')
            expect(f.hold).toMatchObject({
                shiftX: 5,
                shiftY: -7,
                layoutLeft: 4,
                layoutTop: 6,
            })
            expect(f.hold.rides.has(rider)).toBe(true)
            return f.state.offsets
        })
        const getter = Object.getOwnPropertyDescriptor(f.config, 'reducedMode')!
            .get!
        Object.defineProperty(f.config, 'reducedMode', {
            get() {
                expect(f.hold.rides.size).toBe(0)
                expect([f.hold.layoutLeft, f.hold.layoutTop]).toEqual(
                    f.state.offsets
                )
                return getter()
            },
        })
        f.apply()
        expect(f.log).toEqual(['runtime', 'offset', 'reduced:none'])
        expect(f.hold).toMatchObject({ shiftX: 0, shiftY: 0, hx: 300, hy: 400 })
    })

    it.each([
        'missing',
        'unowned',
        'unsupported',
        'already-snapped',
    ] as const)('invalidates %s geometry after the single offset pair and appends unsupported only once to the published array', (kind) => {
        const f = one()
        f.read.nodes[0] = null
        f.state.offsets = [91, 87]
        if (kind === 'missing') f.entry.scratch.geometry[0] = null
        else if (kind === 'unowned') f.read.unowned[0] = 'unsupported'
        else
            f.entry.scratch.geometry[0] = {
                ...geometry(),
                unsupported: 'matrix',
            }
        const report = f.decision.snapped
        if (kind === 'already-snapped')
            report.push({ element: f.p.element, reason: 'unsupported' })
        f.apply()
        expect(f.log).toEqual([
            'runtime',
            'offset:17',
            'invalidate:17',
            'settle:17',
        ])
        expect(f.hold).toMatchObject({ layoutLeft: 91, layoutTop: 87 })
        expect(f.p.hold).toBeNull()
        expect(f.p.drive).toBeNull()
        expect(f.decision.snapped).toBe(report)
        expect(report).toEqual([
            { element: f.p.element, reason: 'unsupported' },
        ])
    })

    it('reads offsets and finishes each landing before reading the next hold, then uses that next live policy and emits its size refusal', async () => {
        const a = heldParticipant(1)
        const b = heldParticipant(2)
        const c = heldParticipant(3)
        a.hold.state = 'released'
        b.p.geometry = geometry(box(0, 0, 800, 600))
        const f = fixture([a.p, b.p, c.p])
        f.state.reduced = 'jump'
        f.state.motion = {
            kind: 'spring',
            duration: 100,
            delay: 0,
            bounce: 0,
            maxDuration: null,
        }
        const oldFinish = f.stepper.finishHold.getMockImplementation()!
        f.stepper.finishHold.mockImplementationOnce((hold, result) => {
            oldFinish(hold, result)
            f.state.reduced = 'none'
            c.hold.state = 'invalidated'
        })
        f.apply()
        expect(f.log).toEqual([
            'runtime',
            'offset:1',
            'reduced:jump',
            'finish:1:ended',
            'offset:2',
            'reduced:none',
            'motion:2:none',
            'now',
            'diagnose:spring-timeout:2',
        ])
        expect(await a.hold.outcome.completion()).toBe('ended')
        expect(b.hold.size).toMatchObject({
            track: null,
            w: 800,
            h: 600,
            vw: 0,
            vh: 0,
            targetW: 800,
            targetH: 600,
        })
        expect(b.hold.state).toBe('held')
        expect(c.hold.shiftX).toBe(5)
        expect(f.diagnostics.diagnose).toHaveBeenCalledWith(
            'spring-timeout',
            'snap',
            expect.objectContaining({
                element: b.p.element,
                reason: 'unsupported',
            })
        )
    })

    it.each([
        'w',
        'h',
    ] as const)('adopts the already-presented %s resize by dividing out the drawn map, with zero size rates', (axis) => {
        const f = one()
        f.hold.size.w = 50
        f.hold.size.h = 20
        f.hold.size.vw = 12
        f.hold.size.vh = -8
        f.hold.size.track = trackTo(box(0, 0, 50, 20), box())
        f.hold.lastDrawn = box(0, 0, 50, 20)
        const captured = box(
            0,
            0,
            axis === 'w' ? 100 : 50,
            axis === 'h' ? 40 : 20
        )
        f.entry.fresh!.rects.set(f.p, captured)
        const a = box(0, 0, axis === 'w' ? 200 : 100, axis === 'h' ? 80 : 40)
        f.entry.scratch.geometry[0] = geometry(a)
        f.apply()
        expect(f.hold.size).toMatchObject({
            w: a.w,
            h: a.h,
            vw: 0,
            vh: 0,
            targetW: a.w,
            targetH: a.h,
            elapsed: 0,
            origin: null,
            track: null,
        })
        expect(f.config.motionOf).not.toHaveBeenCalled()
        expect(f.config.clock.now).not.toHaveBeenCalled()
    })

    it.each([
        'w',
        'h',
    ] as const)('keeps the %s continuation and its original velocity when the captured size equals the tolerance boundary', (axis) => {
        const f = one()
        const old = trackTo(box(0, 0, 50, 20), box())
        f.hold.size.track = old
        f.hold.size.w = 50
        f.hold.size.h = 20
        f.hold.size.vw = 12
        f.hold.size.vh = -8
        f.hold.size.elapsed = 0.3
        f.hold.size.origin = 25
        f.hold.lastDrawn = box(0, 0, 50, 20)
        const captured = box(
            0,
            0,
            axis === 'w' ? 50.5 : 50,
            axis === 'h' ? 20.5 : 20
        )
        f.entry.fresh!.rects.set(f.p, captured)
        f.apply()
        expect(f.hold.size).toMatchObject({
            track: old,
            origin: 25,
            elapsed: 0.3,
            w: 50,
            h: 20,
            vw: 12,
            vh: -8,
        })
        expect(f.config.motionOf).not.toHaveBeenCalled()
    })

    it.each([
        'w',
        'h',
    ] as const)('retargets a moving size from its current %s velocity, dropping delay and keeping origin', (axis) => {
        const f = one()
        f.hold.size.track = trackTo(box(0, 0, 50, 20), box())
        f.hold.size.origin = 19
        f.hold.size.elapsed = 0.7
        f.hold.size.w = 50
        f.hold.size.h = 20
        f.hold.size[axis === 'w' ? 'vw' : 'vh'] = 16
        f.entry.scratch.geometry[0] = geometry(box(30, 40, 200, 70))
        f.apply()
        expect(f.hold.size).toMatchObject({
            origin: 19,
            elapsed: 0,
            targetW: 200,
            targetH: 70,
        })
        const track = f.hold.size.track!
        expect(track.delay).toBe(0)
        expect(track.moving).toBe(true)
        expect(trackSize(track, 0)).toEqual({
            w: 50,
            h: 20,
            vw: axis === 'w' ? 16 : 0,
            vh: axis === 'h' ? 16 : 0,
        })
        expect(f.config.clock.now).not.toHaveBeenCalled()
    })

    it('starts a new size continuation from the live clock and motion; optionsChanged retargets an equal target', () => {
        const f = one()
        f.entry.scratch.geometry[0] = geometry(box(10, 10, 150, 50))
        f.state.reduced = 'clamp'
        f.state.motion = resolveMotion([
            {
                type: 'timing',
                duration: 0.2,
                delay: 0.1,
                timing: timing.linear(),
            },
        ])
        f.apply()
        const first = f.hold.size.track!
        expect(first).toMatchObject({
            moving: false,
            delay: 0.1,
            law: { duration: 0.2 },
        })
        expect(f.hold.size).toMatchObject({
            origin: 42,
            elapsed: 0,
            targetW: 150,
            targetH: 50,
        })
        expect(f.log).toEqual([
            'runtime',
            'offset:17',
            'reduced:clamp',
            'motion:17:clamp',
            'now',
        ])
        f.read.nodes[0]!.optionsChanged = true
        f.state.motion = linear
        f.apply()
        expect(f.hold.size.track).not.toBe(first)
        expect(f.hold.size.track!.law.duration).toBe(2)
        expect(f.config.clock.now).toHaveBeenCalledTimes(1)
    })

    it.each([
        'position',
        'jump',
    ] as const)('pins the size for %s without ending the held point', (kind) => {
        const f = one()
        if (kind === 'position') f.p.options = { layout: 'position' }
        else f.state.reduced = 'jump'
        f.entry.scratch.geometry[0] = geometry(box(0, 0, 120, 90))
        f.apply()
        expect(f.hold.size).toMatchObject({
            track: null,
            w: 120,
            h: 90,
            vw: 0,
            vh: 0,
            targetW: 120,
            targetH: 90,
        })
        expect(f.hold.state).toBe('held')
        expect(f.config.motionOf).not.toHaveBeenCalled()
        expect(f.stepper.finishHold).not.toHaveBeenCalled()
    })

    it('normalizes exactly the size tolerance while retaining the existing continuation', () => {
        const f = one()
        const old = trackTo(box(0, 0, 50, 20), box())
        f.hold.size.track = old
        f.hold.size.w = 99.5
        f.hold.size.h = 40.5
        f.hold.size.vw = 5
        f.hold.size.vh = -7
        f.hold.size.origin = 8
        f.hold.size.elapsed = 1
        f.apply()
        expect(f.hold.size).toMatchObject({
            track: old,
            origin: 8,
            elapsed: 1,
            w: 100,
            h: 40,
            vw: 0,
            vh: 0,
        })
        expect(f.config.motionOf).not.toHaveBeenCalled()
    })

    it.each([
        'released',
        'cancelled',
    ] as const)('ends a %s landing on a live jump policy before looking at plan/capture', async (state) => {
        const f = one()
        release(f, state)
        f.state.reduced = 'jump'
        f.read.nodes[0] = null
        f.apply()
        expect(f.log).toEqual([
            'runtime',
            'offset:17',
            'reduced:jump',
            'finish:17:ended',
        ])
        expect(await f.hold.outcome.completion()).toBe('ended')
        expect(f.p.hold).toBeNull()
    })

    it.each([
        'none',
        'clamp',
    ] as const)('retargets a drawn landing with the fresh box/rate under %s, preserving time and using override motion', async (reduced) => {
        const f = one()
        const previous = release(f)
        f.state.reduced = reduced
        f.state.motion = resolveMotion([
            {
                type: 'timing',
                duration: 0.3,
                delay: 0.2,
                timing: timing.linear(),
            },
        ])
        f.entry.scratch.geometry[0] = geometry(box(200, 50))
        f.entry.fresh!.rects.set(f.p, box(10, 20))
        const velocity = { x: 33, y: -11, w: 0, h: 0 }
        f.read.velocity.set(f.p, velocity)
        const done = f.hold.outcome.completion()
        f.apply()
        expect(await done).toBe('interrupted')
        const track = f.hold.releaseTrack!
        expect(track).not.toBe(previous)
        expect(track.b).toEqual([60, 40, 100, 40])
        expect(track.delay).toBe(0)
        expect(track.law.duration).toBe(0.3)
        expect(trackOrigin(track, 0)).toMatchObject({
            x: 60,
            y: 40,
            vx: expect.closeTo(33, 8),
            vy: expect.closeTo(-11, 8),
        })
        expect(f.hold).toMatchObject({
            releaseElapsed: 0,
            releaseOrigin: 71,
            releaseTarget: box(200, 50),
            releaseMode: reduced,
        })
        expect(f.p.drive).toMatchObject({
            track,
            elapsed: 0,
            origin: 71,
            target: box(200, 50),
            mode: reduced,
        })
        expect(f.config.motionOf).toHaveBeenCalledExactlyOnceWith(f.p, reduced)
    })

    it('retargets a never-drawn landing from its track origin carried by the camera, not the capture or sampled velocity', () => {
        const f = one()
        const old = release(f)
        f.hold.releaseDrawn = false
        f.entry.fresh!.rects.set(f.p, box(999, 999))
        f.read.velocity.set(f.p, { x: 900, y: 800, w: 0, h: 0 })
        f.entry.scratch.geometry[0] = geometry(box(25, 30))
        const start = trackOrigin(old, 0)
        f.apply()
        const next = f.hold.releaseTrack!
        expect(next).not.toBe(old)
        // the camera the release had read: this hold's shift
        expect(next.b).toEqual([start.x + 5, start.y - 7, 100, 40])
        const now = trackOrigin(next, 0)
        expect(now.vx).toBeCloseTo(start.vx, 8)
        expect(now.vy).toBeCloseTo(start.vy, 8)
        expect(f.hold.releaseOrigin).toBe(71)
    })

    it.each([
        true,
        false,
    ])('keeps a landing (drawn=%s) whose A a scroll alone carried, in the new view space', (drawn) => {
        const f = one()
        const old = release(f)
        f.hold.releaseDrawn = drawn
        // the camera moved by (0, -90) since the frame was planned
        f.hold.shiftX = 0
        f.hold.shiftY = -90
        f.read.frozen.set(f.p, frameNode(f.p, -1))
        f.read.nodes[0]!.presented = box(0, -90)
        f.entry.scratch.geometry[0] = geometry(box(0, -90))
        f.entry.fresh!.rects.set(f.p, box(-50, -110))
        f.read.velocity.set(f.p, { x: 20, y: -5, w: 0, h: 0 })
        f.hold.lastDrawn = box(-50, -20)
        f.hold.paintedBox = box(-50, -20)
        f.apply()
        const next = f.hold.releaseTrack!
        expect(next).toEqual({
            ...old,
            a: [old.a[0], old.a[1] - 90, old.a[2], old.a[3]],
            b: [old.b[0], old.b[1] - 90, old.b[2], old.b[3]],
        })
        expect(f.hold.outcome.settled).toBe(false)
        expect(f.hold).toMatchObject({
            shiftX: 0,
            shiftY: 0,
            releaseElapsed: 0.7,
            releaseOrigin: 71,
            releaseTarget: box(0, -90),
            paintedBox: box(-50, -110),
        })
        expect(f.p.drive).toMatchObject({
            track: next,
            elapsed: 0.7,
            origin: 71,
            target: box(0, -90),
        })
        expect(f.config.motionOf).not.toHaveBeenCalled()
    })

    it('retargets a landing whose home moved beside the scroll', () => {
        const f = one()
        const old = release(f)
        f.hold.releaseDrawn = true
        f.read.frozen.set(f.p, frameNode(f.p, -1))
        f.read.nodes[0]!.presented = box(0, -90)
        f.entry.scratch.geometry[0] = geometry(box(30, -90))
        f.entry.fresh!.rects.set(f.p, box(-50, -110))
        f.read.velocity.set(f.p, { x: 20, y: -5, w: 0, h: 0 })
        f.apply()
        expect(f.hold.releaseTrack).not.toBe(old)
        expect(f.hold.releaseTrack!.b).toEqual([0, -90, 100, 40])
        expect(f.hold.outcome.settled).toBe(true)
        expect(f.hold.releaseTarget).toEqual(box(30, -90))
    })

    it('goes on from where the user saw it when its path was drawn elsewhere', () => {
        const f = one()
        const old = release(f)
        f.hold.releaseDrawn = true
        f.hold.shiftX = 0
        f.hold.shiftY = 0
        // an ancestor was re-laid out without a capture: the same A, and a
        // box presented far from the one the last frame drew
        f.hold.lastDrawn = box(-50, -20)
        f.hold.paintedBox = box(-50, -20)
        f.read.frozen.set(f.p, frameNode(f.p, -1))
        f.read.nodes[0]!.presented = null
        f.entry.fresh!.rects.set(f.p, box(-210, -20))
        f.read.velocity.set(f.p, { x: 20, y: -5, w: 0, h: 0 })
        f.apply()
        expect(f.hold.releaseTrack).not.toBe(old)
        expect(f.hold.releaseTrack!.b).toEqual([-160, 0, 100, 40])
        expect(f.hold.outcome.settled).toBe(true)
    })

    it('moves no box of a held node by what its capture presents', () => {
        const f = one()
        f.hold.shiftX = 0
        f.hold.shiftY = 0
        f.hold.lastDrawn = box(10, 10)
        f.hold.paintedBox = box(10, 10)
        f.read.frozen.set(f.p, frameNode(f.p, -1))
        f.read.nodes[0]!.presented = box(36, -17)
        f.entry.scratch.geometry[0] = geometry(box(36, -17))
        f.entry.fresh!.rects.set(f.p, box(46, -7))
        f.apply()
        expect(f.hold.paintedBox).toEqual(box(10, 10))
    })

    it('takes an offset change no capture saw for a re-layout, not for the camera', () => {
        const f = one()
        f.hold.state = 'released'
        f.read.frozen.set(f.p, frameNode(f.p, -1))
        f.hold.paintedBox = box(10, 10)
        f.hold.shiftX = 0
        f.hold.shiftY = -90
        // the element was re-laid out by (60, 0) before the capture
        f.state.offsets = [64, 6]
        f.read.nodes[0]!.presented = box(60, -90)
        f.entry.scratch.geometry[0] = geometry(box(60, -90))
        f.apply()
        expect(f.hold.paintedBox).toEqual(box(10, -80))
    })

    it.each([
        0.009, 0.01,
    ])('compares the landing origin delta at %s to the inclusive boundary', (dx) => {
        const f = one()
        const old = release(f)
        // Nonzero target origin with a fractional offset can round across
        // the boundary. Use an origin of exactly zero for this boundary pin.
        f.entry.scratch.geometry[0] = { ...geometry(box(dx, 0)), fx: 0, fy: 0 }
        f.hold.releaseTarget = box()
        f.hold.shiftX = 0
        f.hold.shiftY = 0
        f.entry.fresh = null
        f.apply()
        if (dx < 0.01) {
            expect(f.hold.releaseTrack).toBe(old)
            expect(f.hold.outcome.settled).toBe(false)
        } else {
            expect(f.hold.releaseTrack).not.toBe(old)
            expect(f.hold.outcome.settled).toBe(true)
            expect(f.hold.releaseTarget).toEqual(box(dx, 0))
        }
    })

    it.each([
        'mode',
        'options',
    ] as const)('retargets an unchanged origin when %s changes', (kind) => {
        const f = one()
        const previous = release(f)
        if (kind === 'mode') f.state.reduced = 'clamp'
        else f.read.nodes[0]!.optionsChanged = true
        f.entry.fresh!.rects.set(f.p, box(-60, -20))
        f.read.velocity.set(f.p, zero)
        f.apply()
        expect(f.hold.releaseTrack).not.toBe(previous)
        expect(f.hold.outcome.settled).toBe(true)
    })

    it.each([
        'box',
        'velocity',
    ] as const)('translates a released path with missing %s, preserving elapsed time and origin', (missing) => {
        const f = one()
        const old = release(f)
        if (missing === 'box') f.read.velocity.set(f.p, zero)
        else f.entry.fresh!.rects.set(f.p, box(-60, -20))
        const a = box(100, -20)
        f.entry.scratch.geometry[0] = geometry(a)
        f.apply()
        const next = f.hold.releaseTrack!
        expect(next.b).toEqual([
            old.b[0] + 100,
            old.b[1] - 20,
            old.b[2],
            old.b[3],
        ])
        expect(next.a).toEqual([
            old.a[0] + 100,
            old.a[1] - 20,
            old.a[2],
            old.a[3],
        ])
        expect(f.hold).toMatchObject({
            releaseElapsed: 0.7,
            releaseOrigin: 71,
            releaseTarget: a,
        })
        expect(f.p.drive).toMatchObject({
            track: next,
            elapsed: 0.7,
            origin: 71,
            target: a,
        })
        expect(f.config.motionOf).not.toHaveBeenCalled()
    })

    it('snaps a refused landing through the real stepper finalizer at the new A', async () => {
        const f = one()
        const old = release(f)
        f.state.motion = {
            kind: 'spring',
            duration: 100,
            bounce: 0,
            delay: 0,
            maxDuration: null,
        }
        const target = box(300, 50)
        const g = geometry(target)
        f.p.geometry = g
        f.entry.scratch.geometry[0] = g
        f.entry.fresh!.rects.set(f.p, box(-60, -20))
        f.read.velocity.set(f.p, { x: 60, y: 0, w: 0, h: 0 })

        // The old release path is still live and the current CSS layout has
        // moved to target. Its saved inline values restore that new A.
        f.p.drive!.kind = 'track'
        f.hold.releaseOrigin = null
        f.p.drive!.origin = null
        f.p.drive!.saved.set('translate', ['', ''] as const)
        f.p.drive!.saved.set('scale', ['', ''] as const)
        f.p.element.style.transformOrigin = '50px 20px'
        f.p.element.style.translate = '-300px -50px'
        const model = createRectModel()
        model.place(f.p.element, target)
        expect(model.rect(f.p.element)).toEqual(box())

        const rider = participant(18)
        rider.geometry = geometry(box(400, 50))
        rider.drive = {
            ...f.p.drive!,
            kind: 'static',
            track: null,
            target: rider.geometry.a,
            saved: new Map(),
        }
        rider.ride = f.hold
        f.hold.rides.add(rider)

        const native = { syncElapsed: vi.fn(), stop: vi.fn() }
        const frame = new FrameList(native, { waapi: false })
        frame.replace([
            frameNode(f.p, -1, g),
            frameNode(rider, 0, rider.geometry!),
        ])
        frame.hold(f.p)

        const clock = createManualClock()
        const pending = new Map<
            HTMLElement,
            ReadonlyMap<string, readonly [string, string]>
        >()
        const writes = {
            writeValue: vi.fn(
                (
                    element: HTMLElement,
                    _drive: NonNullable<Participant['drive']>,
                    property: string,
                    value: string
                ) => element.style.setProperty(property, value)
            ),
            rememberResting: vi.fn(),
            queueRestore: vi.fn(
                (
                    element: HTMLElement,
                    drive: NonNullable<Participant['drive']>
                ) => {
                    pending.set(element, drive.saved)
                }
            ),
            releaseInert: vi.fn(),
            commit: vi.fn(() => {
                for (const [element, saved] of pending) {
                    for (const [property, [value, priority]] of saved) {
                        if (value)
                            element.style.setProperty(property, value, priority)
                        else element.style.removeProperty(property)
                    }
                }
                pending.clear()
            }),
        }
        const runs = {
            deferring: false,
            touch: vi.fn(),
            resolveRun: vi.fn(),
        }
        const settling = new Settling(writes, runs, native, frame)
        let stepper!: FrameStepper
        const subscriber = {
            update(dt: number) {
                stepper.step(dt)
            },
        }
        const realizer = {
            stop: vi.fn(() => clock.clock.unsubscribe(subscriber)),
        }
        stepper = new FrameStepper({
            frame,
            settling,
            fades: { endFade: vi.fn() },
            writes,
            promotion: { write: vi.fn() },
            diagnostics: { diagnose: vi.fn() },
            stats: { tracks: 0 },
            clock: clock.clock,
            runs,
            realizer,
            warn: vi.fn(),
        })
        clock.clock.subscribe(subscriber)
        expect(clock.clock.size).toBe(1)

        refreshHolds(f.entry, f.read, f.decision, {
            runtime: f.runtime,
            heldReads: f.heldReads,
            config: f.config,
            settling,
            stepper,
            diagnostics: f.diagnostics,
        })
        // Drive the actual frame stepper beyond the old landing duration.
        clock.frames(220, 16)

        expect(model.rect(f.p.element)).toEqual(target)
        expect(frame.holding.has(f.p)).toBe(false)
        expect(f.p.hold).toBeNull()
        expect(f.p.drive).toBeNull()
        expect(f.hold.releaseTrack).toBeNull()
        expect(f.hold.rides.size).toBe(0)
        expect(rider.ride).toBeNull()
        expect(rider.drive).toBeNull()
        expect(await f.hold.outcome.completion()).toBe('interrupted')
        expect(realizer.stop).toHaveBeenCalledOnce()
        expect(clock.clock.size).toBe(0)
        expect(f.diagnostics.diagnose).toHaveBeenCalledWith(
            'spring-timeout',
            'snap',
            expect.objectContaining({
                element: f.p.element,
                reason: 'unsupported',
            })
        )
        expect(old).not.toBe(f.hold.releaseTrack)
    })
})
