// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { type LeaseMember, TouchActionLease } from '../lease/lease'
import type { TouchActionNeed } from '../lease/touch_action'
import { PointerTracker } from '../tracker/tracker'

/**
 * jsdom reports `touch-action` and `user-select` (stylesheet and inline) in
 * computed style, but not `-webkit-user-select` nor `-webkit-touch-callout`, and
 * it drops `-webkit-touch-callout` from an inline style. The `-webkit-*` rows
 * below use a stubbed computed style and the `setProperty` calls; reading the
 * values back from a real engine is the browser tier's (G-9.1: "write and read
 * back" in Chromium and WebKit).
 */

interface Member extends LeaseMember {
    need: TouchActionNeed | null
    suppress: boolean
}

const member = (
    need: TouchActionNeed | null = 'none',
    suppress = false
): Member => ({
    need,
    suppress,
    touchActionNeed() {
        return this.need
    },
    suppressesNativeUi() {
        return this.suppress
    },
})

const leased: { lease: TouchActionLease; member: Member }[] = []
const reports: { code: string; detail: Readonly<Record<string, unknown>> }[] =
    []

function acquire(element: Element, m: Member): TouchActionLease {
    const lease = TouchActionLease.acquire(element, m)
    if (!lease) throw new Error('no lease')
    leased.push({ lease, member: m })
    return lease
}

function element(css = '', className = ''): HTMLElement {
    if (css) {
        const style = document.createElement('style')
        style.textContent = css
        document.head.appendChild(style)
    }
    const el = document.createElement('div')
    el.className = className
    document.body.appendChild(el)
    return el
}

const watch = () =>
    PointerTracker.for(document).setDiagnostic((code, detail) =>
        reports.push({ code, detail })
    )

afterEach(() => {
    for (const { lease, member: m } of leased.splice(0)) lease.release(m)
    TouchActionLease.setPressLive(document, false)
    PointerTracker.for(document).setDiagnostic(null)
    reports.length = 0
    document.body.innerHTML = ''
    document.head.innerHTML = ''
    vi.restoreAllMocks()
})

describe('touch-action derivation and ownership (G-5.4)', () => {
    it('reads the computed style once per lease, however many members and refreshes', () => {
        const el = element()
        const read = vi.spyOn(document.defaultView!, 'getComputedStyle')
        const a = member('none')
        const b = member('manipulation')
        const lease = acquire(el, a)
        acquire(el, b)
        lease.refresh()
        lease.release(b)
        leased.pop()
        expect(read).toHaveBeenCalledTimes(1)
        // a lease released at its last member is a new read at the next attach
        lease.release(a)
        leased.splice(0)
        const again = member('none')
        acquire(el, again)
        expect(read).toHaveBeenCalledTimes(2)
    })

    it('writes the derived value inline when the computed value is auto', () => {
        const el = element()
        acquire(el, member('none'))
        expect(el.style.getPropertyValue('touch-action')).toBe('none')
        const tap = element()
        acquire(tap, member('manipulation'))
        expect(tap.style.getPropertyValue('touch-action')).toBe('manipulation')
    })

    it('combines the attached members and recomputes when one changes', () => {
        const el = element()
        const pan = member('pan-y')
        const lease = acquire(el, pan)
        expect(el.style.getPropertyValue('touch-action')).toBe('pan-y')
        const tap = member('manipulation')
        acquire(el, tap)
        expect(el.style.getPropertyValue('touch-action')).toBe('pan-y')
        const other = member('pan-x')
        acquire(el, other)
        expect(el.style.getPropertyValue('touch-action')).toBe('none')
        other.need = null
        lease.refresh()
        expect(el.style.getPropertyValue('touch-action')).toBe('pan-y')
        pan.need = 'none'
        lease.refresh()
        expect(el.style.getPropertyValue('touch-action')).toBe('none')
    })

    it('a member that needs nothing writes nothing (touchAction: false)', () => {
        const el = element()
        acquire(el, member(null))
        expect(el.getAttribute('style')).toBeNull()
    })

    it('never overwrites a stylesheet value, and reports a less restrictive one once', () => {
        watch()
        const el = element('.s { touch-action: pan-y }', 's')
        const m = member('none')
        const lease = acquire(el, m)
        expect(el.style.getPropertyValue('touch-action')).toBe('')
        expect(reports).toEqual([
            {
                code: 'ANI_DEV_GESTURE_TOUCH_ACTION',
                detail: {
                    participant: 'div.s',
                    scroller: null,
                    declared: 'pan-y',
                    needed: 'none',
                },
            },
        ])
        lease.refresh()
        lease.refresh()
        expect(reports).toHaveLength(1)
        expect(lease.inForce()).toBe('pan-y')
    })

    it('never overwrites an inline author value either', () => {
        watch()
        const el = element()
        el.style.setProperty('touch-action', 'manipulation')
        acquire(el, member('none'))
        expect(el.style.getPropertyValue('touch-action')).toBe('manipulation')
        expect(reports.map((r) => r.code)).toEqual([
            'ANI_DEV_GESTURE_TOUCH_ACTION',
        ])
        expect(reports[0]!.detail).toMatchObject({
            declared: 'manipulation',
            needed: 'none',
        })
    })

    it('reports nothing for an author value at least as restrictive as needed', () => {
        watch()
        const el = element('.n { touch-action: none }', 'n')
        const lease = acquire(el, member('pan-x'))
        expect(reports).toEqual([])
        expect(lease.inForce()).toBe('none')
        expect(el.style.getPropertyValue('touch-action')).toBe('')
    })

    it('reports nothing without a diagnostic sink, and a throwing sink changes nothing', () => {
        const el = element('.s { touch-action: pan-y }', 's')
        expect(() => acquire(el, member('none'))).not.toThrow()
        PointerTracker.for(document).setDiagnostic(() => {
            throw new Error('broken sink')
        })
        const other = element('.s { touch-action: pan-y }', 's')
        expect(() => acquire(other, member('none'))).not.toThrow()
    })

    it('inForce is the derived value, or auto with nothing derived', () => {
        const el = element()
        const m = member('pan-x')
        const lease = acquire(el, m)
        expect(lease.inForce()).toBe('pan-x')
        m.need = null
        expect(lease.inForce()).toBe('auto')
    })

    it('has no lease for a window-less document', () => {
        const foreign = document.implementation.createHTMLDocument('')
        expect(
            TouchActionLease.acquire(foreign.createElement('div'), member())
        ).toBeNull()
    })
})

