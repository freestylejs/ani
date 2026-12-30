// @vitest-environment jsdom

// What the guides say of layout and presence, in Solid, over the real engine
// and a page of known boxes: the cases of
// `packages/react/src/__tests__/recipes`, and what only Solid has to say.
import { ani } from '@freestylejs/ani-core'
import type { LayoutOptions } from '@freestylejs/ani-layout'
import {
    createEffect,
    createRenderEffect,
    createSignal,
    For,
    Loading,
    onSettled,
    Show,
    untrack,
} from 'solid-js'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
    type Box,
    type World,
    world,
} from '../../../react/src/__tests__/recipes/kit'
import {
    AnimatePresence,
    LayoutGroup,
    useLayout,
    useLayoutDrive,
    useLayoutGroup,
    useLayoutTrigger,
    usePresence,
} from '../layout'
import { act, type Element, mount } from './helpers'

let w: World
beforeEach(() => {
    w = world()
})
afterEach(() => {
    w.stop()
    document.body.innerHTML = ''
})

const line = (duration: number) => ani.curve({ duration, ease: 'linear' })
const frames = async (count: number) => {
    for (let i = 0; i < count; i++) await act(() => w.mc.frame(16))
}
const said = (code: string) =>
    w.warnings().filter((text) => text.startsWith(`[${code}]`))

/** A `ref` that puts its element where `box` says, as the page changes. */
function placed(box: () => Box): (element: HTMLElement) => void {
    let own: HTMLElement | undefined
    let last!: Box
    createRenderEffect(
        () => {
            last = box()
            return last
        },
        (now) => {
            if (own) w.model.place(own, now)
        }
    )
    // a `ref` may read nothing that a condition of JSX says
    return (element) => {
        own = element
        w.model.place(element, last)
    }
}

function Piece(props: {
    id: string
    box: Box
    options?: LayoutOptions
    children?: Element
}) {
    return (
        <div
            ref={[
                placed(() => props.box),
                useLayout(() => props.options ?? {}),
            ]}
            data-id={props.id}
        >
            {props.children}
        </div>
    )
}
/** Its options read nothing of the page: it moves when the group is told. */
function Still(props: { id: string; box: () => Box }) {
    return <div ref={[placed(props.box), useLayout()]} data-id={props.id} />
}

const at = (x: number, y: number, width = 80, h = 40): Box => ({
    x,
    y,
    w: width,
    h,
})
const find = (view: { container: HTMLElement }, id: string) =>
    view.container.querySelector<HTMLElement>(`[data-id="${id}"]`)!
/** Whether it is drawn between two places. */
const between = (value: number, a: number, b: number) => {
    expect(value).toBeGreaterThan(Math.min(a, b) + 5)
    expect(value).toBeLessThan(Math.max(a, b) - 5)
}

describe('a card that grows', () => {
    const NARROW = at(20, 20, 100, 60)
    const WIDE = at(20, 20, 260, 140)
    const Screen = (props: { wide: boolean }) => (
        <LayoutGroup clock={w.mc.clock} transition={line(0.32)}>
            <Piece
                id="card"
                box={props.wide ? WIDE : NARROW}
                options={{ radius: true, layoutDependency: props.wide }}
            >
                <Piece
                    id="text"
                    box={props.wide ? at(40, 40, 60, 20) : at(30, 30, 60, 20)}
                    options={{ layout: 'position' }}
                />
                <p
                    data-id="plain"
                    ref={placed(() =>
                        props.wide ? at(40, 70, 60, 16) : at(30, 54, 60, 16)
                    )}
                />
            </Piece>
        </LayoutGroup>
    )

    it('keeps the size of a child that takes part, and stretches another', async () => {
        const view = await mount(Screen, { wide: false })
        await frames(2)
        await view.rerender({ wide: true })
        await frames(8)
        const { model } = w
        const card = model.rect(find(view, 'card'))
        between(card.w, NARROW.w, WIDE.w)
        const text = model.rect(find(view, 'text'))
        expect(text.w).toBeCloseTo(60, 3)
        expect(text.h).toBeCloseTo(20, 3)
        const plain = model.rect(find(view, 'plain'))
        expect(plain.w / 60).toBeCloseTo(card.w / WIDE.w, 2)
        await view.unmount()
    })

    it('reads two boxes before the change and two after, and none as the page goes', async () => {
        const view = await mount(Screen, { wide: false })
        await frames(2)
        w.model.reset()
        await view.rerender({ wide: true })
        expect(w.model.reads.rects).toBe(4)
        expect(w.model.reads.offsets).toBe(4)
        await frames(30)
        w.model.reset()
        await view.unmount()
        expect(w.model.reads.rects).toBe(0)
    })
})

