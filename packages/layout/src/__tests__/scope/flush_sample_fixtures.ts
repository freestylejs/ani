// Hand-built data for the stale and pre-action flush unit tests.
import { DriveOutcome } from '../../drive_outcome'
import { type Box, IDENTITY_MAP } from '../../geometry'
import { HeldSize } from '../../held_size'
import { IDENTITY_MATRIX, IDENTITY_POSE } from '../../scope/constants'
import type {
    Capture,
    Drive,
    DriveHold,
    EngineState,
    FrameNode,
    Geometry,
    Participant,
} from '../../scope/model'
import { INSTANT_LAW, type Track } from '../../solve'
import type { LayoutDriveHandle } from '../../types'

export const track: Track = {
    a: [0, 0, 100, 40],
    b: [20, 0, 100, 40],
    seed: [0, 0, 0, 0],
    delay: 0,
    fx: 0.5,
    fy: 0.5,
    law: { ...INSTANT_LAW, duration: 1 },
    anchor: null,
    moving: true,
}
export const box = (x = 0, y = 0, w = 100, h = 40): Box => ({ x, y, w, h })
export const geometry = (
    a = box(),
    radius: readonly number[] | null = null
): Geometry => ({
    a,
    box: a,
    ox: a.w / 2,
    oy: a.h / 2,
    fx: 0.5,
    fy: 0.5,
    inner: IDENTITY_MAP,
    rest: IDENTITY_MAP,
    authored: IDENTITY_POSE,
    matrix: IDENTITY_MATRIX,
    radius,
    radiusSource: null,
    unsupported: null,
})

export function participant(order: number): Participant {
    return {
        element: document.createElement('div'),
        order,
        options: {},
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

export function drive(): Drive {
    return {
        kind: 'track',
        track,
        target: box(),
        timeline: null,
        elapsed: 0.2,
        origin: null,
        fade: null,
        frozen: null,
        radiusBlend: null,
        lead: null,
        saved: new Map(),
        authored: IDENTITY_POSE,
        radius: null,
        mode: 'none',
        run: null,
        release: null,
        written: new Map(),
        inert: null,
    }
}

export function heldParticipant(order: number) {
    const p = participant(order)
    p.geometry = geometry()
    p.drive = { ...drive(), kind: 'static', track: null }
    const drawn = box()
    const hold: DriveHold = {
        handle: null as unknown as LayoutDriveHandle,
        owner: p,
        state: 'held',
        outcome: new DriveOutcome(),
        hx: 300,
        hy: 400,
        takeX: 50,
        takeY: 20,
        velocity: { x: 0, y: 0 },
        shiftX: 5,
        shiftY: -7,
        lastDrawn: drawn,
        paintedBox: drawn,
        layoutLeft: 4,
        layoutTop: 6,
        size: new HeldSize({
            track: null,
            elapsed: 0,
            origin: null,
            w: 100,
            h: 40,
            vw: 0,
            vh: 0,
            targetW: 100,
            targetH: 40,
        }),
        releaseTrack: null,
        releaseElapsed: 0,
        releaseOrigin: null,
        releaseDrawn: true,
        keyRebase: false,
        painted: true,
        releaseTarget: null,
        releaseMode: 'none',
        lastHX: 17,
        lastHY: -9,
        rides: new Set(),
        invalidReason: null,
        override: null,
    }
    p.hold = hold
    return { p, hold }
}

export function engine(): EngineState {
    return {
        poses: new Map(),
        rates: new Map(),
        poseRates: new Map(),
        moving: new Set(),
    }
}

export function capture(): Capture {
    return {
        live: true,
        aged: false,
        capped: false,
        disarm: () => undefined,
        rects: new Map(),
        registeredThrough: 0,
        added: new Set(),
        unsupported: new Map(),
        radius: new Map(),
        engine: engine(),
        support: null,
        scrolling: new Map(),
        flat: new Map(),
        tree: null,
    }
}

export function frameNode(
    p: Participant,
    parent: number,
    g = geometry()
): FrameNode {
    return {
        p,
        parent,
        geometry: g,
        ancestry: new Map(),
        solveNode: null,
        solved: null,
    }
}
