// @vitest-environment jsdom

// Recipe A4, "Resizing cards" (guide "What moves": packages/web/content/docs/guides/layout.mdx):
// a resizing surface is `layout: true`; its text and children are their own
// `layout: 'position'` participants (the Island `Piece` idea), so a size
// animation, which scales the surface, never stretches them; presence opacity
// goes on an inner layer, because presence on a `layoutId` participant itself
// degrades its handoff and warns (ANI_DEV_LAYOUT_PRESENCE_OPACITY).
import { ani } from '@freestylejs/ani-core/next'
import { useRef } from 'react'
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

const NARROW: Box = { x: 20, y: 20, w: 100, h: 60 }
const WIDE: Box = { x: 20, y: 20, w: 260, h: 140 }
const TEXT_NARROW: Box = { x: 30, y: 30, w: 60, h: 20 }
const TEXT_WIDE: Box = { x: 40, y: 40, w: 60, h: 20 }
const PLAIN_NARROW: Box = { x: 30, y: 54, w: 60, h: 16 }
const PLAIN_WIDE: Box = { x: 40, y: 70, w: 60, h: 16 }

const duration = 0.32

describe('A4 Resizing cards: the counter-scale pattern', () => {
    function Card({
        wide,
        children,
    }: {
        wide: boolean
        children?: React.ReactNode
    }) {
        const card = useRef<HTMLDivElement | null>(null)
        const text = useRef<HTMLParagraphElement | null>(null)
        const plain = useRef<HTMLParagraphElement | null>(null)
        const cardRef = useLayout<HTMLDivElement>({
            layout: true,
            radius: true,
            ref: card,
        })
        // the text is its own position-only participant
        const textRef = useLayout<HTMLParagraphElement>({
            layout: 'position',
            ref: text,
        })
        usePlaced(w.model, card, wide ? WIDE : NARROW)
        usePlaced(w.model, text, wide ? TEXT_WIDE : TEXT_NARROW)
        usePlaced(w.model, plain, wide ? PLAIN_WIDE : PLAIN_NARROW)
        return (
            <div ref={cardRef} data-card={true}>
                <p ref={textRef} data-text={true}>
                    Resizing text
                </p>
                {/* no participant: the control that shows what the recipe prevents */}
                <p ref={plain} data-plain={true}>
                    Unmarked text
                </p>
                {children}
            </div>
        )
    }

    function Screen({ wide }: { wide: boolean }) {
        return (
            <LayoutGroup
                clock={w.mc.clock}
                transition={ani.curve({ duration, ease: 'linear' })}
            >
                <Card wide={wide} />
            </LayoutGroup>
        )
    }

    it('a participant child keeps its size at a mid frame while the card scales; an unmarked child is stretched', async () => {
        w = world()
        const view = await mount(<Screen wide={false} />)
        try {
            await w.frames(2)
            const card =
                view.container.querySelector<HTMLElement>('[data-card]')!
            const text =
                view.container.querySelector<HTMLElement>('[data-text]')!
            const plain =
                view.container.querySelector<HTMLElement>('[data-plain]')!
            await view.rerender(<Screen wide={true} />)
            await w.frames(8) // 8 x 16 ms of a 0.32 s run: mid-track
            const cardLayout = w.model.layout(card)
            const cardDrawn = w.model.rect(card)
            // the card is in the middle of its size animation
            expect(cardDrawn.w).toBeGreaterThan(NARROW.w + 5)
            expect(cardDrawn.w).toBeLessThan(cardLayout.w - 5)
            // the participant child is drawn at its own layout size: its scale is the identity
            const textDrawn = w.model.rect(text)
            expect(textDrawn.w).toBeCloseTo(TEXT_WIDE.w, 3)
            expect(textDrawn.h).toBeCloseTo(TEXT_WIDE.h, 3)
            // the control: a child that is not a participant takes the card's scale
            const plainDrawn = w.model.rect(plain)
            expect(Math.abs(plainDrawn.w - PLAIN_WIDE.w)).toBeGreaterThan(5)
            expect(plainDrawn.w / PLAIN_WIDE.w).toBeCloseTo(
                cardDrawn.w / cardLayout.w,
                2
            )
        } finally {
            await view.unmount()
        }
    })

    it('a resizing commit with two participants reads two rects in the capture and two in the flush', async () => {
        w = world()
        const view = await mount(<Screen wide={false} />)
        try {
            await w.frames(2)
            w.model.reset()
            await view.rerender(<Screen wide={true} />)
            expect(w.model.reads.rects).toBe(4)
            expect(w.model.reads.offsets).toBe(4)
        } finally {
            await view.unmount()
        }
    })
})

describe('A4/A3 presence opacity goes on an inner layer', () => {
    const motion = {
        enter: { opacity: 1 },
        exit: ani.to(
            { opacity: 0 },
            ani.curve({ duration: 0.1, ease: 'linear' })
        ),
    }

    /** A shared element handed from a card to a detail, presence on the participant or inside it. */
    function Shared({
        id,
        layer,
        box,
    }: {
        id: string
        layer: 'participant' | 'inner'
        box: Box
    }) {
        const presence = usePresence(motion, { clock: w.mc.clock })
        const el = useRef<HTMLDivElement | null>(null)
        const ref = useLayout<HTMLDivElement>({
            layoutId: 'hero',
            radius: false,
            // presence on the participant itself: the same element
            ref: (node: HTMLDivElement | null) => {
                el.current = node
                if (layer === 'participant') presence.ref(node)
            },
        })
        usePlaced(w.model, el, box)
        return (
            <div ref={ref} data-id={id}>
                {layer === 'inner' ? (
                    <div ref={presence.ref} data-layer={true} />
                ) : null}
            </div>
        )
    }

    function Handoff({
        open,
        layer,
    }: {
        open: boolean
        layer: 'participant' | 'inner'
    }) {
        return (
            <LayoutGroup
                clock={w.mc.clock}
                transition={ani.curve({ duration: 0.2, ease: 'linear' })}
            >
                <AnimatePresence initial={false}>
                    {open ? (
                        <Shared
                            key="detail"
                            id="detail"
                            layer={layer}
                            box={{ x: 200, y: 40, w: 300, h: 200 }}
                        />
                    ) : (
                        <Shared
                            key="card"
                            id="card"
                            layer={layer}
                            box={{ x: 20, y: 20, w: 80, h: 80 }}
                        />
                    )}
                </AnimatePresence>
            </LayoutGroup>
        )
    }

    async function swap(layer: 'participant' | 'inner'): Promise<string[]> {
        w = world()
        const view = await mount(<Handoff open={false} layer={layer} />)
        try {
            await w.frames(2)
            await view.rerender(<Handoff open={true} layer={layer} />)
            await w.frames(4)
            return w
                .warnings()
                .filter((line) =>
                    line.startsWith('[ANI_DEV_LAYOUT_PRESENCE_OPACITY]')
                )
        } finally {
            await view.unmount()
        }
    }

    it('presence on the participant itself warns; presence on an inner layer does not', async () => {
        const onParticipant = await swap('participant')
        expect(onParticipant).toHaveLength(1)
        expect(onParticipant[0]).toContain(
            'Animate opacity on a child instead.'
        )
        w.stop()
        document.body.innerHTML = ''
        const onInner = await swap('inner')
        expect(onInner).toEqual([])
    })
})