describe('one element to the user, two in the page', () => {
    const stay = {
        enter: { translateY: 0 },
        exit: ani.to({ translateY: 8 }, line(0.5)),
    }
    const fade = {
        enter: { opacity: 1 },
        exit: ani.to({ opacity: 0 }, line(0.1)),
    }
    const CARD = at(20, 20, 80, 80)
    const DETAIL = at(200, 40, 300, 200)

    function Surface(props: {
        id: string
        box: Box
        /** Where its presence is: on the shared element, or inside it. */
        inner?: boolean
        fades?: boolean
        takesFocus?: boolean
    }) {
        const { clock } = w.mc
        const own = untrack(() => props.fades)
            ? usePresence(fade, { clock })
            : usePresence(stay, { clock })
        const shared = useLayout({ layoutId: 'hero', radius: false })
        let button!: HTMLButtonElement
        // the change that opens the new surface moves the focus into it
        onSettled(() => {
            if (props.takesFocus) button.focus()
        })
        return (
            <div
                ref={[
                    placed(() => props.box),
                    props.inner ? () => undefined : own.ref,
                    shared,
                ]}
                data-id={props.id}
            >
                <Show when={props.inner}>
                    <i ref={own.ref} />
                </Show>
                <button
                    type="button"
                    ref={(element) => {
                        button = element
                    }}
                />
            </div>
        )
    }
    interface Way {
        inner?: boolean
        fades?: boolean
        takesFocus?: boolean
    }
    const Screen = (props: { open: boolean } & Way) => (
        <LayoutGroup clock={w.mc.clock} transition={line(0.4)}>
            <AnimatePresence when={props.open ? 'detail' : 'card'} keyed={true}>
                {(id) => (
                    <Surface
                        {...props}
                        id={id}
                        box={id === 'card' ? CARD : DETAIL}
                        takesFocus={id === 'detail' && !!props.takesFocus}
                    />
                )}
            </AnimatePresence>
        </LayoutGroup>
    )

    it('starts from the place and the size of the one before, and goes back', async () => {
        const view = await mount(Screen, { open: false } as {
            open: boolean
        } & Way)
        await frames(2)
        await view.rerender({ open: true })
        const detail = find(view, 'detail')
        const start = w.model.rect(detail)
        expect(start.x).toBeCloseTo(CARD.x, 3)
        expect(start.w).toBeCloseTo(CARD.w, 3)
        await frames(12)
        between(w.model.rect(detail).x, CARD.x, DETAIL.x)
        const turned = w.model.rect(detail)
        await view.rerender({ open: false })
        const card = find(view, 'card')
        expect(w.model.rect(card).x).toBeCloseTo(turned.x, 3)
        await frames(60)
        expect(find(view, 'detail')).toBeNull()
        expect(w.model.rect(card).x).toBeCloseTo(CARD.x, 6)
        expect(card.style.translate).toBe('')
        expect(w.warnings()).toEqual([])
        await view.unmount()
    })

    it('opacity of the shared element itself is told of; inside it is not', async () => {
        for (const inner of [false, true]) {
            const view = await mount(Screen, {
                open: false,
                inner,
                fades: true,
            })
            await frames(2)
            await view.rerender({ open: true, inner, fades: true })
            await frames(4)
            expect(said('ANI_DEV_LAYOUT_PRESENCE_OPACITY')).toHaveLength(1)
            await view.unmount()
        }
    })

    it('does not crossfade over a focus that stays inside the old one', async () => {
        for (const takesFocus of [false, true]) {
            w.diagnostics.length = 0
            const view = await mount(Screen, { open: false, takesFocus })
            await frames(2)
            const button = find(view, 'card').querySelector('button')!
            button.focus()
            await view.rerender({ open: true, takesFocus })
            await frames(5)
            const card = find(view, 'card')
            const detail = find(view, 'detail')
            expect(card.hasAttribute('inert')).toBe(takesFocus)
            if (takesFocus) {
                expect(w.diagnostics).not.toContain('focus-in-follower')
                expect(detail.contains(document.activeElement)).toBe(true)
            } else {
                expect(w.diagnostics).toContain('focus-in-follower')
                expect(said('ANI_DEV_LAYOUT_FOCUS_IN_FOLLOWER')).toHaveLength(1)
                expect(card.style.opacity).toBe('')
                expect(detail.style.opacity).toBe('')
                expect(document.activeElement).toBe(button)
            }
            await view.unmount()
        }
    })
})

