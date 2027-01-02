import { describe, expect, it, vi } from 'vitest'
import { ANCHOR_PROPERTY, RADIUS_PROPERTIES } from '../../dom'
import { DriveOutcome } from '../../drive_outcome'
import { IDENTITY_MAP } from '../../geometry'
import { HeldSize } from '../../held_size'
import { IDENTITY_MATRIX } from '../../scope/constants'
import {
    FrameStepper,
    hasLiveResiduals,
} from '../../scope/execution/frame_stepper'
import type {
    Drive,
    DriveHold,
    FrameNode,
    Geometry,
    Ghost,
    Participant,
    Timeline,
} from '../../scope/model'
import { type SolveNode, solve, type Track, ZERO_VELOCITY } from '../../solve'

const geometry: Geometry = {
    a: { x: 0, y: 0, w: 100, h: 50 },
    box: { x: 0, y: 0, w: 100, h: 50 },
    ox: 50,
    oy: 25,
    fx: 0.5,
    fy: 0.5,
    inner: IDENTITY_MAP,
    rest: IDENTITY_MAP,
    authored: { tx: 0, ty: 0, sx: 1, sy: 1 },
    matrix: IDENTITY_MATRIX,
    radius: null,
    radiusSource: null,
    unsupported: null,
}
const track: Track = {
    b: [30, 25, 100, 50],
    a: [50, 25, 100, 50],
    seed: [0, 0, 0, 0],
    delay: 0,
    fx: 0.5,
    fy: 0.5,
    law: {
        kind: 'timing',
        duration: 2,
        curve: { value: (t) => t, slope: () => 1, slope0: 1 },
    },
    anchor: null,
    moving: false,
}

function drive(kind: Drive['kind'] = 'track'): Drive {
    return {
        kind,
        track: kind === 'track' ? track : null,
        target: geometry.a,
        elapsed: 0,
        origin: null,
        timeline: null,
        fade: null,
        lead: null,
        radiusBlend: null,
        frozen: null,
        authored: { tx: 3, ty: -4, sx: 2, sy: 1.5 },
        saved: new Map([[ANCHOR_PROPERTY, ['auto', '']]]),
        written: new Map(),
        release: null,
    } as unknown as Drive
}

function node(d: Drive | null = drive(), parent = -1): FrameNode {
    const p = {
        element: {} as HTMLElement,
        drive: d,
        hold: null,
        ride: null,
        geometry,
        removed: false,
    } as Participant
    return {
        p,
        parent,
        geometry,
        ancestry: new Map(),
        solveNode: null,
        solved: null,
    }
}

function hold(
    owner: Participant,
    state: DriveHold['state'] = 'released',
    riders: Participant[] = []
): DriveHold {
    const h = {
        owner,
        state,
        outcome: new DriveOutcome(),
        size: new HeldSize({
            track: null,
            elapsed: 0,
            origin: null,
            w: 100,
            h: 50,
            vw: 0,
            vh: 0,
            targetW: 100,
            targetH: 50,
        }),
        releaseTrack: null,
        releaseElapsed: 0,
        releaseOrigin: null,
        releaseDrawn: false,
        lastDrawn: null,
        paintedBox: null,
        painted: false,
        invalidReason: null,
        rides: new Set(riders),
    } as unknown as DriveHold
    owner.hold = h
    for (const rider of riders) rider.ride = h
    return h
}

function solveInput(n: FrameNode): SolveNode {
    const d = n.p.drive
    const g = n.geometry
    return {
        parent: n.parent,
        a: g.a,
        box: g.box,
        ox: g.ox,
        oy: g.oy,
        fx: g.fx,
        fy: g.fy,
        inner: g.inner,
        track: d?.track ?? null,
        elapsed: d?.elapsed ?? 0,
        follow: -1,
        fade: d?.fade ?? null,
        radius: g.radius,
    }
}

