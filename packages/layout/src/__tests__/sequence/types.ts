/**
 * Model-based sequence testing (ARCHITECTURE §11.3, P2 task 2.A): the shared
 * vocabulary of the model, the generator, the executors and the invariants.
 * Test-only and vitest-free, so the browser harness bundles the same code.
 */

export interface Box {
    x: number
    y: number
    w: number
    h: number
}

/** The op alphabet (§11.3 "Sequence alphabet"). */
export type OpName =
    | 'c.style'
    | 'c.class'
    | 'c.resize'
    | 'c.move'
    | 'c.centred'
    | 'c.bare'
    | 'capture'
    | 'flush'
    | 'f60'
    | 'f120'
    | 'jank'
    | 'take'
    | 'move'
    | 'release'
    | 'cancel'
    | 'enter'
    | 'exit'
    | 'mount'
    | 'unmount'
    | 'handoff'
    | 'strict'
    | 'scroll.p'
    | 'scroll.u'
    | 'scale'
    | 'reduced'
    | 'kill'
    | 'hidden'
    | 'key'

/** One op: its name, its target participant (by scene name), its argument. */
export type Op = readonly [OpName, string?, number?]

export type ContextId = 'K1' | 'K2' | 'K3' | 'K4' | 'K5' | 'K6'

/** The participant state product (logic W1, design note §1). */
export type Reg = 'unregistered' | 'uncaptured' | 'captured'
export type MotionState =
    | 'rest'
    | 'track'
    | 'kept'
    | 'lead'
    | 'follower'
    | 'frozen'
export type HoldState = 'none' | 'held' | 'landing' | 'invalidated'
export type PresenceState =
    | 'none'
    | 'entering'
    | 'present'
    | 'exiting'
    | 'removed'
export type IdentityState = 'none' | 'lead' | 'follower' | 'pending'
export type AncestryState =
    | 'root'
    | 'rider-of-moving'
    | 'rider-of-held'
    | 'held-with-riders'

export interface Violation {
    /** `I1` … `I9`, `I7b`. */
    readonly invariant: string
    /** The scene name of the participant (or `-`). */
    readonly subject: string
    /** Index of the op after which it was observed. */
    readonly at: number
    readonly detail: string
}

export interface SequenceResult {
    readonly violations: readonly Violation[]
    /** Hash of the whole observation log (I9). */
    readonly hash: string
    readonly frames: number
}

/** Release velocities, px/s (design note §2). */
export const RELEASE_V: readonly { x: number; y: number }[] = [
    { x: 0, y: 0 },
    { x: 200, y: -100 },
    { x: 2000, y: 1000 },
]

/** Frame lengths, ms. */
export const FRAME_MS: Readonly<Record<'f60' | 'f120' | 'jank', number>> = {
    f60: 1000 / 60,
    f120: 1000 / 120,
    jank: 120,
}

/** Ops that change layout and so need a capture before them (the trigger contract). */
export const LAYOUT_OPS: ReadonlySet<OpName> = new Set<OpName>([
    'c.class',
    'c.resize',
    'c.move',
    'c.centred',
    'enter',
    'exit',
    'mount',
    'unmount',
    'handoff',
    'scale',
])

export const FRAME_OPS: ReadonlySet<OpName> = new Set<OpName>([
    'f60',
    'f120',
    'jank',
])
