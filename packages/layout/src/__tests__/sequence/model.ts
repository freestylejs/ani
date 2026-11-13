/**
 * The reference model (design note §1): a pure, DOM-free state machine over
 * the participant state product. It decides which ops are enabled, which obey
 * the trigger contract, and how a sequence is repaired (a capture before every
 * layout commit, a flush before every frame). Geometry never lives here.
 */
import {
    type ContextId,
    FRAME_OPS,
    type HoldState,
    LAYOUT_OPS,
    type Op,
    type OpName,
} from './types'

export interface PSpec {
    readonly name: string
    readonly parent: string | null
    readonly layoutId?: string
    /** Managed by a presence handle (exit keeps it as a crossfade follower). */
    readonly presence?: boolean
    readonly w: number
    readonly h: number
    readonly centred?: boolean
    /** React only: a presence row that is no layout participant (the L8 shape). */
    readonly row?: boolean
}

export interface PModel {
    readonly spec: PSpec
    connected: boolean
    hold: HoldState
    /** A departing node: a crossfade follower or an exiting presence. */
    departing: boolean
    /** The model's count of `move` calls on the live hold. */
    moves: number
    /** Mounted by the open commit: it has no presented box yet (§4.4). */
    fresh: boolean
    layoutKey: number
}

export interface World {
    readonly ctx: ContextId
    readonly ps: Map<string, PModel>
    capture: boolean
    mode: 'animate' | 'snap'
    reduced: boolean
    hidden: boolean
    scaled: boolean
    strict: boolean
    /** F5: a K2 rider or a K3 layoutId node was keyed; no take from then on. */
    keyedNoTake: boolean
    /** K3: a handoff has run (its crossfade may still run; the model does not know when it ends). */
    handedOff: boolean
    /** The F5 hang guards; off only for a finding's own row (`findings.ts`). */
    readonly guards: boolean
    /** A scale toggle the engine has not observed yet (no flush or frame since). */
    scaleUnseen: boolean
    /** K2: a rider's layout change is captured and not yet flushed (finding F5). */
    riderChange: boolean
    /** Names created so far (handoff, mount, enter). */
    serial: number
}

/** Each context's scene (design note §2 "Contexts"). */
export const SCENES: Readonly<Record<ContextId, readonly PSpec[]>> = {
    // flat siblings, timing motion
    K1: [
        { name: 'a', parent: null, w: 200, h: 40 },
        { name: 'b', parent: null, w: 200, h: 40, centred: true },
        { name: 'c', parent: null, w: 200, h: 40 },
    ],
    // nested parent and riders
    K2: [
        { name: 'P', parent: null, w: 320, h: 160 },
        { name: 'r1', parent: 'P', w: 120, h: 40 },
        { name: 'r2', parent: 'P', w: 120, h: 40, centred: true },
        { name: 's', parent: null, w: 200, h: 40 },
    ],
    // shared layoutId pair with a nested shared rider, spring motion
    K3: [
        {
            name: 'L0',
            parent: null,
            layoutId: 'card',
            presence: true,
            w: 240,
            h: 160,
            centred: true,
        },
        { name: 'L0p', parent: 'L0', layoutId: 'photo', w: 200, h: 120 },
        { name: 's', parent: null, w: 200, h: 40 },
    ],
    // presence and a retained layoutId handoff
    K4: [
        { name: 'a', parent: null, presence: true, w: 200, h: 40 },
        { name: 'x0', parent: null, layoutId: 'pill', w: 120, h: 40 },
        { name: 'b', parent: null, w: 200, h: 40 },
    ],
    // React (seq_react.test.tsx)
    K5: [
        // an AnimatePresence before the first participant in tree order (L8)
        { name: 'r0', parent: null, presence: true, row: true, w: 200, h: 40 },
        { name: 'a', parent: null, w: 200, h: 40 },
        { name: 'b', parent: null, w: 200, h: 40 },
        { name: 'x0', parent: null, layoutId: 'pill', w: 120, h: 40 },
    ],
    // React 18.3 hydrated (browser tier only)
    K6: [
        { name: 'a', parent: null, w: 200, h: 40 },
        { name: 'b', parent: null, w: 200, h: 40 },
    ],
}

