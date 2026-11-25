// @vitest-environment jsdom

import { timing } from '@freestylejs/ani-core'
import { describe, expect, it, vi } from 'vitest'
import { DriveOutcome } from '../../drive_outcome'
import { HeldSize } from '../../held_size'
import { type Motion, resolveMotion } from '../../motion'
import { ONE_FRAME_S } from '../../scope/constants'
import { DriveHandles } from '../../scope/drive/handle'
import { aimHeldSize } from '../../scope/drive/held_size_aim'
import type { DriveHold, Participant } from '../../scope/model'
import type { Track } from '../../solve'
import type { LayoutDriveHandle, LayoutDriveVector } from '../../types'

const target = { x: 100, y: 50, w: 120, h: 60 }
const velocity = { x: 31, y: -17 }
const timingMotion = resolveMotion([
    { type: 'timing', duration: 2, timing: timing.linear() },
])

function participant(): Participant {
    return {
        element: document.createElement('div'),
        options: {},
        order: 0,
        changed: false,
        keyChanged: false,
        dependency: null,
        lastBox: null,
        drive: null,
        hold: null,
        ride: null,
        geometry: null,
        parent: null,
        removed: false,
        motion: null,
        roots: [],
        treePass: 0,
        treeDepth: 0,
        treeParent: null,
        treeFlat: null,
        frameIndex: -1,
        frameNode: null,
        planNode: null,
    }
}

function size(track: Track | null = null, vw = 0, vh = 0): HeldSize {
    return new HeldSize({
        track,
        elapsed: 0.25,
        origin: 11,
        w: 80,
        h: 40,
        vw,
        vh,
        targetW: 90,
        targetH: 45,
    })
}

function makeHold(owner: Participant): DriveHold {
    const hold: DriveHold = {
        handle: null as unknown as LayoutDriveHandle,
        owner,
        state: 'held',
        outcome: new DriveOutcome(),
        hx: 25,
        hy: 55,
        takeX: 25,
        takeY: 55,
        velocity,
        shiftX: 0,
        shiftY: 0,
        lastDrawn: null,
        paintedBox: null,
        layoutLeft: 0,
        layoutTop: 0,
        size: size(),
        releaseTrack: null,
        releaseElapsed: 0,
        releaseOrigin: null,
        releaseDrawn: false,
        keyRebase: false,
        painted: false,
        releaseTarget: null,
        releaseMode: 'none',
        lastHX: 0,
        lastHY: 0,
        rides: new Set(),
        invalidReason: null,
        override: null,
    }
    owner.hold = hold
    return hold
}

function fixture(captureInitiallyOpen = false) {
    const hold = makeHold(participant())
    const events: string[] = []
    let open = captureInitiallyOpen
    const readCapture = vi.fn(() => open)
    const release = vi.fn(
        (
            h: DriveHold,
            _v: LayoutDriveVector,
            state: 'released' | 'cancelled'
        ) => {
            events.push(state)
            h.state = state
        }
    )
    const warn = vi.fn((code: string, _subject: object, _message: string) => {
        events.push(code)
    })
    const handles = new DriveHandles(
        {
            get captureOpen() {
                return readCapture()
            },
            release,
        },
        warn
    )
    const handle = handles.live(hold)
    hold.handle = handle
    return {
        hold,
        handle,
        release,
        warn,
        events,
        readCapture,
        openCapture: () => {
            open = true
        },
        closeCapture: () => {
            open = false
        },
    }
}

function expectInvalidVector(
    action: () => unknown,
    label: string,
    error: typeof TypeError | typeof RangeError
): void {
    try {
        action()
    } catch (failure) {
        expect(failure).toBeInstanceOf(error)
        expect(failure).toMatchObject({
            code: 'ANI_INVALID_OPTIONS',
            message: expect.stringContaining(label),
        })
        return
    }
    throw new Error(`Expected ${label} to reject the vector`)
}

