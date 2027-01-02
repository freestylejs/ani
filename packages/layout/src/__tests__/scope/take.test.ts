// @vitest-environment jsdom

import { timing } from '@freestylejs/ani-core/adapter'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { WARNINGS } from '../../dev/warnings'
import { flatTree } from '../../dom'
import { DriveOutcome } from '../../drive_outcome'
import * as feature from '../../feature'
import { type Box, IDENTITY_MAP, type Map2 } from '../../geometry'
import { HeldSize } from '../../held_size'
import { invalidOptions, resolveMotion } from '../../motion'
import { layoutRuntime } from '../../runtime'
import { IDENTITY_POSE } from '../../scope/constants'
import { DriveHandles } from '../../scope/drive/handle'
import { DriveTake } from '../../scope/drive/take'
import type {
    Drive,
    DriveHold,
    EngineState,
    FrameNode,
    Geometry,
    Participant,
    ParticipantTree,
    Timeline,
    TrackTime,
} from '../../scope/model'
import {
    type BoxVelocity,
    createTrack,
    drawnRates,
    type SolveNode,
    solve,
    type Track,
    trackEndTime,
    trackSize,
    ZERO_VELOCITY,
} from '../../solve'
import type { LayoutDriveHandle, LayoutDriveVector } from '../../types'
import { createRectModel } from '../rect_model'
import {
    drive as makeDrive,
    geometry as makeGeometry,
    participant,
} from './fixtures'

const a = { x: 100, y: 50, w: 80, h: 40 }
const b = { x: 10, y: 20, w: 40, h: 20 }
const zero = { x: 0, y: 0 }
const authored = { tx: 0, ty: 0, sx: 1, sy: 1 }
const rate = { x: 12, y: -8, w: 20, h: 4 }
const motion = resolveMotion([
    { type: 'timing', duration: 2, timing: timing.linear() },
])
type Reduced = 'none' | 'clamp' | 'jump'

function geometry(box: Box = a, rest: Map2 = IDENTITY_MAP): Geometry {
    return makeGeometry({
        a: box,
        box,
        ox: box.x + 20,
        oy: box.y + 30,
        fx: 20 / box.w,
        fy: 30 / box.h,
        rest,
        authored,
    })
}

function trackTo(target: Box = a, velocity: BoxVelocity | null = null): Track {
    const track = createTrack(
        b,
        target,
        velocity,
        0.25,
        0.75,
        true,
        motion,
        null
    )
    if (typeof track === 'string') throw new Error(track)
    return track
}

function drive(
    kind: Drive['kind'] = 'static',
    track: Track | null = null
): Drive {
    return makeDrive(kind, {
        track,
        target: a,
        elapsed: 0.5,
        origin: 17,
        authored,
    })
}

/** The time of a `drive()` whose track starts from rest. */
const resting: TrackTime = { origin: 17, resting: true }

function solveNode(g: Geometry, overrides: Partial<SolveNode> = {}): SolveNode {
    return {
        parent: -1,
        a: g.a,
        box: g.box,
        ox: g.ox,
        oy: g.oy,
        fx: g.fx,
        fy: g.fy,
        inner: g.inner,
        track: null,
        elapsed: 0,
        follow: -1,
        fade: null,
        radius: null,
        ...overrides,
    }
}

function timeline(track: Track): Timeline {
    const node = solveNode(geometry(), { track, elapsed: 0.75 })
    return {
        ghost: {
            nodes: [node],
            timelines: [null],
            elapsed: [0.75],
            origins: [null],
            solved: null,
        },
        at: 0,
        ox: node.ox,
        oy: node.oy,
        deps: [0],
        done: false,
    }
}

function fixture() {
    const model = createRectModel()
    const events = model.log
    const registry = new Map<HTMLElement, Participant>()
    const state = {
        closed: false,
        document: document,
        waapi: false,
        reduced: 'clamp' as Reduced,
        deferring: false,
        restored: new Set<Participant>(),
        nodes: [] as FrameNode[],
        solveNodes: [] as SolveNode[],
        engine: {
            poses: new Map(),
            rates: new Map(),
            poseRates: new Map(),
            moving: new Set(),
        } as EngineState,
        captureOpen: false,
        failCommit: false,
    }
    const stats = { rects: 0, offsets: 0, styles: 0 }
    function add(
        box: Box = a,
        parent: HTMLElement = document.body
    ): Participant {
        const e = document.createElement('div')
        e.style.transformOrigin = '20px 30px'
        parent.append(e)
        model.place(e, box)
        const p = participant(e, registry.size)
        registry.set(e, p)
        return p
    }
    const p = add()
    function setFrame(entries: readonly (readonly [Participant, SolveNode])[]) {
        state.nodes = entries.map(([q, n]) => ({
            p: q,
            parent: n.parent,
            geometry: q.geometry!,
            ancestry: new Map(),
            solveNode: null,
            solved: null,
        }))
        state.solveNodes = entries.map(([, n]) => n)
    }
    const participants = {
        get: vi.fn((element: HTMLElement) => {
            events.push('get')
            return registry.get(element)
        }),
        assertDocument: vi.fn((element: HTMLElement) => {
            events.push('document')
            if (element.ownerDocument !== state.document) {
                throw invalidOptions(
                    'type',
                    'element belongs to another document'
                )
            }
        }),
        get closed() {
            events.push('closed')
            return state.closed
        },
        values: vi.fn(() => {
            events.push('values')
            return registry.values()
        }),
    }
    const tree = {
        pass: vi.fn((): ParticipantTree => {
            events.push('tree')
            const list = [...registry.values()].filter(
                (q) => q.element.isConnected && !q.removed
            )
            // Parents precede children, even if registered later.
            list.sort((l, r) =>
                l.element.contains(r.element)
                    ? -1
                    : r.element.contains(l.element)
                      ? 1
                      : l.order - r.order
            )
            const index = new Map(list.map((q, i) => [q, i]))
            const parents = list.map((q) => {
                for (let e = q.element.parentElement; e; e = e.parentElement) {
                    const parent = registry.get(e)
                    if (parent && index.has(parent)) return index.get(parent)!
                }
                return -1
            })
            return {
                list,
                parents,
                index,
                flat: list.map((q) => q.element.parentElement),
                tree: flatTree(new Map()),
            }
        }),
    }
    const frame = {
        get nodes() {
            return state.nodes
        },
        engineState: vi.fn(() => {
            events.push('engine')
            return state.engine
        }),
        solveNodes: vi.fn((nodes: readonly FrameNode[]) => {
            events.push('solve')
            expect(nodes).toBe(state.nodes)
            return state.solveNodes
        }),
        prune: vi.fn(() => {
            events.push('prune')
            state.nodes = []
            state.solveNodes = []
        }),
        isKeyRestored: vi.fn((chain: readonly Participant[]) => {
            events.push('restored')
            return chain.some((q) => state.restored.has(q))
        }),
        hold: vi.fn((q: Participant) => {
            events.push('hold')
            expect(q.hold?.handle.state).toBe('held')
            expect(q.hold?.owner).toBe(q)
            expect(q.geometry).not.toBeNull()
            expect(q.drive).not.toBeNull()
        }),
    }
    const heldReads = {
        adoptHeldGeometry: vi.fn((q: Participant, g: Geometry) => {
            events.push('adopt')
            q.geometry = g
            state.nodes = state.nodes.map((node) =>
                node.p === q ? { ...node, geometry: g } : node
            )
        }),
        readLayoutOffset: vi.fn((_element: HTMLElement): [number, number] => {
            events.push('layout-offset')
            expect(p.hold).toBeNull()
            return [4, 6]
        }),
        ensureFrameFor: vi.fn((q: Participant) => {
            events.push(`ensure-frame:${q.order}`)
            expect(q.geometry).not.toBeNull()
            expect(q.drive).not.toBeNull()
            if (q === p) {
                expect(q.hold?.handle.state).toBe('held')
                expect(frame.hold).toHaveBeenCalledWith(q)
            } else {
                expect(q.ride).toBe(p.hold)
                expect(p.hold?.rides.has(q)).toBe(true)
            }
        }),
    }
    const settling = {
        invalidateHold: vi.fn((q: Participant) => {
            events.push('invalidate')
            expect(q.hold?.state).toBe('invalidated')
            expect(q.hold?.outcome.settled).toBe(true)
            expect(q.hold?.releaseTrack).toBeNull()
            q.hold = null
        }),
        settle: vi.fn((q: Participant) => {
            events.push('settle')
            q.drive = null
        }),
    }
    const runs = {
        get deferring() {
            events.push('deferring')
            return state.deferring
        },
    }
    const writes = {
        commit: vi.fn(() => {
            events.push('commit')
            if (state.failCommit) throw new Error('restore failed')
        }),
    }
    const diagnostics = {
        diagnose: vi.fn(
            (
                code: string,
                _action: string,
                _detail: {
                    readonly element: HTMLElement
                    readonly reason?: string
                }
            ) => {
                events.push(code)
            }
        ),
    }
    const config = {
        threshold: 1,
        get waapi() {
            events.push('waapi')
            return state.waapi
        },
        get reducedMode() {
            return state.reduced
        },
        motionOf: vi.fn((_q: Participant, _reduced: Reduced) => {
            events.push('motion')
            return motion
        }),
        clock: {
            now: vi.fn(() => {
                events.push('clock')
                return 42
            }),
        },
    }
    const transaction = {
        frameBoundary<T>(work: () => T, fallback: T, hint?: number | null): T {
            events.push('boundary')
            expect(fallback).toBe(false)
            expect(hint).toBeNull()
            try {
                return work()
            } catch (error) {
                if (!state.failCommit) throw error
                events.push('fallback')
                return fallback
            }
        },
    }
    const stepper = {
        step: vi.fn((_dt: number | null) => {
            events.push('step')
            expect(p.hold?.handle.state).toBe('held')
            return true
        }),
    }
    const realizer = {
        start: vi.fn(() => {
            events.push('start')
            expect(p.hold?.handle.state).toBe('held')
            expect(p.hold?.owner).toBe(p)
        }),
    }
    const starter = {
        ensure: vi.fn(
            (
                q: Participant,
                kind: Drive['kind'],
                g: Geometry,
                _extra: readonly string[],
                _reduced: Reduced,
                _anchor: boolean
            ): Drive => {
                events.push(`ensure-drive:${q.order}`)
                expect(q.drive).toBeNull()
                expect(q.geometry).toBe(g)
                if (q === p) expect(q.hold).toBeNull()
                q.drive = { ...drive(kind), authored: g.authored, target: g.a }
                return q.drive
            }
        ),
    }
    const residual = {
        plan: vi.fn(
            (
                q: Participant,
                _drawn: Box | null,
                _velocity: BoxVelocity | null,
                _h: LayoutDriveVector,
                _dh: LayoutDriveVector,
                _reduced: Reduced,
                _parent?: Participant | null,
                _parentRate?: BoxVelocity | null,
                _parentDrawn?: {
                    readonly w: number
                    readonly h: number
                } | null,
                _time?: TrackTime | null
            ) => {
                events.push(`residual:${q.order}`)
                expect(q.ride).toBe(p.hold)
                expect(p.hold?.rides.has(q)).toBe(true)
                expect(heldReads.ensureFrameFor).toHaveBeenCalledWith(q)
            }
        ),
    }
    const handleOps = {
        get captureOpen() {
            return state.captureOpen
        },
        release:
            vi.fn<
                (
                    hold: DriveHold,
                    velocity: LayoutDriveVector,
                    reason: 'released' | 'cancelled'
                ) => void
            >(),
    }
    const warn = vi.fn((code: string, _subject: object, _message: string) => {
        events.push(code)
    })
    const handles = new DriveHandles(handleOps, warn)
    const take = new DriveTake({
        participants,
        tree,
        frame,
        heldReads,
        settling,
        runs,
        writes,
        diagnostics,
        config,
        stats,
        transaction,
        stepper,
        realizer,
        starter,
        residual,
        handles,
        warn,
    })
    function landing(
        q: Participant = p,
        reason: 'released' | 'cancelled' = 'released'
    ): DriveHold {
        const h: DriveHold = {
            handle: undefined as unknown as LayoutDriveHandle,
            owner: q,
            state: reason,
            outcome: new DriveOutcome(),
            hx: 31,
            hy: 51,
            takeX: 30,
            takeY: 50,
            velocity: { x: 77, y: -33 },
            shiftX: 5,
            shiftY: 6,
            lastDrawn: b,
            paintedBox: b,
            layoutLeft: 1,
            layoutTop: 2,
            size: new HeldSize({
                track: null,
                elapsed: 0.75,
                origin: 11,
                w: 51,
                h: 29,
                vw: 6,
                vh: -2,
                targetW: 91,
                targetH: 49,
            }),
            releaseTrack: trackTo(),
            releaseElapsed: 1,
            releaseOrigin: null,
            releaseDrawn: true,
            keyRebase: true,
            painted: true,
            releaseTarget: a,
            releaseMode: 'none',
            lastHX: 9,
            lastHY: 10,
            rides: new Set(),
            invalidReason: null,
            override: null,
        }
        h.handle = handles.live(h)
        q.hold = h
        q.geometry ??= geometry()
        q.drive ??= drive()
        return h
    }
    return {
        p,
        add,
        landing,
        registry,
        setFrame,
        state,
        stats,
        model,
        events,
        participants,
        tree,
        frame,
        heldReads,
        settling,
        runs,
        writes,
        diagnostics,
        config,
        transaction,
        stepper,
        realizer,
        starter,
        residual,
        handleOps,
        warn,
        take,
    }
}