/** The symbols each context generates (§11.3 pair matrix). */
export const ALPHABET: Readonly<Record<ContextId, readonly OpName[]>> = {
    K1: [
        'c.style',
        'c.class',
        'c.resize',
        'c.move',
        'c.centred',
        'capture',
        'f60',
        'f120',
        'jank',
        'take',
        'move',
        'release',
        'cancel',
        'scale',
        'reduced',
        'kill',
        'hidden',
        'key',
    ],
    K2: [
        'c.style',
        'c.class',
        'c.resize',
        'c.move',
        'c.centred',
        'capture',
        'f60',
        'f120',
        'jank',
        'take',
        'move',
        'release',
        'cancel',
        'reduced',
        'kill',
        'key',
    ],
    K3: [
        'c.style',
        'c.resize',
        'c.centred',
        'capture',
        'f60',
        'jank',
        'take',
        'move',
        'release',
        'cancel',
        'exit',
        'handoff',
        'reduced',
        'kill',
        'key',
    ],
    K4: [
        'c.style',
        'c.class',
        'c.move',
        'capture',
        'f60',
        'f120',
        'take',
        'release',
        'enter',
        'exit',
        'mount',
        'unmount',
        'reduced',
        'kill',
    ],
    K5: [
        'c.style',
        'c.class',
        'c.resize',
        'c.move',
        'f60',
        'jank',
        'take',
        'move',
        'release',
        'enter',
        'exit',
        'mount',
        'unmount',
        'strict',
        'reduced',
        'kill',
    ],
    K6: ['c.class', 'c.resize', 'f60', 'take', 'move', 'release', 'kill'],
}

/** The ops that run in a browser too (design note §2, "both"). */
export const GEOMETRIC: ReadonlySet<OpName> = new Set<OpName>([
    'c.class',
    'c.resize',
    'c.move',
    'c.centred',
    'f60',
    'f120',
    'jank',
    'take',
    'move',
    'release',
    'cancel',
    'exit',
    'handoff',
    'scroll.p',
    'scroll.u',
])

export function createWorld(ctx: ContextId, guards = true): World {
    const ps = new Map<string, PModel>()
    for (const spec of SCENES[ctx])
        ps.set(spec.name, {
            spec,
            connected: true,
            hold: 'none',
            departing: false,
            moves: 0,
            layoutKey: 0,
            fresh: false,
        })
    return {
        ctx,
        ps,
        capture: false,
        mode: 'animate',
        reduced: false,
        hidden: false,
        scaled: false,
        strict: false,
        riderChange: false,
        scaleUnseen: false,
        keyedNoTake: false,
        handedOff: false,
        guards,
        serial: 0,
    }
}

export function cloneWorld(world: World): World {
    const ps = new Map<string, PModel>()
    for (const [name, p] of world.ps) ps.set(name, { ...p })
    return { ...world, ps }
}

/** Live, non-departing participants. */
export function live(world: World): PModel[] {
    return [...world.ps.values()].filter(
        (p) => p.connected && !p.departing && !p.fresh && !p.spec.row
    )
}

function rows(world: World): PModel[] {
    return [...world.ps.values()].filter(
        (p) => p.connected && !p.departing && !p.fresh && p.spec.row
    )
}

function ancestors(world: World, p: PModel): PModel[] {
    const out: PModel[] = []
    for (
        let parent = p.spec.parent;
        parent !== null;
        parent = world.ps.get(parent)?.spec.parent ?? null
    ) {
        const q = world.ps.get(parent)
        if (q) out.push(q)
    }
    return out
}

