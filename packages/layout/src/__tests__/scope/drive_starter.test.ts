import { afterEach, describe, expect, it, vi } from 'vitest'
import * as dom from '../../dom'
import { IDENTITY_MAP } from '../../geometry'
import type { LayoutOptions } from '../../motion'
import { IDENTITY_MATRIX } from '../../scope/constants'
import { DriveStarter } from '../../scope/drive/drive_starter'
import type { Drive, Geometry, Participant } from '../../scope/model'

const poseKeys = ['translate', 'scale']
const cornerKeys = [
    'border-top-left-radius',
    'border-top-right-radius',
    'border-bottom-right-radius',
    'border-bottom-left-radius',
]
const anchorKey = 'overflow-anchor'
const box = { x: 10, y: 20, w: 80, h: 60 }
const authored = { tx: 2, ty: 3, sx: 1.2, sy: 0.8 }
const radiusSource = Array.from({ length: 8 }, (_, i) => ({
    px: i + 1,
    pct: 0.1,
}))
const oldRadius = [{ px: 7, pct: 0 }]

function geometry(radius: boolean): Geometry {
    return {
        a: box,
        box,
        ox: 40,
        oy: 30,
        inner: IDENTITY_MAP,
        rest: IDENTITY_MAP,
        fx: 0.5,
        fy: 0.5,
        authored,
        radius: radius ? [1, 2, 3, 4, 5, 6, 7, 8] : null,
        radiusSource: radius ? radiusSource : null,
        matrix: IDENTITY_MATRIX,
        unsupported: null,
    }
}

function participant(
    element: HTMLElement,
    options: LayoutOptions,
    g: Geometry
): Participant {
    return {
        element,
        options,
        order: 0,
        changed: false,
        keyChanged: false,
        dependency: null,
        lastBox: null,
        drive: null,
        hold: null,
        ride: null,
        geometry: g,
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
    }
}

function existingDrive(): Drive {
    return {
        kind: 'follow',
        track: null,
        timeline: null,
        target: box,
        elapsed: 2,
        origin: 17,
        fade: null,
        frozen: { box, velocity: { x: 1, y: 2, w: 3, h: 4 } },
        radiusBlend: null,
        lead: null,
        inert: null,
        saved: new Map([['translate', ['12px', 'important']]]),
        authored: { tx: 9, ty: 8, sx: 1, sy: 1 },
        radius: oldRadius,
        mode: 'clamp',
        run: null,
        release: null,
        written: new Map([['translate', '4px']]),
    }
}

function savedEntry(property: string): readonly [string, string] {
    return [`authored:${property}`, 'important']
}

function readEvents(properties: readonly string[]): string[] {
    return properties.flatMap((property) => [
        `value:${property}`,
        `priority:${property}`,
    ])
}

function fixture(options: LayoutOptions = {}, radius = true) {
    const events: string[] = []
    const element = {
        style: {
            getPropertyValue(property: string) {
                events.push(`value:${property}`)
                return savedEntry(property)[0]
            },
            getPropertyPriority(property: string) {
                events.push(`priority:${property}`)
                return savedEntry(property)[1]
            },
        },
    } as unknown as HTMLElement
    const g = geometry(radius)
    const p = participant(element, options, g)
    const config = {
        waapi: false,
        clock: {
            now: vi.fn(() => {
                events.push('clock')
                expect(p.drive).toBeNull()
                return 73
            }),
        },
    }
    const writes = {
        queueRestore:
            vi.fn<
                (
                    element: HTMLElement,
                    drive: Drive,
                    properties: readonly string[]
                ) => void
            >(),
    }
    const save = vi.spyOn(dom, 'save')
    const starter = new DriveStarter(config, writes)
    return { starter, p, g, config, writes, events, save }
}

afterEach(() => {
    vi.restoreAllMocks()
})