type Fixture = ReturnType<typeof fixture>

function refused(action: () => unknown, message: string) {
    let error: unknown
    try {
        action()
    } catch (caught) {
        error = caught
    }
    expect(error).toBeInstanceOf(TypeError)
    expect(error).toMatchObject({
        code: 'ANI_INVALID_OPTIONS',
        message: `[ANI_INVALID_OPTIONS] [ani-layout] ${message}`,
    })
}

function noPublication(f: Fixture) {
    expect(f.heldReads.adoptHeldGeometry).not.toHaveBeenCalled()
    expect(f.heldReads.readLayoutOffset).not.toHaveBeenCalled()
    expect(f.heldReads.ensureFrameFor).not.toHaveBeenCalled()
    expect(f.starter.ensure).not.toHaveBeenCalled()
    expect(f.frame.hold).not.toHaveBeenCalled()
    expect(f.residual.plan).not.toHaveBeenCalled()
    expect(f.realizer.start).not.toHaveBeenCalled()
    expect(f.stepper.step).not.toHaveBeenCalled()
}

function noEffects(f: Fixture) {
    noPublication(f)
    expect(f.writes.commit).not.toHaveBeenCalled()
    expect(f.settling.invalidateHold).not.toHaveBeenCalled()
    expect(f.settling.settle).not.toHaveBeenCalled()
    expect(f.frame.prune).not.toHaveBeenCalled()
}

afterEach(() => {
    layoutRuntime.setMode('animate')
    vi.restoreAllMocks()
    document.body.innerHTML = ''
})