export function heldAncestor(world: World, p: PModel): PModel | null {
    return ancestors(world, p).find((q) => q.hold === 'held') ?? null
}

/** A live hold or a landing (which may still run: the model keeps it live). */
const holding = (q: PModel) => q.hold === 'held' || q.hold === 'landing'

function heldRelative(world: World, p: PModel): boolean {
    if (ancestors(world, p).some(holding)) return true
    for (const q of world.ps.values())
        if (holding(q) && ancestors(world, q).includes(p)) return true
    return false
}

/** The current lead of a `layoutId`. */
export function leadOf(world: World, id: string): PModel | null {
    for (const p of world.ps.values())
        if (p.spec.layoutId === id && p.connected && !p.departing) return p
    return null
}

/** Children of `name` among live participants. */
export function childrenOf(world: World, name: string): PModel[] {
    return live(world).filter((p) => p.spec.parent === name)
}

/** The scene names an op may target in this state (empty: disabled). */
export function targets(world: World, op: OpName): string[] {
    const ps = live(world)
    const top = ps.filter((p) => p.spec.parent === null)
    switch (op) {
        case 'c.style':
            return ps.map((p) => p.spec.name)
        case 'key':
            return ps
                .filter((p) => !f5(world, p))
                .filter(
                    (p) =>
                        !(
                            keySensitive(world, p) &&
                            [...world.ps.values()].some(holding)
                        )
                )
                .map((p) => p.spec.name)
        case 'c.class':
        case 'c.move':
            return ps
                .filter((p) => world.ctx !== 'K3' || !p.spec.layoutId)
                .filter((p) => !f5(world, p))
                .map((p) => p.spec.name)
        case 'c.resize':
        case 'c.centred':
            return ps.filter((p) => !f5(world, p)).map((p) => p.spec.name)
        case 'take':
            // take needs supported geometry (§5.10): never under a scaled ancestor
            if (world.scaled) return []
            // finding F5: a hold over a captured rider change hangs the next frame
            if (world.guards && (world.riderChange || world.keyedNoTake))
                return []
            return ps
                .filter(
                    (p) =>
                        p.hold !== 'held' &&
                        !heldRelative(world, p) &&
                        !f5Take(world, p) &&
                        // a nested shared rider is driven through its parent
                        !(world.ctx === 'K3' && p.spec.parent !== null)
                )
                .map((p) => p.spec.name)
        case 'move':
        case 'release':
        case 'cancel':
            return ps.filter((p) => p.hold === 'held').map((p) => p.spec.name)
        case 'exit':
            if (world.ctx === 'K5') return rows(world).map((p) => p.spec.name)
            return top
                .filter((p) => p.spec.presence && p.hold !== 'held')
                .map((p) => p.spec.name)
        case 'handoff': {
            const lead = leadOf(world, 'card')
            return lead && !lead.fresh ? [lead.spec.name] : []
        }
        case 'unmount': {
            const lead = leadOf(world, 'pill')
            return lead && lead.hold === 'none' ? [lead.spec.name] : []
        }
        case 'mount':
            return leadOf(world, 'pill') ? [] : ['pill']
        case 'enter':
            if (world.ctx === 'K5') return rows(world).length < 3 ? ['+'] : []
            return top.filter((p) => p.spec.presence).length < 2 ? ['+'] : []
        case 'strict':
            return world.ctx === 'K5' ? ['+'] : []
        default:
            return ['-']
    }
}

