// @vitest-environment jsdom

// Recipe A10, mount-then-raise (guide, "When a change animates" and
// Presence): a participant that mounts raised appears in place (§4.4: no
// before-box, nothing to animate from), and there is no `layoutEnter` (D5).
// Two ways raise it: two flushes (mount at rest, raise in a later commit, with
// `useLayoutTrigger` when the owner renders no participant), or a presence
// `enter` that needs no layout run.
import * as a from '@freestylejs/ani-core'
import { memo, useRef, useState } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import {
    AnimatePresence,
    LayoutGroup,
    useLayout,
    useLayoutTrigger,
    usePresence,
} from '../../layout'
import { act, type Box, mount, usePlaced, type World, world } from './kit'

let w: World
afterEach(() => {
    w?.stop()
    document.body.innerHTML = ''
})

const REST: Box = { x: 20, y: 300, w: 200, h: 80 }
const RAISED: Box = { x: 20, y: 120, w: 200, h: 80 }
const motion = { duration: 0.32, timing: a.timing.linear() }

function Sheet({ raised }: { raised: boolean }) {
    const el = useRef<HTMLDivElement | null>(null)
    const ref = useLayout<HTMLDivElement>({ layout: 'position', ref: el })
    usePlaced(w.model, el, raised ? RAISED : REST)
    return <div ref={ref} data-sheet={true} />
}

function Screen({ raised }: { raised: boolean }) {
    return (
        <LayoutGroup clock={w.mc.clock} motion={motion}>
            <Sheet raised={raised} />
        </LayoutGroup>
    )
}

const translateY = (element: HTMLElement): number =>
    Number.parseFloat((element.style.translate || '0 0').split(' ')[1] ?? '0')

describe('A10 mount-then-raise', () => {
    it('mounting raised in one commit appears in place: there is nothing to animate from', async () => {
        w = world()
        const view = await mount(<Screen raised={true} />)
        try {
            const sheet =
                view.container.querySelector<HTMLElement>('[data-sheet]')!
            const seen: string[] = []
            for (let i = 0; i < 12; i++) {
                await w.frame()
                seen.push(sheet.style.translate)
            }
            expect(seen.every((value) => value === '')).toBe(true)
            expect(w.model.rect(sheet).y).toBe(RAISED.y)
            // and nothing is reported
            expect(w.diagnostics).toEqual([])
            expect(w.warnings()).toEqual([])
        } finally {
            await view.unmount()
        }
    })

    it('two flushes raise it: mount at rest, then raise in a later commit', async () => {
        w = world()
        const view = await mount(<Screen raised={false} />)
        try {
            const sheet =
                view.container.querySelector<HTMLElement>('[data-sheet]')!
            await w.frames(2)
            expect(sheet.style.translate).toBe('')
            await view.rerender(<Screen raised={true} />)
            await w.frames(8) // mid-track of 0.32 s
            const drawn = w.model.rect(sheet).y
            expect(drawn).toBeGreaterThan(RAISED.y + 5)
            expect(drawn).toBeLessThan(REST.y - 5)
            await w.frames(20)
            expect(w.model.rect(sheet).y).toBeCloseTo(RAISED.y, 6)
            expect(sheet.style.translate).toBe('')
        } finally {
            await view.unmount()
        }
    })

    it('useLayoutTrigger raises it from an owner that renders no participant', async () => {
        w = world()
        let raise: () => void = () => undefined
        const Memo = memo(function Memo({
            place,
        }: {
            place: (element: HTMLElement | null) => void
        }) {
            const ref = useLayout<HTMLDivElement>({
                layout: 'position',
                ref: place,
            })
            return <div ref={ref} data-sheet={true} />
        })
        function Owner() {
            const [raised, setRaised] = useState(false)
            raise = () => setRaised(true)
            // the owner renders no participant, group or presence: without this its commit would not capture
            useLayoutTrigger()
            const el = useRef<HTMLElement | null>(null)
            const place = useRef((element: HTMLElement | null) => {
                el.current = element
            }).current
            usePlaced(w.model, el, raised ? RAISED : REST)
            return <Memo place={place} />
        }
        const view = await mount(
            <LayoutGroup clock={w.mc.clock} motion={motion}>
                <Owner />
            </LayoutGroup>
        )
        try {
            const sheet =
                view.container.querySelector<HTMLElement>('[data-sheet]')!
            await w.frames(2)
            await act(async () => {
                raise()
            })
            await w.frames(8)
            const drawn = w.model.rect(sheet).y
            expect(drawn).toBeGreaterThan(RAISED.y + 5)
            expect(drawn).toBeLessThan(REST.y - 5)
        } finally {
            await view.unmount()
        }
    })

    it('without useLayoutTrigger the same raise does not animate: its commit has no capture', async () => {
        w = world()
        let raise: () => void = () => undefined
        const Memo = memo(function Memo({
            place,
        }: {
            place: (element: HTMLElement | null) => void
        }) {
            const ref = useLayout<HTMLDivElement>({
                layout: 'position',
                ref: place,
            })
            return <div ref={ref} data-sheet={true} />
        })
        function Owner() {
            const [raised, setRaised] = useState(false)
            raise = () => setRaised(true)
            const el = useRef<HTMLElement | null>(null)
            const place = useRef((element: HTMLElement | null) => {
                el.current = element
            }).current
            usePlaced(w.model, el, raised ? RAISED : REST)
            return <Memo place={place} />
        }
        const view = await mount(
            <LayoutGroup clock={w.mc.clock} motion={motion}>
                <Owner />
            </LayoutGroup>
        )
        try {
            const sheet =
                view.container.querySelector<HTMLElement>('[data-sheet]')!
            await w.frames(2)
            await act(async () => {
                raise()
            })
            await w.frames(8)
            // it jumped to the raised place: no frame between
            expect(sheet.style.translate).toBe('')
            expect(w.model.rect(sheet).y).toBe(RAISED.y)
        } finally {
            await view.unmount()
        }
    })

    it('a presence enter raises it with no layout run', async () => {
        w = world()
        const enterMotion = {
            present: { translateY: 0 },
            initial: { translateY: 160 },
            enter: a.ani({
                to: { translateY: 0 },
                duration: 0.32,
                timing: a.timing.linear(),
            }),
            exit: a.ani({
                to: { translateY: 160 },
                duration: 0.2,
                timing: a.timing.linear(),
            }),
        }
        function Raised() {
            const presence = usePresence(enterMotion, { clock: w.mc.clock })
            return (
                <div
                    ref={presence.ref}
                    style={presence.style}
                    data-sheet={true}
                />
            )
        }
        const view = await mount(
            <AnimatePresence initial={true}>
                <Raised key="sheet" />
            </AnimatePresence>
        )
        try {
            const sheet =
                view.container.querySelector<HTMLElement>('[data-sheet]')!
            expect(sheet.style.transform).toContain('translateY(160px)')
            await w.frames(8)
            const y = Number.parseFloat(
                /translateY\(([-\d.]+)px\)/.exec(sheet.style.transform)?.[1] ??
                    'NaN'
            )
            expect(y).toBeGreaterThan(5)
            expect(y).toBeLessThan(155)
            // presence alone: the layout engine ran nothing
            expect(w.diagnostics).toEqual([])
            await w.frames(20)
            // at rest presence leaves no pose on the element
            expect(sheet.style.transform).toBe('')
        } finally {
            await view.unmount()
        }
    })
})