describe('an element that comes', () => {
    const REST = at(20, 300, 200, 80)
    const RAISED = at(20, 120, 200, 80)
    const y = (view: { container: HTMLElement }) =>
        w.model.rect(find(view, 'sheet')).y

    it('is at its place at once: there is nothing it came from', async () => {
        const view = await mount(() => (
            <LayoutGroup clock={w.mc.clock} transition={line(0.32)}>
                <Still id="sheet" box={() => RAISED} />
            </LayoutGroup>
        ))
        for (let i = 0; i < 12; i++) {
            await frames(1)
            expect(find(view, 'sheet').style.translate).toBe('')
            expect(y(view)).toBe(RAISED.y)
        }
        expect(w.diagnostics).toEqual([])
        expect(w.warnings()).toEqual([])
        await view.unmount()
    })

    /** Who says that the sheet moves. */
    const ways: Record<string, (raised: () => boolean) => Element> = {
        'the group': (raised) => {
            const box = () => (raised() ? RAISED : REST)
            return (
                <LayoutGroup
                    clock={w.mc.clock}
                    transition={line(0.32)}
                    on={raised()}
                >
                    <Still id="sheet" box={box} />
                </LayoutGroup>
            )
        },
        'a trigger where the state is': (raised) => {
            const Owner = () => {
                useLayoutTrigger(raised)
                return (
                    <Still id="sheet" box={() => (raised() ? RAISED : REST)} />
                )
            }
            return (
                <LayoutGroup clock={w.mc.clock} transition={line(0.32)}>
                    <Owner />
                </LayoutGroup>
            )
        },
        'its own options': (raised) => (
            <LayoutGroup clock={w.mc.clock} transition={line(0.32)}>
                <Piece
                    id="sheet"
                    box={raised() ? RAISED : REST}
                    options={{ layoutDependency: raised() }}
                />
            </LayoutGroup>
        ),
    }
    it.each(Object.keys(ways))('is raised later, as %s says', async (who) => {
        const [raised, raise] = createSignal(false)
        const view = await mount(() => ways[who]!(raised))
        await frames(2)
        await act(() => raise(true))
        await frames(8)
        between(y(view), RAISED.y, REST.y)
        await frames(20)
        expect(y(view)).toBeCloseTo(RAISED.y, 6)
        expect(find(view, 'sheet').style.translate).toBe('')
        await view.unmount()
    })

    it('jumps where nobody says so', async () => {
        const [raised, raise] = createSignal(false)
        const view = await mount(() => (
            <LayoutGroup clock={w.mc.clock} transition={line(0.32)}>
                <Still id="sheet" box={() => (raised() ? RAISED : REST)} />
            </LayoutGroup>
        ))
        await frames(2)
        await act(() => raise(true))
        await frames(8)
        expect(y(view)).toBe(RAISED.y)
        expect(find(view, 'sheet').style.translate).toBe('')
        await view.unmount()
    })

    it('a presence brings it in, and layout moves nothing', async () => {
        function Raised() {
            const own = usePresence(
                {
                    enter: ani.to({ translateY: 0 }, line(0.32)),
                    exit: ani.to({ translateY: 160 }, line(0.2)),
                },
                { clock: w.mc.clock }
            )
            return <div ref={own.ref} style={own.style} data-id="sheet" />
        }
        const view = await mount(() => (
            <AnimatePresence when={true} initial={true}>
                <Raised />
            </AnimatePresence>
        ))
        const { style } = find(view, 'sheet')
        const drawn = () => /translateY\(([-\d.]+)px\)/.exec(style.transform)
        expect(drawn()![1]).toBe('160')
        await frames(8)
        between(Number(drawn()![1]), 0, 160)
        expect(w.diagnostics).toEqual([])
        await frames(20)
        expect(style.transform).toBe('')
        await view.unmount()
    })
})

