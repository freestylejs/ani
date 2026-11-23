import { describe, expect, it } from 'vitest'
import { IDENTITY_MAP } from '../../geometry'
import type {
    Drive,
    DriveFade,
    Geometry,
    Ghost,
    Participant,
    Timeline,
} from '../../scope/model'
import {
    aboutNewOrigin,
    collectGhosts,
    currentFadeOpacity,
    deleteRemoved,
    epochLayers,
    fadeEnded,
    fadeLatched,
    innerOf,
    innerPose,
    isIdentityMap,
    isLiveHold,
    keptGeometry,
    ownLive,
    rebased,
    runs,
    sameMatrix,
    secondComponent,
    timelineEnded,
    timelinePose,
    timelineRemaining,
    translated,
    writtenPose,
} from '../../scope/track_math'
import type { SolveNode, Track, TrackLaw } from '../../solve'

const law: TrackLaw = {
    kind: 'timing',
    duration: 2,
    curve: {
        value: (tau) => Math.min(1, Math.max(0, tau)),
        slope: () => 1,
        slope0: 1,
    },
}

const track: Track = {
    b: [10, 20, 30, 40],
    a: [50, 70, 60, 80],
    seed: [1, 2, 3, 4],
    fx: 0.5,
    fy: 0.25,
    delay: 0,
    law,
    anchor: null,
    moving: false,
}

const identityGeometry: Geometry = {
    a: { x: 0, y: 0, w: 100, h: 50 },
    box: { x: 0, y: 0, w: 100, h: 50 },
    ox: 50,
    oy: 25,
    inner: IDENTITY_MAP,
    rest: IDENTITY_MAP,
    fx: 0.5,
    fy: 0.5,
    authored: { tx: 0, ty: 0, sx: 1, sy: 1 },
    radius: null,
    radiusSource: null,
    matrix: { a: 1, d: 1, e: 0, f: 0 },
    unsupported: null,
}

const nextGeometry: Geometry = {
    ...identityGeometry,
    a: { x: 10, y: 20, w: 200, h: 100 },
    box: { x: 10, y: 20, w: 200, h: 100 },
    ox: 110,
    oy: 70,
}

const solveNode: SolveNode = {
    parent: -1,
    a: { x: 50, y: 70, w: 60, h: 80 },
    box: { x: 50, y: 70, w: 60, h: 80 },
    ox: 80,
    oy: 90,
    inner: IDENTITY_MAP,
    track,
    elapsed: 0.5,
    follow: -1,
    fade: null,
    radius: null,
}

function timelineFixture(): Timeline {
    const ghost: Ghost = {
        nodes: [solveNode],
        timelines: [null],
        elapsed: [0.5],
        origins: [null],
        solved: null,
    }
    return {
        ghost,
        at: 0,
        ox: 80,
        oy: 90,
        deps: [0],
        done: false,
    }
}

