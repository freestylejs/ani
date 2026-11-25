// @vitest-environment jsdom

import { timing } from '@freestylejs/ani-core'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Measured } from '../../dom'
import { DriveOutcome } from '../../drive_outcome'
import { type Box, IDENTITY_MAP } from '../../geometry'
import { HeldSize } from '../../held_size'
import { type Motion, resolveMotion } from '../../motion'
import { IDENTITY_MATRIX } from '../../scope/constants'
import { DriveHandles } from '../../scope/drive/handle'
import { DriveRelease } from '../../scope/drive/release'
import type { Drive, DriveHold, Geometry, Participant } from '../../scope/model'
import { createTrack, type Track, trackOrigin } from '../../solve'
import type { LayoutDriveHandle, LayoutDriveResult } from '../../types'

const a = { x: 100, y: 50, w: 80, h: 40 }
const drawn = { x: 10, y: 20, w: 80, h: 40 }
const authored = { tx: 0, ty: 0, sx: 1, sy: 1 }
const zero = { x: 0, y: 0 }
const velocity = { x: 31, y: -17 }
const motion = resolveMotion([
    { type: 'timing', duration: 2, delay: 0.4, timing: timing.linear() },
])
const instant = resolveMotion([
    { type: 'timing', duration: 0, timing: timing.linear() },
])
const measured: Measured = {
    unsupported: null,
    translate: [
        { px: 0, pct: 0 },
        { px: 0, pct: 0 },
    ],
    scale: [1, 1],
    matrix: IDENTITY_MATRIX,
    origin: [20, 30],
    originPct: null,
    radius: null,
}

function geometry(box: Box, fx = 0.25, fy = 0.75): Geometry {
    return {
        a: box,
        box,
        ox: box.x + fx * box.w,
        oy: box.y + fy * box.h,
        fx,
        fy,
        authored,
        matrix: IDENTITY_MATRIX,
        inner: IDENTITY_MAP,
        rest: IDENTITY_MAP,
        radius: null,
        radiusSource: null,
        unsupported: null,
    }
}

function trackTo(target = a): Track {
    const track = createTrack(
        drawn,
        target,
        null,
        0.25,
        0.75,
        true,
        motion,
        null
    )
    if (typeof track === 'string') throw new Error(track)
    return track
}

function drive(): Drive {
    return {
        kind: 'static',
        track: null,
        timeline: null,
        target: null,
        elapsed: 3,
        origin: 7,
        fade: null,
        frozen: null,
        radiusBlend: null,
        lead: null,
        inert: null,
        saved: new Map(),
        authored,
        radius: null,
        mode: 'none',
        run: null,
        release: null,
        written: new Map(),
    }
}

