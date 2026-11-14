// @vitest-environment jsdom

// Recipe A8, `AnimatePresence custom` (API.md, guide Presence): `custom` is
// data, not an exit-variant resolver. Every child reads it through
// `usePresence().custom`, including a departing child, whose own props are
// frozen at the render that removed it: the use case is an exit direction that
// depends on a prop changed in the same render that removed the child.
import * as a from '@freestylejs/ani-core'
import { afterEach, describe, expect, it } from 'vitest'
import { createManualClock } from '../../../../core/src/testing/index'
import { AnimatePresence, usePresence } from '../../layout'
import { act, mount } from '../helpers'

afterEach(() => {
    document.body.innerHTML = ''
})

const fade = {
    present: { opacity: 1 },
    exit: a.ani({
        to: { opacity: 0 },
        duration: 0.2,
        timing: a.timing.linear(),
    }),
}

interface Seen {
    id: string
    ownDirection: string
    custom: unknown
    isPresent: boolean
}

describe('A8 AnimatePresence custom', () => {
    function setup() {
        const mc = createManualClock()
        const seen: Seen[] = []
        // The exit direction is read in render and applied to an inner layer
        // (a CSS variable): the presence exit itself is fixed when the child
        // mounts, so `custom` decides what the child renders, not how the exit runs.
        function Row({
            id,
            direction,
        }: {
            id: string
            direction: 'left' | 'right'
        }) {
            const presence = usePresence(fade, { clock: mc.clock })
            seen.push({
                id,
                ownDirection: direction,
                custom: presence.custom,
                isPresent: presence.isPresent,
            })
            return (
                <li
                    ref={presence.ref}
                    data-id={id}
                    data-exit-x={
                        presence.isPresent
                            ? undefined
                            : presence.custom === 'right'
                              ? '40px'
                              : '-40px'
                    }
                />
            )
        }
        function List({
            ids,
            direction,
        }: {
            ids: string[]
            direction: 'left' | 'right'
        }) {
            return (
                <AnimatePresence custom={direction}>
                    {ids.map((id) => (
                        <Row key={id} id={id} direction={direction} />
                    ))}
                </AnimatePresence>
            )
        }
        return { mc, seen, List }
    }

    it('a departing child reads the new custom while its own props stay frozen', async () => {
        const { mc, seen, List } = setup()
        const view = await mount(<List ids={['a', 'b']} direction="left" />)
        try {
            // one render removes b and changes the direction
            await view.rerender(<List ids={['a']} direction="right" />)
            const b = seen.filter(
                (entry) => entry.id === 'b' && !entry.isPresent
            )
            expect(b.length).toBeGreaterThan(0)
            const last = b[b.length - 1] as Seen
            expect(last.ownDirection).toBe('left') // frozen at the removing render
            expect(last.custom).toBe('right') // data from AnimatePresence, current
            const li =
                view.container.querySelector<HTMLElement>('[data-id="b"]')!
            expect(li.getAttribute('data-exit-x')).toBe('40px')
            // the exit still runs to the end and the child is removed
            await act(async () => {
                mc.frames(20, 16)
            })
            expect(view.container.querySelector('[data-id="b"]')).toBeNull()
        } finally {
            await view.unmount()
        }
    })

    it('the exit motion is the one the child mounted with: custom changes what the child renders, not how the exit runs', async () => {
        const mc = createManualClock()
        const exitTo = (value: number) => ({
            present: { opacity: 1 },
            exit: a.ani({
                to: { opacity: value },
                duration: 0.2,
                timing: a.timing.linear(),
            }),
        })
        function Row({ target }: { target: number }) {
            // a new motion object every render, with a different exit target
            const presence = usePresence(exitTo(target), { clock: mc.clock })
            return <li ref={presence.ref} data-id="row" />
        }
        function Screen({ show, target }: { show: boolean; target: number }) {
            return (
                <AnimatePresence>
                    {show ? <Row key="row" target={target} /> : null}
                </AnimatePresence>
            )
        }
        const view = await mount(<Screen show={true} target={0.1} />)
        try {
            await view.rerender(<Screen show={true} target={0.9} />)
            await view.rerender(<Screen show={false} target={0.9} />)
            const li =
                view.container.querySelector<HTMLElement>('[data-id="row"]')!
            const opacities: number[] = []
            for (let i = 0; i < 11; i++) {
                await act(async () => {
                    mc.frame(16)
                })
                opacities.push(Number.parseFloat(li.style.opacity || '1'))
            }
            // the exit runs to the target of the render that mounted the child
            expect(Math.min(...opacities)).toBeLessThan(0.5)
        } finally {
            await view.unmount()
        }
    })

    it('custom is data, not a resolver: a function is passed through, never called', async () => {
        const mc = createManualClock()
        const received: unknown[] = []
        let called = 0
        const resolver = () => {
            called++
            return 'left'
        }
        function Row() {
            const presence = usePresence(fade, { clock: mc.clock })
            received.push(presence.custom)
            return <li ref={presence.ref} />
        }
        const view = await mount(
            <AnimatePresence custom={resolver}>
                <Row key="a" />
            </AnimatePresence>
        )
        try {
            expect(received.at(-1)).toBe(resolver)
            expect(called).toBe(0)
        } finally {
            await view.unmount()
        }
    })
})
