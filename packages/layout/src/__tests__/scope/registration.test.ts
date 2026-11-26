// @vitest-environment jsdom

import { describe, expect, it } from 'vitest'
import {
    type LayoutMotion,
    type LayoutOptions,
    resolveMotion,
} from '../../motion'
import { Registration } from '../../scope/lifecycle/registration'
import type { Participant } from '../../scope/model'

function fixture() {
    const log: unknown[] = []
    const registered = new Map<HTMLElement, Participant>()
    const roots = new Map<Element, ShadowRoot>()
    const state = {
        closed: false,
        waapi: false,
        motion: undefined as LayoutMotion | undefined,
        claim: (): void => undefined,
        assertDocument: (): void => undefined,
        shared: 0,
    }
    const registration = new Registration({
        participants: {
            assertDocument(element) {
                log.push(['assertDocument', element])
                state.assertDocument()
            },
            get closed() {
                log.push('closed')
                return state.closed
            },
            claim(element) {
                log.push(['claim', element])
                state.claim()
            },
            get(element) {
                log.push(['get', element])
                return registered.get(element)
            },
            register(element, options) {
                log.push(['register', element, options])
                const p = {
                    element,
                    options,
                    changed: false,
                    keyChanged: false,
                    motion: null,
                } as Participant
                registered.set(element, p)
                return p
            },
            keys() {
                log.push('keys')
                return registered.keys()
            },
        },
        roots: {
            trackRoot(p) {
                log.push(['trackRoot', p])
            },
            share(options, sign) {
                log.push(['share', options, sign])
                if (options.layoutId !== undefined) state.shared += sign
            },
            sync() {
                log.push('sync')
            },
            rootsWith(element) {
                log.push(['rootsWith', element])
                return roots
            },
        },
        config: {
            get groupMotion() {
                log.push('groupMotion')
                return state.motion
            },
            get waapi() {
                log.push('waapi')
                return state.waapi
            },
        },
        dev: {
            added(element) {
                log.push(['added', element])
            },
        },
        departures: {
            remove(self, element) {
                log.push(['remove', self, element])
            },
            resetKey(p) {
                log.push(['resetKey', p, p.options, p.motion])
            },
        },
    })
    return { log, registered, roots, state, registration }
}