describe('ref-counting and restoration', () => {
    it('keeps the value while any member remains and restores at the last release', () => {
        const el = element()
        const a = member('none')
        const b = member('manipulation')
        const lease = acquire(el, a)
        acquire(el, b)
        lease.release(a)
        leased.shift()
        // only the tap remains: the value is recomputed from it
        expect(el.style.getPropertyValue('touch-action')).toBe('manipulation')
        lease.release(b)
        leased.shift()
        expect(el.style.getPropertyValue('touch-action')).toBe('')
        expect(el.getAttribute('style') ?? '').toBe('')
    })

    it('restores a prior inline value (and its priority) that computed as auto', () => {
        const el = element()
        el.style.setProperty('touch-action', 'auto', 'important')
        const m = member('none')
        const lease = acquire(el, m)
        expect(el.style.getPropertyValue('touch-action')).toBe('none')
        lease.release(m)
        leased.pop()
        expect(el.style.getPropertyValue('touch-action')).toBe('auto')
        expect(el.style.getPropertyPriority('touch-action')).toBe('important')
    })

    it('a second release of the same member does nothing', () => {
        const el = element()
        const m = member('none')
        const lease = acquire(el, m)
        lease.release(m)
        leased.pop()
        expect(() => lease.release(m)).not.toThrow()
        expect(el.style.getPropertyValue('touch-action')).toBe('')
    })

    it('restores only if the inline value is still the one the lease wrote', () => {
        const el = element()
        const m = member('none')
        const lease = acquire(el, m)
        el.style.setProperty('touch-action', 'pan-y') // the page changed it meanwhile
        lease.release(m)
        leased.pop()
        expect(el.style.getPropertyValue('touch-action')).toBe('pan-y')
    })
})

describe('no change during a live press (G-5.4)', () => {
    it('defers the first write until no pointer is down', () => {
        const el = element()
        TouchActionLease.setPressLive(document, true)
        acquire(el, member('none'))
        expect(el.style.getPropertyValue('touch-action')).toBe('')
        TouchActionLease.setPressLive(document, false)
        expect(el.style.getPropertyValue('touch-action')).toBe('none')
    })

    it('defers a change of options and applies it once after the press', () => {
        const el = element()
        const m = member('manipulation')
        const lease = acquire(el, m)
        expect(el.style.getPropertyValue('touch-action')).toBe('manipulation')
        TouchActionLease.setPressLive(document, true)
        m.need = 'pan-x'
        lease.refresh()
        lease.refresh()
        expect(el.style.getPropertyValue('touch-action')).toBe('manipulation')
        const write = vi.spyOn(el.style, 'setProperty')
        TouchActionLease.setPressLive(document, false)
        expect(el.style.getPropertyValue('touch-action')).toBe('pan-x')
        expect(write).toHaveBeenCalledTimes(1)
    })

    it('releasing the last member during a press restores at once and is not resurrected', () => {
        const el = element()
        const m = member('none')
        const lease = acquire(el, m)
        TouchActionLease.setPressLive(document, true)
        m.need = 'pan-x'
        lease.refresh() // deferred
        lease.release(m)
        leased.pop()
        expect(el.style.getPropertyValue('touch-action')).toBe('')
        TouchActionLease.setPressLive(document, false)
        expect(el.style.getPropertyValue('touch-action')).toBe('')
    })

    it('setPressLive(false) with nothing deferred is a no-op', () => {
        expect(() =>
            TouchActionLease.setPressLive(document, false)
        ).not.toThrow()
    })
})