describe('DriveTake (§5.10)', () => {
    it.each([
        'missing',
        'removed',
        'disconnected',
        'document',
        'closed',
        'held',
        'invalidated',
    ] as const)('refuses %s before any geometry or effects, in precondition order', (reason) => {
        const f = fixture()
        const { p, state } = f
        let message = ''
        let events = ['get']
        if (reason === 'missing') {
            f.registry.delete(p.element)
            message =
                'take: the element is not registered in this layout group.'
        } else if (reason === 'removed') {
            p.removed = true
            p.element.remove()
            message =
                'take: the element is not registered in this layout group.'
        } else if (reason === 'disconnected') {
            p.element.remove()
            state.closed = true
            message = 'take: the element is not connected.'
        } else if (reason === 'document') {
            state.document = document.implementation.createHTMLDocument()
            state.closed = true
            message = 'element belongs to another document'
            events = [...events, 'document']
        } else {
            events = [...events, 'document', 'closed']
            if (reason === 'closed') {
                state.closed = true
                message = 'take: the layout group is disposed.'
            } else {
                const old = f.landing()
                old.state = reason
                message = 'take: the element is already held or landing.'
            }
            p.drive = drive('follow')
        }
        const old = p.hold
        refused(() => f.take.take(p.element), message)
        expect(f.events).toEqual(events)
        expect(p.hold).toBe(old)
        expect(f.stats).toEqual({ rects: 0, offsets: 0, styles: 0 })
        expect(f.warn).not.toHaveBeenCalled()
        expect(f.diagnostics.diagnose).not.toHaveBeenCalled()
        noEffects(f)
    })

    it.each([
        'follow',
        'held',
    ] as const)('warns then diagnoses then refuses an exiting %s even in snap mode', (kind) => {
        const f = fixture()
        f.p.drive = drive(kind)
        layoutRuntime.setMode('snap')
        refused(
            () => f.take.take(f.p.element),
            'take: an exiting crossfade follower is inert and cannot be taken.'
        )
        expect(f.warn).toHaveBeenCalledExactlyOnceWith(
            'ANI_DEV_DRIVE_FOLLOWER_TAKE',
            f.p.element,
            WARNINGS.ANI_DEV_DRIVE_FOLLOWER_TAKE()
        )
        expect(f.diagnostics.diagnose).toHaveBeenCalledExactlyOnceWith(
            'drive-rejected',
            'none',
            { element: f.p.element }
        )
        expect(f.events).toEqual([
            'get',
            'document',
            'closed',
            'ANI_DEV_DRIVE_FOLLOWER_TAKE',
            'drive-rejected',
        ])
        expect(f.p.hold).toBeNull()
        noEffects(f)
    })

    it.each([
        'ancestor',
        'descendant',
    ] as const)('refuses a live held %s before runtime and engine checks', (direction) => {
        const f = fixture()
        const q = f.add()
        if (direction === 'ancestor') q.element.append(f.p.element)
        else f.p.element.append(q.element)
        const old = f.landing(q)
        layoutRuntime.setMode('snap')
        f.state.waapi = true
        refused(
            () => f.take.take(f.p.element),
            'take: a held element cannot have a held ancestor or descendant.'
        )
        expect(f.events).toEqual(['get', 'document', 'closed', 'values'])
        expect(q.hold).toBe(old)
        expect(old.outcome.settled).toBe(false)
        expect(f.p.hold).toBeNull()
        expect(f.diagnostics.diagnose).not.toHaveBeenCalled()
        expect(f.warn).not.toHaveBeenCalled()
        noEffects(f)
    })

    it('ignores an unrelated live hold and an invalidated descendant hold', () => {
        const f = fixture()
        const other = f.landing(f.add())
        const child = f.add(a, f.p.element)
        const dead = f.landing(child)
        dead.state = 'invalidated'
        expect(f.take.take(f.p.element).state).toBe('held')
        expect(other.state).toBe('released')
        expect(other.outcome.settled).toBe(false)
        expect(dead.state).toBe('invalidated')
        expect(child.ride).toBe(f.p.hold)
    })

    it('diagnoses snap before WAAPI and returns an inert terminal handle', async () => {
        const f = fixture()
        f.state.waapi = true
        layoutRuntime.setMode('snap')
        const handle = f.take.take(f.p.element)
        expect(f.events).toEqual([
            'get',
            'document',
            'closed',
            'values',
            'runtime-disabled',
        ])
        expect(f.diagnostics.diagnose).toHaveBeenCalledExactlyOnceWith(
            'runtime-disabled',
            'snap',
            { element: f.p.element, reason: 'disabled' }
        )
        expect(handle.state).toBe('invalidated')
        expect(handle.velocity).toEqual(zero)
        handle.move({ x: 1, y: 2 })
        expect(f.warn).toHaveBeenCalledExactlyOnceWith(
            'ANI_DEV_DRIVE_TERMINAL_MOVE',
            handle,
            WARNINGS.ANI_DEV_DRIVE_TERMINAL_MOVE('invalidated')
        )
        const completion = handle.release()
        expect(handle.cancel()).toBe(completion)
        await expect(completion).resolves.toBe('invalidated')
        expect(f.handleOps.release).not.toHaveBeenCalled()
        expect(f.p.hold).toBeNull()
        noEffects(f)
    })

    it('refuses WAAPI before tree assignment or reads', () => {
        const f = fixture()
        f.state.waapi = true
        refused(
            () => f.take.take(f.p.element),
            "the 'waapi' engine cannot take a drive hold; use engine: 'raf'."
        )
        expect(f.events).toEqual([
            'get',
            'document',
            'closed',
            'values',
            'waapi',
        ])
        expect(f.diagnostics.diagnose).not.toHaveBeenCalled()
        noEffects(f)
    })

    it.each([
        [
            'rotate',
            'take: the element cannot be driven (rotate "15deg").',
            false,
        ],
        ['width', 'take: the element is zero-sized.', false],
        ['height', 'take: the element is zero-sized.', false],
        ['scale-x', 'take: the element has a zero or negative scale.', true],
        ['scale-y', 'take: the element has a zero or negative scale.', true],
        ['zoom', 'take: the element cannot be driven (zoom 2).', false],
    ] as const)('refuses invalid %s after the read batch without touching an old landing', (kind, message, engineRead) => {
        const f = fixture()
        const { p } = f
        const old = f.landing()
        const oldDrive = p.drive
        const oldGeometry = p.geometry
        const oldRelease = old.releaseTrack
        const oldSize = old.size.clone()
        if (kind === 'rotate') p.element.style.rotate = '15deg'
        else if (kind === 'width') f.model.place(p.element, { ...a, w: 0 })
        else if (kind === 'height') f.model.place(p.element, { ...a, h: 0 })
        else if (kind === 'zoom') p.element.style.zoom = '2'
        else {
            p.element.style.scale = kind === 'scale-x' ? '0 1' : '1 -1'
            // A positive presented rect isolates the own-scale guard from
            // the earlier zero-size guard (DOMRect dimensions are unsigned).
            vi.spyOn(p.element, 'getBoundingClientRect').mockImplementation(
                () => {
                    f.events.push('rect')
                    return new DOMRect(a.x, a.y, a.w, a.h)
                }
            )
        }
        const css = p.element.style.cssText
        refused(() => f.take.take(p.element), message)
        expect(f.events).toEqual([
            'get',
            'document',
            'closed',
            'values',
            'waapi',
            'tree',
            'rect',
            'offset',
            'style',
            ...(engineRead ? ['engine'] : []),
        ])
        expect(f.stats).toEqual({ rects: 1, offsets: 1, styles: 1 })
        expect(p.hold).toBe(old)
        expect(p.drive).toBe(oldDrive)
        expect(p.geometry).toBe(oldGeometry)
        expect(old.state).toBe('released')
        expect(old.releaseTrack).toBe(oldRelease)
        expect(old.outcome.settled).toBe(false)
        expect(old.size).toEqual(oldSize)
        expect(p.element.style.cssText).toBe(css)
        expect(f.diagnostics.diagnose).not.toHaveBeenCalled()
        expect(f.warn).not.toHaveBeenCalled()
        noEffects(f)
    })

    it.each([
        true,
        false,
    ])('assigns tree parents before the element batch and reads an undriven ancestor afterward (supported=%s)', (supported) => {
        const f = fixture()
        const parent = f.add({ x: 0, y: 0, w: 300, h: 200 })
        parent.element.style.scale = '2 3'
        parent.element.style.transformOrigin = '0px 0px'
        if (!supported) parent.element.style.rotate = '15deg'
        parent.element.append(f.p.element)
        const stale = f.add()
        f.p.parent = stale
        stale.parent = f.p
        const read = f.p.element.getBoundingClientRect.bind(f.p.element)
        vi.spyOn(f.p.element, 'getBoundingClientRect').mockImplementation(
            () => {
                expect(f.p.parent).toBe(parent)
                expect(stale.parent).toBeNull()
                expect(f.stats).toEqual({ rects: 0, offsets: 0, styles: 0 })
                return read()
            }
        )
        if (supported) {
            expect(f.take.take(f.p.element).state).toBe('held')
            expect(f.p.geometry?.a).toEqual(f.model.rect(f.p.element))
            expect(f.frame.isKeyRestored).toHaveBeenCalledExactlyOnceWith([
                f.p,
                parent,
            ])
        } else {
            refused(
                () => f.take.take(f.p.element),
                'take: a participant ancestor cannot be measured (rotate "15deg").'
            )
            noEffects(f)
        }
        expect(f.stats).toEqual({ rects: 1, offsets: 1, styles: 2 })
        expect(f.events.slice(0, 11)).toEqual([
            'get',
            'document',
            'closed',
            'values',
            'waapi',
            'tree',
            'rect',
            'offset',
            'style',
            'engine',
            'style',
        ])
    })

    it.each([
        true,
        false,
        undefined,
    ])('publishes a complete fresh hold with no write or synchronous step (anchoring=%s)', (anchor) => {
        const f = fixture()
        const featureRead = vi
            .spyOn(feature, 'knownTransformAnchoring')
            .mockReturnValue(anchor)
        const { p } = f
        p.geometry = geometry(b)
        const set = vi.spyOn(p.element.style, 'setProperty')
        const remove = vi.spyOn(p.element.style, 'removeProperty')
        const handle = f.take.take(p.element)
        const h = p.hold!
        const g = p.geometry!
        expect(g.a).toEqual(a)
        expect(g.fx).toBe(0.25)
        expect(g.fy).toBe(0.75)
        expect(f.heldReads.adoptHeldGeometry).toHaveBeenCalledExactlyOnceWith(
            p,
            g
        )
        expect(f.frame.solveNodes).not.toHaveBeenCalled()
        expect(f.frame.isKeyRestored).toHaveBeenCalledExactlyOnceWith([p])
        expect(f.starter.ensure).toHaveBeenCalledExactlyOnceWith(
            p,
            'static',
            g,
            [],
            'clamp',
            anchor === true
        )
        expect(featureRead).toHaveBeenCalledExactlyOnceWith(document)
        expect(f.config.clock.now).toHaveBeenCalledTimes(1)
        expect(h).toEqual({
            handle,
            owner: p,
            state: 'held',
            outcome: expect.any(DriveOutcome),
            hx: 120,
            hy: 80,
            takeX: 120,
            takeY: 80,
            velocity: zero,
            shiftX: 0,
            shiftY: 0,
            lastDrawn: a,
            paintedBox: a,
            layoutLeft: 4,
            layoutTop: 6,
            size: new HeldSize({
                track: null,
                elapsed: 0,
                origin: 42,
                w: 80,
                h: 40,
                vw: 0,
                vh: 0,
                targetW: 80,
                targetH: 40,
            }),
            releaseTrack: null,
            releaseElapsed: 0,
            releaseOrigin: null,
            releaseDrawn: false,
            keyRebase: false,
            painted: false,
            releaseTarget: null,
            releaseMode: 'clamp',
            lastHX: 0,
            lastHY: 0,
            rides: new Set(),
            invalidReason: null,
            override: null,
        })
        expect(h.outcome.settled).toBe(false)
        expect(h.lastDrawn).not.toBe(h.paintedBox)
        expect(handle.velocity).toBe(h.velocity)
        expect(f.stats).toEqual({ rects: 1, offsets: 1, styles: 1 })
        expect(f.events).toEqual([
            'get',
            'document',
            'closed',
            'values',
            'waapi',
            'tree',
            'rect',
            'offset',
            'style',
            'engine',
            'adopt',
            'restored',
            'clock',
            ...(anchor === true ? ['waapi'] : []),
            'ensure-drive:0',
            'layout-offset',
            'hold',
            'ensure-frame:0',
            'values',
            'start',
        ])
        expect(f.writes.commit).not.toHaveBeenCalled()
        expect(f.stepper.step).not.toHaveBeenCalled()
        expect(set).not.toHaveBeenCalled()
        expect(remove).not.toHaveBeenCalled()
        handle.move({ x: 7, y: -5 })
        expect([h.hx, h.hy]).toEqual([127, 75])
        f.state.captureOpen = true
        handle.release({ x: 1, y: 2 })
        expect(f.handleOps.release).toHaveBeenCalledExactlyOnceWith(
            h,
            { x: 1, y: 2 },
            'released'
        )
        expect(f.warn).toHaveBeenCalledWith(
            'ANI_DEV_DRIVE_RELEASE_ORDER',
            h,
            expect.any(String)
        )
    })

    it.each([
        true,
        false,
    ])('uses the solved parent map when framed and the rest map otherwise (framed=%s)', (framed) => {
        const f = fixture()
        const parent = f.add({ x: 0, y: 0, w: 200, h: 100 })
        parent.element.append(f.p.element)
        parent.element.style.transformOrigin = '0px 0px'
        const rest = { x: { k: 2, b: 10 }, y: { k: 2, b: 20 } }
        const parentBox = { x: 10, y: 20, w: 400, h: 200 }
        parent.geometry = {
            ...geometry(parentBox, rest),
            inner: rest,
            ox: 0,
            oy: 0,
            fx: 0,
            fy: 0,
            authored: { tx: 10, ty: 20, sx: 2, sy: 2 },
        }
        parent.drive = { ...drive(), authored: parent.geometry.authored }
        parent.element.style.scale = framed ? '4 4' : '2 2'
        parent.element.style.translate = framed ? '50px 70px' : '10px 20px'
        if (framed) {
            const presented = { x: 50, y: 70, w: 800, h: 400 }
            parent.drive.written.set('scale', '4 4')
            parent.drive.written.set('translate', '50px 70px')
            f.state.engine.poses.set(parent, { tx: 30, ty: 30, sx: 2, sy: 2 })
            f.setFrame([
                [
                    parent,
                    solveNode(parent.geometry, {
                        override: { box: presented, velocity: ZERO_VELOCITY },
                    }),
                ],
            ])
        }
        const handle = f.take.take(f.p.element)
        expect(handle.state).toBe('held')
        expect(f.p.geometry?.box).toEqual(a)
        expect(f.p.geometry?.a).toEqual({ x: 210, y: 120, w: 160, h: 80 })
        expect(f.p.geometry?.rest).toEqual(rest)
        expect(f.stats).toEqual({ rects: 1, offsets: 1, styles: 1 })
        expect(f.frame.solveNodes).toHaveBeenCalledTimes(framed ? 1 : 0)
        expect(f.p.hold?.lastHX).toBe(framed ? 280 : 0)
        expect(f.p.hold?.lastHY).toBe(framed ? 210 : 0)
    })

    it.each([
        'analytic',
        'owner-restored',
        'ancestor-restored',
        'no-frame',
    ] as const)('adopts fresh unposed geometry and chooses the %s baseline', (baseline) => {
        const f = fixture()
        const parent = f.add()
        parent.element.append(f.p.element)
        parent.geometry = geometry()
        const { p } = f
        p.geometry = geometry({ ...a, x: 10, y: 20 })
        const d = drive()
        p.drive = d
        d.written.set('translate', '30px -10px')
        d.written.set('scale', '2 3')
        p.element.style.translate = '30px -10px'
        p.element.style.scale = '2 3'
        const presented = f.model.rect(p.element)
        const analytic = { ...presented, x: 70, y: 20 }
        if (baseline !== 'no-frame') {
            f.setFrame([
                [
                    p,
                    solveNode(p.geometry, {
                        override: { box: analytic, velocity: rate },
                    }),
                ],
            ])
        }
        if (baseline === 'owner-restored') f.state.restored.add(p)
        if (baseline === 'ancestor-restored') f.state.restored.add(parent)
        f.state.engine.rates.set(p, rate)
        const handle = f.take.take(p.element)
        const h = p.hold!
        // what is read now joins the view space the frame was planned in
        const last = baseline === 'analytic' ? analytic : presented
        const camera = { x: presented.x - last.x, y: presented.y - last.y }
        expect(p.geometry?.a).toEqual({
            ...a,
            x: a.x - camera.x,
            y: a.y - camera.y,
        })
        expect(f.heldReads.adoptHeldGeometry).toHaveBeenCalledExactlyOnceWith(
            p,
            p.geometry
        )
        expect(f.frame.isKeyRestored).toHaveBeenCalledExactlyOnceWith([
            p,
            parent,
        ])
        expect(h.lastDrawn).toEqual(last)
        expect(h.paintedBox).toEqual(last)
        expect(h.shiftX).toBe(camera.x)
        expect(h.shiftY).toBe(camera.y)
        expect(h.takeX).toBe(presented.x + 0.25 * presented.w)
        expect(h.takeY).toBe(presented.y + 0.75 * presented.h)
        expect(handle.velocity).toEqual({ x: 17, y: -5 })
        expect(h.painted).toBe(true)
        expect(p.drive).toBe(d)
        expect(f.starter.ensure).not.toHaveBeenCalled()
        expect(h.size).toMatchObject({
            track: null,
            elapsed: 0.5,
            origin: 17,
            w: presented.w,
            h: presented.h,
            vw: 0,
            vh: 0,
        })
        expect(f.config.clock.now).not.toHaveBeenCalled()
    })

    it.each([
        'nearest',
        'outer',
        'own-track',
        'ended-track',
        'timeline',
        'no-drive',
    ] as const)('takes origin velocity from the right source (%s)', (source) => {
        const f = fixture()
        const outer = f.add()
        const inner = f.add(a, outer.element)
        inner.element.append(f.p.element)
        outer.geometry = geometry()
        inner.geometry = geometry()
        f.state.engine.rates.set(outer, { x: 20, y: -10, w: 4, h: 8 })
        f.state.engine.rates.set(
            inner,
            source === 'outer'
                ? { x: -2, y: -3, w: 8, h: 4 }
                : { x: 10, y: 20, w: 8, h: 4 }
        )
        f.state.engine.rates.set(f.p, rate)
        if (source === 'own-track' || source === 'ended-track') {
            f.p.drive = drive('track', trackTo())
            if (source === 'ended-track') f.p.drive.elapsed = 3
        } else if (source === 'timeline') {
            f.p.drive = drive('track')
            f.p.drive.timeline = timeline(trackTo())
        } else if (source !== 'no-drive') {
            f.p.drive = drive()
        }
        const handle = f.take.take(f.p.element)
        const expected =
            source === 'nearest' || source === 'ended-track'
                ? { x: 29, y: 18 }
                : source === 'outer'
                  ? { x: 38, y: -9 }
                  : { x: 17, y: -5 }
        expect(handle.velocity).toEqual(expected)
        expect(f.p.hold?.velocity).toBe(handle.velocity)
        expect(f.p.hold?.painted).toBe(true)
        expect(f.frame.isKeyRestored).toHaveBeenCalledExactlyOnceWith([
            f.p,
            outer,
            inner,
        ])
    })

    it('uses the written ancestor pose when no engine pose exists', () => {
        const f = fixture()
        const parent = f.add()
        parent.element.append(f.p.element)
        parent.element.style.scale = '2 3'
        parent.element.style.transformOrigin = '0px 0px'
        parent.geometry = geometry()
        parent.drive = drive()
        parent.drive.written.set('scale', '2 3')
        const handle = f.take.take(f.p.element)
        expect(handle.state).toBe('held')
        expect(f.stats.styles).toBe(1)
    })

    it('uses the engine pose rather than a stale written ancestor pose for support', () => {
        const f = fixture()
        const parent = f.add()
        parent.element.append(f.p.element)
        parent.element.style.scale = '2 3'
        parent.geometry = geometry()
        parent.drive = drive()
        parent.drive.written.set('scale', '1 1')
        f.state.engine.poses.set(parent, { ...IDENTITY_POSE, sx: 2, sy: 3 })
        expect(f.take.take(f.p.element).state).toBe('held')
        expect(f.stats.styles).toBe(1)
    })

    it('keeps a running size track aimed at the new A, with its sampled size, elapsed and origin', () => {
        const f = fixture()
        const track = trackTo()
        f.p.drive = drive('track', track)
        const handle = f.take.take(f.p.element)
        const h = f.p.hold!
        expect(handle.state).toBe('held')
        expect(h.size).toBeInstanceOf(HeldSize)
        expect(h.size.track).toBe(track)
        expect(h.size).toMatchObject({
            ...trackSize(track, 0.5),
            elapsed: 0.5,
            origin: 17,
            targetW: a.w,
            targetH: a.h,
        })
        expect(f.config.motionOf).not.toHaveBeenCalled()
        expect(f.config.clock.now).not.toHaveBeenCalled()
        expect(f.starter.ensure).not.toHaveBeenCalled()
    })

    it('re-aims a running size track with its actual remaining time and incoming size rate', () => {
        const f = fixture()
        const track = trackTo({ ...a, w: 120, h: 60 })
        f.p.drive = drive('track', track)
        f.p.drive.origin = null
        const before = trackSize(track, f.p.drive.elapsed)
        const remaining = trackEndTime(track) - f.p.drive.elapsed
        f.take.take(f.p.element)
        const size = f.p.hold!.size
        expect(f.config.motionOf).toHaveBeenCalledExactlyOnceWith(f.p, 'clamp')
        expect(size.track).not.toBe(track)
        expect(size).toMatchObject({
            ...before,
            elapsed: 0,
            origin: null,
            targetW: 80,
            targetH: 40,
        })
        expect(size.track?.a.slice(2)).toEqual([80, 40])
        expect(size.track?.law).toMatchObject({
            kind: 'timing',
            duration: remaining,
        })
        const start = trackSize(size.track!, 0)
        expect(start.w).toBeCloseTo(before.w)
        expect(start.h).toBeCloseTo(before.h)
        expect(start.vw).toBeCloseTo(before.vw)
        expect(start.vh).toBeCloseTo(before.vh)
    })

    it.each([
        'kept',
        'ended',
        'near',
    ] as const)('takes size and remaining time from a %s pose timeline', (kind) => {
        const f = fixture()
        const { p } = f
        const oldTrack = trackTo({ ...a, w: 120, h: 60 })
        const d = drive('track', oldTrack)
        const kept = timeline(oldTrack)
        if (kind === 'ended') kept.done = true
        d.timeline = kept
        d.origin = null
        p.drive = d
        p.geometry = geometry()
        if (kind !== 'near') {
            p.element.style.scale = '1.5 2'
            d.written.set('scale', '1.5 2')
        }
        f.state.engine.rates.set(p, rate)
        const rect = f.model.rect(p.element)
        f.take.take(p.element)
        const size = p.hold!.size
        expect(p.geometry?.a).toEqual(a)
        expect(size).toMatchObject({
            w: rect.w,
            h: rect.h,
            vw: kind === 'ended' ? 0 : rate.w,
            vh: kind === 'ended' ? 0 : rate.h,
            targetW: a.w,
            targetH: a.h,
            origin: null,
        })
        if (kind === 'kept') {
            expect(f.config.motionOf).toHaveBeenCalledExactlyOnceWith(
                p,
                'clamp'
            )
            expect(size.track).not.toBe(oldTrack)
            expect(size.track?.law).toMatchObject({
                kind: 'timing',
                duration: 1.25,
            })
            expect(size.elapsed).toBe(0)
            const sample = trackSize(size.track!, 0)
            expect(sample.vw).toBeCloseTo(rate.w)
            expect(sample.vh).toBeCloseTo(rate.h)
        } else {
            expect(size.track).toBeNull()
            expect(size.elapsed).toBe(d.elapsed)
            expect(f.config.motionOf).not.toHaveBeenCalled()
        }
        expect(f.starter.ensure).not.toHaveBeenCalled()
        expect(f.config.clock.now).not.toHaveBeenCalled()
    })

    it('does not continue an ended ordinary track or invent a clock origin for it', () => {
        const f = fixture()
        const track = trackTo()
        f.p.drive = drive('track', track)
        f.p.drive.elapsed = trackEndTime(track)
        f.p.drive.origin = null
        f.state.engine.rates.set(f.p, rate)
        f.take.take(f.p.element)
        expect(f.p.hold?.size).toMatchObject({
            track: null,
            elapsed: trackEndTime(track),
            origin: null,
            w: 80,
            h: 40,
            vw: 0,
            vh: 0,
            targetW: 80,
            targetH: 40,
        })
        expect(f.config.motionOf).not.toHaveBeenCalled()
        expect(f.config.clock.now).not.toHaveBeenCalled()
    })

    it('snapshots a caught landing before invalidation, commits its restores before clearing geometry, then publishes and draws t=0', async () => {
        const f = fixture()
        vi.spyOn(feature, 'knownTransformAnchoring').mockReturnValue(false)
        const { p } = f
        const old = f.landing()
        const oldGeometry = p.geometry
        const sizeTrack = trackTo()
        old.size.track = sizeTrack
        old.size.sample()
        old.painted = false
        const sizeBefore = old.size.clone()
        const completion = old.handle.release()
        p.drive!.written.set('translate', '30px -10px')
        p.element.style.translate = '30px -10px'
        const presented = f.model.rect(p.element)
        f.setFrame([
            [
                p,
                solveNode(p.geometry!, {
                    override: { box: b, velocity: rate },
                }),
            ],
        ])
        const oldNodes = f.state.nodes
        f.state.engine.rates.set(p, { x: 500, y: 600, w: 700, h: 800 })
        const clone = old.size.clone.bind(old.size)
        vi.spyOn(old.size, 'clone').mockImplementation(() => {
            f.events.push('clone')
            expect(old.state).toBe('released')
            expect(old.outcome.settled).toBe(false)
            return clone()
        })
        const finish = old.outcome.settle.bind(old.outcome)
        vi.spyOn(old.outcome, 'settle').mockImplementation((result) => {
            f.events.push(`outcome:${result}:${old.state}`)
            finish(result)
        })
        const invalidate = f.settling.invalidateHold.getMockImplementation()!
        f.settling.invalidateHold.mockImplementation((q) => {
            invalidate(q)
            old.size.settleAt(900, 900)
            old.painted = true
            f.state.engine.rates.clear()
            f.state.solveNodes = []
        })
        const commit = f.writes.commit.getMockImplementation()!
        f.writes.commit.mockImplementation(() => {
            if (p.hold) expect(p.hold.handle.state).toBe('held')
            else expect(p.geometry).toBe(oldGeometry)
            commit()
        })
        const adopt = f.heldReads.adoptHeldGeometry.getMockImplementation()!
        f.heldReads.adoptHeldGeometry.mockImplementation((q, g) => {
            expect(q.geometry).toBeNull()
            expect(q.hold).toBeNull()
            adopt(q, g)
        })
        const handle = f.take.take(p.element)
        const h = p.hold!
        expect(f.frame.solveNodes).toHaveBeenCalledExactlyOnceWith(oldNodes)
        expect(p.geometry?.a).toEqual(a)
        expect(h).not.toBe(old)
        expect(handle).not.toBe(old.handle)
        expect(handle.state).toBe('held')
        expect(old.state).toBe('invalidated')
        expect(old.releaseTrack).toBeNull()
        expect(old.handle.cancel()).toBe(completion)
        await expect(completion).resolves.toBe('interrupted')
        expect(h.outcome.settled).toBe(false)
        expect(h.size).not.toBe(old.size)
        expect(h.size).toEqual({ ...sizeBefore, targetW: 80, targetH: 40 })
        expect(h.size.track).toBe(sizeTrack)
        expect(h.velocity).toEqual({ x: 17, y: -5 })
        expect(h.painted).toBe(true)
        expect(h.lastDrawn).toEqual(presented)
        expect(h.paintedBox).toEqual(presented)
        expect(h.shiftX).toBe(0)
        expect(h.shiftY).toBe(0)
        expect(h.hx).toBe(150)
        expect(h.hy).toBe(70)
        expect(h.lastHX).toBe(30)
        expect(h.lastHY).toBe(-10)
        expect(f.config.clock.now).not.toHaveBeenCalled()
        expect(f.config.motionOf).not.toHaveBeenCalled()
        expect(f.events).toEqual([
            'get',
            'document',
            'closed',
            'values',
            'waapi',
            'tree',
            'rect',
            'offset',
            'style',
            'engine',
            'solve',
            'clone',
            'outcome:interrupted:released',
            'outcome:invalidated:invalidated',
            'invalidate',
            'settle',
            'prune',
            'deferring',
            'boundary',
            'commit',
            'adopt',
            'restored',
            'ensure-drive:0',
            'layout-offset',
            'hold',
            'ensure-frame:0',
            'values',
            'start',
            'deferring',
            'boundary',
            'step',
            'commit',
        ])
        expect(f.stepper.step).toHaveBeenCalledExactlyOnceWith(null)
        expect(f.writes.commit).toHaveBeenCalledTimes(2)
    })

    it.each([
        true,
        false,
    ])('catches a cancelled landing without a drive or frame while deferring (old painted=%s)', async (painted) => {
        const f = fixture()
        const old = f.landing(f.p, 'cancelled')
        old.painted = painted
        f.p.drive = null
        f.state.deferring = true
        const expectedSize = old.size.clone()
        const invalidate = f.settling.invalidateHold.getMockImplementation()!
        f.settling.invalidateHold.mockImplementation((q) => {
            invalidate(q)
            old.painted = !painted
        })
        const handle = f.take.take(f.p.element)
        expect(handle.state).toBe('held')
        expect(handle.velocity).toEqual(zero)
        expect(f.p.hold?.painted).toBe(painted)
        expect(f.p.hold?.size).toEqual({
            ...expectedSize,
            targetW: 80,
            targetH: 40,
        })
        expect(f.p.hold?.size).not.toBe(old.size)
        expect(f.p.hold?.lastDrawn).toEqual(a)
        expect(f.p.hold?.paintedBox).toEqual(a)
        expect(old.state).toBe('invalidated')
        await expect(old.handle.cancel()).resolves.toBe('interrupted')
        expect(f.settling.invalidateHold).toHaveBeenCalledExactlyOnceWith(f.p)
        expect(f.settling.settle).not.toHaveBeenCalled()
        expect(f.frame.prune).toHaveBeenCalledTimes(1)
        expect(f.realizer.start).toHaveBeenCalledTimes(1)
        expect(
            f.events.filter((event) =>
                [
                    'invalidate',
                    'settle',
                    'prune',
                    'deferring',
                    'boundary',
                    'commit',
                    'adopt',
                    'start',
                    'step',
                ].includes(event)
            )
        ).toEqual([
            'invalidate',
            'prune',
            'deferring',
            'adopt',
            'start',
            'deferring',
        ])
        expect(f.writes.commit).not.toHaveBeenCalled()
        expect(f.stepper.step).not.toHaveBeenCalled()
        expect(f.frame.solveNodes).not.toHaveBeenCalled()
    })

    it.each([
        true,
        false,
    ])('reads deferring again after start, rather than caching the restore decision (initial=%s)', (initial) => {
        const f = fixture()
        f.landing()
        f.state.deferring = initial
        const start = f.realizer.start.getMockImplementation()!
        f.realizer.start.mockImplementation(() => {
            start()
            f.state.deferring = !initial
        })
        f.take.take(f.p.element)
        expect(
            f.events.filter((event) =>
                ['deferring', 'boundary', 'commit', 'start', 'step'].includes(
                    event
                )
            )
        ).toEqual(
            initial
                ? [
                      'deferring',
                      'start',
                      'deferring',
                      'boundary',
                      'step',
                      'commit',
                  ]
                : ['deferring', 'boundary', 'commit', 'start', 'deferring']
        )
    })

    it('returns a terminal handle if the caught landing restore boundary fails, without clearing its geometry or publishing a hold', async () => {
        const f = fixture()
        const old = f.landing()
        const g = f.p.geometry
        const completion = old.handle.cancel()
        f.state.failCommit = true
        const next = f.take.take(f.p.element)
        expect(
            f.events.filter((event) =>
                [
                    'invalidate',
                    'settle',
                    'prune',
                    'deferring',
                    'boundary',
                    'commit',
                    'fallback',
                    'adopt',
                    'start',
                ].includes(event)
            )
        ).toEqual([
            'invalidate',
            'settle',
            'prune',
            'deferring',
            'boundary',
            'commit',
            'fallback',
        ])
        expect(f.p.hold).toBeNull()
        expect(f.p.geometry).toBe(g)
        expect(old.state).toBe('invalidated')
        await expect(completion).resolves.toBe('interrupted')
        expect(next.state).toBe('invalidated')
        expect(next.velocity).toEqual(zero)
        const terminal = next.release()
        expect(next.cancel()).toBe(terminal)
        await expect(terminal).resolves.toBe('invalidated')
        expect(f.writes.commit).toHaveBeenCalledTimes(1)
        noPublication(f)
    })

    it('settles only a drive still present after the old hold is invalidated', () => {
        const f = fixture()
        f.landing()
        const invalidate = f.settling.invalidateHold.getMockImplementation()!
        f.settling.invalidateHold.mockImplementation((q) => {
            invalidate(q)
            q.drive = null
        })
        f.take.take(f.p.element)
        expect(f.settling.settle).not.toHaveBeenCalled()
        expect(f.frame.prune).toHaveBeenCalledTimes(1)
        expect(f.starter.ensure).toHaveBeenCalledTimes(1)
    })

    it('carries a caught size continuation toward a changed A for its remaining time', () => {
        const f = fixture()
        const old = f.landing()
        const t = trackTo({ ...a, w: 120, h: 60 })
        old.size.track = t
        old.size.elapsed = 0.75
        old.size.sample()
        const before = old.size.clone()
        f.take.take(f.p.element)
        const size = f.p.hold!.size
        expect(size).not.toBe(old.size)
        expect(old.size).toEqual(before)
        expect(size.track).not.toBe(t)
        expect(size).toMatchObject({
            w: before.w,
            h: before.h,
            vw: before.vw,
            vh: before.vh,
            elapsed: 0,
            origin: before.origin,
            targetW: 80,
            targetH: 40,
        })
        expect(size.track?.law).toMatchObject({
            kind: 'timing',
            duration: trackEndTime(t) - before.elapsed,
        })
        expect(size.track?.a.slice(2)).toEqual([80, 40])
        expect(f.config.motionOf).toHaveBeenCalledExactlyOnceWith(f.p, 'clamp')
    })

    it('registers only measurable connected descendants, in registry order, and plans only their live residual tracks', () => {
        const f = fixture()
        vi.spyOn(feature, 'knownTransformAnchoring').mockReturnValue(true)
        const { p } = f
        p.geometry = geometry()
        p.drive = drive()
        p.drive.written.set('translate', '30px -10px')
        p.element.style.translate = '30px -10px'
        const presented = f.model.rect(p.element)
        const q1 = f.add(a, p.element)
        q1.geometry = geometry()
        q1.drive = drive('track', trackTo())
        const q2 = f.add(a, p.element)
        q2.geometry = geometry()
        q2.drive = drive('track', trackTo())
        const ended = f.add(a, p.element)
        ended.geometry = geometry()
        ended.drive = drive('track', trackTo())
        ended.drive.elapsed = 3
        const fresh = f.add({ x: 115, y: 65, w: 30, h: 20 }, p.element)
        const unsupported = f.add(a, p.element)
        unsupported.element.style.rotate = '15deg'
        const zeroSized = f.add({ ...a, w: 0 }, p.element)
        const removed = f.add(a, p.element)
        removed.removed = true
        const detached = f.add(a, p.element)
        detached.element.remove()
        const unrelated = f.add()
        const b1 = { x: 80, y: 40, w: 65, h: 30 }
        const r1 = { x: 3, y: 7, w: -2, h: 8 }
        f.setFrame([
            [
                p,
                solveNode(p.geometry, {
                    override: { box: presented, velocity: ZERO_VELOCITY },
                }),
            ],
            [
                q1,
                solveNode(q1.geometry, {
                    parent: 0,
                    override: { box: b1, velocity: ZERO_VELOCITY },
                }),
            ],
        ])
        f.state.engine.rates.set(p, rate)
        f.state.engine.rates.set(q1, r1)
        const start = f.realizer.start.getMockImplementation()!
        f.realizer.start.mockImplementation(() => {
            start()
            expect([...p.hold!.rides]).toEqual([q1, q2, ended, fresh])
            expect(p.hold?.lastHX).toBe(30)
            expect(p.hold?.lastHY).toBe(-10)
        })
        const handle = f.take.take(p.element)
        const h = p.hold!
        expect(handle.state).toBe('held')
        expect(h.velocity).toEqual({ x: 17, y: -5 })
        expect([...h.rides]).toEqual([q1, q2, ended, fresh])
        for (const rider of [q1, q2, ended, fresh]) {
            expect(rider.ride).toBe(h)
        }
        for (const skipped of [
            unsupported,
            zeroSized,
            removed,
            detached,
            unrelated,
        ]) {
            expect(skipped.ride).toBeNull()
            expect(skipped.drive).toBeNull()
            expect(skipped.geometry).toBeNull()
        }
        expect(fresh.geometry?.a).toEqual(f.model.layout(fresh.element))
        expect(f.starter.ensure).toHaveBeenCalledExactlyOnceWith(
            fresh,
            'static',
            fresh.geometry,
            [],
            'clamp',
            true
        )
        expect(f.heldReads.ensureFrameFor.mock.calls).toEqual([
            [p],
            [q1],
            [q2],
            [ended],
            [fresh],
        ])
        expect(f.residual.plan.mock.calls).toEqual([
            [
                q1,
                b1,
                r1,
                { x: 30, y: -10 },
                h.velocity,
                'clamp',
                p,
                rate,
                presented,
                resting,
            ],
            [
                q2,
                q2.geometry.a,
                ZERO_VELOCITY,
                { x: 30, y: -10 },
                h.velocity,
                'clamp',
                p,
                rate,
                presented,
                resting,
            ],
        ])
        expect(
            f.events.filter(
                (e) =>
                    e.startsWith('ensure-') ||
                    e.startsWith('residual:') ||
                    e === 'start'
            )
        ).toEqual([
            'ensure-frame:0',
            'ensure-frame:1',
            'residual:1',
            'ensure-frame:2',
            'residual:2',
            'ensure-frame:3',
            'ensure-drive:4',
            'ensure-frame:4',
            'start',
        ])
        expect(f.stats).toEqual({ rects: 4, offsets: 1, styles: 4 })
        expect(f.writes.commit).not.toHaveBeenCalled()
        expect(f.stepper.step).not.toHaveBeenCalled()
    })

    it.each([
        'frame',
        'hold',
        'geometry',
        'missing',
        'no-parent',
    ] as const)('chooses a nested residual anchor from %s', (source) => {
        const f = fixture()
        const { p } = f
        const parent = f.add(
            source === 'missing' ? { ...a, w: 0 } : a,
            p.element
        )
        const q = f.add(a, parent.element)
        q.geometry = geometry()
        q.drive = drive('track', trackTo())
        const parentDrawn = { x: 11, y: 22, w: 99, h: 77 }
        if (source !== 'missing') parent.geometry = geometry()
        if (source === 'frame') {
            f.setFrame([
                [
                    parent,
                    solveNode(parent.geometry!, {
                        override: { box: parentDrawn, velocity: ZERO_VELOCITY },
                    }),
                ],
            ])
            f.state.engine.rates.set(parent, rate)
        } else if (source === 'hold') {
            // An invalidated hold is not a live nested-hold conflict, but
            // its stored size remains the fallback if no frame box exists.
            const old = f.landing(parent)
            old.state = 'invalidated'
        } else if (source === 'no-parent') {
            const pass = f.tree.pass.getMockImplementation()!
            f.tree.pass.mockImplementation(() => {
                const tree = pass()
                tree.parents[tree.index.get(q)!] = -1
                return tree
            })
        }
        f.take.take(p.element)
        const h = p.hold!
        const anchor = source === 'no-parent' ? null : parent
        const parentRate =
            source === 'no-parent'
                ? null
                : source === 'frame'
                  ? rate
                  : ZERO_VELOCITY
        const box =
            source === 'frame'
                ? parentDrawn
                : source === 'hold'
                  ? { w: 51, h: 29 }
                  : source === 'geometry'
                    ? parent.geometry!.a
                    : null
        // and a parent drawn away from its A by a flight above it comes back too
        expect(f.residual.plan.mock.calls.map(([one]) => one)).toEqual(
            source === 'frame' ? [parent, q] : [q]
        )
        expect(f.residual.plan).toHaveBeenLastCalledWith(
            q,
            q.geometry.a,
            ZERO_VELOCITY,
            zero,
            h.velocity,
            'clamp',
            anchor,
            parentRate,
            box,
            resting
        )
        expect(q.ride).toBe(h)
        expect(h.rides.has(q)).toBe(true)
        expect(h.rides.has(parent)).toBe(source !== 'missing')
    })

    it('hands each residual the drawn box, rate and time it had before the landing settled', () => {
        const f = fixture()
        const { p } = f
        f.landing()
        p.drive!.written.set('translate', '30px -10px')
        p.element.style.translate = '30px -10px'
        const q1 = f.add(a, p.element)
        q1.geometry = geometry()
        q1.drive = drive('track', trackTo())
        q1.drive.origin = 73
        const bridge = f.add(a, p.element)
        bridge.geometry = geometry()
        bridge.drive = drive()
        const q2 = f.add(a, bridge.element)
        q2.geometry = geometry()
        q2.drive = drive('track', trackTo(a, rate))
        q2.drive.origin = 74
        const ended = f.add(a, p.element)
        ended.geometry = geometry()
        ended.drive = drive('track', trackTo())
        ended.drive.elapsed = 3
        const unframed = f.add(a, p.element)
        unframed.geometry = geometry()
        unframed.drive = drive('track', trackTo())
        const staticBefore = f.add(a, p.element)
        staticBefore.geometry = geometry()
        staticBefore.drive = drive()
        const q3 = f.add(a, p.element)
        q3.geometry = geometry()
        q3.drive = drive('track', trackTo())
        q3.drive.origin = null
        const ownerDrawn = { x: 200, y: 80, w: 60, h: 30 }
        const bridgeDrawn = { x: 90, y: 80, w: 70, h: 50 }
        const q1Drawn = { x: 60, y: 40, w: 50, h: 30 }
        const q2Drawn = { x: 70, y: 35, w: 40, h: 15 }
        const q3Drawn = { x: 71, y: 42, w: 63, h: 21 }
        const r1 = { x: 1, y: 2, w: 3, h: 4 }
        const r2 = { x: 5, y: 6, w: 7, h: 8 }
        const r3 = { x: 9, y: 10, w: 11, h: 12 }
        const bridgeRate = { x: -11, y: -12, w: 13, h: 14 }
        f.setFrame([
            [
                p,
                solveNode(p.geometry!, {
                    override: { box: ownerDrawn, velocity: rate },
                }),
            ],
            [
                q1,
                solveNode(q1.geometry, {
                    parent: 0,
                    override: { box: q1Drawn, velocity: r1 },
                }),
            ],
            [
                bridge,
                solveNode(bridge.geometry, {
                    parent: 0,
                    override: { box: bridgeDrawn, velocity: bridgeRate },
                }),
            ],
            [
                q2,
                solveNode(q2.geometry, {
                    parent: 2,
                    override: { box: q2Drawn, velocity: r2 },
                }),
            ],
            [
                ended,
                solveNode(ended.geometry, {
                    parent: 0,
                    track: ended.drive.track,
                    elapsed: 3,
                }),
            ],
            [staticBefore, solveNode(staticBefore.geometry, { parent: 0 })],
            [
                q3,
                solveNode(q3.geometry, {
                    parent: 0,
                    override: { box: q3Drawn, velocity: r3 },
                }),
            ],
        ])
        const oldNodes = f.state.nodes
        const before = solve(f.state.solveNodes)
        const rates = drawnRates(f.state.solveNodes).velocities
        f.state.engine.rates.set(p, ZERO_VELOCITY)
        f.state.engine.rates.set(q1, ZERO_VELOCITY)
        const invalidate = f.settling.invalidateHold.getMockImplementation()!
        f.settling.invalidateHold.mockImplementation((q) => {
            invalidate(q)
            q1.drive = null
            q2.drive = drive()
            q3.drive = drive('track', trackTo())
            q3.drive.origin = 99
            ended.drive = drive('track', trackTo())
            staticBefore.drive = drive('track', trackTo())
            f.state.nodes = []
            f.state.solveNodes = []
        })
        const handle = f.take.take(p.element)
        const h = p.hold!
        expect(handle.velocity).toEqual({ x: 17, y: -5 })
        expect(f.frame.solveNodes).toHaveBeenCalledExactlyOnceWith(oldNodes)
        expect([...h.rides]).toEqual([
            q1,
            bridge,
            q2,
            ended,
            unframed,
            staticBefore,
            q3,
        ])
        expect(f.heldReads.ensureFrameFor.mock.calls).toEqual([
            [p],
            [q1],
            [bridge],
            [q2],
            [ended],
            [unframed],
            [staticBefore],
            [q3],
        ])
        expect(f.starter.ensure.mock.calls.map(([q]) => q)).toEqual([p, q1])
        const displacement = { x: 30, y: -10 }
        // those with no flight of their own left, that the owner's had carried
        // away from their A
        const carried = [bridge, ended, staticBefore]
        expect(
            f.residual.plan.mock.calls
                .filter(([q]) => carried.includes(q))
                .map((call) => [call[0], call[9]])
        ).toEqual(carried.map((q) => [q, { origin: null, resting: false }]))
        const flying = f.residual.plan.mock.calls.filter(
            ([q]) => !carried.includes(q)
        )
        expect(flying).toEqual([
            [
                q1,
                before[1]!.drawn,
                rates[1],
                displacement,
                h.velocity,
                'clamp',
                p,
                rates[0],
                before[0]!.drawn,
                { origin: 73, resting: true },
            ],
            [
                q2,
                before[3]!.drawn,
                rates[3],
                displacement,
                h.velocity,
                'clamp',
                bridge,
                rates[2],
                before[2]!.drawn,
                { origin: 74, resting: false },
            ],
            [
                q3,
                before[6]!.drawn,
                rates[6],
                displacement,
                h.velocity,
                'clamp',
                p,
                rates[0],
                before[0]!.drawn,
                { origin: null, resting: false },
            ],
        ])
        expect(flying[0]?.[1]).toEqual(q1Drawn)
        expect(flying[0]?.[2]).toEqual(r1)
        expect(flying[0]?.[8]).toEqual(ownerDrawn)
        expect(flying[1]?.[8]).toEqual(bridgeDrawn)
        expect(h.lastHX).toBe(displacement.x)
        expect(h.lastHY).toBe(displacement.y)
        expect(f.events.lastIndexOf('start')).toBeGreaterThan(
            f.events.lastIndexOf('residual:7')
        )
        expect(f.events.lastIndexOf('step')).toBeGreaterThan(
            f.events.lastIndexOf('start')
        )
    })

    it('falls back to the owner take rect and zero rate when a retake rider has a snapshot but the owner has none', () => {
        const f = fixture()
        f.landing()
        const q = f.add(a, f.p.element)
        q.geometry = geometry()
        q.drive = drive('track', trackTo())
        f.setFrame([
            [
                q,
                solveNode(q.geometry, { override: { box: b, velocity: rate } }),
            ],
        ])
        f.take.take(f.p.element)
        expect(f.p.hold?.velocity).toEqual(zero)
        expect(f.residual.plan).toHaveBeenCalledExactlyOnceWith(
            q,
            b,
            rate,
            zero,
            zero,
            'clamp',
            f.p,
            ZERO_VELOCITY,
            a,
            resting
        )
    })
})

