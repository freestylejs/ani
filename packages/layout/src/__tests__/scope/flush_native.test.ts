// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest'
import * as feature from '../../feature'
import * as waapi from '../../realize/waapi'
import { realize } from '../../scope/flush/apply/native'
import type { FrameNode, Participant } from '../../scope/model'
import {
    createTrack,
    INSTANT_LAW,
    type SolveNode,
    type Track,
} from '../../solve'
import { springOracle } from '../oracle'
import { waapiSpringSettle } from '../waapi_spring_oracle'
import {
    box,
    drive,
    frameNode,
    geometry,
    participant,
    track,
} from './flush_sample_fixtures'

afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
})

function fixture() {
    const calls: string[] = []
    const config = { waapi: true }
    const nodes: FrameNode[] = []
    const running = new Map<
        Participant,
        { animation: Animation; track: Track }
    >()
    const callbacks: (() => void)[] = []
    const play = vi
        .spyOn(waapi, 'play')
        .mockImplementation((el, _options, done) => {
            calls.push('play:' + el.dataset.order)
            callbacks.push(done)
            return { id: 'animation-' + callbacks.length } as Animation
        })
    const now = vi.spyOn(performance, 'now').mockImplementation(() => {
        calls.push('now')
        return 137
    })
    const anchoring = vi
        .spyOn(feature, 'knownTransformAnchoring')
        .mockReturnValue(true)
    const frame = {
        get nodes() {
            calls.push('nodes')
            return nodes
        },
        solveNodes: vi.fn((at: readonly FrameNode[]): SolveNode[] => {
            calls.push('solve:' + at[0]!.p.order)
            return at.map((n) => {
                const a = box(n.geometry.a.x + 73, n.geometry.a.y - 47)
                return {
                    parent: n.parent,
                    a,
                    box: a,
                    ox: n.geometry.ox,
                    oy: n.geometry.oy,
                    inner: n.geometry.inner,
                    track: null,
                    elapsed: 0,
                    follow: -1,
                    fade: null,
                    radius: null,
                }
            })
        }),
        prune: vi.fn(() => {
            calls.push('prune')
            for (let i = nodes.length - 1; i >= 0; --i) {
                if (!nodes[i]!.p.drive) nodes.splice(i, 1)
            }
        }),
    }
    const native = {
        get(p: Participant) {
            calls.push('get:' + p.order)
            return running.get(p)
        },
        stop(p: Participant) {
            calls.push('stop:' + p.order)
            running.delete(p)
        },
        adopt(p: Participant, animation: Animation, track: Track) {
            calls.push('adopt:' + p.order)
            running.set(p, { animation, track })
        },
        get count() {
            calls.push('count')
            return running.size
        },
    }
    const settling = {
        settle: vi.fn((p: Participant) => {
            calls.push('settle:' + p.order)
            p.drive = null
            running.delete(p)
        }),
    }
    const writes = {
        commit: vi.fn(() => {
            calls.push('commit')
        }),
    }
    const stats = { tracks: -7 }
    const frameStepper = {
        step: vi.fn((_dt: null) => {
            calls.push('step')
            return true
        }),
    }
    const realizer = {
        start: vi.fn(() => {
            calls.push('start')
        }),
        stop: vi.fn(() => {
            calls.push('raf-stop')
        }),
    }
    function add(
        order: number,
        kind: 'track' | 'static' | 'follow' | 'none' = 'track'
    ) {
        const p = participant(order)
        p.element.dataset.order = String(order)
        if (kind !== 'none') {
            p.drive = {
                ...drive(),
                kind,
                track: {
                    ...track,
                    law: { ...INSTANT_LAW, duration: 0.75 },
                    delay: 0.125,
                },
                authored: { tx: 13, ty: 19, sx: 1, sy: 1 },
            }
        }
        const node = frameNode(p, 11, geometry(box(101 + order, 41 + order)))
        nodes.push(node)
        return p
    }
    const run = () =>
        realize({
            config,
            frame,
            native,
            settling,
            writes,
            stats,
            stepper: frameStepper,
            realizer,
        })
    return {
        calls,
        config,
        nodes,
        running,
        callbacks,
        play,
        now,
        anchoring,
        frame,
        native,
        settling,
        writes,
        stats,
        frameStepper,
        realizer,
        add,
        run,
    }
}

