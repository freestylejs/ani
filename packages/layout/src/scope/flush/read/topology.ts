import { presenceOf } from '../../../presence_link'
import type { Capture, EngineState, FrameNode, Participant } from '../../model'
import { isLiveHold } from '../../track_math'
import type { FlushEntry } from '../pass'

/** Whether `p` was registered when `capture` was taken, or given a B by it since. */
export function registeredIn(capture: Capture, p: Participant): boolean {
    return p.order <= capture.registeredThrough || capture.added.has(p)
}

/** Classify capture validity and snapshot the previous participant and frame state. */
export function readTopology(
    entry: Pick<FlushEntry, 'scratch' | 'topology' | 'fresh'>,
    frame: { readonly nodes: readonly FrameNode[]; engineState(): EngineState }
) {
    const { list, parents } = entry.topology
    const { fresh } = entry
    const hasChild = entry.scratch.hasChild
    hasChild.length = list.length
    hasChild.fill(false)
    /** Some drive in the participant's own subtree: it may be drawn/counter-projected. */
    const subtreeDriven = entry.scratch.subtreeDriven
    subtreeDriven.length = 0
    for (const p of list) subtreeDriven.push(p.drive !== null)
    for (let i = list.length - 1; i >= 0; i--) {
        const parent = parents[i]!
        if (parent < 0) continue
        hasChild[parent] = true
        if (subtreeDriven[i]) subtreeDriven[parent] = true
    }
    /**
     * Per node, no valid B (§4.4): no fresh capture, or a fresh capture
     * without its B (it was disconnected at capture, or an owned
     * declaration was replaced by the author), and its participant
     * subtree. Such a node follows the §4.4 table; the rest of the flush
     * plans normally.
     */
    const unmeasured = entry.scratch.unmeasured
    unmeasured.length = 0
    const beforeRects = entry.scratch.beforeRects
    beforeRects.length = 0
    let anyHold = false
    let anyRide = false
    let anyDrive = false
    let stale = false
    for (let i = 0; i < list.length; i++) {
        const p = list[i]!
        if (isLiveHold(p.hold)) anyHold = true
        if (p.ride !== null) anyRide = true
        if (p.drive !== null) anyDrive = true
        const parent = parents[i]!
        const b = fresh?.rects.get(p) ?? null
        const un =
            !fresh ||
            (parent >= 0 && unmeasured[parent]!) ||
            (registeredIn(fresh, p)
                ? !p.keyChanged && b === null
                : // a participant that mounts under a presence enter is animated
                  // by that enter; layout has no B and must not add a stale report
                  presenceOf(p.element) === undefined)
        unmeasured.push(un)
        if (un) stale = true
        beforeRects.push(p.keyChanged || un ? null : b)
    }
    if (stale) {
        // each node's A, geometry and participant parent at its previous
        // flush, before this one replaces them
        const { lastBoxes, lastGeometry, lastParent } = entry.scratch
        for (let i = 0; i < list.length; i++) {
            const p = list[i]!
            lastBoxes[i] = p.lastBox
            lastGeometry[i] = p.geometry
            lastParent[i] = p.parent
        }
        lastBoxes.length = list.length
        lastGeometry.length = list.length
        lastParent.length = list.length
    }

    // the engine's own state at t_k: the fresh capture's, or now when there
    // is none (its last writes describe the presented frame either way)
    const engine = fresh?.engine ?? frame.engineState()
    /** Each frame node as its running track was planned. */
    const frozen = new Map<Participant, FrameNode>()
    if (frame.nodes.length > 0)
        for (const node of frame.nodes) frozen.set(node.p, node)
    return { anyHold, anyRide, anyDrive, stale, engine, frozen }
}
