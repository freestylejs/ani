// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import type { Action } from '../../plan'
import { sampleFade, sampleRadius } from '../../scope/flush/apply/handoff'
import type { Capture, DriveFade, Geometry } from '../../scope/model'
import {
    box,
    capture,
    drive,
    geometry,
    participant,
    track,
} from './flush_sample_fixtures'

const radii = (n: number) => Array.from({ length: 8 }, (_, i) => n + i)
const trackAction = (handoffFrom?: number, fadeLead = false): Action => ({
    kind: 'track',
    track,
    handoffFrom,
    fadeLead,
})
const follow = (lead: number, start = true): Action => ({
    kind: 'follow',
    lead,
    start,
})
const NONE: Action = { kind: 'none' }

function radiusFixture() {
    const list = [participant(0), participant(1), participant(2)]
    list[0]!.options = { layoutId: 'hero' }
    list[1]!.options = { layoutId: 'hero' }
    list[2]!.options = { layoutId: 'other' }
    const target = radii(31)
    const old = radii(7)
    const painted = radii(19)
    const retained = radii(53)
    const fresh = capture()
    fresh.radius.set(list[0]!, old)
    fresh.radius.set(list[1]!, painted)
    const entries: (Geometry | null)[] = [
        geometry(box(), radii(3)),
        geometry(box(), target),
        geometry(box(), radii(41)),
    ]
    const entry = {
        fresh: fresh as Capture | null,
        topology: { list },
        scratch: { geometry: entries },
    }
    const decision = { actions: [NONE, trackAction(0), NONE] }
    const roots = { sharedCount: 2 }
    const history = {
        retained: vi.fn(
            (id: string): { radius: readonly number[] | null } | undefined =>
                id === 'hero' ? { radius: retained } : undefined
        ),
    }
    const sample = () => sampleRadius(entry, decision, roots, history)
    return {
        list,
        entry,
        decision,
        roots,
        history,
        sample,
        target,
        old,
        painted,
        retained,
        fresh,
        entries,
    }
}

describe('sampleRadius (A2)', () => {
    it('uses the departing participant capture, keeps both radii array identities and takes priority over a running blend', () => {
        const f = radiusFixture()
        const d = drive()
        d.radiusBlend = { from: radii(101), to: radii(111) }
        f.list[1]!.drive = d
        const result = f.sample()
        expect([...result.keys()]).toEqual([1])
        expect(result.get(1)?.from).toBe(f.old)
        expect(result.get(1)?.to).toBe(f.target)
        expect(f.history.retained).not.toHaveBeenCalled()
        expect(d.radiusBlend.from).toEqual(radii(101))
    })

    it('uses the retained radius selected by the incoming layoutId without a fresh capture', () => {
        const f = radiusFixture()
        f.entry.fresh = null
        f.decision.actions[1] = trackAction(-1)
        const result = f.sample()
        expect(f.history.retained).toHaveBeenCalledExactlyOnceWith('hero')
        expect(result.get(1)?.from).toBe(f.retained)
        expect(result.get(1)?.to).toBe(f.target)
    })

    it('retargets from the currently painted radii, not either endpoint of a running blend', () => {
        const f = radiusFixture()
        f.decision.actions[1] = trackAction()
        const d = drive()
        d.radiusBlend = { from: radii(101), to: radii(111) }
        f.list[1]!.drive = d
        const result = f.sample()
        expect(result.get(1)?.from).toBe(f.painted)
        expect(result.get(1)?.to).toBe(f.target)
        expect(f.history.retained).not.toHaveBeenCalled()
        expect(f.fresh.radius.get(f.list[1]!)).toBe(f.painted)
    })

    it.each([
        'no shared roots',
        'non-track',
        'target opts out',
        'target geometry missing',
        'target radius missing',
        'source opts out',
        'fresh missing',
        'capture radius missing',
        'retained id missing',
        'retained lead missing',
        'retained radius missing',
        'no handoff or running blend',
        'running blend missing capture',
        'running blend missing radius',
    ] as const)('omits a blend for %s', (reason) => {
        const f = radiusFixture()
        switch (reason) {
            case 'no shared roots':
                f.roots.sharedCount = 0
                break
            case 'non-track':
                f.decision.actions[1] = { kind: 'keep' }
                break
            case 'target opts out':
                f.list[1]!.options = { layoutId: 'hero', radius: false }
                break
            case 'target geometry missing':
                f.entries[1] = null
                break
            case 'target radius missing':
                f.entries[1] = geometry()
                break
            case 'source opts out':
                f.list[0]!.options = { layoutId: 'hero', radius: false }
                break
            case 'fresh missing':
                f.entry.fresh = null
                break
            case 'capture radius missing':
                f.fresh.radius.delete(f.list[0]!)
                break
            case 'retained id missing':
                f.list[1]!.options = { radius: true }
                f.decision.actions[1] = trackAction(-1)
                break
            case 'retained lead missing':
                f.decision.actions[1] = trackAction(-1)
                f.history.retained.mockReturnValue(undefined)
                break
            case 'retained radius missing':
                f.decision.actions[1] = trackAction(-1)
                f.history.retained.mockReturnValue({ radius: null })
                break
            case 'no handoff or running blend':
                f.list[1]!.drive = drive()
                f.decision.actions[1] = trackAction()
                break
            case 'running blend missing capture':
            case 'running blend missing radius': {
                const d = drive()
                d.radiusBlend = { from: radii(101), to: radii(111) }
                f.list[1]!.drive = d
                f.decision.actions[1] = trackAction()
                if (reason === 'running blend missing capture')
                    f.entry.fresh = null
                else f.fresh.radius.delete(f.list[1]!)
                break
            }
            default:
                throw new Error(reason)
        }
        expect(f.sample().size).toBe(0)
        if (
            reason === 'retained lead missing' ||
            reason === 'retained radius missing'
        )
            expect(f.history.retained).toHaveBeenCalledExactlyOnceWith('hero')
        else expect(f.history.retained).not.toHaveBeenCalled()
    })

    it('samples independently at two incoming indices, using the zero-based departing index and a different retained id', () => {
        const f = radiusFixture()
        const other = radii(89)
        f.decision.actions[2] = trackAction(-1)
        f.history.retained.mockImplementation((id) =>
            id === 'other' ? { radius: other } : undefined
        )
        const m = f.sample()
        expect([...m.keys()]).toEqual([1, 2])
        expect(m.get(1)).toEqual({ from: f.old, to: f.target })
        expect(m.get(2)?.from).toBe(other)
        expect(m.get(2)?.to).toBe(f.entries[2]?.radius)
        expect(f.history.retained).toHaveBeenCalledExactlyOnceWith('other')
    })
})