describe('DriveTake R15 live reads and snapshots', () => {
    it.each([
        false,
        true,
    ])('reads reduced mode at each consumer after callbacks (retake=%s)', (retake) => {
        const f = fixture()
        const { p, state } = f
        const q1 = f.add(a, p.element)
        const q2 = f.add(a, p.element)
        q2.geometry = geometry()
        q2.drive = drive('track', trackTo())
        if (retake) {
            const old = f.landing()
            old.size.track = trackTo({ ...a, w: 120, h: 60 })
            old.size.sample()
            q1.geometry = geometry()
            q1.drive = drive('track', trackTo())
            f.setFrame([
                [q1, solveNode(q1.geometry)],
                [q2, solveNode(q2.geometry)],
            ])
            const invalidate =
                f.settling.invalidateHold.getMockImplementation()!
            f.settling.invalidateHold.mockImplementation((q) => {
                invalidate(q)
                q1.drive = null
            })
        }
        vi.spyOn(f.config, 'reducedMode', 'get').mockImplementation(() => {
            f.events.push(`mode:${state.reduced}`)
            return state.reduced
        })
        const adopt = f.heldReads.adoptHeldGeometry.getMockImplementation()!
        f.heldReads.adoptHeldGeometry.mockImplementation((q, g) => {
            adopt(q, g)
            state.reduced = 'none'
        })
        const motionOf = f.config.motionOf.getMockImplementation()!
        f.config.motionOf.mockImplementation((q, reduced) => {
            const result = motionOf(q, reduced)
            state.reduced = 'jump'
            return result
        })
        const ensure = f.starter.ensure.getMockImplementation()!
        f.starter.ensure.mockImplementation(
            (q, kind, g, extra, reduced, anchor) => {
                const d = ensure(q, kind, g, extra, reduced, anchor)
                state.reduced = q === p ? 'none' : 'jump'
                return d
            }
        )
        const offset = f.heldReads.readLayoutOffset.getMockImplementation()!
        f.heldReads.readLayoutOffset.mockImplementation((element) => {
            const result = offset(element)
            state.reduced = 'clamp'
            return result
        })
        const hold = f.frame.hold.getMockImplementation()!
        f.frame.hold.mockImplementation((q) => {
            hold(q)
            expect(q.hold?.releaseMode).toBe('clamp')
            state.reduced = 'jump'
        })
        const ensureFrame = f.heldReads.ensureFrameFor.getMockImplementation()!
        f.heldReads.ensureFrameFor.mockImplementation((q) => {
            ensureFrame(q)
            if (q === p) {
                state.reduced = 'none'
            } else if (q === q1) {
                // A fresh rider may gain a running track in this callback.
                if (!retake) q.drive = drive('track', trackTo())
                state.reduced = 'clamp'
            }
        })
        const plan = f.residual.plan.getMockImplementation()!
        f.residual.plan.mockImplementation((...args) => {
            plan(...args)
            state.reduced = 'jump'
        })
        f.take.take(p.element)
        expect(f.config.motionOf.mock.calls).toEqual(
            retake ? [[p, 'none']] : []
        )
        expect(
            f.starter.ensure.mock.calls.map(([q, , , , reduced]) => [
                q,
                reduced,
            ])
        ).toEqual([
            [p, retake ? 'jump' : 'none'],
            [q1, 'none'],
        ])
        expect(p.hold?.releaseMode).toBe('clamp')
        expect(
            f.residual.plan.mock.calls.map(([q, , , , , reduced]) => [
                q,
                reduced,
            ])
        ).toEqual([
            [q1, 'clamp'],
            [q2, 'jump'],
        ])
        expect(
            f.events.filter(
                (e) =>
                    e.startsWith('mode:') ||
                    e.startsWith('ensure-') ||
                    e.startsWith('residual:') ||
                    [
                        'adopt',
                        'motion',
                        'layout-offset',
                        'hold',
                        'start',
                    ].includes(e)
            )
        ).toEqual([
            'adopt',
            ...(retake ? ['mode:none', 'motion', 'mode:jump'] : ['mode:none']),
            'ensure-drive:0',
            'layout-offset',
            'mode:clamp',
            'hold',
            'ensure-frame:0',
            'mode:none',
            'ensure-drive:1',
            'ensure-frame:1',
            'mode:clamp',
            'residual:1',
            'ensure-frame:2',
            'mode:jump',
            'residual:2',
            'start',
        ])
    })

    it.each([
        { framed: false, nested: false, retake: false },
        { framed: true, nested: false, retake: false },
        { framed: false, nested: true, retake: true },
        { framed: true, nested: true, retake: true },
    ])('reads frame.nodes at the original getter points (%j)', ({
        framed,
        nested,
        retake,
    }) => {
        const f = fixture()
        const { p, state } = f
        if (retake) f.landing()
        p.geometry = geometry()
        if (nested) {
            const parent = f.add()
            parent.element.append(p.element)
            parent.geometry = geometry()
            if (framed)
                f.setFrame([
                    [parent, solveNode(parent.geometry)],
                    [p, solveNode(p.geometry, { parent: 0 })],
                ])
        } else if (framed) {
            f.setFrame([[p, solveNode(p.geometry)]])
        }
        vi.spyOn(f.frame, 'nodes', 'get').mockImplementation(() => {
            f.events.push('nodes')
            return state.nodes
        })
        const solveFrame = f.frame.solveNodes.getMockImplementation()!
        f.frame.solveNodes.mockImplementation((at) => {
            const nodes = solveFrame(at)
            // A later read can see the new array, not the one passed to solve.
            state.nodes = [...state.nodes]
            return nodes
        })
        f.take.take(p.element)
        expect(
            f.events.filter((e) =>
                [
                    'engine',
                    'nodes',
                    'solve',
                    'invalidate',
                    'settle',
                    'prune',
                    'adopt',
                    'restored',
                    'hold',
                    'start',
                ].includes(e)
            )
        ).toEqual([
            'engine',
            'nodes',
            ...(framed ? ['nodes', 'solve'] : []),
            'nodes',
            ...(nested ? ['nodes'] : []),
            ...(retake ? ['nodes', 'invalidate', 'settle', 'prune'] : []),
            'adopt',
            'restored',
            'hold',
            'start',
        ])
    })

    it.each([
        true,
        false,
    ])('uses the drive installed or removed during adoption for velocity, size and ensure (install=%s)', (install) => {
        const f = fixture()
        const parent = f.add()
        parent.element.append(f.p.element)
        parent.geometry = geometry()
        f.state.engine.rates.set(parent, rate)
        const t = trackTo()
        const d = drive('track', t)
        f.p.drive = install ? null : d
        const adopt = f.heldReads.adoptHeldGeometry.getMockImplementation()!
        f.heldReads.adoptHeldGeometry.mockImplementation((q, g) => {
            adopt(q, g)
            q.drive = install ? d : null
        })
        const handle = f.take.take(f.p.element)
        const size = f.p.hold!.size
        expect(handle.velocity).toEqual(zero)
        if (install) {
            expect(f.p.drive).toBe(d)
            expect(f.starter.ensure).not.toHaveBeenCalled()
            expect(size.track).toBe(t)
            expect(size).toMatchObject({
                ...trackSize(t, d.elapsed),
                elapsed: d.elapsed,
                origin: d.origin,
            })
            expect(f.config.clock.now).not.toHaveBeenCalled()
        } else {
            expect(f.p.drive).not.toBe(d)
            expect(f.starter.ensure).toHaveBeenCalledTimes(1)
            expect(size).toMatchObject({
                track: null,
                elapsed: 0,
                origin: 42,
                w: a.w,
                h: a.h,
                vw: 0,
                vh: 0,
            })
            expect(f.config.clock.now).toHaveBeenCalledTimes(1)
        }
    })

    it('reads the owner drive again after size planning before ensuring it', () => {
        const f = fixture()
        const { p } = f
        p.drive = drive('track', trackTo({ ...a, w: 120, h: 60 }))
        const motionOf = f.config.motionOf.getMockImplementation()!
        f.config.motionOf.mockImplementation((q, reduced) => {
            const result = motionOf(q, reduced)
            q.drive = null
            return result
        })
        f.take.take(p.element)
        expect(f.config.motionOf).toHaveBeenCalledExactlyOnceWith(p, 'clamp')
        expect(f.starter.ensure).toHaveBeenCalledExactlyOnceWith(
            p,
            'static',
            p.geometry,
            [],
            'clamp',
            expect.any(Boolean)
        )
        expect(p.hold?.size.track?.a.slice(2)).toEqual([a.w, a.h])
        expect(p.drive?.kind).toBe('static')
    })

    it('keeps the original existingHold snapshot when the tree callback replaces the live hold', async () => {
        const f = fixture()
        const { p } = f
        const old = f.landing()
        old.painted = false
        const oldSize = old.size.clone()
        const oldCompletion = old.outcome.completion()
        const replacement = f.landing(p, 'cancelled')
        replacement.size.settleAt(444, 555)
        const replacementTrack = replacement.releaseTrack
        let live: DriveHold | null = old
        Object.defineProperty(p, 'hold', {
            configurable: true,
            get() {
                f.events.push('hold-read')
                return live
            },
            set(value: DriveHold | null) {
                live = value
            },
        })
        const pass = f.tree.pass.getMockImplementation()!
        f.tree.pass.mockImplementation(() => {
            const result = pass()
            p.hold = replacement
            return result
        })
        f.settling.invalidateHold.mockImplementation((q) => {
            f.events.push('invalidate')
            expect(q).toBe(p)
            expect(old.state).toBe('invalidated')
            expect(old.outcome.settled).toBe(true)
            expect(old.releaseTrack).toBeNull()
            // The port still sees the live participant, not a substituted one.
            expect(q.hold).toBe(replacement)
            q.hold = null
        })
        const handle = f.take.take(p.element)
        // One initial snapshot and one self-read in the nested-hold scan;
        // no additional read of the owner hold during geometry or retake.
        expect(f.events.slice(0, f.events.indexOf('invalidate') + 1)).toEqual([
            'get',
            'document',
            'closed',
            'hold-read',
            'values',
            'hold-read',
            'waapi',
            'tree',
            'rect',
            'offset',
            'style',
            'engine',
            'invalidate',
        ])
        expect(handle.state).toBe('held')
        expect(p.hold?.size).toEqual({ ...oldSize, targetW: a.w, targetH: a.h })
        expect(p.hold?.size).not.toBe(old.size)
        expect(p.hold?.painted).toBe(false)
        await expect(oldCompletion).resolves.toBe('interrupted')
        expect(replacement.state).toBe('cancelled')
        expect(replacement.releaseTrack).toBe(replacementTrack)
        expect(replacement.outcome.settled).toBe(false)
    })
})