/**
 * Finding F5 (engine hang, reported, not fixed here): in K2 a layout change of
 * a nested rider (r1, r2) flushed while any element is held or landing from a
 * release never returns from the next frame (scope.ts epochLayers walks a
 * frame-node parent chain that loops). A synchronous hang cannot be observed
 * in-process, so the model keeps the generator off that shape: no rider change
 * while a hold or a landing is live (the model does not know when a landing
 * ends, so after a release K2 changes only P and s), no take while a rider
 * change waits for its flush, no hold beside another hold or landing in K2
 * and K3 (row [take s, take r1, move r1, capture, flush, f60] hangs, and K3
 * rows with a held L0 and a landing s), and no
 * layout commit or key while a rider holds or lands (row [take r1, move r1,
 * f120, cancel r1, key r2, c.move P, flush, jank, capture, c.centred P,
 * flush, jank] hangs). A layoutKey change of a K2 rider or a K3 layoutId node
 * beside a hold or landing hangs as well (rows [key L0, c.resize L0, take s]
 * in K3; key r2 … take s … in K2): such a key waits for no hold, and after it
 * the model takes nothing.
 */
function f5(world: World, p: PModel): boolean {
    if (!world.guards || (world.ctx !== 'K2' && world.ctx !== 'K3'))
        return false
    for (const q of world.ps.values()) {
        if (!holding(q)) continue
        // a rider's hold or landing: no layout commit at all; any hold: no rider commit
        if (q.spec.parent !== null || p.spec.parent !== null) return true
    }
    return false
}

/** F5 (above): the nodes whose layoutKey change meets no hold. */
function keySensitive(world: World, p: PModel): boolean {
    if (!world.guards) return false
    if (world.ctx === 'K2') return p.spec.parent !== null
    // after a handoff any key may meet the crossfade (F4's shape hangs too)
    if (world.ctx === 'K3')
        return p.spec.layoutId !== undefined || world.handedOff
    return false
}

/**
 * F5 (above): in the nested scenes (K2, K3) a hold never runs beside another
 * hold or landing; concurrent holds stay covered by the flat scene K1.
 */
function f5Take(world: World, p: PModel): boolean {
    if (!world.guards || (world.ctx !== 'K2' && world.ctx !== 'K3'))
        return false
    for (const q of world.ps.values()) if (q !== p && holding(q)) return true
    return false
}

/** Whether an op may run bare (no capture): a held node's own in-place resize (§5.10). */
export function bareHeldResize(world: World, op: Op): boolean {
    if ((op[0] !== 'c.resize' && op[0] !== 'c.centred') || !op[1]) return false
    return world.ps.get(op[1])?.hold === 'held'
}

/**
 * Applies `op` to the model. Returns false (and leaves `world` unchanged in
 * meaning) when the op is not enabled: the repair pass drops it.
 */