describe('drive handle (§5.10)', () => {
    it('reports the live state and the take velocity; moves relative to the take point, not the previous move', () => {
        const f = fixture()
        expect(f.handle.state).toBe('held')
        expect(f.handle.velocity).toBe(velocity)
        f.handle.move({ x: 13, y: -21 })
        expect([f.hold.hx, f.hold.hy]).toEqual([38, 34])
        f.handle.move({ x: -8, y: 4 })
        expect([f.hold.hx, f.hold.hy]).toEqual([17, 59])
        expect(f.handle.velocity).toBe(velocity)
        expect(f.release).not.toHaveBeenCalled()
        expect(f.warn).not.toHaveBeenCalled()
        expect(f.readCapture).not.toHaveBeenCalled()
        f.hold.state = 'invalidated'
        expect(f.handle.state).toBe('invalidated')
    })

    it('validates both vector components and the object before changing any held state or reading capture', () => {
        const invalid: readonly [
            unknown,
            typeof TypeError | typeof RangeError,
        ][] = [
            [null, TypeError],
            [5, TypeError],
            [Object.assign(() => 0, { x: 1, y: 2 }), TypeError],
            [{ x: 1 }, TypeError],
            [{ y: 1 }, TypeError],
            [{ x: '1', y: 0 }, TypeError],
            [{ x: 0, y: '1' }, TypeError],
            [{ x: Number.NaN, y: 0 }, RangeError],
            [{ x: 0, y: Number.NaN }, RangeError],
            [{ x: Infinity, y: 0 }, RangeError],
            [{ x: 0, y: -Infinity }, RangeError],
        ]
        const f = fixture(true)
        for (const [value, error] of invalid) {
            const v = value as LayoutDriveVector
            expectInvalidVector(() => f.handle.move(v), 'move offset', error)
            expectInvalidVector(
                () => f.handle.release(v),
                'release velocity',
                error
            )
            expect([f.hold.hx, f.hold.hy]).toEqual([25, 55])
            expect(f.handle.state).toBe('held')
        }
        expectInvalidVector(
            () => f.handle.move(undefined as unknown as LayoutDriveVector),
            'move offset',
            TypeError
        )
        expect(f.hold.outcome.settled).toBe(false)
        expect(f.release).not.toHaveBeenCalled()
        expect(f.warn).not.toHaveBeenCalled()
        expect(f.readCapture).not.toHaveBeenCalled()
    })

    it('passes the release velocity once and returns the same promise through release and cancel', async () => {
        const f = fixture()
        const incoming = { x: 50, y: -29 }
        const completion = f.handle.release(incoming)
        expect(f.release).toHaveBeenCalledExactlyOnceWith(
            f.hold,
            incoming,
            'released'
        )
        expect(f.release.mock.calls[0]![1]).toBe(incoming)
        expect(f.handle.state).toBe('released')
        expect(f.handle.velocity).toBe(velocity)
        expect(f.hold.outcome.settled).toBe(false)
        expect(f.handle.release({ x: NaN, y: Infinity })).toBe(completion)
        expect(f.handle.cancel()).toBe(completion)
        expect(f.release).toHaveBeenCalledTimes(1)
        expect(f.warn).not.toHaveBeenCalled()
        expect(f.readCapture).toHaveBeenCalledTimes(1)
        f.hold.outcome.settle('ended')
        f.hold.outcome.settle('interrupted')
        await expect(completion).resolves.toBe('ended')
        expect(f.handle.cancel()).toBe(completion)
        expect(f.handle.release()).toBe(completion)
    })

    it('release before any move warns before release when a capture opened after handle creation', async () => {
        const f = fixture()
        f.openCapture()
        const completion = f.handle.release()
        expect(f.events).toEqual(['ANI_DEV_DRIVE_RELEASE_ORDER', 'released'])
        expect(f.warn).toHaveBeenCalledExactlyOnceWith(
            'ANI_DEV_DRIVE_RELEASE_ORDER',
            f.hold,
            expect.stringContaining('Commit first')
        )
        expect(f.release).toHaveBeenCalledExactlyOnceWith(
            f.hold,
            { x: 0, y: 0 },
            'released'
        )
        expect([f.hold.hx, f.hold.hy]).toEqual([25, 55])
        expect(f.handle.cancel()).toBe(completion)
        expect(f.warn).toHaveBeenCalledTimes(1)
        f.hold.outcome.settle('interrupted')
        await expect(completion).resolves.toBe('interrupted')
    })

    it('cancel is release with zero velocity and the cancelled reason; warns for an open capture', async () => {
        const f = fixture(true)
        f.handle.move({ x: 12, y: 3 })
        const completion = f.handle.cancel()
        expect(f.events).toEqual(['ANI_DEV_DRIVE_RELEASE_ORDER', 'cancelled'])
        expect(f.release).toHaveBeenCalledExactlyOnceWith(
            f.hold,
            { x: 0, y: 0 },
            'cancelled'
        )
        expect(f.handle.state).toBe('cancelled')
        expect(f.handle.release()).toBe(completion)
        expect(f.handle.cancel()).toBe(completion)
        f.hold.outcome.settle('ended')
        await expect(completion).resolves.toBe('ended')
    })

    it('does not warn for a capture closed after handle creation', async () => {
        const f = fixture(true)
        f.closeCapture()
        const completion = f.handle.cancel()
        expect(f.events).toEqual(['cancelled'])
        expect(f.warn).not.toHaveBeenCalled()
        f.hold.outcome.settle('ended')
        await expect(completion).resolves.toBe('ended')
    })

    it.each([
        'released',
        'cancelled',
        'invalidated',
    ] as const)('move is a warning-only no-op on a %s handle, before vector validation', (state) => {
        const f = fixture()
        f.hold.state = state
        expect(() => f.handle.move({ x: NaN, y: Infinity })).not.toThrow()
        expect(f.warn).toHaveBeenCalledExactlyOnceWith(
            'ANI_DEV_DRIVE_TERMINAL_MOVE',
            f.hold,
            'move() on a terminal drive handle is a no-op.'
        )
        expect([f.hold.hx, f.hold.hy]).toEqual([25, 55])
        expect(f.release).not.toHaveBeenCalled()
        expect(f.readCapture).not.toHaveBeenCalled()
    })

    it('an externally invalidated hold returns its already-recorded result without invoking release or warning', async () => {
        const f = fixture(true)
        f.hold.state = 'invalidated'
        f.hold.outcome.settle('disposed')
        f.hold.outcome.settle('ended')
        expect(f.handle.state).toBe('invalidated')
        const completion = f.handle.release({ x: Infinity, y: NaN })
        expect(f.handle.cancel()).toBe(completion)
        expect(f.hold.outcome.completion()).toBe(completion)
        await expect(completion).resolves.toBe('disposed')
        expect(f.release).not.toHaveBeenCalled()
        expect(f.warn).not.toHaveBeenCalled()
        expect(f.readCapture).not.toHaveBeenCalled()
    })

    it('returns a settled completion when release invalidates the hold synchronously', async () => {
        const f = fixture()
        f.release.mockImplementationOnce((h) => {
            h.state = 'invalidated'
            h.outcome.settle('invalidated')
        })
        const completion = f.handle.release()
        expect(f.handle.state).toBe('invalidated')
        expect(f.handle.cancel()).toBe(completion)
        expect(f.hold.outcome.completion()).toBe(completion)
        await expect(completion).resolves.toBe('invalidated')
        expect(f.release).toHaveBeenCalledTimes(1)
    })

    it('separate holds do not share their outcome promise or settlement', async () => {
        const f = fixture()
        const g = fixture()
        const one = f.handle.release()
        const two = g.handle.cancel()
        expect(one).not.toBe(two)
        f.hold.outcome.settle('interrupted')
        expect(g.hold.outcome.settled).toBe(false)
        g.hold.outcome.settle('ended')
        await expect(one).resolves.toBe('interrupted')
        await expect(two).resolves.toBe('ended')
    })

    it('terminal handles start invalidated, have zero velocity, and complete once without validating input', async () => {
        const warn = vi.fn()
        const handles = new DriveHandles(
            { captureOpen: false, release: vi.fn() },
            warn
        )
        const handle = handles.terminal()
        expect(handle.state).toBe('invalidated')
        expect(handle.velocity).toEqual({ x: 0, y: 0 })
        expect(() => handle.move({ x: NaN, y: Infinity })).not.toThrow()
        expect(warn).toHaveBeenCalledExactlyOnceWith(
            'ANI_DEV_DRIVE_TERMINAL_MOVE',
            handle,
            'move() on an invalidated drive handle is a no-op.'
        )
        const completion = handle.release({ x: Infinity, y: NaN })
        expect(handle.cancel()).toBe(completion)
        expect(handle.release()).toBe(completion)
        expect(handles.terminal().cancel()).not.toBe(completion)
        await expect(completion).resolves.toBe('invalidated')
        expect(warn).toHaveBeenCalledTimes(1)
    })
})

