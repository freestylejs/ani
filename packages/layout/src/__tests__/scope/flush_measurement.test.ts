// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest'
import * as dom from '../../dom'
import { type Box, IDENTITY_MAP, type Map2 } from '../../geometry'
import { IDENTITY_POSE, UNOWNED_MAP } from '../../scope/constants'
import { FlushMeasurement } from '../../scope/flush/read/measurement'
import type {
    Capture,
    Drive,
    EngineState,
    Geometry,
    Participant,
} from '../../scope/model'
import * as support from '../../scope/read/support'

afterEach(() => vi.restoreAllMocks())

const box = (x = 0, y = 0, w = 40, h = 20): Box => ({ x, y, w, h })
const len = (px: number) => ({ px, pct: 0 })

function drive(): Drive {
    return {
        kind: 'static',
        track: null,
        timeline: null,
        target: null,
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
    }
}

function fixture(parents = [-1]) {
    const doc = document.implementation.createHTMLDocument()
    const list: Participant[] = parents.map((_, order) => ({
        element: doc.createElement('div'),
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
    }))
    const styles = list.map(({ element }) =>
        Object.assign(element.style, {
            display: 'block',
            translate: 'none',
            scale: 'none',
            transform: 'none',
            rotate: 'none',
            transformOrigin: '20px 10px',
            transitionProperty: 'none',
            transitionDuration: '0s',
            transitionDelay: '0s',
            width: '40px',
            height: '20px',
            boxSizing: 'border-box',
        })
    )
    const stats = { styles: 0 }
    const seen = new Set<number>()
    const read = (i: number) => {
        if (!seen.has(i)) {
            seen.add(i)
            stats.styles += 1
        }
        return styles[i]!
    }
    const styleOf = Object.assign(vi.fn(read), {
        has: (i: number) => seen.has(i),
        transform: vi.fn((i: number) => dom.readTransform(read(i))),
    })
    const engine: EngineState = {
        poses: new Map(),
        poseRates: new Map(),
        rates: new Map(),
        moving: new Set(),
    }
    const rects = list.map(() => box())
    const offsets = list.map(() => [40, 20] as [number, number])
    const geometry: (Geometry | null)[] = []
    const fulls: (Map2 | null)[] = []
    const touch = vi.fn((_p: Participant) => undefined)
    const getAnimations = vi.fn<() => Animation[]>(() => [])
    Object.defineProperty(doc, 'getAnimations', { value: getAnimations })
    const view = {
        list,
        parents,
        rects,
        offsets,
        dpr: 1,
        doc,
        snapsReference: false,
        styleOf,
        fresh: null as Capture | null,
        engine,
        geometry,
        fulls,
    }
    const ports = { runs: { touch }, stats }
    const capture = (readFree = true): Capture => ({
        live: true,
        aged: false,
        capped: false,
        disarm: vi.fn(),
        rects: new Map(list.map((p, i) => [p, rects[i]!])),
        registeredThrough: list.length,
        added: new Set(),
        unsupported: new Map(),
        radius: new Map(),
        engine,
        support: {
            list: [...list],
            index: new Map(list.map((p, i) => [p, i])),
            parents: [...parents],
            rects: rects.map((r) => ({ ...r })),
            offsets: [...offsets],
            poses: list.map((p) => engine.poses.get(p) ?? IDENTITY_POSE),
            readFree,
        },
        scrolling: new Map(),
        flat: new Map(),
        tree: null,
    })
    return {
        view,
        ports,
        styles,
        touch,
        getAnimations,
        capture,
        measurement: () =>
            new FlushMeasurement(
                { topology: view, scratch: view, fresh: view.fresh },
                view,
                ports
            ),
    }
}