function fade(
    role: DriveFade['role'],
    from: number,
    elapsed: number
): DriveFade {
    return { role, from, elapsed, origin: 43, law: track.law }
}
function fadeFixture() {
    const list = Array.from({ length: 5 }, (_, i) => participant(i))
    for (const p of list) p.drive = drive()
    list[1]!.drive!.fade = fade('follower', 0.8, 0.725)
    list[0]!.drive!.fade = fade('lead', 0.1, 0.3)
    list[2]!.drive!.fade = fade('lead', 0.2, 0.4)
    list[3]!.drive!.fade = fade('lead', 0.2, 0.1)
    list[4]!.drive!.fade = fade('lead', 0.6, 0.25)
    // Wrong lead at index 0, continuing follower at 2, first starting follower at 3.
    const decision = {
        actions: [
            follow(4),
            trackAction(3, true),
            follow(1, false),
            follow(1),
            follow(1),
        ],
    }
    const roots = { sharedCount: 3 }
    const sample = () => sampleFade(list, decision, roots)
    return { list, decision, roots, sample }
}

describe('sampleFade (A3)', () => {
    it('samples the two old roles before either changes, using the first newly starting follower', () => {
        const f = fadeFixture()
        const m = f.sample()
        expect([...m.keys()]).toEqual([1])
        expect(m.get(1)?.lead).toBeCloseTo(0.4, 12)
        expect(m.get(1)?.follower).toBeCloseTo(0.68, 12)
        expect(f.list[1]!.drive!.fade?.role).toBe('follower')
        expect(f.list[3]!.drive!.fade?.role).toBe('lead')
        f.list[1]!.drive!.fade = fade('lead', 0.2, 0)
        f.list[3]!.drive!.fade = fade('follower', 0.9, 0)
        expect(m.get(1)?.lead).toBeCloseTo(0.4, 12)
        expect(m.get(1)?.follower).toBeCloseTo(0.68, 12)
    })

    it.each([
        'no shared roots',
        'not track',
        'not fadeLead',
        'drive missing',
        'fade missing',
        'not follower',
        'ended',
    ] as const)('does not sample a reversal for %s', (reason) => {
        const f = fadeFixture()
        switch (reason) {
            case 'no shared roots':
                f.roots.sharedCount = 0
                break
            case 'not track':
                f.decision.actions[1] = { kind: 'keep' }
                break
            case 'not fadeLead':
                f.decision.actions[1] = trackAction(3, false)
                break
            case 'drive missing':
                f.list[1]!.drive = null
                break
            case 'fade missing':
                f.list[1]!.drive!.fade = null
                break
            case 'not follower':
                f.list[1]!.drive!.fade = fade('lead', 0.8, 0.725)
                break
            case 'ended':
                f.list[1]!.drive!.fade!.elapsed = 1
                break
            default:
                throw new Error(reason)
        }
        expect(f.sample().size).toBe(0)
    })

    it.each([
        'index missing',
        'continuing only',
        'other lead',
        'drive missing',
        'fade missing',
        'wrong role',
        'ended',
    ] as const)('defaults the departing layer to one for %s', (reason) => {
        const f = fadeFixture()
        f.decision.actions[4] = NONE
        switch (reason) {
            case 'index missing':
                f.decision.actions[3] = NONE
                break
            case 'continuing only':
                f.decision.actions[3] = follow(1, false)
                break
            case 'other lead':
                f.decision.actions[3] = follow(4)
                break
            case 'drive missing':
                f.list[3]!.drive = null
                break
            case 'fade missing':
                f.list[3]!.drive!.fade = null
                break
            case 'wrong role':
                f.list[3]!.drive!.fade = fade('follower', 0.2, 0.1)
                break
            case 'ended':
                f.list[3]!.drive!.fade!.elapsed = 1
                break
            default:
                throw new Error(reason)
        }
        const result = f.sample().get(1)
        expect(result?.lead).toBeCloseTo(0.4, 12)
        expect(result?.follower).toBe(1)
    })
})