function fixture(initial: FrameNode[] = []) {
    let nodes = initial
    let deferring = false
    const events: string[] = []
    const holding = new Set<Participant>()
    const frame = {
        get nodes() {
            return nodes
        },
        get holding() {
            return holding
        },
        get tracks() {
            return nodes.filter((n) => n.p.drive?.kind === 'track').length
        },
        clearKeyRestored: vi.fn(() => {
            events.push('clear keys')
        }),
        advanceTick: vi.fn(() => {
            events.push('tick')
        }),
        solveNodes: vi.fn((at: readonly FrameNode[]) => {
            events.push('solve')
            return at.map(solveInput)
        }),
        release: vi.fn((p: Participant) => {
            events.push('release hold')
            holding.delete(p)
        }),
        prune: vi.fn(() => {
            events.push('prune')
        }),
        ancestorAnimates: vi.fn((_p: Participant) => false),
    }
    const settling = {
        settle: vi.fn((p: Participant) => {
            events.push('settle')
            p.drive = null
        }),
        invalidateHold: vi.fn((p: Participant) => {
            events.push('invalidate')
            if (p.hold) {
                p.hold.state = 'invalidated'
                p.hold.outcome.settle('invalidated')
            }
            frame.release(p)
            p.hold = null
        }),
    }
    const fades = {
        endFade: vi.fn((p: Participant) => {
            events.push('end fade')
            const d = p.drive!
            if (d.fade?.role === 'lead') d.fade = null
            else if (d.fade) {
                d.fade.finished = true
                d.release?.()
                d.release = null
            }
        }),
    }
    const writes = {
        writeValue: vi.fn(
            (
                _element: HTMLElement,
                _d: Drive,
                property: string,
                _value: string
            ) => {
                events.push(`write:${property}`)
            }
        ),
        commit: vi.fn(() => {
            events.push('commit')
        }),
    }
    const diagnostics = {
        diagnose: vi.fn(() => {
            events.push('diagnose')
        }),
    }
    const warn = vi.fn(() => {
        events.push('warn')
    })
    const stats = { tracks: -1 }
    const clock = {
        now: vi.fn(() => 42),
        startDelta: vi.fn((origin: number) => origin / 8),
    }
    const realizer = {
        stop: vi.fn(() => {
            events.push('stop')
        }),
    }
    const runs = {
        get deferring() {
            return deferring
        },
    }
    const stepper = new FrameStepper({
        frame,
        settling,
        fades,
        writes,
        promotion: { write: vi.fn() },
        diagnostics,
        warn,
        stats,
        clock,
        realizer,
        runs,
    })
    return {
        stepper,
        frame,
        settling,
        fades,
        writes,
        diagnostics,
        warn,
        stats,
        clock,
        realizer,
        events,
        holding,
        replace(next: FrameNode[]) {
            nodes = next
        },
        defer() {
            deferring = true
        },
    }
}

