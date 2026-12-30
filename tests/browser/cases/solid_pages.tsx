/** @jsxImportSource @solidjs/web */
/** Pages of Solid, compiled by its compiler, for `solid.ts`. */
import { ani, type Clock } from '@freestylejs/ani-core'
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
import { createSignal, For, flush, Loading } from 'solid-js'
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

const ROW = { width: '100px', height: '20px', flex: 'none' }
const COLUMN = {
    display: 'flex',
    'flex-direction': 'column',
    position: 'relative',
} as const

/** A column of rows whose order only its own state knows; `told` says it to the group. */
export function listPage(
    clock: Clock,
    { told, engine }: { told: boolean; engine?: 'waapi' }
) {
    const container = createContainer()
    const [ids, setIds] = createSignal<readonly string[]>(['a', 'b', 'c'])
    let group!: ReturnType<typeof useLayoutGroup>
    function Row(props: { id: string }) {
        group = useLayoutGroup()
        return (
            <div
                data-id={props.id}
                ref={useLayout({ layout: 'position' })}
                style={ROW}
            />
        )
    }
    const dispose = render(
        () => (
            <LayoutGroup
                clock={clock}
                transition={line}
                engine={engine}
                on={told ? ids() : undefined}
            >
                <div style={COLUMN}>
                    <For each={ids()}>{(id) => <Row id={id} />}</For>
                </div>
            </LayoutGroup>
        ),
        container
    )
    flush()
    return {
        container,
        group: () => group,
        set: (next: readonly string[]) => void setIds(next),
        show: (next: readonly string[]) => flush(() => void setIds(next)),
        dispose,
    }
}

/** A row under one that waits for data; `told` says to the group what it waits for. */
export function latePage(clock: Clock, told: boolean) {
    const container = createContainer()
    let come!: (text: string) => void
    const [data] = createSignal(
        () =>
            new Promise<string>((done) => {
                come = done
            })
    )
    function Late() {
        // made at once, and shown with the text beside it
        return (
            <>
                <div data-id="late" ref={useLayout()} style={ROW} />
                <i>{data()}</i>
            </>
        )
    }
    function Last() {
        return <div data-id="last" ref={useLayout()} style={ROW} />
    }
    const dispose = render(
        () => (
            <LayoutGroup
                clock={clock}
                transition={line}
                on={told ? data() : undefined}
            >
                <div style={COLUMN}>
                    <Loading fallback={null}>
                        <Late />
                    </Loading>
                    <Last />
                </div>
            </LayoutGroup>
        ),
        container
    )
    flush()
    return { container, come: () => come('here'), dispose }
}

/** Notes that come in from below and small, and are lifted out as they leave. */
export function notesPage(clock: Clock) {
    const container = createContainer()
    const [ids, setIds] = createSignal<readonly string[]>([])
    const small = { opacity: 0, translateY: 14, scale: 0.8 }
    function Note(props: { id: string }) {
        const own = usePresence(
            {
                enter: ani.to({ opacity: 1, translateY: 0, scale: 1 }, line),
                exit: ani.to(small, line),
            },
            { clock }
        )
        return (
            <div
                data-id={props.id}
                ref={[own.ref, useLayout({ layout: 'position' })]}
                style={{ ...ROW, 'transform-origin': '0 0', ...own.style }}
            />
        )
    }
    const dispose = render(
        () => (
            <LayoutGroup clock={clock} transition={line}>
                <div style={COLUMN}>
                    <AnimatePresence each={ids()} mode="popLayout">
                        {(id) => <Note id={id} />}
                    </AnimatePresence>
                </div>
            </LayoutGroup>
        ),
        container
    )
    return {
        container,
        show: (next: readonly string[]) => flush(() => void setIds(next)),
        dispose,
    }
}
