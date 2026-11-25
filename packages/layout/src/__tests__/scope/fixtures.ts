// Full model records shared by scope unit tests; overrides keep stage inputs local.
import { IDENTITY_MAP } from '../../geometry'
import { IDENTITY_MATRIX, IDENTITY_POSE } from '../../scope/constants'
import type { Drive, Geometry, Participant } from '../../scope/model'

export function participant(
    element: HTMLElement,
    order: number,
    overrides: Partial<Participant> = {}
): Participant {
    return {
        element,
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
        ...overrides,
    }
}

export function drive(
    kind: Drive['kind'],
    overrides: Partial<Drive> = {}
): Drive {
    return {
        kind,
        track: null,
        target: null,
        timeline: null,
        elapsed: 0,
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
        ...overrides,
    }
}

export function geometry(overrides: Partial<Geometry> = {}): Geometry {
    return {
        a: { x: 0, y: 0, w: 40, h: 20 },
        box: { x: 0, y: 0, w: 40, h: 20 },
        ox: 20,
        oy: 10,
        fx: 0.5,
        fy: 0.5,
        inner: IDENTITY_MAP,
        rest: IDENTITY_MAP,
        authored: { tx: 0, ty: 0, sx: 1, sy: 1 },
        matrix: IDENTITY_MATRIX,
        radius: null,
        radiusSource: null,
        unsupported: null,
        ...overrides,
    }
}