function previousTrack(w = 90, h = 45): Track {
    return {
        b: [120, 80, 80, 40],
        a: [100 + w / 4, 50 + 0.75 * h, w, h],
        seed: [0, 0, 0, 0],
        fx: 0.25,
        fy: 0.75,
        delay: 0,
        law: {
            kind: 'timing',
            duration: 2,
            curve: { value: (t) => t, slope: () => 1, slope0: 1 },
        },
        anchor: null,
        moving: false,
    }
}

function sizeFixture(motion: Motion = timingMotion) {
    return {
        config: { motionOf: vi.fn(() => motion) },
        p: participant(),
    }
}

describe('held size continuation (§5.10)', () => {
    it('leaves an already aimed continuation and its time untouched without resolving motion', () => {
        const f = sizeFixture()
        const track = previousTrack(target.w, target.h)
        const held = size(track, 12, -6)
        aimHeldSize(f.config, f.p, held, target, 0.25, 0.75, 30, 'none', 0.5)
        expect(held.track).toBe(track)
        expect(held).toMatchObject({
            origin: 11,
            elapsed: 0.25,
            vw: 12,
            vh: -6,
        })
        expect(f.config.motionOf).not.toHaveBeenCalled()
    })

    it('re-aims a moving continuation from the presented size and rate, using the remaining timing duration and new origin', () => {
        const f = sizeFixture()
        const held = size(previousTrack(), 12, -6)
        aimHeldSize(f.config, f.p, held, target, 0.25, 0.75, 30, 'clamp', 0.5)
        expect(f.config.motionOf).toHaveBeenCalledExactlyOnceWith(f.p, 'clamp')
        expect(held.track).toMatchObject({
            b: [120, 80, 80, 40],
            a: [130, 95, 120, 60],
            seed: [-8.5, -17.25, -34, -23],
            law: { kind: 'timing', duration: 0.5 },
            moving: true,
            fx: 0.25,
            fy: 0.75,
            anchor: null,
        })
        expect(held).toMatchObject({
            origin: 30,
            elapsed: 0,
            w: 80,
            h: 40,
            vw: 12,
            vh: -6,
            targetW: 120,
            targetH: 60,
        })
    })

    it.each([
        null,
        0,
        ONE_FRAME_S,
    ])('a constant size with remaining time %s starts at rest under the full motion', (remaining) => {
        const f = sizeFixture()
        const held = size()
        aimHeldSize(
            f.config,
            f.p,
            held,
            target,
            0.25,
            0.75,
            null,
            'none',
            remaining
        )
        expect(held.track).toMatchObject({
            b: [120, 80, 80, 40],
            a: [130, 95, 120, 60],
            seed: [0, 0, 0, 0],
            law: { kind: 'timing', duration: 2 },
            moving: false,
        })
        expect(held).toMatchObject({
            origin: null,
            elapsed: 0,
            targetW: 120,
            targetH: 60,
        })
    })

    it('treats motion on either size axis as moving and does not replace spring duration with remaining time', () => {
        const motion: Motion = {
            kind: 'spring',
            duration: 0.4,
            delay: 0,
            bounce: 0,
            maxDuration: null,
        }
        const f = sizeFixture(motion)
        for (const [vw, vh] of [
            [12, 0],
            [0, -6],
        ] as const) {
            const held = size(null, vw, vh)
            aimHeldSize(
                f.config,
                f.p,
                held,
                target,
                0.25,
                0.75,
                30,
                'none',
                0.5
            )
            expect(held.track).toMatchObject({
                seed: [vw * 0.25, vh * 0.75, vw, vh],
                law: { kind: 'spring', duration: 0.4 },
                moving: true,
            })
        }
    })

    it('a refused continuation settles an old track at the new size but leaves a constant size untouched', () => {
        const f = sizeFixture({
            kind: 'spring',
            duration: 1,
            delay: 0,
            bounce: 0,
            maxDuration: 0,
        })
        const held = size(previousTrack(), 12, -6)
        aimHeldSize(f.config, f.p, held, target, 0.25, 0.75, 30, 'clamp', 0.5)
        expect(held).toMatchObject({
            track: null,
            origin: null,
            elapsed: 0,
            w: 120,
            h: 60,
            vw: 0,
            vh: 0,
            targetW: 120,
            targetH: 60,
        })
        const constant = size()
        aimHeldSize(
            f.config,
            f.p,
            constant,
            target,
            0.25,
            0.75,
            30,
            'clamp',
            null
        )
        expect(constant).toMatchObject({
            track: null,
            origin: 11,
            elapsed: 0.25,
            w: 80,
            h: 40,
            vw: 0,
            vh: 0,
            targetW: 90,
            targetH: 45,
        })
    })
})
