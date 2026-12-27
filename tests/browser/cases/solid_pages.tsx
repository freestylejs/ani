/** @jsxImportSource @solidjs/web */
/** Pages of Solid, compiled by its compiler, for `solid.ts`. */
import { ani } from '@freestylejs/ani-core/next'
import { useAni, useAniList } from '@freestylejs/ani-solid'
import { usePan } from '@freestylejs/ani-solid/gesture'
import {
    AnimatePresence,
    LayoutGroup,
    useLayout,
    useLayoutDrive,
    useLayoutGroup,
    usePresence,
} from '@freestylejs/ani-solid/layout'
import { render } from '@solidjs/web'
import { createSignal, For, flush } from 'solid-js'
import { createContainer } from './assert'

export const closed = { opacity: 0.2, translateY: 40 }
export const open = { opacity: 1, translateY: 0 }
export const soft = ani.spring({ duration: 0.3, bounce: 0.2 })
const line = ani.curve({ duration: 0.3, ease: 'linear' })

export function rowsPage(engine: typeof ani.browser | undefined) {
    const container = createContainer()
    const [count, setCount] = createSignal(3)
    let list!: { status: string; value: readonly unknown[] }
    function Rows() {
        const rows = useAniList(closed, {
            to: ani.stagger(ani.to(open, soft), 0.02),
            ...(engine && { engine }),
        })
        list = rows
        return (
            <For each={Array.from({ length: count() }, (_, i) => i)}>
                {(i) => <div ref={rows.ref(i)} style={rows.style(i)} />}
            </For>
        )
    }
    const dispose = render(() => <Rows />, container)
    return {
        container,
        list,
        show: (n: number) => flush(() => void setCount(n)),
        dispose,
    }
}

export function layoutPage() {
    const container = createContainer()
    const [left, setLeft] = createSignal(0)
    const [items, setItems] = createSignal<readonly string[]>([])
    function Box() {
        return (
            <div
                data-box=""
                ref={useLayout()}
                style={{ width: '40px', height: '40px' }}
            />
        )
    }
    function Note(props: { name: string }) {
        const own = usePresence(
            { enter: open, exit: closed },
            { transition: soft, engine: ani.browser }
        )
        return (
            <p ref={[own.ref, useLayout()]} style={own.style}>
                {props.name}
            </p>
        )
    }
    const dispose = render(
        () => (
            <LayoutGroup transition={line} on={left()}>
                <div style={{ 'padding-left': `${left()}px` }}>
                    <Box />
                </div>
                <div style={{ position: 'relative' }}>
                    <AnimatePresence each={items()} mode="popLayout">
                        {(name) => <Note name={name} />}
                    </AnimatePresence>
                </div>
            </LayoutGroup>
        ),
        container
    )
    return {
        container,
        show: (next: number, notes: readonly string[]) =>
            flush(() => {
                setLeft(next)
                setItems(notes)
            }),
        dispose,
    }
}

export function dragPage() {
    const container = createContainer()
    const [slot, setSlot] = createSignal(0)
    function Card() {
        const group = useLayoutGroup()
        const drive = useLayoutDrive()
        let card!: HTMLElement
        let hold: ReturnType<typeof drive.take> | null = null
        const pan = usePan({
            onPress: () => {
                hold = drive.take(card)
            },
            onChange: ({ translation }) => hold?.move(translation),
            onEnd: ({ velocity }) => {
                void group.update(() => void setSlot(2))
                void hold?.release(velocity)
            },
        })
        return (
            <div
                data-card=""
                ref={[
                    (element) => {
                        card = element
                    },
                    useLayout({ layout: 'position' }),
                    pan.attach,
                ]}
                style={{
                    order: slot(),
                    width: '100px',
                    height: '40px',
                    'touch-action': 'none',
                }}
            />
        )
    }
    const dispose = render(
        () => (
            <LayoutGroup transition={line}>
                <div style={{ display: 'flex' }}>
                    <Card />
                    <div style={{ order: 1, width: '100px' }} />
                    <div style={{ order: 1, width: '100px' }} />
                </div>
            </LayoutGroup>
        ),
        container
    )
    return { container, dispose }
}

/** What a value leaves on an element of the application, once its component is gone. */
export function cardPage(engine: typeof ani.browser | undefined) {
    const container = createContainer()
    const [isOpen, setOpen] = createSignal(false)
    function Card() {
        const own = useAni(closed, () => ({
            to: isOpen() ? open : closed,
            transition: soft,
            ...(engine && { engine }),
        }))
        return <div ref={own.ref} style={own.style} />
    }
    const dispose = render(() => <Card />, container)
    return {
        element: container.firstElementChild as HTMLElement,
        open: () => flush(() => void setOpen(true)),
        dispose,
    }
}