function participant(): Participant {
    return {
        element: document.createElement('div'),
        options: {},
        order: 0,
        changed: false,
        keyChanged: false,
        dependency: null,
        lastBox: null,
        drive: drive(),
        hold: null,
        ride: null,
        geometry: geometry(a),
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

function fixture() {
    const p = participant()
    document.body.append(p.element)
    const hold: DriveHold = {
        handle: null as unknown as LayoutDriveHandle,
        owner: p,
        state: 'held',
        outcome: new DriveOutcome(),
        hx: 300,
        hy: 400,
        takeX: 30,
        takeY: 50,
        velocity: zero,
        shiftX: 5,
        shiftY: -7,
        lastDrawn: drawn,
        paintedBox: drawn,
        layoutLeft: 4,
        layoutTop: 6,
        size: new HeldSize({
            track: null,
            elapsed: 0.5,
            origin: 7,
            w: 80,
            h: 40,
            vw: 0,
            vh: 0,
            targetW: 80,
            targetH: 40,
        }),
        releaseTrack: null,
        releaseElapsed: 9,
        releaseOrigin: 8,
        releaseDrawn: true,
        keyRebase: false,
        painted: true,
        releaseTarget: null,
        releaseMode: 'jump',
        lastHX: 0,
        lastHY: 0,
        rides: new Set(),
        invalidReason: null,
        override: null,
    }
    p.hold = hold
    const events: string[] = []
    const state = {
        rect: drawn,
        offsets: [4, 6] as [number, number],
        shift: { x: 5, y: -7 },
        capture: null as object | null,
        reduced: 'none' as 'none' | 'clamp' | 'jump',
        motion,
        inFrame: false,
        deferring: false,
        undefer: true,
        running: true,
        catchStep: true,
    }
    const stats = { rects: 0 }
    const rectRead = vi
        .spyOn(p.element, 'getBoundingClientRect')
        .mockImplementation(() => {
            events.push('rect')
            expect(stats.rects).toBe(0)
            expect(hold.state).toBe('held')
            const { x, y, w, h } = state.rect
            return new DOMRect(x, y, w, h)
        })
    const heldReads = {
        readLayoutOffset: vi.fn((_element: HTMLElement): [number, number] => {
            events.push('offset')
            expect(stats.rects).toBe(1)
            expect(hold.state).toBe('held')
            return state.offsets
        }),
        heldRectSupported: vi.fn(
            (_p: Participant, _rect: Box): Measured | null => {
                events.push('support')
                expect(hold.state).toBe('held')
                return measured
            }
        ),
        adoptPresented: vi.fn(
            (_p: Participant, _h: DriveHold, _rect: Box, _m: Measured) => {
                events.push('adopt')
                expect(hold.state).toBe('held')
                return p.geometry!
            }
        ),
        heldCameraShift: vi.fn(
            (
                _p: Participant,
                _rect: Box,
                _last: Box,
                _dx: number,
                _dy: number,
                _was: { readonly fx: number; readonly fy: number },
                _g: { readonly fx: number; readonly fy: number }
            ) => {
                events.push('shift')
                expect(hold.state).toBe('held')
                return state.shift
            }
        ),
    }
    const runs = {
        get deferring() {
            events.push('deferring')
            return state.deferring
        },
        defer: vi.fn(() => {
            events.push('defer')
        }),
        undefer: vi.fn(() => {
            events.push('undefer')
            return state.undefer
        }),
        flushDeferred: vi.fn(() => {
            events.push('flushDeferred')
        }),
    }
    const stepper = {
        step: vi.fn((dt: number | null) => {
            events.push(`step:${dt}`)
            expect(hold.releaseTrack).not.toBeNull()
            expect(p.drive!.track).toBe(hold.releaseTrack)
            return state.running
        }),
        finishHold: vi.fn((h: DriveHold, result: LayoutDriveResult) => {
            events.push(`finish:${result}`)
            h.outcome.settle(result)
        }),
    }
    const config = {
        get reducedMode() {
            events.push('reduced')
            expect(hold.state).not.toBe('held')
            return state.reduced
        },
        motionOf: vi.fn(
            (_p: Participant, _reduced: 'none' | 'clamp' | 'jump') => {
                events.push('motion')
                return state.motion
            }
        ),
        clock: {
            now: vi.fn(() => {
                events.push('now')
                return 42
            }),
            get inFrame() {
                events.push('inFrame')
                return state.inFrame
            },
        },
    }
    const capture = {
        get current() {
            events.push('capture')
            return state.capture
        },
    }
    const diagnostics = {
        diagnose: vi.fn(
            (
                code: string,
                _action: string,
                _detail: {
                    readonly element: HTMLElement
                    readonly reason: string
                    readonly springSettleMs?: number | null
                }
            ) => {
                events.push(code)
            }
        ),
    }
    const warn = vi.fn((code: string, _subject: object, _message: string) => {
        events.push(code)
    })
    const realizer = {
        start: vi.fn(() => {
            events.push('start')
        }),
        stop: vi.fn(() => {
            events.push('stop')
        }),
    }
    const writes = {
        commit: vi.fn(() => {
            events.push('commit')
        }),
    }
    const transaction = {
        frameBoundary<T>(work: () => T, fallback: T, hint?: number | null): T {
            events.push('boundary')
            expect(fallback).toBe(false)
            expect(hint).toBeNull()
            if (!state.catchStep) return work()
            try {
                return work()
            } catch {
                events.push('boundary:fallback')
                return fallback
            }
        },
    }
    const release = new DriveRelease({
        transaction,
        stepper,
        heldReads,
        capture,
        runs,
        diagnostics,
        config,
        stats,
        writes,
        realizer,
        warn,
    })
    const handles = new DriveHandles(
        {
            get captureOpen() {
                return capture.current !== null
            },
            release: release.release.bind(release),
        },
        warn
    )
    const handle = handles.live(hold)
    hold.handle = handle
    return {
        p,
        hold,
        handle,
        events,
        state,
        rectRead,
        heldReads,
        runs,
        stepper,
        config,
        capture,
        diagnostics,
        warn,
        realizer,
        writes,
        stats,
        release,
    }
}

afterEach(() => {
    vi.restoreAllMocks()
    document.body.innerHTML = ''
})

describe('DriveRelease (§5.10)', () => {
    it.each([
        'drive',
        'geometry',
    ] as const)('invalidates an absent %s without any read or finish effect', async (missing) => {
        const f = fixture()
        f.hold.releaseTrack = trackTo()
        f.p[missing] = null
        const completion = f.hold.outcome.completion()
        f.release.release(f.hold, velocity, 'released')
        expect(f.hold.state).toBe('invalidated')
        expect(f.hold.releaseTrack).toBeNull()
        expect(f.events).toEqual([])
        expect(f.stats.rects).toBe(0)
        expect(f.handle.cancel()).toBe(completion)
        await expect(completion).resolves.toBe('invalidated')
    })

    it('uses H minus shift when disconnected, even with a painted box, without reading the DOM', () => {
        const f = fixture()
        f.p.element.remove()
        f.release.release(f.hold, velocity, 'released')
        expect(f.events).toEqual(['reduced', 'motion', 'start'])
        expect(f.stats.rects).toBe(0)
        expect(f.hold.releaseOrigin).toBeNull()
        expect(f.hold.releaseTrack!.b).toEqual([295, 407, 80, 40])
    })

    it('reads the rect once, skips unchanged offsets and support, then uses the last painted origin plus the camera shift', () => {
        const f = fixture()
        f.hold.paintedBox = { x: -20, y: 3, w: 60, h: 30 }
        f.release.release(f.hold, velocity, 'released')
        expect(f.events).toEqual([
            'rect',
            'capture',
            'shift',
            'reduced',
            'motion',
            'start',
        ])
        expect(f.heldReads.heldCameraShift).toHaveBeenCalledExactlyOnceWith(
            f.p,
            drawn,
            drawn,
            0,
            0,
            { fx: 0.25, fy: 0.75 },
            f.p.geometry
        )
        expect(f.stats.rects).toBe(1)
        expect(f.hold).toMatchObject({
            state: 'released',
            releaseOrigin: null,
            releaseElapsed: 0,
            releaseDrawn: false,
            releaseTarget: a,
            releaseMode: 'none',
            shiftX: 5,
            shiftY: -7,
        })
        const track = f.hold.releaseTrack!
        expect(track.b).toEqual([0, 18.5, 80, 40])
        expect(track.a).toEqual([120, 80, 80, 40])
        expect(track.delay).toBe(0)
        const at = trackOrigin(track, 0)
        expect(at.vx).toBeCloseTo(31, 10)
        expect(at.vy).toBeCloseTo(-17, 10)
        expect(f.p.drive).toMatchObject({
            kind: 'track',
            track,
            timeline: null,
            target: a,
            elapsed: 0,
            origin: null,
            mode: 'none',
        })
        expect(f.p.drive!.track).toBe(track)
        expect(f.hold.releaseTarget).toBe(a)
    })

    it('adopts the measured layout before the camera read, using the original d and g snapshots and the live policy', () => {
        const f = fixture()
        const original = f.p.drive!
        original.track = trackTo()
        original.timeline = { done: false } as Drive['timeline']
        const replacement = drive()
        const oldGeometry = f.p.geometry!
        const adopted = geometry({ x: 140, y: 75, w: 90, h: 60 }, 0.5, 0.2)
        f.state.rect = { x: 13, y: 25, w: 90, h: 60 }
        f.state.offsets = [14, 9]
        f.state.capture = {}
        f.state.shift = { x: 8, y: -3 }
        f.hold.painted = false
        f.heldReads.readLayoutOffset.mockImplementation(() => {
            f.events.push('offset')
            f.p.drive = replacement
            f.p.geometry = geometry(a, 0.9, 0.9)
            f.state.capture = null
            return f.state.offsets
        })
        f.heldReads.heldRectSupported.mockImplementation(() => {
            f.events.push('support')
            expect([f.hold.layoutLeft, f.hold.layoutTop]).toEqual([14, 9])
            return measured
        })
        f.heldReads.adoptPresented.mockImplementation(() => {
            f.events.push('adopt')
            f.hold.size.settleAt(90, 60)
            return adopted
        })
        f.heldReads.heldCameraShift.mockImplementation(() => {
            f.events.push('shift')
            f.state.reduced = 'clamp'
            return f.state.shift
        })
        f.release.release(f.hold, velocity, 'cancelled')
        expect(f.events).toEqual([
            'rect',
            'offset',
            'capture',
            'support',
            'adopt',
            'shift',
            'reduced',
            'now',
            'motion',
            'start',
        ])
        expect(f.heldReads.heldRectSupported).toHaveBeenCalledExactlyOnceWith(
            f.p,
            f.state.rect
        )
        expect(f.heldReads.adoptPresented).toHaveBeenCalledExactlyOnceWith(
            f.p,
            f.hold,
            f.state.rect,
            measured
        )
        expect(f.heldReads.heldCameraShift).toHaveBeenCalledExactlyOnceWith(
            f.p,
            f.state.rect,
            drawn,
            10,
            3,
            { fx: oldGeometry.fx, fy: oldGeometry.fy },
            adopted
        )
        expect(f.config.motionOf).toHaveBeenCalledExactlyOnceWith(f.p, 'clamp')
        expect(f.hold.releaseTrack!.b).toEqual([58, 25, 90, 60])
        expect(f.hold).toMatchObject({
            state: 'cancelled',
            releaseOrigin: 42,
            releaseTarget: adopted.a,
            releaseMode: 'clamp',
            shiftX: 8,
            shiftY: -3,
        })
        expect(original).toMatchObject({
            kind: 'track',
            timeline: null,
            target: adopted.a,
            elapsed: 0,
            origin: 42,
            mode: 'clamp',
        })
        expect(original.track).toBe(f.hold.releaseTrack)
        expect(f.p.drive).toBe(replacement)
        expect(replacement.elapsed).toBe(3)
    })

    it('invalidates unsupported final geometry before warning, diagnosing and finishing', async () => {
        const f = fixture()
        f.hold.releaseTrack = trackTo()
        f.state.rect = { ...drawn, x: 11 }
        f.state.offsets = [5, 6]
        f.heldReads.heldRectSupported.mockImplementation(() => {
            f.events.push('support')
            return null
        })
        f.warn.mockImplementation((code) => {
            f.events.push(code)
            expect(f.hold).toMatchObject({
                state: 'invalidated',
                invalidReason: 'unsupported',
                releaseTrack: null,
            })
        })
        const completion = f.hold.outcome.completion()
        f.release.release(f.hold, velocity, 'released')
        expect(f.events).toEqual([
            'rect',
            'offset',
            'capture',
            'support',
            'ANI_DEV_DRIVE_HOLD_UNSUPPORTED',
            'unsupported-geometry',
            'finish:invalidated',
        ])
        expect(f.warn).toHaveBeenCalledExactlyOnceWith(
            'ANI_DEV_DRIVE_HOLD_UNSUPPORTED',
            f.p.element,
            'a held element cannot be drawn exactly any more; the hold ends and the element snaps to its layout.'
        )
        expect(f.diagnostics.diagnose).toHaveBeenCalledExactlyOnceWith(
            'unsupported-geometry',
            'snap',
            {
                element: f.p.element,
                reason: 'unsupported',
            }
        )
        expect(f.stepper.finishHold).toHaveBeenCalledExactlyOnceWith(
            f.hold,
            'invalidated'
        )
        expect(f.hold.releaseTarget).toBeNull()
        await expect(completion).resolves.toBe('invalidated')
    })

    it('does not adopt an offset-only re-layout if capture is still open at the offset read', () => {
        const f = fixture()
        f.state.rect = { ...drawn, y: 21 }
        f.state.offsets = [4, 9]
        f.heldReads.readLayoutOffset.mockImplementation(() => {
            f.events.push('offset')
            f.state.capture = {}
            return f.state.offsets
        })
        f.release.release(f.hold, velocity, 'released')
        expect(f.events).toEqual([
            'rect',
            'offset',
            'capture',
            'shift',
            'reduced',
            'motion',
            'start',
        ])
        expect(f.heldReads.heldCameraShift).toHaveBeenCalledExactlyOnceWith(
            f.p,
            f.state.rect,
            drawn,
            0,
            3,
            { fx: 0.25, fy: 0.75 },
            f.p.geometry
        )
        expect(f.hold.layoutTop).toBe(9)
        expect(f.hold.releaseTarget).toBe(a)
    })

    it('adopts a y-only layout offset change with no open capture', () => {
        const f = fixture()
        f.state.rect = { ...drawn, y: 21 }
        f.state.offsets = [4, 9]
        f.release.release(f.hold, zero, 'released')
        expect(f.events).toEqual([
            'rect',
            'offset',
            'capture',
            'support',
            'adopt',
            'shift',
            'reduced',
            'motion',
            'start',
        ])
        expect(f.hold.layoutTop).toBe(9)
    })

    it.each([
        'x',
        'y',
        'w',
        'h',
    ] as const)('only reads offsets when the %s rect delta exceeds 0.01', (axis) => {
        for (const delta of [0.009, 0.011]) {
            const f = fixture()
            f.state.rect = { ...drawn, [axis]: drawn[axis] + delta }
            f.release.release(f.hold, velocity, 'released')
            expect(f.heldReads.readLayoutOffset).toHaveBeenCalledTimes(
                delta > 0.01 ? 1 : 0
            )
            expect(f.heldReads.heldRectSupported).toHaveBeenCalledTimes(
                delta > 0.01 && (axis === 'w' || axis === 'h') ? 1 : 0
            )
        }
    })

    it('checks a changed presented size even under capture and with a size continuation', () => {
        const f = fixture()
        f.state.capture = {}
        f.hold.size.track = trackTo()
        f.state.rect = { ...drawn, h: 42 }
        f.release.release(f.hold, velocity, 'released')
        expect(f.events).toEqual([
            'rect',
            'offset',
            'capture',
            'support',
            'adopt',
            'shift',
            'reduced',
            'motion',
            'start',
        ])
    })

    it('checks a changed target size without a last box only if no size continuation exists', () => {
        for (const continuing of [false, true]) {
            const f = fixture()
            f.hold.lastDrawn = null
            f.state.rect = { ...drawn, w: 81 }
            if (continuing) f.hold.size.track = trackTo()
            f.release.release(f.hold, velocity, 'released')
            expect(f.events).toEqual([
                'rect',
                'capture',
                ...(!continuing ? ['support', 'adopt'] : []),
                'reduced',
                'motion',
                'start',
            ])
            expect(f.hold.releaseTrack!.b).toEqual([35, 43, 80, 40])
        }
    })

    it('falls back to H minus the camera shift without a painted box, even when connected', () => {
        const f = fixture()
        f.hold.paintedBox = null
        f.release.release(f.hold, velocity, 'released')
        expect(f.events).toEqual([
            'rect',
            'capture',
            'shift',
            'reduced',
            'motion',
            'start',
        ])
        expect(f.hold.releaseTrack!.b).toEqual([295, 407, 80, 40])
    })

    it('keeps the initial geometry if a read replaces p.geometry but no adoption is needed', () => {
        const f = fixture()
        const initial = f.p.geometry!
        f.rectRead.mockImplementation(() => {
            f.events.push('rect')
            f.p.geometry = geometry({ ...a, x: 900 }, 0.8, 0.8)
            return new DOMRect(drawn.x, drawn.y, drawn.w, drawn.h)
        })
        f.release.release(f.hold, velocity, 'released')
        expect(f.heldReads.heldCameraShift).toHaveBeenCalledExactlyOnceWith(
            f.p,
            drawn,
            drawn,
            0,
            0,
            { fx: 0.25, fy: 0.75 },
            initial
        )
        expect(f.hold.releaseTarget).toBe(initial.a)
        expect(f.hold.releaseTrack!.b).toEqual([35, 43, 80, 40])
    })

    it('jumps under the live reduced policy and settles the size, without planning or starting a frame', async () => {
        const f = fixture()
        f.state.reduced = 'jump'
        f.hold.painted = false
        f.hold.size.track = trackTo({ ...a, w: 120 })
        f.hold.size.vw = 10
        f.hold.releaseTrack = trackTo()
        const d = f.p.drive!
        f.release.release(f.hold, velocity, 'cancelled')
        expect(f.events).toEqual([
            'rect',
            'capture',
            'shift',
            'reduced',
            'now',
            'finish:ended',
        ])
        expect(f.hold).toMatchObject({
            state: 'cancelled',
            releaseTrack: null,
            releaseTarget: a,
        })
        expect(f.hold.size).toMatchObject({
            track: null,
            w: 80,
            h: 40,
            vw: 0,
            vh: 0,
            targetW: 80,
            targetH: 40,
        })
        expect(d).toMatchObject({ kind: 'static', elapsed: 3, origin: 7 })
        await expect(f.hold.outcome.completion()).resolves.toBe('ended')
    })

    it('settles a near origin and size at zero velocity, but not a live rider, speed or larger distance', () => {
        for (const branch of ['near', 'rider', 'speed', 'x', 'y'] as const) {
            const f = fixture()
            f.state.shift = zero
            f.hold.paintedBox = {
                ...a,
                x: a.x + (branch === 'x' ? 0.02 : 0.005),
                y: a.y + (branch === 'y' ? 0.02 : 0.005),
            }
            f.hold.size.w = 80.4
            f.hold.size.h = 39.6
            f.state.rect = { ...drawn, w: 80.4, h: 39.6 }
            if (branch === 'rider') {
                const rider = participant()
                rider.drive!.kind = 'track'
                rider.drive!.track = trackTo()
                rider.drive!.elapsed = 0
                f.hold.rides.add(rider)
            }
            f.release.release(
                f.hold,
                branch === 'speed' ? velocity : zero,
                'released'
            )
            expect(f.hold.size).toMatchObject({ w: 80, h: 40 })
            if (branch === 'near') {
                expect(f.stepper.finishHold).toHaveBeenCalledExactlyOnceWith(
                    f.hold,
                    'ended'
                )
                expect(f.hold.releaseTrack).toBeNull()
                expect(f.config.motionOf).not.toHaveBeenCalled()
                expect(f.realizer.start).not.toHaveBeenCalled()
            } else {
                expect(f.stepper.finishHold).not.toHaveBeenCalled()
                expect(f.hold.releaseTrack).not.toBeNull()
                expect(f.realizer.start).toHaveBeenCalledOnce()
            }
        }
    })

    it('keeps a landing for size outside tolerance even when the painted origin is at A and velocity is zero', () => {
        const f = fixture()
        f.state.shift = zero
        f.hold.paintedBox = a
        f.hold.size.w = 70
        f.hold.size.h = 35
        const continued = trackTo()
        f.hold.size.track = continued
        f.state.rect = { ...drawn, w: 70, h: 35 }
        f.hold.lastDrawn = f.state.rect
        f.release.release(f.hold, zero, 'released')
        expect(f.hold.releaseTrack!.b).toEqual([120, 80, 70, 35])
        expect(f.hold.size.track).toBe(continued)
        expect(f.stepper.finishHold).not.toHaveBeenCalled()
        expect(f.realizer.start).toHaveBeenCalledOnce()
    })

    it('re-aims a size continuation independently, retaining its remaining time and using the release origin', () => {
        const f = fixture()
        f.hold.painted = false
        f.hold.size.w = 65
        f.hold.size.h = 30
        f.hold.size.vw = 12
        f.hold.size.vh = -8
        f.hold.size.track = trackTo({ ...a, w: 120, h: 60 })
        f.hold.size.elapsed = 0.9
        f.state.rect = { ...drawn, w: 65, h: 30 }
        f.hold.lastDrawn = f.state.rect
        f.release.release(f.hold, zero, 'released')
        expect(f.events).toEqual([
            'rect',
            'capture',
            'shift',
            'reduced',
            'now',
            'motion',
            'motion',
            'start',
        ])
        expect(f.hold.size).toMatchObject({
            w: 65,
            h: 30,
            vw: 12,
            vh: -8,
            origin: 42,
            elapsed: 0,
            targetW: 80,
            targetH: 40,
        })
        expect(f.hold.size.track!.law).toMatchObject({
            kind: 'timing',
            duration: 1.5,
        })
        expect(f.hold.releaseTrack!.b).toEqual([35, 43, 65, 30])
        expect(f.hold.releaseTrack!.delay).toBe(0)
        expect(f.hold.releaseOrigin).toBe(42)
        expect(f.hold.releaseTrack).not.toBe(f.hold.size.track)
    })

    it('retains a delay at rest but drops it for either nonzero size rate', () => {
        for (const axis of ['rest', 'vw', 'vh'] as const) {
            const f = fixture()
            f.hold.size.track = trackTo()
            f.hold.size.w = 70
            f.hold.size.h = 35
            if (axis !== 'rest') f.hold.size[axis] = 10
            f.state.rect = { ...drawn, w: 70, h: 35 }
            f.hold.lastDrawn = f.state.rect
            f.release.release(f.hold, zero, 'released')
            expect(f.hold.releaseTrack!.delay).toBeCloseTo(
                axis === 'rest' ? 0.4 : 0,
                10
            )
        }
    })

    it.each([
        'reduced-no-fit',
        'spring-timeout',
    ] as const)('reports %s as an ended landing, with the original drive untouched', async (code) => {
        const f = fixture()
        const reduced = code === 'reduced-no-fit'
        f.state.reduced = reduced ? 'clamp' : 'none'
        f.state.motion = {
            kind: 'spring',
            duration: reduced ? 1 : 100,
            delay: 0,
            bounce: 0,
            maxDuration: reduced ? 0 : null,
        }
        const d = f.p.drive!
        f.hold.releaseTrack = trackTo()
        f.hold.size.track = trackTo()
        f.hold.size.w = 70
        f.hold.size.h = 35
        f.state.rect = { ...drawn, w: 70, h: 35 }
        f.hold.lastDrawn = f.state.rect
        f.release.release(f.hold, velocity, 'released')
        expect(f.events).toEqual([
            'rect',
            'capture',
            'shift',
            'reduced',
            'motion',
            ...(reduced ? ['ANI_DEV_LAYOUT_REDUCED_NO_FIT'] : []),
            code,
            'finish:ended',
        ])
        expect(f.diagnostics.diagnose).toHaveBeenCalledExactlyOnceWith(
            code,
            'snap',
            {
                element: f.p.element,
                reason: reduced ? 'reduced' : 'unsupported',
                ...(!reduced ? { springSettleMs: expect.any(Number) } : {}),
            }
        )
        if (reduced) {
            expect(f.warn).toHaveBeenCalledExactlyOnceWith(
                'ANI_DEV_LAYOUT_REDUCED_NO_FIT',
                f.p.element,
                'reduced motion found no release path that fits maxDuration; the element lands at its layout.'
            )
        } else {
            expect(f.warn).not.toHaveBeenCalled()
            expect(
                f.diagnostics.diagnose.mock.calls[0]![2].springSettleMs
            ).toBeGreaterThan(10_000)
        }
        expect(f.hold).toMatchObject({
            state: 'released',
            releaseTrack: null,
            releaseTarget: a,
        })
        expect(d).toMatchObject({
            kind: 'static',
            elapsed: 3,
            origin: 7,
            track: null,
        })
        expect(f.hold.size).toMatchObject({
            track: null,
            w: 80,
            h: 40,
            vw: 0,
            vh: 0,
        })
        await expect(f.hold.outcome.completion()).resolves.toBe('ended')
    })

    it.each([
        true,
        false,
    ])('for an immediate track (running=%s), defers, steps and commits, then starts or stops before unwinding', (running) => {
        const f = fixture()
        f.state.motion = instant
        f.state.running = running
        f.state.undefer = running
        f.release.release(f.hold, zero, 'released')
        expect(f.events).toEqual([
            'rect',
            'capture',
            'shift',
            'reduced',
            'motion',
            'deferring',
            'inFrame',
            'defer',
            'boundary',
            'step:null',
            'commit',
            running ? 'start' : 'stop',
            'undefer',
            ...(running ? ['flushDeferred'] : []),
        ])
        expect(f.stepper.finishHold).not.toHaveBeenCalled()
    })

    it('takes live deferring and inFrame guards after planning an immediate track', () => {
        for (const guard of ['deferring', 'inFrame'] as const) {
            const f = fixture()
            f.config.motionOf.mockImplementation(() => {
                f.events.push('motion')
                f.state[guard] = true
                return instant
            })
            f.release.release(f.hold, zero, 'released')
            expect(f.events).toEqual([
                'rect',
                'capture',
                'shift',
                'reduced',
                'motion',
                'deferring',
                ...(guard === 'inFrame' ? ['inFrame'] : []),
                'start',
            ])
        }
    })

    it('honors a delayed zero-duration track without immediate scheduling', () => {
        const f = fixture()
        f.state.motion = { ...instant, delay: 0.4 } as Motion
        f.release.release(f.hold, zero, 'released')
        expect(f.events).toEqual([
            'rect',
            'capture',
            'shift',
            'reduced',
            'motion',
            'start',
        ])
        expect(f.hold.releaseTrack!.delay).toBeCloseTo(0.4, 10)
    })

    it('stops on the boundary fallback for a throwing step without committing, and still flushes deferred work', () => {
        const f = fixture()
        f.state.motion = instant
        f.stepper.step.mockImplementation(() => {
            f.events.push('step:throw')
            throw new Error('step')
        })
        f.release.release(f.hold, zero, 'released')
        expect(f.events).toEqual([
            'rect',
            'capture',
            'shift',
            'reduced',
            'motion',
            'deferring',
            'inFrame',
            'defer',
            'boundary',
            'step:throw',
            'boundary:fallback',
            'stop',
            'undefer',
            'flushDeferred',
        ])
    })

    it('unwinds in finally even if the boundary or the subsequent start throws', () => {
        for (const stage of ['step', 'start'] as const) {
            const f = fixture()
            const failure = new Error(stage)
            f.state.motion = instant
            f.state.catchStep = false
            const thrower = stage === 'step' ? f.stepper.step : f.realizer.start
            thrower.mockImplementation(() => {
                f.events.push(`${stage}:throw`)
                throw failure
            })
            expect(() => f.release.release(f.hold, zero, 'released')).toThrow(
                failure
            )
            expect(f.events).toEqual([
                'rect',
                'capture',
                'shift',
                'reduced',
                'motion',
                'deferring',
                'inFrame',
                'defer',
                'boundary',
                ...(stage === 'step'
                    ? ['step:throw']
                    : ['step:null', 'commit', 'start:throw']),
                'undefer',
                'flushDeferred',
            ])
        }
    })

    it('does not re-plan when release or cancel is repeated while the landing promise is pending', async () => {
        const f = fixture()
        const completion = f.hold.outcome.completion()
        expect(f.handle.release(velocity)).toBe(completion)
        const track = f.hold.releaseTrack
        expect(track).not.toBeNull()
        expect(f.handle.cancel()).toBe(completion)
        expect(f.handle.release(zero)).toBe(completion)
        expect(f.hold.releaseTrack).toBe(track)
        expect(f.config.motionOf).toHaveBeenCalledOnce()
        expect(f.realizer.start).toHaveBeenCalledOnce()
        expect(f.stepper.finishHold).not.toHaveBeenCalled()
        f.hold.outcome.settle('ended')
        await expect(completion).resolves.toBe('ended')
    })

    it.each([
        'release',
        'cancel',
    ] as const)('returns the same completion promise across %s and all later terminal calls', async (action) => {
        const f = fixture()
        f.state.reduced = 'jump'
        const completion = f.hold.outcome.completion()
        expect(f.handle[action]()).toBe(completion)
        expect(f.handle.state).toBe(
            action === 'release' ? 'released' : 'cancelled'
        )
        expect(f.handle.release(velocity)).toBe(completion)
        expect(f.handle.cancel()).toBe(completion)
        expect(f.stepper.finishHold).toHaveBeenCalledOnce()
        await expect(completion).resolves.toBe('ended')
    })
})