describe('Registration', () => {
    it('stores its ports without calling or reading any of them', () => {
        const f = fixture()
        expect(f.log).toEqual([])
    })

    it.each([
        'add',
        'set',
    ] as const)('%s validates options and merged motion before document validation or lookup', (method) => {
        const f = fixture()
        const el = document.createElement('div')
        f.state.closed = true
        expect(() => f.registration[method](el, { layoutId: '' })).toThrow(
            /layoutId must be a non-empty string/
        )
        expect(f.log).toEqual([])

        f.state.motion = { type: 'spring' }
        expect(() =>
            f.registration[method](el, { motion: { duration: 0 } })
        ).toThrow(/a spring motion needs a duration > 0/)
        expect(f.log).toEqual(['groupMotion'])

        f.log.length = 0
        const fault = new Error('wrong document')
        f.state.assertDocument = () => {
            throw fault
        }
        expect(() => f.registration[method](el, {})).toThrow(fault)
        expect(f.log).toEqual(['groupMotion', ['assertDocument', el]])
    })

    it('validates before a closed add and returns the same no-op without claiming', () => {
        const f = fixture()
        const el = document.createElement('div')
        f.state.closed = true
        const remove = f.registration.add(el)
        expect(f.log).toEqual([
            'groupMotion',
            ['assertDocument', el],
            'waapi',
            'closed',
        ])
        f.log.length = 0
        remove()
        expect(f.log).toEqual([])
        expect(f.registration.add(el)).toBe(remove)
    })

    it('validates before an absent set and does not claim, register or sync', () => {
        const f = fixture()
        const el = document.createElement('div')
        expect(f.registration.set(el, {})).toBeUndefined()
        expect(f.log).toEqual([
            'groupMotion',
            ['assertDocument', el],
            'waapi',
            ['get', el],
        ])
    })

    it('a rejected claim runs after validation and before the registry lookup', () => {
        const f = fixture()
        const el = document.createElement('div')
        const fault = new Error('claimed elsewhere')
        f.state.claim = () => {
            throw fault
        }
        expect(() => f.registration.add(el)).toThrow(fault)
        expect(f.log).toEqual([
            'groupMotion',
            ['assertDocument', el],
            'waapi',
            'closed',
            ['claim', el],
        ])
        expect(f.registered.size).toBe(0)
    })

    it('registers, tracks, shares, notifies dev and syncs in order', () => {
        const f = fixture()
        const el = document.createElement('div')
        const options = { layoutId: 'card' }
        f.registration.add(el, options)
        const p = f.registered.get(el)!
        expect(p.options).toBe(options)
        expect(f.log).toEqual([
            'groupMotion',
            ['assertDocument', el],
            'waapi',
            'closed',
            ['claim', el],
            ['get', el],
            ['register', el, options],
            ['trackRoot', p],
            ['share', options, 1],
            ['added', el],
            'sync',
        ])
        expect(f.state.shared).toBe(1)
    })

    it('re-adds without registering again and gives each add its own remover capturing the same participant', () => {
        const f = fixture()
        const el = document.createElement('div')
        const first = { layoutId: 'a', radius: false }
        const next = { layoutId: 'b', radius: false }
        const remove = f.registration.add(el, first)
        const p = f.registered.get(el)!
        f.log.length = 0
        const removeAgain = f.registration.add(el, next)
        expect(removeAgain).not.toBe(remove)
        expect(f.registered.get(el)).toBe(p)
        expect(p.options).toBe(next)
        expect(f.log).toEqual([
            'groupMotion',
            ['assertDocument', el],
            'waapi',
            'closed',
            ['claim', el],
            ['get', el],
            'groupMotion',
            ['share', first, -1],
            ['share', next, 1],
            'sync',
        ])
        expect(f.state.shared).toBe(1)

        // Even with a new registry entry, the captured self is passed to
        // Departures. Its call-time identity guard is tested there.
        f.registered.delete(el)
        f.registration.add(el)
        f.log.length = 0
        remove()
        removeAgain()
        expect(f.log).toEqual([
            ['remove', p, el],
            ['remove', p, el],
        ])
    })

    it('uses Object.is for the old and new layout key and resets before replacing options', () => {
        const f = fixture()
        const el = document.createElement('div')
        const first = { layoutKey: Number.NaN }
        const same = { layoutKey: Number.NaN }
        f.registration.add(el, first)
        const p = f.registered.get(el)!
        const motion = { mode: 'none', value: resolveMotion([]) }
        p.motion = motion
        f.log.length = 0
        f.registration.set(el, same)
        expect(f.log).toEqual([
            'groupMotion',
            ['assertDocument', el],
            'waapi',
            ['get', el],
            'groupMotion',
            ['share', first, -1],
            ['share', same, 1],
            'sync',
        ])
        expect(p.options).toBe(same)
        expect(p.motion).toBeNull()
        expect(p.changed).toBe(false)

        const positive = { layoutKey: 0 }
        f.registration.set(el, positive)
        p.motion = motion
        f.log.length = 0
        const negative = { layoutKey: -0 }
        f.registration.set(el, negative)
        expect(f.log).toEqual([
            'groupMotion',
            ['assertDocument', el],
            'waapi',
            ['get', el],
            ['resetKey', p, positive, motion],
            ['share', positive, -1],
            ['share', negative, 1],
            'sync',
        ])
        expect(p.options).toBe(negative)
        expect(p.motion).toBeNull()
    })

    it('shares in both directions and invalidates cached motion even for equivalent track options', () => {
        const f = fixture()
        const el = document.createElement('div')
        const first = { layoutId: 'a', radius: false }
        const without = { radius: false }
        const withId = { layoutId: 'b', radius: false }
        f.registration.add(el, first)
        const p = f.registered.get(el)!
        const motion = { mode: 'none', value: resolveMotion([]) }
        p.motion = motion
        f.log.length = 0
        f.registration.set(el, without)
        expect(f.log.slice(-3)).toEqual([
            ['share', first, -1],
            ['share', without, 1],
            'sync',
        ])
        expect(f.state.shared).toBe(0)
        expect(p.changed).toBe(false)
        expect(p.motion).toBeNull()

        p.motion = motion
        f.log.length = 0
        f.registration.set(el, withId)
        expect(f.log.slice(-3)).toEqual([
            ['share', without, -1],
            ['share', withId, 1],
            'sync',
        ])
        expect(f.state.shared).toBe(1)
        expect(p.changed).toBe(false)
        expect(p.motion).toBeNull()
    })

    it('marks a changed effective motion and does not clear an existing changed flag for equivalent options', () => {
        const f = fixture()
        const el = document.createElement('div')
        f.state.motion = { duration: 0.4 }
        f.registration.add(el)
        const p = f.registered.get(el)!
        p.motion = {
            mode: 'none',
            value: resolveMotion([f.state.motion]),
        }
        f.registration.set(el, { motion: { duration: 0.4 } })
        expect(p.changed).toBe(false)
        expect(p.motion).toBeNull()

        p.motion = {
            mode: 'none',
            value: resolveMotion([f.state.motion]),
        }
        f.registration.set(el, { motion: { duration: 0.2 } })
        expect(p.changed).toBe(true)
        expect(p.motion).toBeNull()
        f.registration.set(el, { motion: { duration: 0.2 } })
        expect(p.changed).toBe(true)
    })

    it.each([
        'add',
        'set',
    ] as const)('%s checks WAAPI options before nesting and before terminal or missing registration', (method) => {
        const f = fixture()
        f.state.waapi = true
        f.state.closed = true
        const el = document.createElement('div')
        expect(() => f.registration[method](el, {})).toThrow(
            /the 'waapi' engine animates layout: 'position' participants only/
        )
        expect(f.log).toEqual(['groupMotion', ['assertDocument', el], 'waapi'])
    })

    it('accepts inherited and participant spring motions on flat WAAPI add and set', () => {
        const f = fixture()
        f.state.waapi = true
        f.state.motion = { type: 'spring', duration: 0.4 }
        const el = document.createElement('div')
        f.registration.add(el, { layout: 'position' })
        expect(f.registered.get(el)?.options).toEqual({ layout: 'position' })
        f.registration.set(el, {
            layout: 'position',
            motion: { type: 'spring', bounce: 0.3 },
        })
        expect(f.registered.get(el)?.options.motion).toEqual({
            type: 'spring',
            bounce: 0.3,
        })
        expect(f.registered.get(el)?.changed).toBe(true)
    })

    it.each([
        false,
        true,
    ])('checks both directions of a nested closed-slot participant (slot first: %s)', (slotFirst) => {
        const f = fixture()
        f.state.waapi = true
        const host = document.createElement('div')
        const root = host.attachShadow({ mode: 'closed' })
        const slot = document.createElement('slot')
        const child = document.createElement('div')
        root.append(slot)
        host.append(child)
        f.roots.set(host, root)
        const first = slotFirst ? slot : child
        const next = slotFirst ? child : slot
        const options: LayoutOptions = { layout: 'position' }
        f.registration.add(first, options)
        f.registration.set(first, options)
        f.log.length = 0
        // Both the closed add and the missing set must reject nesting
        // before they can take their terminal no-op paths.
        f.state.closed = true
        expect(() => f.registration.add(next, options)).toThrow(
            /nested participant needs the 'raf' engine/
        )
        const validation = [
            'groupMotion',
            ['assertDocument', next],
            'waapi',
            ['rootsWith', next],
            'keys',
        ]
        expect(f.log).toEqual(validation)
        f.log.length = 0
        expect(() => f.registration.set(next, options)).toThrow(
            /nested participant needs the 'raf' engine/
        )
        expect(f.log).toEqual(validation)
    })
})
