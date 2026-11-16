// The development-warning catalogue of ani-core (findings F-05, F-12): the
// two `ANI_DEV_*` codes core itself emits, triggered through the real code
// path, with the registry's message text, subject and once-per-key rule.
import { describe, expect, it } from 'vitest'
import * as a from '../index'
import { createManualClock } from '../testing'
import { defineCatalogue, loadRegistry, unionCodes } from './dev_catalogue_kit'

function element() {
    const current: Record<string, unknown> = {}
    const style = new Proxy({} as Record<string, unknown>, {
        set(_t, prop, value) {
            current[String(prop)] = value
            return true
        },
        get(_t, prop) {
            if (prop === 'setProperty') {
                return (name: string, value: unknown) => {
                    current[name] = value
                }
            }
            return current[String(prop)]
        },
    })
    return { style: style as unknown as CSSStyleDeclaration }
}

const lin = a.timing.linear()

describe('development warning catalogue: ani-core', () => {
    defineCatalogue('core', {
        // two bindings writing one property of one element; subject: the
        // element's style declaration and the property
        ANI_DEV_CONFLICTING_WRITERS() {
            const m = createManualClock()
            const el = element()
            const one = a.rafTimeline(
                a.ani({ to: { translateX: 100 }, duration: 1, timing: lin }),
                { clock: m.clock }
            )
            const two = a.rafTimeline(
                a.ani({ to: { translateX: 50 }, duration: 1, timing: lin }),
                { clock: m.clock }
            )
            one.bind(el)
            two.bind(el)
            one.play({ from: { translateX: 0 } })
            two.play({ from: { translateX: 0 } })
            m.frames(5, 16)
            return {
                fire: () => {
                    one.play({ from: { translateX: 0 } })
                    two.play({ from: { translateX: 0 } })
                    m.frames(5, 16)
                },
            }
        },
        // a method call on a disposed object; subject: the object and method
        async ANI_DEV_DISPOSED_USE() {
            const m = createManualClock()
            const line = a.rafTimeline(
                a.ani({ to: { x: 1 }, duration: 1, timing: lin }),
                { clock: m.clock }
            )
            line.dispose()
            await line.play({ from: { x: 0 } })
            return { fire: () => void line.play({ from: { x: 0 } }) }
        },
    })
})

describe('development warning catalogue: core registry rows', () => {
    it('are the union members core emits', () => {
        const core = loadRegistry()
            .filter((row) => row.package === 'core')
            .map((row) => row.code)
        expect(core.sort()).toEqual([
            'ANI_DEV_CONFLICTING_WRITERS',
            'ANI_DEV_DISPOSED_USE',
        ])
        expect(unionCodes()).toHaveLength(30)
    })
})