describe('DriveTake D-32 direct pins', () => {
    it.each([
        false,
        true,
    ])('copies both drawn records independently of the read and solve (retake=%s)', async (retake) => {
        const f = fixture()
        const { p } = f
        const dom = await import('../../dom')
        const solver = await import('../../solve')
        if (retake) f.landing()
        p.geometry = geometry()
        const analytic = { ...a, x: 70, y: 20 }
        f.setFrame([
            [
                p,
                solveNode(p.geometry, {
                    override: { box: analytic, velocity: rate },
                }),
            ],
        ])
        const read = vi.spyOn(dom, 'viewRect')
        const solved = vi.spyOn(solver, 'solve')
        expect(f.take.take(p.element).state).toBe('held')
        const rect = read.mock.results[0]!.value
        const drawn = solved.mock.results[0]!.value[0]!.drawn
        const hold = p.hold!
        expect(rect).toEqual(a)
        expect(drawn).toEqual(analytic)
        expect(hold.lastDrawn).toEqual(retake ? a : analytic)
        expect(hold.paintedBox).toEqual(retake ? a : analytic)
        expect(hold.lastDrawn).not.toBe(hold.paintedBox)
        for (const box of [hold.lastDrawn, hold.paintedBox]) {
            expect(box).not.toBe(rect)
            expect(box).not.toBe(drawn)
        }
    })

    it('warns through the terminal handle returned on a failed landing restore', () => {
        const f = fixture()
        f.landing()
        f.state.failCommit = true
        const next = f.take.take(f.p.element)
        next.move({ x: 7, y: -5 })
        expect(f.warn).toHaveBeenCalledExactlyOnceWith(
            'ANI_DEV_DRIVE_TERMINAL_MOVE',
            next,
            WARNINGS.ANI_DEV_DRIVE_TERMINAL_MOVE('invalidated')
        )
        expect(next.state).toBe('invalidated')
        expect(next.velocity).toEqual(zero)
        noPublication(f)
    })

    it('reads the undriven ancestor style exactly once after the owner batch', () => {
        const f = fixture()
        const parent = f.add({ x: 0, y: 0, w: 200, h: 100 })
        parent.element.append(f.p.element)
        expect(f.take.take(f.p.element).state).toBe('held')
        expect(f.events.filter((event) => event === 'style')).toEqual([
            'style',
            'style',
        ])
        expect(f.model.reads.styles).toBe(2)
        expect(f.stats.styles).toBe(2)
    })

    it('uses the take rect, not A, for a retake rider whose owner is outside the frame', () => {
        const f = fixture()
        const { p } = f
        f.landing()
        p.drive!.written.set('translate', '30px -10px')
        p.drive!.written.set('scale', '2 3')
        p.element.style.translate = '30px -10px'
        p.element.style.scale = '2 3'
        const q = f.add(a, p.element)
        q.geometry = geometry()
        q.drive = drive('track', trackTo())
        f.setFrame([
            [
                q,
                solveNode(q.geometry, { override: { box: b, velocity: rate } }),
            ],
        ])
        expect(f.take.take(p.element).state).toBe('held')
        expect(p.geometry?.a).toEqual(a)
        expect(f.residual.plan).toHaveBeenCalledTimes(1)
        expect(f.residual.plan.mock.calls[0]![8]).toEqual({
            x: 110,
            y: -20,
            w: 160,
            h: 120,
        })
    })

    it.each([
        false,
        true,
    ])('removes a driven owner pose in the framed parent coordinate space before resolving A (changed translate=%s)', (changed) => {
        const f = fixture()
        const { p } = f
        const parent = f.add({ x: 0, y: 0, w: 200, h: 100 })
        parent.element.append(p.element)
        parent.element.style.transformOrigin = '0px 0px'
        const rest = { x: { k: 2, b: 10 }, y: { k: 2, b: 20 } }
        parent.geometry = {
            ...geometry({ x: 10, y: 20, w: 400, h: 200 }, rest),
            inner: rest,
            ox: 0,
            oy: 0,
            fx: 0,
            fy: 0,
            authored: { tx: 10, ty: 20, sx: 2, sy: 2 },
        }
        parent.drive = { ...drive(), authored: parent.geometry.authored }
        parent.drive.written.set('scale', '4 4')
        parent.drive.written.set('translate', '50px 70px')
        parent.element.style.scale = '4 4'
        parent.element.style.translate = '50px 70px'
        f.state.engine.poses.set(parent, { tx: 30, ty: 30, sx: 2, sy: 2 })
        f.setFrame([
            [
                parent,
                solveNode(parent.geometry, {
                    override: {
                        box: { x: 50, y: 70, w: 800, h: 400 },
                        velocity: ZERO_VELOCITY,
                    },
                }),
            ],
        ])
        p.geometry = geometry()
        p.drive = drive()
        p.drive.written.set('translate', '30px -10px')
        p.drive.written.set('scale', '2 3')
        // A translate changed since the last write is read from the DOM,
        // but the pose to remove is still the last written one.
        p.element.style.translate = changed ? '50px 20px' : '30px -10px'
        p.element.style.scale = '2 3'
        expect(f.take.take(p.element).state).toBe('held')
        expect(p.geometry?.box).toEqual(changed ? { ...a, x: 110, y: 60 } : a)
        expect(p.geometry?.a).toEqual({
            x: changed ? 230 : 210,
            y: changed ? 140 : 120,
            w: 160,
            h: 80,
        })
    })

    it.each([
        'ancestor',
        'owner',
    ] as const)('includes both %s matrix scales in the presented support check', (where) => {
        const f = fixture()
        f.model.precision({ transform: 'matrix' })
        const { p } = f
        const target =
            where === 'ancestor' ? f.add({ x: 0, y: 0, w: 200, h: 100 }) : p
        if (target !== p) target.element.append(p.element)
        target.element.style.transformOrigin = '0px 0px'
        target.element.style.transform = 'matrix(2, 0, 0, 3, 0, 0)'
        expect(f.model.rect(p.element)).toEqual({
            x: where === 'ancestor' ? 200 : 100,
            y: where === 'ancestor' ? 150 : 50,
            w: 160,
            h: 120,
        })
        expect(f.take.take(p.element).state).toBe('held')
        expect(f.stats.styles).toBe(where === 'ancestor' ? 2 : 1)
    })

    it.each([
        false,
        true,
    ])('divides both axes of the authored scale from the presented pose (engine=%s)', (engine) => {
        const f = fixture()
        const { p } = f
        p.geometry = geometry()
        p.drive = {
            ...drive(),
            authored: { ...authored, sx: 2, sy: 2 },
        }
        p.drive.written.set('scale', '4 6')
        p.element.style.scale = '4 6'
        if (engine) {
            f.state.engine.poses.set(p, { ...IDENTITY_POSE, sx: 2, sy: 3 })
        }
        expect(f.take.take(p.element).state).toBe('held')
        expect(p.geometry?.authored).toEqual({ ...authored, sx: 2, sy: 2 })
    })

    it.each([
        false,
        true,
    ])('does not accept a non-participant scale as the owner pose (engine=%s)', (engine) => {
        const f = fixture()
        const { p } = f
        const wrapper = document.createElement('div')
        document.body.append(wrapper)
        wrapper.append(p.element)
        f.model.place(wrapper, { x: 0, y: 0, w: 300, h: 200 })
        wrapper.style.scale = '2 2'
        p.geometry = geometry()
        p.drive = drive()
        if (engine) {
            // The stale written pose alone would incorrectly explain the
            // presented size without reading the computed inner scale.
            p.drive.written.set('scale', '4 6')
            p.element.style.scale = '2 3'
            f.state.engine.poses.set(p, { ...IDENTITY_POSE, sx: 2, sy: 3 })
        } else {
            // The identity pose alone would incorrectly explain the rect.
            p.drive.written.set('scale', '0.5 0.5')
            p.element.style.scale = '0.5 0.5'
        }
        refused(
            () => f.take.take(p.element),
            'take: the element geometry is not supported.'
        )
        noEffects(f)
    })

    it.each([
        false,
        true,
    ])('uses the exact fractional border size on a degenerate offset (supported=%s)', (supported) => {
        const f = fixture()
        const { p } = f
        f.model.place(p.element, { ...a, w: 0.75 })
        if (supported) {
            p.element.style.scale = '2 1'
            expect(f.take.take(p.element).state).toBe('held')
        } else {
            const wrapper = document.createElement('div')
            document.body.append(wrapper)
            wrapper.append(p.element)
            f.model.place(wrapper, { x: 0, y: 0, w: 300, h: 200 })
            wrapper.style.scale = '2 1'
            refused(
                () => f.take.take(p.element),
                'take: the element geometry is not supported.'
            )
            noEffects(f)
        }
        expect(f.model.rect(p.element).w).toBe(1.5)
        expect(f.stats.offsets).toBe(1)
    })

    it('compares the read nonzero offset against the presented rect', () => {
        const f = fixture()
        f.model.place(f.p.element, { ...a, w: 80.25 })
        expect(f.take.take(f.p.element).state).toBe('held')
        expect(f.p.geometry?.a).toEqual({ ...a, w: 80.25 })
        expect(f.stats.offsets).toBe(1)
    })
})