describe('DriveStarter', () => {
    it('continues the same drive, saves only missing wanted, corner and anchor declarations in that order, and refreshes the owned radius and action', () => {
        const f = fixture({ radius: true })
        const d = existingDrive()
        f.p.drive = d
        const oldOpacity = ['0.3', ''] as const
        const oldCorner = ['5px', 'important'] as const
        d.saved.set('opacity', oldOpacity)
        d.saved.set(cornerKeys[1]!, oldCorner)
        const saved = d.saved
        const written = d.written
        const originalAuthored = d.authored
        const missing = [
            'filter',
            'z-index',
            cornerKeys[0]!,
            cornerKeys[2]!,
            cornerKeys[3]!,
            anchorKey,
        ]

        const result = f.starter.ensure(
            f.p,
            'held',
            f.g,
            ['opacity', 'filter', 'z-index'],
            'none',
            true
        )

        expect(result).toBe(d)
        expect(f.p.drive).toBe(d)
        expect(d.saved).toBe(saved)
        expect(d.written).toBe(written)
        expect(d.saved.get('opacity')).toBe(oldOpacity)
        expect(d.saved.get(cornerKeys[1]!)).toBe(oldCorner)
        expect([...d.saved]).toEqual([
            ['translate', ['12px', 'important']],
            ['opacity', oldOpacity],
            [cornerKeys[1], oldCorner],
            ...missing.map((property) => [property, savedEntry(property)]),
        ])
        expect(f.save).toHaveBeenCalledExactlyOnceWith(f.p.element, missing)
        expect(f.events).toEqual(readEvents(missing))
        expect(d.radius).toBe(f.g.radiusSource)
        expect(d.frozen).toBeNull()
        expect(d.kind).toBe('held')
        expect(d.authored).toBe(originalAuthored)
        expect(d.origin).toBe(17)
        expect(d.elapsed).toBe(2)
        expect(d.mode).toBe('clamp')
        expect([...d.written]).toEqual([['translate', '4px']])
        expect(f.config.clock.now).not.toHaveBeenCalled()
        expect(f.writes.queueRestore).not.toHaveBeenCalled()
    })

    it('queues the corner restore before deleting either saved or written declarations, then clears radius', () => {
        const f = fixture({ radius: false })
        const d = existingDrive()
        f.p.drive = d
        for (const property of cornerKeys) {
            d.saved.set(property, savedEntry(property))
            d.written.set(property, '1px')
        }
        const deleteSaved = d.saved.delete.bind(d.saved)
        const deleteWritten = d.written.delete.bind(d.written)
        vi.spyOn(d.saved, 'delete').mockImplementation((property) => {
            f.events.push(`saved:${property}`)
            return deleteSaved(property)
        })
        vi.spyOn(d.written, 'delete').mockImplementation((property) => {
            f.events.push(`written:${property}`)
            return deleteWritten(property)
        })
        f.writes.queueRestore.mockImplementation(
            (element, drive, properties) => {
                f.events.push('restore')
                expect(element).toBe(f.p.element)
                expect(drive).toBe(d)
                expect(properties).toBe(dom.RADIUS_PROPERTIES)
                expect([...d.saved.keys()]).toEqual([
                    'translate',
                    ...cornerKeys,
                ])
                expect([...d.written.keys()]).toEqual([
                    'translate',
                    ...cornerKeys,
                ])
                expect(d.radius).toBe(oldRadius)
            }
        )

        expect(f.starter.ensure(f.p, 'static', f.g, [], 'jump', false)).toBe(d)
        expect(f.writes.queueRestore).toHaveBeenCalledTimes(1)
        expect(f.events).toEqual([
            'restore',
            ...cornerKeys.flatMap((property) => [
                `saved:${property}`,
                `written:${property}`,
            ]),
        ])
        expect([...d.saved]).toEqual([['translate', ['12px', 'important']]])
        expect([...d.written]).toEqual([['translate', '4px']])
        expect(d.radius).toBeNull()
    })

    it('does not queue a corner restore without the first saved corner', () => {
        const f = fixture({ radius: false })
        f.p.drive = existingDrive()
        f.starter.ensure(f.p, 'static', f.g, [], 'none', false)
        expect(f.writes.queueRestore).not.toHaveBeenCalled()
        expect(f.events).toEqual([])
    })

    it('does not read unavailable corner geometry, but refreshes the radius source when corners are owned', () => {
        const f = fixture({ radius: true }, false)
        const d = existingDrive()
        f.p.drive = d
        f.starter.ensure(f.p, 'static', f.g, [], 'none', false)
        expect(f.save).toHaveBeenCalledExactlyOnceWith(f.p.element, [])
        expect(f.events).toEqual([])
        expect(d.radius).toBeNull()
        expect(f.writes.queueRestore).not.toHaveBeenCalled()
    })

    const rafCases: {
        readonly name: string
        readonly options: LayoutOptions
        readonly radius: boolean
        readonly properties: readonly string[]
        readonly anchor: boolean
        readonly keys: readonly string[]
        readonly poseOnly: boolean
    }[] = [
        {
            name: 'pose only',
            options: { radius: false },
            radius: true,
            properties: [],
            anchor: false,
            keys: poseKeys,
            poseOnly: true,
        },
        {
            name: 'extra properties',
            options: {},
            radius: false,
            properties: ['opacity', 'filter'],
            anchor: false,
            keys: [...poseKeys, 'opacity', 'filter'],
            poseOnly: false,
        },
        {
            name: 'corners',
            options: { layoutId: 'shared' },
            radius: true,
            properties: [],
            anchor: false,
            keys: [...poseKeys, ...cornerKeys],
            poseOnly: false,
        },
        {
            name: 'anchor',
            options: {},
            radius: false,
            properties: [],
            anchor: true,
            keys: [...poseKeys, anchorKey],
            poseOnly: false,
        },
        {
            name: 'properties, corners and anchor',
            options: { radius: true },
            radius: true,
            properties: ['opacity', 'filter'],
            anchor: true,
            keys: [...poseKeys, 'opacity', 'filter', ...cornerKeys, anchorKey],
            poseOnly: false,
        },
        {
            name: 'owned corners without measured radius',
            options: { radius: true },
            radius: false,
            properties: [],
            anchor: false,
            keys: poseKeys,
            poseOnly: true,
        },
    ]

    it.each(rafCases)('starts a new RAF drive with $name', (c) => {
        const f = fixture(c.options, c.radius)
        const d = f.starter.ensure(
            f.p,
            'track',
            f.g,
            c.properties,
            'clamp',
            c.anchor
        )
        expect(f.p.drive).toBe(d)
        expect(Object.keys(d)).toEqual([
            'kind',
            'track',
            'timeline',
            'target',
            'elapsed',
            'origin',
            'fade',
            'frozen',
            'radiusBlend',
            'lead',
            'inert',
            'saved',
            'authored',
            'radius',
            'mode',
            'run',
            'release',
            'written',
        ])
        expect(d).toEqual({
            kind: 'track',
            track: null,
            timeline: null,
            target: null,
            elapsed: 0,
            origin: 73,
            fade: null,
            frozen: null,
            radiusBlend: null,
            lead: null,
            inert: null,
            saved: new Map(
                c.keys.map((property) => [property, savedEntry(property)])
            ),
            authored,
            radius: f.g.radiusSource,
            mode: 'clamp',
            run: null,
            release: null,
            written: new Map(),
        })
        expect(d.authored).toBe(f.g.authored)
        expect(d.radius).toBe(f.g.radiusSource)
        expect([...d.saved.keys()]).toEqual(c.keys)
        expect(d.saved).not.toBe(d.written)
        expect(f.save).toHaveBeenCalledExactlyOnceWith(f.p.element, c.keys)
        const saveProperties = f.save.mock.calls[0]![1]
        if (c.poseOnly) expect(saveProperties).toBe(dom.POSE_PROPERTIES)
        else expect(saveProperties).not.toBe(dom.POSE_PROPERTIES)
        expect(f.events).toEqual(['clock', ...readEvents(c.keys)])
        expect(f.config.clock.now).toHaveBeenCalledTimes(1)
        expect(f.writes.queueRestore).not.toHaveBeenCalled()
    })

    it('reads WAAPI mode live and starts without saving any inline declaration, even with all extras', () => {
        const f = fixture({ radius: true })
        f.config.waapi = true
        const d = f.starter.ensure(
            f.p,
            'static',
            f.g,
            ['opacity'],
            'jump',
            true
        )
        expect(f.p.drive).toBe(d)
        expect(d.saved.size).toBe(0)
        expect(d.written.size).toBe(0)
        expect(d.origin).toBe(73)
        expect(d.kind).toBe('static')
        expect(d.mode).toBe('jump')
        expect(d.radius).toBe(f.g.radiusSource)
        expect(f.save).toHaveBeenCalledExactlyOnceWith(f.p.element, [])
        expect(f.events).toEqual(['clock'])
        expect(f.config.clock.now).toHaveBeenCalledTimes(1)
        expect(f.writes.queueRestore).not.toHaveBeenCalled()
    })
})
