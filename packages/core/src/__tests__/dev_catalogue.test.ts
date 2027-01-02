// The development-warning catalogue of ani-core (findings F-05, F-12): the
// `ANI_DEV_*` codes core itself emits, triggered through the real code path,
// with the registry's message text, subject and once-per-key rule.
import { describe, expect, it } from 'vitest'
import { ani, createClock } from '../index'
import { createManualClock } from '../testing'
import { defineCatalogue, loadRegistry } from './dev_catalogue_kit'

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
        // a clock with no requestAnimationFrame outside a worker: once a process
        ANI_DEV_NO_FRAMES() {
            const value = ani.value({ x: 0 }, { clock: createClock() })
            value.to({ x: 1 })
            return { once: 'page', fire: () => void value.to({ x: 2 }) }
        },
        // a given frame earlier than the last: once a process
        ANI_DEV_FRAME_BACK() {
            const clock = createClock({ frames: 'manual' })
            clock.frame(100)
            clock.frame(50)
            return { once: 'page', fire: () => void clock.frame(10) }
        },
        // an onUpdate frame read after its call: once a process
        ANI_DEV_LATE_FRAME_READ() {
            const manual = createManualClock()
            const value = ani.value({ x: 0 }, { clock: manual.clock })
            let kept: { readonly value: unknown } | null = null
            value.onUpdate((frame) => {
                kept ??= frame
            })
            value.set({ x: 1 })
            void kept!.value
            return {
                once: 'page',
                fire: () => {
                    kept = null
                    value.set({ x: 2 })
                    void kept!.value
                },
            }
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
            'ANI_DEV_FRAME_BACK',
            'ANI_DEV_LATE_FRAME_READ',
            'ANI_DEV_NO_FRAMES',
        ])
    })
})