describe('native UI of a LongPress (G-5.8), as far as jsdom reports it', () => {
    it('writes user-select none for a default (auto) value, restores it at the last release', () => {
        const el = element('.u { user-select: auto }', 'u')
        const m = member('manipulation', true)
        const lease = acquire(el, m)
        expect(el.style.getPropertyValue('user-select')).toBe('none')
        lease.release(m)
        leased.pop()
        expect(el.style.getPropertyValue('user-select')).toBe('')
    })

    it("native: 'keep' writes nothing", () => {
        const el = element('.u { user-select: auto }', 'u')
        acquire(el, member('manipulation', false))
        expect(el.style.getPropertyValue('user-select')).toBe('')
    })

    it('turning suppression off removes what the lease wrote', () => {
        const el = element('.u { user-select: auto }', 'u')
        const m = member('manipulation', true)
        const lease = acquire(el, m)
        expect(el.style.getPropertyValue('user-select')).toBe('none')
        m.suppress = false
        lease.refresh()
        expect(el.style.getPropertyValue('user-select')).toBe('')
    })

    it('skips a property the engine does not report (empty computed value)', () => {
        const el = element()
        const set = vi.spyOn(el.style, 'setProperty')
        acquire(el, member('manipulation', true))
        // jsdom reports an unset user-select as '': skipped. Only touch-action is written.
        expect(set.mock.calls.map(([name]) => name)).toEqual(['touch-action'])
    })

    it('never overwrites an author value, and reports it once as ANI_DEV_GESTURE_NATIVE_UI', () => {
        watch()
        const el = element('.u { user-select: all }', 'u')
        const m = member('manipulation', true)
        const lease = acquire(el, m)
        lease.refresh()
        lease.refresh()
        expect(el.style.getPropertyValue('user-select')).toBe('')
        expect(
            reports.filter((r) => r.code === 'ANI_DEV_GESTURE_NATIVE_UI')
        ).toEqual([
            {
                code: 'ANI_DEV_GESTURE_NATIVE_UI',
                detail: {
                    participant: 'div.u',
                    property: 'user-select',
                    value: 'all',
                },
            },
        ])
    })

    it('an author value that already is none is neither reported nor rewritten', () => {
        watch()
        const el = element('.u { user-select: none }', 'u')
        acquire(el, member('manipulation', true))
        expect(
            reports.filter((r) => r.code === 'ANI_DEV_GESTURE_NATIVE_UI')
        ).toEqual([])
        expect(el.style.getPropertyValue('user-select')).toBe('')
    })

    it('an author value is reported only when suppression is requested', () => {
        watch()
        const el = element('.u { user-select: all }', 'u')
        acquire(el, member('manipulation', false))
        expect(reports).toEqual([])
    })

    describe('the -webkit-* properties (stubbed computed style; browser tier reads them back)', () => {
        const stub = (values: Record<string, string>) =>
            vi
                .spyOn(document.defaultView!, 'getComputedStyle')
                .mockImplementation(
                    () =>
                        ({
                            getPropertyValue: (name: string) =>
                                values[name] ?? '',
                        }) as unknown as CSSStyleDeclaration
                )

        it('writes none for each property whose computed value is its default', () => {
            const el = element()
            stub({
                'touch-action': 'auto',
                '-webkit-touch-callout': 'default',
                '-webkit-user-select': 'auto',
                'user-select': 'auto',
            })
            const set = vi.spyOn(el.style, 'setProperty')
            const m = member('manipulation', true)
            const lease = acquire(el, m)
            const written = Object.fromEntries(
                set.mock.calls.map(([n, v]) => [n, v])
            )
            expect(written).toEqual({
                'touch-action': 'manipulation',
                '-webkit-touch-callout': 'none',
                '-webkit-user-select': 'none',
                'user-select': 'none',
            })
            expect(el.style.getPropertyValue('-webkit-user-select')).toBe(
                'none'
            )
            lease.release(m)
            leased.pop()
            expect(el.style.getPropertyValue('-webkit-user-select')).toBe('')
            expect(el.style.getPropertyValue('user-select')).toBe('')
        })

        it('reports each author value in the way, by property, once', () => {
            watch()
            const el = element()
            stub({
                'touch-action': 'auto',
                '-webkit-touch-callout': 'default',
                '-webkit-user-select': 'all',
                'user-select': 'contain',
            })
            const set = vi.spyOn(el.style, 'setProperty')
            const lease = acquire(el, member('manipulation', true))
            lease.refresh()
            const native = reports
                .filter((r) => r.code === 'ANI_DEV_GESTURE_NATIVE_UI')
                .map((r) => r.detail)
            expect(native).toEqual([
                {
                    participant: 'div',
                    property: '-webkit-user-select',
                    value: 'all',
                },
                {
                    participant: 'div',
                    property: 'user-select',
                    value: 'contain',
                },
            ])
            const names = set.mock.calls.map(([name]) => name)
            expect(names).toContain('-webkit-touch-callout')
            expect(names).not.toContain('-webkit-user-select')
            expect(names).not.toContain('user-select')
        })
    })
})