describe('scope/flush/FlushMeasurement', () => {
    it('resets borrowed scratch in place, expands ancestors and publishes only new measurements in parent order', () => {
        const f = fixture([-1, 0, 1, -1])
        const { geometry, fulls, list, styleOf } = f.view
        const previous = f.measurement()
        previous.measure([true, true, true, true])
        const old = geometry[0]
        geometry.push(old!)
        fulls.push(IDENTITY_MAP)
        const m = f.measurement()
        expect(f.view.geometry).toBe(geometry)
        expect(f.view.fulls).toBe(fulls)
        expect(geometry).toEqual([null, null, null, null])
        expect(fulls).toEqual([null, null, null, null])
        f.touch.mockClear()
        styleOf.mockClear()
        styleOf.transform.mockClear()
        const measure = vi.spyOn(dom, 'measure')
        const wanted = [false, false, true, false]
        expect(m.measure(wanted)).toEqual([0, 1, 2])
        expect(wanted).toEqual([true, true, true, false])
        expect(f.touch.mock.calls).toEqual(list.slice(0, 3).map((p) => [p]))
        expect(styleOf.mock.calls).toEqual([[0], [1], [2]])
        expect(styleOf.transform.mock.calls).toEqual([[0], [1], [2]])
        for (let i = 0; i < 3; i++) {
            const order = [
                f.touch.mock.invocationCallOrder[i]!,
                styleOf.mock.invocationCallOrder[i]!,
                styleOf.transform.mock.invocationCallOrder[i]!,
                measure.mock.invocationCallOrder[i]!,
            ]
            expect(order).toEqual([...order].sort((a, b) => a - b))
            if (i > 0)
                expect(order[0]).toBeGreaterThan(
                    measure.mock.invocationCallOrder[i - 1]!
                )
            expect(geometry[i]?.a).toEqual(box())
            expect(fulls[i]).toEqual(IDENTITY_MAP)
        }
        expect(geometry[0]).not.toBe(old)
        expect(geometry[3]).toBeNull()
        expect(fulls[3]).toBeNull()
        const published = [...geometry]
        const maps = [...fulls]
        expect(m.measure(wanted)).toEqual([])
        expect(m.measure([true, true, true, true])).toEqual([3])
        expect(measure).toHaveBeenCalledTimes(4)
        expect(f.touch).toHaveBeenCalledTimes(4)
        for (let i = 0; i < 3; i++) {
            expect(geometry[i]).toBe(published[i])
            expect(fulls[i]).toBe(maps[i])
        }
    })

    it('uses the parent full map to recover CSS and the distinct rest map to publish A', () => {
        const f = fixture([-1, 0])
        const { list, rects, geometry, fulls } = f.view
        list[0]!.drive = {
            ...drive(),
            authored: { ...IDENTITY_POSE, tx: 5, ty: 7 },
        }
        f.styles[0]!.translate = '30px 10px'
        f.styles[0]!.scale = '2 2'
        // Parent CSS (0,0,40,20), full = 2L + (10,0), rest = L + (5,7).
        rects[0] = box(10, 0, 80, 40)
        // Child CSS (5,3,40,20) in the parent's full map.
        rects[1] = box(20, 6, 80, 40)
        expect(f.measurement().measure([false, true])).toEqual([0, 1])
        const full = { x: { k: 2, b: 10 }, y: { k: 2, b: 0 } }
        expect(fulls).toEqual([full, full])
        const rest = { x: { k: 1, b: 5 }, y: { k: 1, b: 7 } }
        expect(geometry[0]?.a).toEqual(box(5, 7))
        expect(geometry[0]?.rest).toEqual(rest)
        expect(geometry[1]?.box).toEqual(box(5, 3))
        expect(geometry[1]?.a).toEqual(box(10, 10))
        expect(geometry[1]?.rest).toEqual(rest)
    })

    it.each([
        0, 1, 2, 3,
    ])('preserves both lengths of every written corner, except unwritten corner %i', (unwritten) => {
        const f = fixture()
        const p = f.view.list[0]!
        p.options = { radius: true }
        const d = drive()
        p.drive = d
        const original = [11, 12, 21, 22, 31, 32, 41, 42].map(len)
        d.radius = original
        dom.RADIUS_PROPERTIES.forEach((property, i) => {
            f.styles[0]!.setProperty(property, '25% 50%')
            if (i !== unwritten) d.written.set(property, '25% 50%')
        })
        const expected = [...original]
        expected[unwritten * 2] = { px: 0, pct: 0.25 }
        expected[unwritten * 2 + 1] = { px: 0, pct: 0.5 }
        f.measurement().measure([true])
        const g = f.view.geometry[0]!
        expect(g.radiusSource).toEqual(expected)
        expect(d.radius).toBe(g.radiusSource)
        expect(d.radius).not.toBe(original)
        expect(g.radius).toEqual(
            expected.map((r, i) => r.px + r.pct * (i % 2 === 0 ? 40 : 20))
        )
        expect(original).toEqual([11, 12, 21, 22, 31, 32, 41, 42].map(len))
    })

    it('updates a radius-owning drive even without previous radii, but leaves a non-owner alone', () => {
        const f = fixture([-1, -1])
        const [a, b] = f.view.list
        a!.options = { radius: true }
        a!.drive = drive()
        b!.drive = drive()
        const previous = [1, 2, 3, 4, 5, 6, 7, 8].map(len)
        b!.drive.radius = previous
        for (const style of f.styles)
            for (const property of dom.RADIUS_PROPERTIES)
                style.setProperty(property, '3px 5px')
        f.measurement().measure([true, true])
        expect(a!.drive.radius).toBe(f.view.geometry[0]?.radiusSource)
        expect(a!.drive.radius).toEqual([3, 5, 3, 5, 3, 5, 3, 5].map(len))
        expect(f.view.geometry[1]?.radiusSource).toBeNull()
        expect(b!.drive.radius).toBe(previous)
    })

    it('reads the replacement drive after measurement before radius bookkeeping', () => {
        const f = fixture()
        const p = f.view.list[0]!
        p.options = { radius: true }
        const previous = drive()
        const oldRadius = [1, 2, 3, 4, 5, 6, 7, 8].map(len)
        previous.radius = oldRadius
        previous.written.set(dom.RADIUS_PROPERTIES[1]!, '3px 5px')
        const replacement = drive()
        replacement.radius = [11, 12, 21, 22, 31, 32, 41, 42].map(len)
        replacement.written.set(dom.RADIUS_PROPERTIES[0]!, '3px 5px')
        p.drive = previous
        for (const property of dom.RADIUS_PROPERTIES)
            f.styles[0]!.setProperty(property, '3px 5px')
        const actual = dom.measure
        const read = vi.spyOn(dom, 'measure').mockImplementation((...args) => {
            const result = actual(...args)
            p.drive = replacement
            return result
        })
        expect(f.measurement().measure([true])).toEqual([0])
        expect(read).toHaveBeenCalledTimes(1)
        expect(p.drive).toBe(replacement)
        expect(previous.radius).toBe(oldRadius)
        expect(replacement.radius).toEqual([11, 12, 3, 5, 3, 5, 3, 5].map(len))
        expect(replacement.radius).toBe(f.view.geometry[0]?.radiusSource)
    })

    it.each([
        false,
        true,
    ])('counts Typed OM only when reference snapping is enabled (%s)', (snapsReference) => {
        const f = fixture([-1, -1])
        f.view.snapsReference = snapsReference
        const get = vi.fn(() => '50% 50%')
        const computedStyleMap = vi.fn(() => ({ get }))
        Object.defineProperty(f.view.list[0]!.element, 'computedStyleMap', {
            value: computedStyleMap,
        })
        Object.defineProperty(f.view.list[1]!.element, 'computedStyleMap', {
            value: undefined,
        })
        const m = f.measurement()
        m.measure([true, true])
        expect(f.ports.stats.styles).toBe(snapsReference ? 3 : 2)
        expect(computedStyleMap).toHaveBeenCalledTimes(snapsReference ? 1 : 0)
        if (snapsReference)
            expect(get).toHaveBeenCalledExactlyOnceWith('transform-origin')
        m.measure([true, true])
        expect(f.ports.stats.styles).toBe(snapsReference ? 3 : 2)
    })

    it('creates the animation set lazily, scans once and shares the callback across measurements', () => {
        const f = fixture([-1, -1, -1])
        f.styles[0]!.display = 'inline'
        f.getAnimations.mockReturnValue([
            {
                transitionProperty: 'scale',
                effect: { target: f.view.list[1]!.element },
            } as unknown as Animation,
        ])
        const measure = vi.spyOn(dom, 'measure')
        const m = f.measurement()
        expect(f.getAnimations).not.toHaveBeenCalled()
        m.measure([true, false, false])
        expect(f.getAnimations).not.toHaveBeenCalled()
        m.measure([false, true, false])
        expect(f.getAnimations).toHaveBeenCalledOnce()
        expect(f.view.geometry[1]?.unsupported).toContain('animation')
        m.measure([false, false, true])
        expect(f.getAnimations).toHaveBeenCalledOnce()
        expect(f.view.geometry[2]?.unsupported).toBeNull()
        expect(measure.mock.calls[0]![2]).toBe(measure.mock.calls[1]![2])
        expect(measure.mock.calls[1]![2]).toBe(measure.mock.calls[2]![2])
    })

    it('reuses the read-free capture and its verdict array even after a scale-one read with a matching nonidentity pose', () => {
        const f = fixture()
        const p = f.view.list[0]!
        p.drive = drive()
        f.view.engine.poses.set(p, { ...IDENTITY_POSE, sx: 2 })
        f.styles[0]!.scale = '2 1'
        f.view.rects[0] = box(0, 0, 80, 20)
        f.view.fresh = f.capture()
        const check = vi.spyOn(support, 'supportOf')
        const m = f.measurement()
        expect(m.refreshSupport()).toBe(false)
        const verdict = m.unowned
        expect(verdict).toEqual([null])
        expect(f.ports.stats.styles).toBe(0)
        expect(m.measure([true])).toEqual([0])
        expect(f.view.geometry[0]?.inner).toEqual(IDENTITY_MAP)
        expect(m.refreshSupport()).toBe(false)
        expect(m.unowned).toBe(verdict)
        expect(check).not.toHaveBeenCalled()
    })

    it.each([
        '2 1',
        '1 2',
    ])('invalidates read-free reuse after reading authored scale %s and reports the changed verdict once', (scale) => {
        const f = fixture()
        f.styles[0]!.scale = scale
        f.view.fresh = f.capture()
        const check = vi.spyOn(support, 'supportOf')
        const m = f.measurement()
        expect(m.refreshSupport()).toBe(false)
        const reused = m.unowned
        expect(reused).toEqual([null])
        m.measure([true])
        expect(m.refreshSupport()).toBe(true)
        expect(check).toHaveBeenCalledOnce()
        expect(m.unowned).not.toBe(reused)
        expect(m.unowned).toEqual([UNOWNED_MAP])
        expect(reused).toEqual([null])
        expect(m.refreshSupport()).toBe(false)
        expect(check).toHaveBeenCalledTimes(2)
        expect(m.unowned).toEqual([UNOWNED_MAP])
    })

    it.each([
        'readFree',
        'pose',
    ] as const)('does not reuse a capture with mismatching %s', (reason) => {
        const f = fixture()
        f.view.fresh = f.capture(reason !== 'readFree')
        if (reason === 'pose')
            f.view.engine.poses.set(f.view.list[0]!, {
                ...IDENTITY_POSE,
                sy: 2,
            })
        const check = vi.spyOn(support, 'supportOf')
        const m = f.measurement()
        expect(m.refreshSupport()).toBe(false)
        expect(check).toHaveBeenCalledOnce()
        const verdict = m.unowned
        expect(verdict).toEqual([null])
        expect(m.refreshSupport()).toBe(false)
        expect(check).toHaveBeenCalledTimes(2)
        expect(m.unowned).not.toBe(verdict)
    })

    it('does not reuse when a style was read but that node has no geometry yet', () => {
        const f = fixture()
        f.view.fresh = f.capture()
        f.view.styleOf(0)
        const check = vi.spyOn(support, 'supportOf')
        const m = f.measurement()
        expect(m.refreshSupport()).toBe(false)
        expect(check).toHaveBeenCalledOnce()
        expect(m.unowned).toEqual([null])
    })

    it('gives capture failures precedence over current failures and publishes current failures elsewhere', () => {
        const f = fixture([-1, -1, -1])
        f.styles[0]!.rotate = '20deg'
        f.styles[1]!.rotate = '30deg'
        const capture = f.capture()
        capture.support = null
        capture.unsupported.set(f.view.list[0]!, 'captured cause')
        f.view.fresh = capture
        const m = f.measurement()
        m.measure([true, true, false])
        expect(m.refreshSupport()).toBe(false)
        expect(m.unowned).toEqual(['captured cause', 'rotate "30deg"', null])
        expect(m.refreshSupport()).toBe(false)
    })
})
