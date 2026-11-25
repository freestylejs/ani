import { describe, expect, it, vi } from 'vitest'
import { OPACITY_PROPERTIES } from '../../dom'
import { Fades } from '../../scope/execution/fades'
import type { Drive, DriveFade, Participant } from '../../scope/model'
import { currentFadeOpacity } from '../../scope/track_math'

function participant(role: DriveFade['role']): Participant {
    const fade: DriveFade = {
        role,
        from: role === 'lead' ? 0 : 1,
        elapsed: 0.75,
        origin: null,
        law: {
            kind: 'timing',
            duration: 1,
            curve: { value: (t) => t, slope: () => 1, slope0: 1 },
        },
    }
    const d = {
        kind: role === 'lead' ? 'track' : 'follow',
        fade,
        release: vi.fn(),
        saved: new Map([
            ['opacity', ['0.4', 'important']],
            ['translate', ['3px', '']],
        ]),
        written: new Map([
            ['opacity', '0.6'],
            ['translate', '9px'],
        ]),
        inert: { present: false, value: null },
    } as unknown as Drive
    return { element: {} as HTMLElement, drive: d } as Participant
}

function fixture() {
    const events: string[] = []
    const writes = {
        queueRestore: vi.fn(() => {
            events.push('restore')
        }),
        writeValue: vi.fn(() => {
            events.push('write')
        }),
        releaseInert: vi.fn(() => {
            events.push('inert')
        }),
    }
    const fades = new Fades(writes)
    return { events, writes, fades }
}

describe('scope/fades', () => {
    it('restores only owned opacity after adopting the authored declaration', () => {
        const f = fixture()
        const p = participant('lead')
        const d = p.drive!
        f.writes.queueRestore.mockImplementation(() => {
            expect(d.written.get('opacity')).toBe('0.6')
            f.events.push('restore')
        })
        f.fades.restoreOpacity(p.element, d)
        expect(f.writes.queueRestore).toHaveBeenCalledExactlyOnceWith(
            p.element,
            d,
            OPACITY_PROPERTIES
        )
        expect(d.saved.get('opacity')).toEqual(['0.4', 'important'])
        expect(d.written.has('opacity')).toBe(false)
        expect(d.written.get('translate')).toBe('9px')
        d.saved.delete('opacity')
        d.written.set('opacity', '0.8')
        f.fades.restoreOpacity(p.element, d)
        expect(d.written.get('opacity')).toBe('0.8')
        expect(f.events).toEqual(['restore'])
    })

    it('ends a lead fade before restoring opacity without releasing its pose or inert', () => {
        const f = fixture()
        const p = participant('lead')
        const d = p.drive!
        const release = d.release
        const inert = d.inert
        f.writes.queueRestore.mockImplementation(() => {
            expect(d.fade).toBeNull()
            expect(p.drive).toBe(d)
            f.events.push('restore')
        })
        f.fades.endFade(p)
        expect(p.drive).toBe(d)
        expect(d.kind).toBe('track')
        expect(d.fade).toBeNull()
        expect(d.release).toBe(release)
        expect(release).not.toHaveBeenCalled()
        expect(d.inert).toBe(inert)
        expect(f.events).toEqual(['restore'])
    })

    it('finishes the follower opacity once while its pose and inert stay owned', () => {
        const f = fixture()
        const p = participant('follower')
        const d = p.drive!
        const fade = d.fade!
        const inert = d.inert
        d.release = vi.fn(() => {
            f.events.push('release')
        })
        const exiting = d.release
        f.writes.writeValue.mockImplementation(() => {
            expect(fade.finished).toBe(true)
            expect(d.release).toBe(exiting)
            f.events.push('write')
        })
        f.fades.endFade(p)
        f.fades.endFade(p)
        expect(f.events).toEqual(['write', 'release'])
        expect(f.writes.writeValue).toHaveBeenCalledExactlyOnceWith(
            p.element,
            d,
            'opacity',
            '0'
        )
        expect(exiting).toHaveBeenCalledTimes(1)
        expect(d.release).toBeNull()
        expect(d.fade).toBe(fade)
        expect(fade.finished).toBe(true)
        expect(d.kind).toBe('follow')
        expect(d.inert).toBe(inert)
        f.fades.holdFinishedFollower(p)
        expect(d.kind).toBe('held')
        expect(f.events).toEqual(['write', 'release'])
        expect(p.drive).toBe(d)
    })

    it('holds only live exiting followers and leaves other drives alone', () => {
        const f = fixture()
        const lead = participant('lead')
        const held = participant('follower')
        held.drive!.kind = 'held'
        const missing = participant('lead')
        missing.drive = null
        f.fades.holdFinishedFollower(lead)
        f.fades.holdFinishedFollower(held)
        f.fades.holdFinishedFollower(missing)
        expect(f.events).toEqual([])
        expect(lead.drive?.kind).toBe('track')
        expect(held.drive?.fade?.finished).toBeUndefined()
        const live = participant('follower')
        f.fades.holdFinishedFollower(live)
        expect(live.drive?.kind).toBe('held')
        expect(live.drive?.fade?.finished).toBe(true)
        expect(f.events).toEqual(['write'])
    })

    it('drops a crossfade without settling its pose and releases inert after presence', () => {
        const f = fixture()
        const p = participant('follower')
        const d = p.drive!
        const kind = d.kind
        const release = vi.fn(() => {
            expect(d.fade).toBeNull()
            expect(d.written.has('opacity')).toBe(false)
            f.events.push('release')
        })
        d.release = release
        f.writes.queueRestore.mockImplementation(() => {
            expect(d.fade).toBeNull()
            expect(d.written.get('opacity')).toBe('0.6')
            f.events.push('restore')
        })
        f.writes.releaseInert.mockImplementation(() => {
            expect(d.release).toBeNull()
            f.events.push('inert')
        })
        f.fades.dropCrossfade(p)
        f.fades.dropCrossfade(p)
        expect(f.events).toEqual(['restore', 'release', 'inert'])
        expect(release).toHaveBeenCalledTimes(1)
        expect(f.writes.releaseInert).toHaveBeenCalledExactlyOnceWith(
            p.element,
            d
        )
        expect(d.kind).toBe(kind)
        expect(p.drive).toBe(d)
        expect(d.written.get('translate')).toBe('9px')
    })

    it('does not release a lead on crossfade drop and leaves a reversal sample intact until the drop', () => {
        const f = fixture()
        const p = participant('lead')
        const d = p.drive!
        const fade = d.fade!
        fade.elapsed = 0.25
        const release = d.release
        const sample = currentFadeOpacity(fade)
        expect(sample).toBe(0.8660254037844386)
        f.fades.holdFinishedFollower(p)
        expect(currentFadeOpacity(d.fade!)).toBe(sample)
        expect(d.fade).toBe(fade)
        f.fades.dropCrossfade(p)
        expect(d.fade).toBeNull()
        expect(d.kind).toBe('track')
        expect(d.release).toBe(release)
        expect(release).not.toHaveBeenCalled()
        expect(f.events).toEqual(['restore', 'inert'])
    })
})
