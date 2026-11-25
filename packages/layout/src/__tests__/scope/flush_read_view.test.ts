// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest'
import * as feature from '../../feature'
import type { Box } from '../../geometry'
import { readView } from '../../scope/flush/read/view'
import type { Capture, FrameNode, Participant } from '../../scope/model'
import { ReadScratch } from '../../scope/read/scratch'

afterEach(() => vi.restoreAllMocks())

const box = (x: number): Box => ({ x, y: x + 1, w: 40 + x, h: 30 + x })
type Reduced = Parameters<typeof readView>[2]['config']['reducedMode']

function fixture() {
    const doc = document.implementation.createHTMLDocument()
    const log: string[] = []
    const state = {
        reduced: 'none' as Reduced,
        nodes: [] as FrameNode[],
        anchor: undefined as boolean | undefined,
        boxes: [box(2), box(5)],
        sizes: [
            [31, 32],
            [41, 42],
        ],
        dpr: 2,
        w: 1024,
        h: 768,
        probes: 7,
        rects: 11,
        offsets: 13,
    }
    const view = {
        get devicePixelRatio() {
            log.push('dpr')
            return state.dpr
        },
        get innerWidth() {
            log.push('viewport:w')
            return state.w
        },
        get innerHeight() {
            log.push('viewport:h')
            return state.h
        },
    }
    Object.defineProperty(doc, 'defaultView', {
        configurable: true,
        get: () => {
            log.push('defaultView')
            return view
        },
    })
    const list = state.boxes.map((_, i) => {
        const element = doc.createElement('div')
        vi.spyOn(element, 'getBoundingClientRect').mockImplementation(() => {
            log.push(`rect:${i}`)
            const b = state.boxes[i]!
            return new DOMRect(b.x, b.y, b.w, b.h)
        })
        Object.defineProperties(element, {
            offsetWidth: {
                get: () => {
                    log.push(`width:${i}`)
                    return state.sizes[i]![0]
                },
            },
            offsetHeight: {
                get: () => {
                    log.push(`height:${i}`)
                    return state.sizes[i]![1]
                },
            },
        })
        // R4 reads only the participant's element.
        return { element } as unknown as Participant
    })
    const scratch = new ReadScratch().flush
    scratch.rects.push(box(100), box(200), box(300))
    scratch.offsets.push([1, 2], [3, 4], [5, 6])
    const entry = { fresh: null as Capture | null, topology: { list }, scratch }
    const stats = {
        get probes() {
            log.push('probes:get')
            return state.probes
        },
        set probes(n: number) {
            log.push(`probes:set:${n}`)
            state.probes = n
        },
        get rects() {
            log.push('rects:get')
            return state.rects
        },
        set rects(n: number) {
            log.push(`rects:set:${n}`)
            state.rects = n
        },
        get offsets() {
            log.push('offsets:get')
            return state.offsets
        },
        set offsets(n: number) {
            log.push(`offsets:set:${n}`)
            state.offsets = n
        },
    }
    const flushRead = vi.fn((ps: readonly Participant[]) => {
        log.push('dev')
        expect(ps).toBe(list)
        expect(scratch.rects).toEqual(state.boxes)
        expect(scratch.offsets).toEqual(state.sizes)
    })
    const ports: Parameters<typeof readView>[2] = {
        config: {
            get reducedMode() {
                log.push('reducedMode')
                return state.reduced
            },
        },
        frame: {
            get nodes() {
                log.push('frame')
                return state.nodes
            },
        },
        stats,
        dev: { flushRead },
    }
    return { doc, list, scratch, entry, ports, state, log, flushRead }
}

function probeFakes(f: ReturnType<typeof fixture>) {
    const reference = vi
        .spyOn(feature, 'snapsReferenceBox')
        .mockImplementation((doc) => {
            expect(doc).toBe(f.doc)
            f.log.push('reference')
            return true
        })
    const known = vi
        .spyOn(feature, 'knownTransformAnchoring')
        .mockImplementation((doc) => {
            expect(doc).toBe(f.doc)
            f.log.push('known')
            return f.state.anchor
        })
    const probe = vi
        .spyOn(feature, 'probeTransformAnchoring')
        .mockImplementation((doc) => {
            expect(doc).toBe(f.doc)
            f.log.push('probe')
            f.state.anchor = true
            return true
        })
    return { reference, known, probe }
}