export function step(world: World, op: Op): boolean {
    const [name, target] = op
    const p = target ? world.ps.get(target) : undefined
    const needsTarget = ![
        'capture',
        'flush',
        'reduced',
        'kill',
        'hidden',
        'scale',
    ]
        .concat([...FRAME_OPS])
        .includes(name)
    if (needsTarget) {
        const allowed = targets(world, name)
        if (!target || !allowed.includes(target)) return false
    }
    if (FRAME_OPS.has(name)) world.scaleUnseen = false
    switch (name) {
        case 'capture':
            if (world.capture) return false
            world.capture = true
            return true
        case 'flush':
            if (!world.capture) return false
            world.capture = false
            world.riderChange = false
            world.scaleUnseen = false
            for (const q of world.ps.values()) q.fresh = false
            return true
        case 'take':
            if (world.mode === 'snap') {
                p!.hold = 'invalidated'
                return true
            }
            // a new take catches a landing (the old handle is invalidated)
            p!.hold = 'held'
            p!.moves = 0
            return true
        case 'move':
            p!.moves += 1
            return true
        case 'release':
        case 'cancel':
            p!.hold = 'landing'
            return true
        case 'exit':
            p!.departing = true
            if (p!.hold !== 'none') p!.hold = 'invalidated'
            for (const child of childrenOf(world, p!.spec.name)) {
                child.departing = true
            }
            return true
        case 'handoff': {
            world.handedOff = true
            p!.departing = true
            if (p!.hold !== 'none') p!.hold = 'invalidated'
            for (const child of childrenOf(world, p!.spec.name))
                child.departing = true
            world.serial += 1
            const n = `L${world.serial}`
            const big = world.serial % 2 === 0
            add(world, {
                name: n,
                parent: null,
                layoutId: 'card',
                presence: true,
                w: big ? 240 : 120,
                h: big ? 160 : 80,
                centred: !big,
            })
            add(world, {
                name: `${n}p`,
                parent: n,
                layoutId: 'photo',
                w: big ? 200 : 100,
                h: big ? 120 : 60,
            })
            return true
        }
        case 'unmount':
            p!.connected = false
            p!.hold = p!.hold === 'none' ? 'none' : 'invalidated'
            return true
        case 'mount':
            world.serial += 1
            add(world, {
                name: `x${world.serial}`,
                parent: null,
                layoutId: 'pill',
                w: world.serial % 2 === 0 ? 120 : 160,
                h: 40,
            })
            return true
        case 'enter':
            world.serial += 1
            add(world, {
                name: `e${world.serial}`,
                parent: null,
                presence: true,
                row: world.ctx === 'K5',
                w: 200,
                h: 40,
            })
            return true
        case 'key':
            if (keySensitive(world, p!)) world.keyedNoTake = true
            p!.layoutKey += 1
            if (p!.hold !== 'none') p!.hold = 'invalidated'
            return true
        case 'kill':
            world.mode = world.mode === 'snap' ? 'animate' : 'snap'
            if (world.mode === 'snap')
                for (const q of world.ps.values())
                    if (q.hold !== 'none') q.hold = 'invalidated'
            return true
        case 'reduced':
            world.reduced = !world.reduced
            return true
        case 'hidden':
            world.hidden = !world.hidden
            return true
        case 'scale':
            // the engine sees the ancestor's transform at a flush or a frame:
            // undoing a toggle it never saw is not a state the contract names
            if (world.scaleUnseen) return false
            world.scaleUnseen = true
            world.scaled = !world.scaled
            if (world.scaled)
                for (const q of world.ps.values())
                    if (q.hold === 'held') q.hold = 'invalidated'
            return true
        case 'strict':
            world.strict = true
            return true
        case 'c.class':
        case 'c.move':
        case 'c.resize':
        case 'c.centred':
            if (
                (world.ctx === 'K2' || world.ctx === 'K3') &&
                p!.spec.parent !== null
            )
                world.riderChange = true
            return true
        default:
            return true
    }
}

function add(world: World, spec: PSpec): void {
    world.ps.set(spec.name, {
        spec,
        connected: true,
        hold: 'none',
        departing: false,
        moves: 0,
        layoutKey: 0,
        fresh: true,
    })
}

/**
 * The repair pass (design note §3): drops disabled ops, puts a capture before
 * every layout commit (a held node's own resize may stay bare) and a flush
 * before anything that is not a commit, and ends with no open capture. The
 * result is a contract-obeying sequence.
 */
export function normalize(
    ctx: ContextId,
    ops: readonly Op[],
    guards = true
): Op[] {
    const world = createWorld(ctx, guards)
    const out: Op[] = []
    const emit = (op: Op): boolean => {
        const ok = step(world, op)
        if (ok) out.push(op)
        return ok
    }
    for (const op of ops) {
        const [name] = op
        if (name === 'capture' || name === 'flush') {
            if (name === 'capture' && !world.capture) emit(op)
            if (name === 'flush' && world.capture) emit(op)
            continue
        }
        const layout = LAYOUT_OPS.has(name) || name === 'handoff'
        if (layout) {
            const probe = cloneWorld(world)
            if (!step(probe, op)) continue
            if (!world.capture && !bareHeldResize(world, op)) emit(['capture'])
            if (world.capture && bareHeldResize(world, op)) emit(['flush'])
            emit(op)
            continue
        }
        if (world.capture) emit(['flush'])
        emit(op)
    }
    if (world.capture) emit(['flush'])
    return out
}