describe('realize (A14)', () => {
    it('commits before native playback, reads one origin for all new tracks, and skips nontracks and matching tracks', () => {
        const f = fixture()
        f.add(2, 'none')
        f.add(3, 'static')
        f.add(5, 'follow')
        f.add(7).drive!.track = null
        const kept = f.add(11)
        const keptAnimation = { id: 'kept' } as Animation
        f.running.set(kept, {
            animation: keptAnimation,
            track: kept.drive!.track!,
        })
        const a = f.add(17)
        const b = f.add(23)
        f.running.set(a, { animation: { id: 'old' } as Animation, track })
        f.anchoring.mockReturnValueOnce(true).mockReturnValueOnce(false)
        f.run()
        expect(f.calls).toEqual([
            'commit',
            'now',
            'nodes',
            'get:11',
            'get:17',
            'stop:17',
            'solve:17',
            'play:17',
            'adopt:17',
            'get:23',
            'stop:23',
            'solve:23',
            'play:23',
            'adopt:23',
            'count',
        ])
        expect(f.now).toHaveBeenCalledTimes(1)
        expect(f.play).toHaveBeenCalledTimes(2)
        for (const [i, p] of [a, b].entries()) {
            const [el, value, done] = f.play.mock.calls[i]!
            expect(el).toBe(p.element)
            expect(value).toEqual({
                from: [86, -28],
                to: [13, 19],
                duration: 0.75,
                delay: 0.125,
                curve:
                    p.drive!.track!.law.kind === 'timing'
                        ? p.drive!.track!.law.curve
                        : null,
                noAnchor: i === 0,
                origin: 137,
            })
            expect(done).toBe(f.callbacks[i])
            const isolated = f.frame.solveNodes.mock.calls[i]![0]
            const node = f.nodes.find((n) => n.p === p)!
            expect(isolated).toHaveLength(1)
            expect(isolated[0]).not.toBe(node)
            expect(isolated[0]).toEqual({ ...node, parent: -1 })
            expect(isolated[0]!.geometry).toBe(node.geometry)
            expect(node.parent).toBe(11)
            expect(f.running.get(p)!.animation).toBe(
                f.play.mock.results[i]!.value
            )
            expect(f.running.get(p)!.track).toBe(p.drive!.track)
        }
        expect(f.running.get(kept)!.animation).toBe(keptAnimation)
        expect(f.stats.tracks).toBe(3)
        expect(f.frame.prune).not.toHaveBeenCalled()
        expect(f.frameStepper.step).not.toHaveBeenCalled()
        expect(f.realizer.start).not.toHaveBeenCalled()
        expect(f.realizer.stop).not.toHaveBeenCalled()

        f.calls.length = 0
        f.run()
        expect(f.calls).toEqual([
            'commit',
            'now',
            'nodes',
            'get:11',
            'get:17',
            'get:23',
            'count',
        ])
        expect(f.now).toHaveBeenCalledTimes(2)
        expect(f.play).toHaveBeenCalledTimes(2)
    })

    it.each([
        -0.3, 0, 0.3,
    ])('passes physical spring progress and settle duration to native play (bounce %s)', (bounce) => {
        const f = fixture()
        const p = f.add(29)
        const d = p.drive!
        const duration = 0.5
        const delay = 0.125
        const planned = createTrack(
            box(0, 40),
            box(300, 0),
            null,
            0.5,
            0.5,
            'position',
            { kind: 'spring', duration, delay, bounce, maxDuration: null },
            null
        )
        if (typeof planned === 'string' || planned.law.kind !== 'spring')
            throw new Error('expected a spring track')
        d.track = planned
        d.elapsed = 0
        f.run()
        const native = f.play.mock.calls[0]![1]
        expect(native.duration).toBe(planned.law.settle)
        expect(native.duration).toBeCloseTo(
            waapiSpringSettle(duration, bounce, -300),
            8
        )
        expect(native.duration).not.toBe(duration)
        expect(native.delay).toBe(delay)
        expect(native.curve.slope0).toBe(0)
        for (let i = 0; i < 1024; i++) {
            const tau = i / 1024
            const oracle = springOracle(
                duration,
                bounce,
                1,
                0,
                tau * native.duration
            )
            expect(native.curve.value(tau)).toBeCloseTo(1 - oracle.d, 12)
            expect(native.curve.slope(tau)).toBeCloseTo(
                -native.duration * oracle.v,
                12
            )
        }
        expect(native.curve.value(1)).toBe(1)
        expect(native.curve.slope(1)).toBe(0)
        expect(native.curve.value(1.01)).toBe(1)
        expect(native.curve.slope(1.01)).toBe(0)
        expect(f.running.get(p)?.track).toBe(planned)
        f.callbacks[0]!()
        expect(d.elapsed).toBe(delay + planned.law.settle)
        expect(p.drive).toBeNull()
        expect(f.stats.tracks).toBe(0)
    })

    it('stops then settles ended tracks, commits and prunes once after the loop, counts after pruning', () => {
        const f = fixture()
        const a = f.add(31)
        const b = f.add(37)
        const c = f.add(41)
        a.drive!.elapsed = 0.875
        b.drive!.track = { ...track, law: INSTANT_LAW }
        b.drive!.elapsed = 0
        f.running.set(a, { animation: { id: 'obsolete' } as Animation, track })
        f.run()
        expect(f.calls).toEqual([
            'commit',
            'now',
            'nodes',
            'get:31',
            'stop:31',
            'settle:31',
            'get:37',
            'stop:37',
            'settle:37',
            'get:41',
            'stop:41',
            'solve:41',
            'play:41',
            'adopt:41',
            'commit',
            'prune',
            'count',
        ])
        expect(f.play).toHaveBeenCalledTimes(1)
        expect(f.settling.settle.mock.calls).toEqual([[a], [b]])
        expect(f.nodes.map((n) => n.p)).toEqual([c])
        expect(f.stats.tracks).toBe(1)
    })

    it('finish captures the animation and drive of that play, ignoring stale finishes after replacement or removal', () => {
        const f = fixture()
        const p = f.add(43)
        const first = p.drive!
        f.run()
        p.drive = {
            ...drive(),
            track: {
                ...track,
                delay: 0.25,
                law: { ...INSTANT_LAW, duration: 0.5 },
            },
        }
        const second = p.drive
        f.run()
        f.calls.length = 0
        f.callbacks[0]!()
        expect(f.calls).toEqual(['get:43'])
        expect(first.elapsed).toBe(0.2)
        expect(second.elapsed).toBe(0.2)
        expect(f.stats.tracks).toBe(1)
        expect(p.drive).toBe(second)

        f.calls.length = 0
        f.callbacks[1]!()
        expect(f.calls).toEqual([
            'get:43',
            'settle:43',
            'commit',
            'prune',
            'count',
        ])
        expect(second.elapsed).toBe(0.75)
        expect(first.elapsed).toBe(0.2)
        expect(p.drive).toBeNull()
        expect(f.nodes).toEqual([])
        expect(f.stats.tracks).toBe(0)
        f.calls.length = 0
        f.callbacks[1]!()
        expect(f.calls).toEqual(['get:43'])
    })

    it('native empty pass commits, samples now once and publishes the count without playing', () => {
        const f = fixture()
        f.run()
        expect(f.calls).toEqual(['commit', 'now', 'nodes', 'count'])
        expect(f.play).not.toHaveBeenCalled()
        expect(f.now).toHaveBeenCalledTimes(1)
        expect(f.stats.tracks).toBe(0)
    })

    it('falls back to Date.now only when performance is absent', () => {
        const f = fixture()
        f.add(53)
        const date = vi.spyOn(Date, 'now').mockReturnValue(241)
        vi.stubGlobal('performance', undefined)
        try {
            f.run()
        } finally {
            vi.unstubAllGlobals()
        }
        expect(date).toHaveBeenCalledTimes(1)
        expect(f.now).not.toHaveBeenCalled()
        expect(f.play.mock.calls[0]![1].origin).toBe(241)
    })

    it.each([
        true,
        false,
    ])('steps a nonempty RAF frame before commit, then starts or stops (running=%s)', (running) => {
        const f = fixture()
        f.config.waapi = false
        f.add(59)
        f.frameStepper.step.mockImplementationOnce(() => {
            f.calls.push('step')
            return running
        })
        f.run()
        expect(f.calls).toEqual([
            'nodes',
            'step',
            'commit',
            running ? 'start' : 'raf-stop',
        ])
        expect(f.frameStepper.step).toHaveBeenCalledWith(null)
        expect(f.now).not.toHaveBeenCalled()
        expect(f.play).not.toHaveBeenCalled()
        expect(f.stats.tracks).toBe(-7)
    })

    it('starts then stops a RAF realization as the same frame finishes, without RAF commands in WAAPI', () => {
        const f = fixture()
        f.config.waapi = false
        f.add(61)
        f.frameStepper.step.mockReturnValueOnce(true).mockReturnValueOnce(false)
        f.run()
        expect(f.realizer.start).toHaveBeenCalledTimes(1)
        expect(f.realizer.stop).not.toHaveBeenCalled()
        f.run()
        expect(f.realizer.start).toHaveBeenCalledTimes(1)
        expect(f.realizer.stop).toHaveBeenCalledTimes(1)
        f.config.waapi = true
        f.run()
        expect(f.frameStepper.step).toHaveBeenCalledTimes(2)
        expect(f.realizer.start).toHaveBeenCalledTimes(1)
        expect(f.realizer.stop).toHaveBeenCalledTimes(1)
        expect(f.play).toHaveBeenCalledTimes(1)
    })

    it('empty RAF frame skips stepping, commits and stops', () => {
        const f = fixture()
        f.config.waapi = false
        f.run()
        expect(f.calls).toEqual(['nodes', 'commit', 'raf-stop'])
        expect(f.frameStepper.step).not.toHaveBeenCalled()
        expect(f.now).not.toHaveBeenCalled()
    })
})
