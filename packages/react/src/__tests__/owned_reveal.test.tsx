// @vitest-environment jsdom

// A hide that outlasts a microtask disposes an owned object (useOwned); the
// reveal must give the hook a fresh, working instance and rebind the element
// to it, and the element ref that React re-attaches before the owned slot has
// been replaced must bind nothing (its unbind is a no-op). React 19's
// `<Activity mode="hidden">` is the real mechanism: it cleans up layout
// effects and refs on hide and re-runs them on reveal. When the component does
// not render in between (the same element object, so React bails out), the
// effect finds its slot disposed and re-creates it (owned.ts); when it does
// render, the render creates the replacement itself. React 18 has no Activity;
// its Suspense hide re-renders before the effects, which owned_lifecycle.test
// covers.
import { type AniValue, ani } from '@freestylejs/ani-core'
import * as react from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useAni } from '../index'
import { createManualClock } from './clock'
import { act, mount } from './helpers'

const Activity = (
    react as unknown as {
        Activity?: react.ComponentType<{
            mode: 'visible' | 'hidden'
            children?: react.ReactNode
        }>
    }
).Activity

afterEach(() => {
    document.body.innerHTML = ''
})

/** A macrotask: the disposal microtask of the hide has long run. */
const tick = () =>
    act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0))
    })

describe.skipIf(Activity === undefined)(
    'a reveal after a hide that outlasted the microtask (React 19 Activity)',
    () => {
        const A = Activity as NonNullable<typeof Activity>

        async function reveal(sameElement: boolean) {
            const mc = createManualClock()
            const seen: AniValue<{ translateX: number }>[] = []
            function Box() {
                const box = useAni({ translateX: 0 }, { clock: mc.clock })
                seen.push(box)
                return <div ref={box.ref} style={box.style} data-box={true} />
            }
            // one element object: React bails out of rendering <Box /> when
            // only the mode changes, so the reveal runs its effect alone
            const child = <Box />
            const tree = (mode: 'visible' | 'hidden') => (
                <A mode={mode}>{sameElement ? child : <Box />}</A>
            )
            const view = await mount(tree('visible'))
            const first = seen.at(-1)!
            expect(first.disposed).toBe(false)
            await view.rerender(tree('hidden'))
            await tick()
            // the hide outlasted the microtask: the instance is gone
            expect(first.disposed).toBe(true)
            const binds = vi.spyOn(first, 'bind')
            await view.rerender(tree('visible'))
            await tick()
            const live = seen.at(-1)!
            expect(live).not.toBe(first)
            expect(live.disposed).toBe(false)
            // the ref given while the old slot was disposed bound nothing
            expect(binds).not.toHaveBeenCalled()
            // the new value drives the element
            const box = view.container.querySelector<HTMLElement>('[data-box]')!
            live.set({ translateX: 40 })
            expect(box.style.transform).toBe('translateX(40px)')
            live.to(
                { translateX: 80 },
                ani.curve({ duration: 1, ease: 'linear' })
            )
            mc.frames(5, 100)
            expect(box.style.transform).toBe('translateX(60px)')
            await view.unmount()
            expect(live.disposed).toBe(true)
            expect(mc.clock.size).toBe(0)
        }

        it('no render in between: the effect makes the value again', () =>
            reveal(true))

        // the render makes the new slot, and React gives the new element ref
        // in the layout phase, before useOwned's layout effect publishes it
        it('a render between hide and reveal: the new value drives the element', () =>
            reveal(false))
    }
)