describe('scope/frame_stepper', () => {
    it('writes the current pose in ownership order without advancing a t=0 solve', () => {
        const n = node()
        const d = n.p.drive!
        d.origin = 4
        d.fade = {
            role: 'lead',
            from: 0.25,
            elapsed: 0,
            origin: 2,
            law: track.law,
        }
        n.geometry = { ...geometry, radius: [1, 2, 3, 4, 5, 6, 7, 8] }
        const f = fixture([n])
        expect(f.stepper.step(null)).toBe(true)
        expect(f.writes.writeValue.mock.calls).toEqual([
            [n.p.element, d, ANCHOR_PROPERTY, 'none'],
            [n.p.element, d, 'translate', '-17px -4px'],
            [n.p.element, d, 'scale', '2 1.5'],
            [n.p.element, d, 'opacity', '0.25'],
            ...RADIUS_PROPERTIES.map((property, i) => [
                n.p.element,
                d,
                property,
                `${i * 2 + 1}px ${i * 2 + 2}px`,
            ]),
        ])
        expect(d.origin).toBe(4)
        expect(d.elapsed).toBe(0)
        expect(d.fade.origin).toBe(2)
        expect(f.clock.startDelta).not.toHaveBeenCalled()
        expect(f.frame.clearKeyRestored).not.toHaveBeenCalled()
        expect(f.frame.advanceTick).not.toHaveBeenCalled()
        expect(f.stats.tracks).toBe(1)
        const solved = n.solved
        f.stepper.step(0.25)
        expect(n.solved).toBe(solved)
        expect(d.elapsed).toBe(0.5)
        expect(d.fade.elapsed).toBe(0.25)
        expect(d.origin).toBeNull()
        expect(d.fade.origin).toBeNull()
        f.stepper.step(0.25)
        expect(d.elapsed).toBe(0.75)
        expect(d.fade.elapsed).toBe(0.5)
        expect(f.clock.startDelta.mock.calls).toEqual([[4], [2]])
    })

    it('advances size, release and shared ghost clocks before sampling and solving, copying the painted hold box', () => {
        const n = node()
        const q = node()
        const h = hold(q.p)
        q.p.drive!.track = null
        h.size.continueAlong(
            { ...track, b: [50, 25, 120, 50], a: [50, 25, 130, 50] },
            3,
            130,
            50
        )
        h.releaseTrack = track
        h.releaseOrigin = 4
        const ghost: Ghost = {
            nodes: [solveInput(n)],
            timelines: [null],
            elapsed: [0],
            origins: [5],
            solved: null,
        }
        const timeline: Timeline = {
            ghost,
            at: 0,
            ox: 50,
            oy: 25,
            deps: [0],
            done: false,
        }
        n.p.drive!.timeline = timeline
        q.p.drive!.timeline = timeline
        const f = fixture([n, q])
        f.holding.add(q.p)
        const sample = vi.spyOn(h.size, 'sample')
        f.frame.solveNodes.mockImplementation((at) => {
            expect(h.size.elapsed).toBe(0.375)
            expect(h.releaseElapsed).toBe(0.5)
            expect(ghost.elapsed).toEqual([0.625])
            expect(sample).toHaveBeenCalledTimes(1)
            expect(f.frame.advanceTick).toHaveBeenCalledTimes(1)
            return at.map(solveInput)
        })
        expect(f.stepper.step(0.25)).toBe(true)
        expect(f.clock.startDelta.mock.calls).toEqual([[3], [4], [5]])
        expect(f.events.slice(0, 2)).toEqual(['clear keys', 'tick'])
        expect(h.size.origin).toBeNull()
        expect(h.releaseOrigin).toBeNull()
        expect(ghost.origins).toEqual([null])
        expect(h.painted).toBe(true)
        expect(h.releaseDrawn).toBe(true)
        expect(h.lastDrawn).toEqual(q.solved!.drawn)
        expect(h.lastDrawn).not.toBe(q.solved!.drawn)
        expect(h.paintedBox).toBe(h.lastDrawn)
        expect(h.lastHX).toBe(0)
        expect(h.lastHY).toBe(0)
    })

    it('warns and invalidates before solving the live frame after a diagnostic callback replaces it', () => {
        const n = node()
        const h = hold(n.p, 'invalidated')
        h.invalidReason = 'unsupported'
        const replacement = [node()]
        const f = fixture([n])
        f.holding.add(n.p)
        f.diagnostics.diagnose.mockImplementation(() => {
            f.events.push('diagnose')
            f.replace(replacement)
        })
        expect(f.stepper.step(null)).toBe(true)
        expect(f.events.slice(0, 5)).toEqual([
            'warn',
            'diagnose',
            'invalidate',
            'release hold',
            'settle',
        ])
        expect(f.warn).toHaveBeenCalledExactlyOnceWith(
            'ANI_DEV_DRIVE_HOLD_UNSUPPORTED',
            n.p.element,
            expect.any(String)
        )
        expect(f.diagnostics.diagnose).toHaveBeenCalledExactlyOnceWith(
            'unsupported-geometry',
            'snap',
            { element: n.p.element, reason: 'unsupported' }
        )
        expect(f.frame.solveNodes.mock.calls[0]![0]).toBe(replacement)
        expect(f.holding.size).toBe(0)
    })

    it('finishes the owner before its riders, resting only a rider under a still-animating ancestor', async () => {
        const n = node()
        const rider = node()
        const h = hold(n.p, 'cancelled', [rider.p])
        h.releaseTrack = track
        const d = rider.p.drive!
        const f = fixture([n, rider])
        f.holding.add(n.p)
        f.frame.ancestorAnimates.mockImplementation((p) => {
            expect(h.outcome.settled).toBe(true)
            expect(n.p.hold).toBeNull()
            expect(h.releaseTrack).toBeNull()
            if (p === rider.p) {
                expect(n.p.drive).toBeNull()
                expect(rider.p.ride).toBeNull()
                return true
            }
            return false
        })
        f.stepper.finishHold(h, 'ended')
        expect(await h.outcome.completion()).toBe('ended')
        expect(f.settling.settle.mock.calls).toEqual([[n.p]])
        expect(d).toMatchObject({
            kind: 'static',
            track: null,
            timeline: null,
            target: geometry.a,
            elapsed: 0,
            origin: 42,
        })
        expect(h.rides.size).toBe(0)
        expect(f.holding.size).toBe(0)
        expect(f.events).toEqual(['release hold', 'settle', 'prune', 'commit'])
        expect(f.realizer.stop).not.toHaveBeenCalled()
        expect(f.stats.tracks).toBe(0)
    })

    it('stops on a pruned held-only frame and consults the live deferral state before committing', () => {
        const n = node()
        const h = hold(n.p)
        const f = fixture([n, node()])
        f.holding.add(n.p)
        f.frame.prune.mockImplementation(() => {
            f.events.push('prune')
            f.replace([node(drive('held'))])
            f.defer()
        })
        f.stepper.finishHold(h, 'ended')
        expect(f.events).toEqual(['release hold', 'settle', 'prune', 'stop'])
        expect(f.writes.commit).not.toHaveBeenCalled()
        expect(f.stats.tracks).toBe(0)
    })

    it('does not finish a landing until the independent residual track or fade ends', () => {
        const n = node(drive('static'))
        const rider = node()
        const h = hold(n.p, 'released', [rider.p])
        const f = fixture([n, rider])
        f.holding.add(n.p)
        expect(hasLiveResiduals(h)).toBe(true)
        expect(f.stepper.step(null)).toBe(true)
        expect(h.outcome.settled).toBe(false)
        const d = rider.p.drive!
        d.elapsed = 2
        d.fade = {
            role: 'lead',
            from: 0,
            elapsed: 1,
            origin: null,
            law: track.law,
        }
        expect(hasLiveResiduals(h)).toBe(true)
        d.fade.elapsed = 2
        expect(hasLiveResiduals(h)).toBe(false)
        expect(f.stepper.step(null)).toBe(false)
        expect(h.outcome.settled).toBe(true)
        expect(n.p.hold).toBeNull()
    })

    it('keeps a held origin live, normalizes size without painting, and rests an ended unanchored rider', () => {
        const n = node(drive('static'))
        const rider = node()
        const h = hold(n.p, 'held', [rider.p])
        h.size.w = 100.25
        const paintedBox = { x: 9, y: 8, w: 100, h: 50 }
        h.paintedBox = paintedBox
        const d = rider.p.drive!
        d.elapsed = 2
        const f = fixture([n, rider])
        f.holding.add(n.p)
        expect(f.stepper.step(null)).toBe(true)
        expect(h.size.w).toBe(100)
        expect(h.paintedBox).toBe(paintedBox)
        expect(h.painted).toBe(false)
        expect(h.outcome.settled).toBe(false)
        expect(d).toMatchObject({
            kind: 'static',
            track: null,
            timeline: null,
            target: null,
        })
        expect(rider.p.ride).toBe(h)
        expect(f.settling.settle).not.toHaveBeenCalled()
        expect(f.writes.writeValue.mock.calls.map((call) => call[0])).toContain(
            rider.p.element
        )
    })

    it('finishes a lead fade before writing its remaining pose without unowned opacity or anchoring', () => {
        const n = node()
        const d = n.p.drive!
        d.saved.clear()
        d.fade = {
            role: 'lead',
            from: 0,
            elapsed: 2,
            origin: null,
            law: track.law,
        }
        const f = fixture([n])
        expect(f.stepper.step(null)).toBe(true)
        expect(f.events).toEqual([
            'solve',
            'end fade',
            'write:translate',
            'write:scale',
        ])
        expect(d.fade).toBeNull()
    })

    it('reads the live drive after ending a lead fade that replaced it', () => {
        const n = node()
        n.p.drive!.fade = {
            role: 'lead',
            from: 0,
            elapsed: 2,
            origin: null,
            law: track.law,
        }
        const replacement = drive('held')
        const f = fixture([n])
        f.fades.endFade.mockImplementation((p) => {
            f.events.push('end fade')
            p.drive = replacement
        })
        expect(f.stepper.step(null)).toBe(false)
        expect(n.p.drive).toBe(replacement)
        expect(f.writes.writeValue).not.toHaveBeenCalled()
    })

    it('freezes the last drawn follower box and ends its fade before solving when the lead left', () => {
        const d = drive('follow')
        const n = node(d)
        d.lead = node().p
        d.lead.removed = true
        d.fade = {
            role: 'follower',
            from: 1,
            elapsed: 1,
            origin: null,
            law: track.law,
        }
        const release = vi.fn()
        d.release = release
        n.solved = solve([{ ...solveInput(n), track, elapsed: 1 }])[0]!
        const drawn = n.solved.drawn
        const f = fixture([n])
        expect(f.stepper.step(null)).toBe(false)
        expect(f.events).toEqual(['end fade', 'solve'])
        expect(d.kind).toBe('held')
        expect(d.frozen?.box).toEqual(drawn)
        expect(d.frozen?.box).not.toBe(drawn)
        expect(d.frozen?.velocity).toBe(ZERO_VELOCITY)
        expect(release).toHaveBeenCalledTimes(1)
        expect(d.release).toBeNull()
    })

    it('draws the subtree of a finished follower without settling it or keeping the clock', () => {
        const d = drive('follow')
        const parent = node(d)
        const child = node(drive('static'), 0)
        d.lead = node().p
        d.fade = {
            role: 'follower',
            from: 1,
            elapsed: 2,
            origin: null,
            law: track.law,
        }
        const f = fixture([parent, child])
        expect(f.stepper.step(null)).toBe(false)
        expect(f.writes.writeValue.mock.calls.map((call) => call[0])).toContain(
            child.p.element
        )
        expect(f.settling.settle).not.toHaveBeenCalled()
    })

    it('does not land an otherwise finished hold while its ancestor animates', () => {
        const parent = node()
        const n = node(drive('static'), 0)
        const h = hold(n.p)
        const f = fixture([parent, n])
        f.holding.add(n.p)
        expect(f.stepper.step(null)).toBe(true)
        expect(h.outcome.settled).toBe(false)
        parent.p.drive!.elapsed = 2
        expect(f.stepper.step(null)).toBe(false)
        expect(h.outcome.settled).toBe(true)
    })

    it('lands when its time is up, also a hundredth of a pixel beside a place measured anew', async () => {
        const a = { ...geometry.a, x: 0.0108, y: -0.0103, w: 100.012 }
        const n = { ...node(), geometry: { ...geometry, a } }
        const h = hold(n.p)
        h.releaseTrack = track
        const f = fixture([n])
        f.holding.add(n.p)
        expect(f.stepper.step(1.9)).toBe(true)
        expect(h.outcome.settled).toBe(false)
        n.p.drive!.elapsed = 1.9
        expect(f.stepper.step(0.2)).toBe(false)
        expect(await h.outcome.completion()).toBe('ended')
        expect(f.holding.size).toBe(0)
    })

    it('queues a finished follower pose before ending its fade without keeping the clock', () => {
        const d = drive('follow')
        const n = node(d)
        d.lead = node().p
        d.fade = {
            role: 'follower',
            from: 1,
            elapsed: 2,
            origin: null,
            law: track.law,
        }
        const f = fixture([n])
        expect(f.stepper.step(null)).toBe(false)
        expect(f.events).toEqual([
            'solve',
            'write:overflow-anchor',
            'write:translate',
            'write:scale',
            'write:opacity',
            'end fade',
        ])
        expect(f.fades.endFade).toHaveBeenCalledExactlyOnceWith(n.p)
        expect(d.kind).toBe('follow')
        expect(f.settling.settle).not.toHaveBeenCalled()
    })

    it('keeps its own node flags when a settle callback re-enters the step', () => {
        const settled = node(drive('static'))
        const moving = node()
        const f = fixture([moving, node()])
        // a first step grows the buffer the later steps reuse
        expect(f.stepper.step(null)).toBe(true)
        f.replace([settled, moving])
        const done: Participant[] = []
        let reentered = false
        f.settling.settle.mockImplementation((p: Participant) => {
            done.push(p)
            p.drive = null
            if (reentered) return
            reentered = true
            // a callback that flushes another frame of the scope synchronously:
            // its two nodes rest, so a shared flag buffer would read the
            // outer frame's moving node as resting too
            f.replace([node(drive('static')), node(drive('static'))])
            f.stepper.step(null)
        })
        expect(f.stepper.step(null)).toBe(true)
        expect(done).not.toContain(moving.p)
        expect(done).toHaveLength(3)
        expect(moving.p.drive).not.toBeNull()
    })

    it('keeps its own solved records when a settle callback re-enters the step', () => {
        // the pose the outer step writes for its moving node, read from the
        // records it solved, with and without a re-entered step in between
        const translateOf = (reenter: boolean): string | undefined => {
            const settled = node(drive('static'))
            const moving = node()
            const f = fixture([moving, node()])
            expect(f.stepper.step(null)).toBe(true)
            f.replace([settled, moving])
            let reentered = false
            f.settling.settle.mockImplementation((p: Participant) => {
                p.drive = null
                if (!reenter || reentered) return
                reentered = true
                // a frame of other nodes at rest: shared record storage would
                // hand the outer step their records for its own nodes
                f.replace([node(drive('static')), node(drive('static'))])
                f.stepper.step(null)
            })
            f.writes.writeValue.mockClear()
            expect(f.stepper.step(null)).toBe(true)
            const write = f.writes.writeValue.mock.calls.find(
                ([element, , property]) =>
                    element === moving.p.element && property === 'translate'
            )
            return write?.[3]
        }
        const alone = translateOf(false)
        expect(alone).toBeDefined()
        expect(translateOf(true)).toBe(alone)
    })
})
