// The development-warning catalogue of ani-core (findings F-05, F-12): the
// `ANI_DEV_*` codes core itself emits, triggered through the real code path,
// with the registry's message text, subject and once-per-key rule.
import { describe, expect, it } from 'vitest'
import { ani } from '../index'
import { createManualClock } from '../testing'
import { defineCatalogue, loadRegistry, unionCodes } from './dev_catalogue_kit'

const element = () => ({ style: {} })

describe('development warning catalogue: ani-core', () => {
    defineCatalogue('core', {
        // two bindings writing one property of one element; subject: the
        // element and the property
        ANI_DEV_CONFLICTING_WRITERS() {
            const el = element()
            const values = [1, 2].map(() => {
                const value = ani.value({ translateX: 0 })
                value.bind(el)
                return value
            })
            return {
                fire: () => {
                    for (const value of values) value.set({ translateX: 50 })
                },
            }
        },
        // subject: the disposed value
        ANI_DEV_DISPOSED_USE() {
            const value = ani.value(
                { x: 0 },
                { clock: createManualClock().clock }
            )
            value.dispose()
            value.to({ x: 1 })
            return { fire: () => void value.to({ x: 2 }) }
        },
        // subject: the element and the name
        ANI_DEV_NOT_A_STYLE() {
            const value = ani.value({ x: 0 })
            value.bind(element(), ({ x }) => ({ translateY: x }))
            return { fire: () => value.set({ x: 8 }) }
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
            'ANI_DEV_NOT_A_STYLE',
        ])
        expect(unionCodes()).toHaveLength(32)
    })
})
