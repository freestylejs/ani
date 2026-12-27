// @vitest-environment jsdom

// Recipe A5, the §8 focus rule (guide, Accessibility; errors.mdx
// `focus-in-follower`): layout never moves focus. If focus is inside the
// departing element of a `layoutId` handoff when the change flushes, the pair
// does not crossfade (diagnostic `focus-in-follower`, development warning
// ANI_DEV_LAYOUT_FOCUS_IN_FOLLOWER); the author moves focus, in the same commit
// (here from a layout effect), and the crossfade runs.
import { ani } from '@freestylejs/ani-core/next'
import { useLayoutEffect, useRef } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import {
    AnimatePresence,
    LayoutGroup,
    useLayout,
    usePresence,
} from '../../next/layout'
import { type Box, mount, usePlaced, type World, world } from './kit'

let w: World
afterEach(() => {
    w?.stop()
    document.body.innerHTML = ''
})

// presence without opacity: the opacity of a `layoutId` pair belongs to layout
const motion = {
    enter: { translateY: 0 },
    exit: ani.to(
        { translateY: 8 },
        ani.curve({ duration: 0.5, ease: 'linear' })
    ),
}

function Surface({
    name,
    box,
    takeFocus = false,
}: {
    name: string
    box: Box
    takeFocus?: boolean
}) {
    const presence = usePresence(motion, { clock: w.mc.clock })
    const el = useRef<HTMLDivElement | null>(null)
    const button = useRef<HTMLButtonElement | null>(null)
    const ref = useLayout<HTMLDivElement>({
        layoutId: 'hero',
        radius: false,
        ref: (node: HTMLDivElement | null) => {
            el.current = node
            presence.ref(node)
        },
    })
    usePlaced(w.model, el, box)
    // the recipe: the author moves focus into the new surface in the commit that opens it
    useLayoutEffect(() => {
        if (takeFocus) button.current?.focus()
    }, [takeFocus])
    return (
        <div ref={ref} data-surface={name}>
            <button type="button" ref={button} data-button={name}>
                {name}
            </button>
        </div>
    )
}

function Screen({ open, takeFocus }: { open: boolean; takeFocus?: boolean }) {
    return (
        <LayoutGroup
            clock={w.mc.clock}
            transition={ani.curve({ duration: 0.4, ease: 'linear' })}
        >
            <AnimatePresence initial={false}>
                {open ? (
                    <Surface
                        key="detail"
                        name="detail"
                        box={{ x: 200, y: 40, w: 300, h: 200 }}
                        takeFocus={takeFocus ?? false}
                    />
                ) : (
                    <Surface
                        key="card"
                        name="card"
                        box={{ x: 20, y: 20, w: 80, h: 80 }}
                    />
                )}
            </AnimatePresence>
        </LayoutGroup>
    )
}

async function open(takeFocus: boolean) {
    w = world()
    const view = await mount(<Screen open={false} />)
    await w.frames(2)
    const cardButton = view.container.querySelector<HTMLButtonElement>(
        '[data-button="card"]'
    )!
    cardButton.focus()
    expect(document.activeElement).toBe(cardButton)
    await view.rerender(<Screen open={true} takeFocus={takeFocus} />)
    await w.frames(5)
    return { view, cardButton }
}

describe('A5 the focus rule', () => {
    it('focus left inside the departing element: the crossfade is skipped and focus-in-follower is reported', async () => {
        const { view, cardButton } = await open(false)
        try {
            const card = view.container.querySelector<HTMLElement>(
                '[data-surface="card"]'
            )!
            const detail = view.container.querySelector<HTMLElement>(
                '[data-surface="detail"]'
            )!
            expect(w.diagnostics).toContain('focus-in-follower')
            expect(
                w
                    .warnings()
                    .filter((line) =>
                        line.startsWith('[ANI_DEV_LAYOUT_FOCUS_IN_FOLLOWER]')
                    )
            ).toHaveLength(1)
            // no crossfade: no inert, no layout opacity on either surface, and focus stays put
            expect(card.hasAttribute('inert')).toBe(false)
            expect(card.style.opacity).toBe('')
            expect(detail.style.opacity).toBe('')
            expect(document.activeElement).toBe(cardButton)
        } finally {
            await view.unmount()
        }
    })

    it('the author moves focus in the same commit: the crossfade runs and nothing is reported', async () => {
        const { view } = await open(true)
        try {
            const card = view.container.querySelector<HTMLElement>(
                '[data-surface="card"]'
            )!
            const detailButton =
                view.container.querySelector<HTMLButtonElement>(
                    '[data-button="detail"]'
                )!
            expect(w.diagnostics).not.toContain('focus-in-follower')
            expect(
                w
                    .warnings()
                    .filter((line) =>
                        line.includes('ANI_DEV_LAYOUT_FOCUS_IN_FOLLOWER')
                    )
            ).toEqual([])
            // the departing surface is the crossfade follower: inert, and focus is in the new one
            expect(card.hasAttribute('inert')).toBe(true)
            expect(document.activeElement).toBe(detailButton)
        } finally {
            await view.unmount()
        }
    })
})
