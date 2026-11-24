import { DEV } from '../env'
import type { Pose } from '../geometry'
import type { Matrix, Participant } from './model'

/** One ordinary frame, seconds: a continuation shorter than this re-plans under the full motion. */
const ONE_FRAME_S = 1 / 60
const DEFAULT_THRESHOLD = 1
const DEFAULT_MAX_NODES = 300
/** The share of `maxNodes` from which a flush's movers warn about headroom (§9.1). */
const MOVER_HEADROOM = 0.8
const DEFAULT_MAX_PARTICIPANTS = 2000
const DEFAULT_RETAIN = 1
const MIN_SCALE = 1 / 50
const MAX_SCALE = 50
/** The maximum depth of a shadow-root walk. */
const MAX_SHADOW_DEPTH = 1000
/** Why a node fails the support check (§4.2). */
const UNOWNED_MAP = DEV
    ? 'a map the engine does not own (a scaled, rotated or skewed ancestor that is not a participant, 3D, or CSS zoom)'
    : 'unsupported'
const IDENTITY_POSE: Pose = { tx: 0, ty: 0, sx: 1, sy: 1 }
/** The origin channels' landing/settle tolerance, in px. */
const HOLD_ORIGIN_TOL = 0.01
/** A track that has written nothing yet (development checks). */
const NO_WRITES: ReadonlyMap<string, string> = new Map()
const IDENTITY_MATRIX: Matrix = { a: 1, d: 1, e: 0, f: 0 }
const NO_ANCESTRY: ReadonlyMap<Participant, Matrix> = new Map()
const NO_FLAT: ReadonlyMap<Participant, Participant['treeFlat']> = new Map()
const NO_WANTED: readonly boolean[] = []

export {
    DEFAULT_MAX_NODES,
    DEFAULT_MAX_PARTICIPANTS,
    DEFAULT_RETAIN,
    DEFAULT_THRESHOLD,
    HOLD_ORIGIN_TOL,
    IDENTITY_MATRIX,
    IDENTITY_POSE,
    MAX_SCALE,
    MAX_SHADOW_DEPTH,
    MIN_SCALE,
    MOVER_HEADROOM,
    NO_ANCESTRY,
    NO_FLAT,
    NO_WANTED,
    NO_WRITES,
    ONE_FRAME_S,
    UNOWNED_MAP,
}