describe('data that comes late', () => {
    /** `last` is below what waits, and moves down as that is shown. */
    async function reveal(
        inside: (data: () => string) => Element,
        told: boolean
    ) {
        let come!: (value: string) => void
        const [data] = createSignal(
            () =>
                new Promise<string>((done) => {
                    come = done
                })
        )
        const [there, setThere] = createSignal(false)
        const Shown = () => {
            createEffect(
                () => undefined,
                () => void setThere(true)
            )
            return inside(data)
        }
        const box = () => at(0, there() ? 100 : 20)
        const view = await mount(() => (
            <LayoutGroup
                clock={w.mc.clock}
                transition={line(0.32)}
                on={told ? [data(), there()] : there()}
            >
                <Loading fallback={<p>…</p>}>
                    <Shown />
                </Loading>
                <Still id="last" box={box} />
            </LayoutGroup>
        ))
        await frames(2)
        expect(find(view, 'last').style.translate).toBe('')
        await act(() => come('here'))
        await frames(8)
        return view
    }

    it.each([
        ['made as the data comes', true],
        ['made as the data comes', false],
        ['made before it', true],
        ['made before it', false],
    ] as const)('an element %s (the group is told: %s) is no surprise', async (how, told) => {
        const view = await reveal(
            (data) =>
                how === 'made before it' ? (
                    <>
                        <Still id="first" box={() => at(0, 20)} />
                        {data()}
                    </>
                ) : (
                    <For each={[data()]}>
                        {() => <Still id="first" box={() => at(0, 20)} />}
                    </For>
                ),
            told
        )
        between(w.model.rect(find(view, 'last')).y, 20, 100)
        expect(w.warnings()).toEqual([])
        expect(w.diagnostics).toEqual([])
        await view.unmount()
    })
})

describe('an element in the hand', () => {
    const HOME = at(0, 0)
    const AWAY = at(400, 0)

    it('follows, and lands where the change put it, with its speed', async () => {
        const [slot, setSlot] = createSignal(0)
        let drive!: ReturnType<typeof useLayoutDrive>
        let group!: ReturnType<typeof useLayoutGroup>
        function Card() {
            drive = useLayoutDrive()
            group = useLayoutGroup()
            return <Still id="card" box={() => (slot() === 0 ? HOME : AWAY)} />
        }
        const view = await mount(() => (
            <LayoutGroup clock={w.mc.clock} transition={ani.spring()}>
                <Card />
            </LayoutGroup>
        ))
        await frames(2)
        const card = find(view, 'card')
        const x = () => w.model.rect(card).x
        const hold = drive.take(card)
        hold.move({ x: 120, y: 0 })
        await frames(1)
        expect(x()).toBeCloseTo(120, 3)
        // another change of the page leaves it in the hand
        await act(() => void group.update(() => undefined))
        await frames(1)
        expect(x()).toBeCloseTo(120, 3)
        // the change first, then the release, in one task
        void group.update(() => void setSlot(1))
        const landed = hold.release({ x: 900, y: 0 })
        await frames(4)
        between(x(), 120, AWAY.x)
        await frames(120)
        expect(await landed).toBe('ended')
        expect(x()).toBeCloseTo(AWAY.x, 6)
        await view.unmount()
    })

    it('a card that goes while it is held lets go by itself', async () => {
        const [is, set] = createSignal(true)
        let drive!: ReturnType<typeof useLayoutDrive>
        function Card() {
            drive = useLayoutDrive()
            return <Still id="card" box={() => HOME} />
        }
        const view = await mount(() => (
            <LayoutGroup clock={w.mc.clock}>
                <Show when={is()}>
                    <Card />
                </Show>
            </LayoutGroup>
        ))
        await frames(2)
        const hold = drive.take(find(view, 'card'))
        await act(() => set(false))
        expect(hold.state).toBe('invalidated')
        await view.unmount()
    })
})

it('a toast that leaves lifts out, the others close up, in one change', async () => {
    const fade = { enter: { opacity: 1 }, exit: { opacity: 0 } }
    const [items, setItems] = createSignal(['a', 'b', 'c'])
    function Toast(props: { id: string }) {
        const own = usePresence(fade, {
            clock: w.mc.clock,
            transition: line(0.2),
        })
        const box = () => at(0, Math.max(0, items().indexOf(props.id)) * 50)
        return (
            <div
                ref={[own.ref, useLayout(), placed(box)]}
                style={own.style}
                data-id={props.id}
            />
        )
    }
    const view = await mount(() => (
        <LayoutGroup clock={w.mc.clock} transition={line(0.32)}>
            <AnimatePresence each={items()} mode="popLayout">
                {(id) => <Toast id={id} />}
            </AnimatePresence>
        </LayoutGroup>
    ))
    await frames(2)
    await act(() => setItems(['b', 'c', 'd']))
    expect(find(view, 'a').style.position).toBe('absolute')
    expect(find(view, 'd').style.opacity).toBe('0')
    await frames(8)
    between(w.model.rect(find(view, 'b')).y, 0, 50)
    between(w.model.rect(find(view, 'c')).y, 50, 100)
    await frames(30)
    expect(find(view, 'a')).toBeNull()
    for (const id of ['b', 'c', 'd'])
        expect(find(view, id).getAttribute('style') ?? '').toBe('')
    expect(w.warnings()).toEqual([])
    await view.unmount()
})