describe('scope/track_math base goldens', () => {
    it('deletes removed participants and compares matrix/identity maps', () => {
        const keep = { removed: false } as Participant
        const drop = { removed: true } as Participant
        const keyed = new Map<Participant, number>([
            [keep, 1],
            [drop, 2],
        ])

        deleteRemoved(keyed)

        expect({
            size: keyed.size,
            kept: keyed.has(keep),
            dropped: keyed.has(drop),
        }).toEqual({ size: 1, kept: true, dropped: false })
        expect(
            sameMatrix(
                { a: 1.5, d: 0.5, e: 4, f: -2 },
                { a: 1.5, d: 0.5, e: 4, f: -2 }
            )
        ).toBe(true)
        expect(
            sameMatrix(
                { a: 1.5, d: 0.5, e: 4, f: -2 },
                { a: 1.5, d: 0.5, e: 4, f: 9 }
            )
        ).toBe(false)
        expect(isIdentityMap(IDENTITY_MAP)).toBe(true)
        expect(
            isIdentityMap({
                x: { k: 1, b: 0 },
                y: { k: 1, b: 0 },
            })
        ).toBe(true)
        expect(
            isIdentityMap({
                x: { k: 2, b: 0 },
                y: { k: 1, b: 0 },
            })
        ).toBe(false)
    })

    it('computes inner pose/map at the base golden values', () => {
        const authored = { tx: 2, ty: 3, sx: 2, sy: 3 }
        const matrix = { a: 1.5, d: 0.5, e: 4, f: -2 }

        expect(innerPose(authored, matrix)).toEqual({
            tx: 10,
            ty: -3,
            sx: 3,
            sy: 1.5,
        })
        expect(innerOf(authored, matrix, 10, 20)).toEqual({
            x: { k: 3, b: -10 },
            y: { k: 1.5, b: -13 },
        })
    })

    it('translates and rebases tracks with base goldens and inverse/identity laws', () => {
        const moved = translated(track, 3, -4)
        expect({ b: moved.b, a: moved.a, seed: moved.seed }).toEqual({
            b: [13, 16, 30, 40],
            a: [53, 66, 60, 80],
            seed: [1, 2, 3, 4],
        })
        const restored = translated(moved, -3, 4)
        expect({ b: restored.b, a: restored.a }).toEqual({
            b: track.b,
            a: track.a,
        })

        const based = rebased(track, identityGeometry, nextGeometry)
        expect({ b: based.b, a: based.a, seed: based.seed }).toEqual({
            b: [70, 55, 60, 80],
            a: [110, 95, 120, 160],
            seed: [1, 1, 6, 8],
        })
        const unchanged = rebased(track, identityGeometry, identityGeometry)
        expect({
            b: unchanged.b,
            a: unchanged.a,
            seed: unchanged.seed,
        }).toEqual({ b: track.b, a: track.a, seed: track.seed })
    })

    it('re-expresses a moving map about a new origin', () => {
        expect(
            aboutNewOrigin(
                {
                    map: {
                        x: { k: 2, b: 5 },
                        y: { k: 0.5, b: -3 },
                    },
                    rate: {
                        x: { k: 0.1, b: 1 },
                        y: { k: -0.2, b: 2 },
                    },
                },
                7,
                -5
            )
        ).toEqual({
            map: {
                x: { k: 2, b: -2 },
                y: { k: 0.5, b: -5.5 },
            },
            rate: {
                x: { k: 0.1, b: 0.29999999999999993 },
                y: { k: -0.2, b: 1 },
            },
        })
    })

    it('collects and samples timeline dependencies at base golden values', () => {
        const timeline = timelineFixture()
        const nestedGhost: Ghost = {
            nodes: [solveNode],
            timelines: [timeline],
            elapsed: [0.5],
            origins: [null],
            solved: null,
        }
        const nested: Timeline = {
            ghost: nestedGhost,
            at: 0,
            ox: 80,
            oy: 90,
            deps: [0],
            done: false,
        }
        const ghosts = new Set<Ghost>()

        collectGhosts(nested, ghosts)

        expect(ghosts.size).toBe(2)
        expect(timelineEnded(timeline)).toBe(false)
        expect(timelineEnded({ ...timeline, done: true })).toBe(true)
        expect(timelineRemaining(timeline)).toBe(1.5)
        expect(timelineRemaining(timeline)).toBeGreaterThanOrEqual(0)
        expect(
            timelineRemaining({
                ...timeline,
                done: true,
            })
        ).toBe(0)
        expect(
            timelineEnded({
                ...timeline,
                deps: [],
            })
        ).toBe(true)
        expect(
            timelineRemaining({
                ...timeline,
                deps: [],
            })
        ).toBe(0)
        expect(timelinePose(timeline, 7, 80, 90)).toEqual({
            map: {
                x: { k: 0.63203125, b: -30.421875000000004 },
                y: { k: 0.63203125, b: -24.1015625 },
            },
            rate: {
                x: { k: 0.2546875, b: -0.28125 },
                y: { k: 0.2546875, b: 2.265625 },
            },
        })
    })

    it('classifies live holds, running drives and latched followers', () => {
        const runningDrive = {
            kind: 'track',
            track,
            timeline: null,
            elapsed: 0.5,
            fade: null,
        } as Drive
        const zeroTrack = {
            ...track,
            law: { ...law, duration: 0 },
        } as Track

        expect(
            ownLive({
                drive: runningDrive,
                hold: null,
                ride: null,
            } as Participant)
        ).toBe(true)
        expect(
            fadeLatched({
                drive: {
                    ...runningDrive,
                    track: null,
                    elapsed: 2,
                    fade: {
                        role: 'follower',
                        from: 1,
                        elapsed: 2,
                        law,
                    },
                },
                hold: null,
                ride: null,
            } as Participant)
        ).toBe(true)
        expect(runs(runningDrive)).toBe(true)
        expect(runs(null)).toBe(false)
        expect(
            runs({
                ...runningDrive,
                track: zeroTrack,
                elapsed: 0,
            })
        ).toBe(false)
        expect(isLiveHold({ state: 'held' } as never)).toBe(true)
        expect(isLiveHold({ state: 'ended' } as never)).toBe(false)
        expect(isLiveHold(null)).toBe(false)
    })

    it('parses written channels and reconstructs the base pose', () => {
        expect(secondComponent('4 6')).toBe(6)
        expect(secondComponent('4 6 8')).toBe(6)
        expect(secondComponent('4')).toBeUndefined()

        expect(
            writtenPose({
                written: new Map([
                    ['translate', '14px 9px'],
                    ['scale', '4 6'],
                ]),
                authored: { tx: 2, ty: 3, sx: 2, sy: 3 },
            } as Drive)
        ).toEqual({
            tx: 10,
            ty: 3,
            sx: 2,
            sy: 2,
        })
    })

    it('computes epoch layers and kept geometry at base golden values', () => {
        const rootParticipant = {} as Participant
        const rootGeometry: Geometry = {
            ...identityGeometry,
            authored: { tx: 2, ty: 3, sx: 2, sy: 3 },
            matrix: { a: 1.5, d: 0.5, e: 4, f: -2 },
            inner: innerOf(
                { tx: 2, ty: 3, sx: 2, sy: 3 },
                { a: 1.5, d: 0.5, e: 4, f: -2 },
                50,
                25
            ),
        }
        const frames = [
            {
                p: rootParticipant,
                parent: -1,
                geometry: rootGeometry,
                ancestry: new Map(),
            },
            {
                p: {} as Participant,
                parent: 0,
                geometry: identityGeometry,
                ancestry: new Map([
                    [rootParticipant, { a: 1, d: 1, e: 0, f: 0 }],
                ]),
            },
        ] as const

        const layers = epochLayers(frames as never)

        expect(layers).toHaveLength(frames.length)
        expect(layers).toEqual([
            null,
            [
                {
                    at: 0,
                    map: {
                        x: { k: 0.6666666666666666, b: 14 },
                        y: { k: 2, b: -21 },
                    },
                },
            ],
        ])
        expect(
            keptGeometry(identityGeometry, nextGeometry, {
                x: 20,
                y: 30,
                w: 200,
                h: 100,
            })
        ).toEqual({
            ...nextGeometry,
            a: { x: 20, y: 30, w: 200, h: 100 },
        })
    })

    it('samples fade completion and opacity at the base golden values', () => {
        const fade: DriveFade = {
            role: 'lead',
            from: 0,
            elapsed: 0.5,
            origin: null,
            law,
        }

        expect(fadeEnded(fade)).toBe(false)
        expect(fadeEnded({ ...fade, elapsed: 2 })).toBe(true)
        expect(currentFadeOpacity(fade)).toBe(0.8660254037844386)
    })
})