describe('readView', () => {
    it('reads feature verdicts, rects, offsets, counters, dev and viewport once in base order', () => {
        const f = fixture()
        const { reference, known, probe } = probeFakes(f)
        f.state.nodes = [{} as FrameNode]
        const rects = f.scratch.rects
        const offsets = f.scratch.offsets
        const firstPair = offsets[0]
        const secondPair = offsets[1]
        const result = readView(f.doc, f.entry, f.ports)
        expect(result).toEqual({
            snapsReference: true,
            anchorFallback: true,
            dpr: 2,
            rects: f.state.boxes,
            offsets: f.state.sizes,
            viewport: { x: 0, y: 0, w: 1024, h: 768 },
        })
        expect(result.rects).toBe(rects)
        expect(result.offsets).toBe(offsets)
        expect(offsets[0]).toBe(firstPair)
        expect(offsets[1]).toBe(secondPair)
        expect(reference).toHaveBeenCalledTimes(1)
        expect(known).toHaveBeenCalledTimes(2)
        expect(probe).toHaveBeenCalledTimes(1)
        expect(f.flushRead).toHaveBeenCalledTimes(1)
        expect(f.log).toEqual([
            'reference',
            'known',
            'reducedMode',
            'frame',
            'probe',
            'probes:get',
            'probes:set:8',
            'known',
            'defaultView',
            'dpr',
            'rect:0',
            'rect:1',
            'width:0',
            'height:0',
            'width:1',
            'height:1',
            'rects:get',
            'rects:set:13',
            'offsets:get',
            'offsets:set:15',
            'dev',
            'defaultView',
            'viewport:w',
            'viewport:h',
        ])
        f.state.boxes = [box(20), box(30)]
        f.state.sizes = [
            [51, 52],
            [61, 62],
        ]
        f.state.dpr = 3
        f.state.w = 640
        f.state.h = 480
        f.log.length = 0
        const next = readView(f.doc, f.entry, f.ports)
        expect(next.rects).toBe(rects)
        expect(next.offsets).toBe(offsets)
        expect(next.rects).toEqual(f.state.boxes)
        expect(next.offsets).toEqual(f.state.sizes)
        expect(next.offsets[0]).toBe(firstPair)
        expect(next.offsets[1]).toBe(secondPair)
        expect(next.dpr).toBe(3)
        expect(next.viewport).toEqual({ x: 0, y: 0, w: 640, h: 480 })
        expect(f.state.probes).toBe(8)
        expect(f.state.rects).toBe(15)
        expect(f.state.offsets).toBe(17)
        expect(f.log).toEqual([
            'reference',
            'known',
            'known',
            'defaultView',
            'dpr',
            'rect:0',
            'rect:1',
            'width:0',
            'height:0',
            'width:1',
            'height:1',
            'rects:get',
            'rects:set:15',
            'offsets:get',
            'offsets:set:17',
            'dev',
            'defaultView',
            'viewport:w',
            'viewport:h',
        ])
    })

    const cases = ([undefined, false, true] as const).flatMap((known) =>
        (['none', 'jump'] as const).flatMap((reduced) =>
            [false, true].flatMap((fresh) =>
                [false, true].map((frame) => ({ known, reduced, fresh, frame }))
            )
        )
    )
    it.each(
        cases
    )('probe guard: $known / $reduced / fresh=$fresh / frame=$frame', ({
        known,
        reduced,
        fresh,
        frame,
    }) => {
        const f = fixture()
        const spies = probeFakes(f)
        f.state.anchor = known
        f.state.reduced = reduced
        f.entry.fresh = fresh ? ({} as Capture) : null
        f.state.nodes = frame ? [{} as FrameNode] : []
        const result = readView(f.doc, f.entry, f.ports)
        const shouldProbe =
            known === undefined && reduced !== 'jump' && (fresh || frame)
        expect(spies.probe).toHaveBeenCalledTimes(shouldProbe ? 1 : 0)
        expect(spies.known).toHaveBeenCalledTimes(2)
        expect(spies.reference).toHaveBeenCalledTimes(1)
        expect(f.state.probes).toBe(shouldProbe ? 8 : 7)
        expect(result.anchorFallback).toBe(known === true || shouldProbe)
        const prefix = ['reference', 'known']
        if (known === undefined) {
            prefix.push('reducedMode')
            if (reduced !== 'jump' && !fresh) prefix.push('frame')
        }
        if (shouldProbe) prefix.push('probe', 'probes:get', 'probes:set:8')
        prefix.push('known', 'defaultView', 'dpr')
        expect(f.log.slice(0, prefix.length)).toEqual(prefix)
    })

    it('probes with clamp just as with none, and skips the frame read when fresh', () => {
        const f = fixture()
        probeFakes(f)
        f.state.reduced = 'clamp'
        f.entry.fresh = {} as Capture
        readView(f.doc, f.entry, f.ports)
        expect(f.state.probes).toBe(8)
        expect(f.log).not.toContain('frame')
    })

    it('uses the real once-per-document feature caches, with dev null and defaultView absent', () => {
        const a = document.implementation.createHTMLDocument()
        const b = document.implementation.createHTMLDocument()
        for (const doc of [a, b]) {
            Object.defineProperties(doc.documentElement, {
                clientWidth: { value: 640 },
                clientHeight: { value: 480 },
            })
        }
        const createA = vi.spyOn(a, 'createElement')
        const createB = vi.spyOn(b, 'createElement')
        const probe = vi.spyOn(feature, 'probeTransformAnchoring')
        const reference = vi.spyOn(feature, 'snapsReferenceBox')
        const scratch = new ReadScratch().flush
        scratch.rects.push(box(10))
        scratch.offsets.push([5, 6])
        const entry = { fresh: {} as Capture, topology: { list: [] }, scratch }
        const ports = {
            config: { reducedMode: 'none' as const },
            frame: { nodes: [] },
            stats: { rects: 1, offsets: 2, probes: 3 },
            dev: null,
        }
        const first = readView(a, entry, ports)
        expect(first).toEqual({
            snapsReference: false,
            anchorFallback: false,
            dpr: 1,
            rects: [],
            offsets: [],
            viewport: { x: 0, y: 0, w: 640, h: 480 },
        })
        expect(first.rects).toBe(scratch.rects)
        expect(first.offsets).toBe(scratch.offsets)
        expect(readView(a, entry, ports)).toEqual(first)
        expect(readView(b, entry, ports)).toEqual(first)
        expect(readView(b, entry, ports)).toEqual(first)
        expect(probe.mock.calls).toEqual([[a], [b]])
        expect(reference.mock.calls).toEqual([[a], [a], [b], [b]])
        expect(createA).toHaveBeenCalledTimes(4)
        expect(createB).toHaveBeenCalledTimes(4)
        expect(ports.stats).toEqual({ rects: 1, offsets: 2, probes: 5 })
    })
})
