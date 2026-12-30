/** @jsxImportSource @solidjs/web */
import { render } from '@solidjs/web'
import { createSignal, For, Show } from 'solid-js'
import {
    type AniElement,
    type AniItems,
    type AniParts,
    useAni,
    useAniList,
    useAniValue,
} from '../../index'
import {
    AnimatePresence,
    LayoutGroup,
    useLayout,
    useLayoutGroup,
    usePresence,
} from '../../layout'
import { act } from '../act'
import {
    drawOf,
    FADE,
    GOALS,
    LOOKS,
    type PageProps,
    rowsOf,
    SLIDE,
    SOFT,
    START,
    toOf,
    WAYS,
} from './scene'

const each = (n: number): number[] => Array.from({ length: n }, (_, i) => i)

function Row(props: {
    name: string
    tall: boolean
    clock: PageProps['clock']
}) {
    const row = usePresence(FADE, { transition: WAYS[0]!, clock: props.clock })
    return (
        <li
            ref={[row.ref, useLayout()]}
            style={row.style}
            data-tall={String(props.tall)}
        >
            {`${props.name} ${row.isPresent} ${String(row.custom)}`}
        </li>
    )
}

function One(props: { name: string }) {
    return <li ref={useLayout({ layoutId: props.name })}>{props.name}</li>
}

/** In a group of its own: its names are not the page's. */
function Shared(props: { is: boolean }) {
    return (
        <LayoutGroup id="shared" transition={SOFT}>
            <Show when={props.is}>
                <One name="a" />
                <One name="b" />
            </Show>
        </LayoutGroup>
    )
}

function Tab(props: { name: string; clock: PageProps['clock'] }) {
    const tab = usePresence(SLIDE, { transition: SOFT, clock: props.clock })
    return (
        <p ref={tab.ref} style={tab.style}>
            {`${props.name} ${tab.isPresent}`}
        </p>
    )
}

function Group(props: { handles: PageProps['handles'] }) {
    const group = useLayoutGroup()
    const { handles } = props
    handles.finish = () => group.finish()
    handles.update = (fn) => void group.update(fn)
    return null
}

function Page(props: PageProps) {
    const { clock, handles } = props
    const card = useAni(START, () => ({
        to: GOALS[props.state.goal] as never,
        transition: WAYS[props.state.way]!,
        parts: LOOKS[props.state.look] as never,
        clock,
    })) as unknown as AniElement &
        PageProps['handles']['card'] & {
            part(name: string): AniElement
        }
    handles.card = card
    const half = useAniValue(card as never, (v: { opacity: number }) =>
        Math.round(v.opacity * 4)
    )
    const rows = useAniList(
        (i) => ({ opacity: i / 10 }),
        () => ({
            to: toOf(props.state.picked),
            transition: WAYS[props.state.way]!,
            clock,
            count: props.state.count,
            ...(drawOf(props.state.tint) as object),
        })
    ) as unknown as AniItems & AniParts<'dot'>
    handles.list = rows as never
    return (
        <LayoutGroup
            transition={WAYS[0]!}
            clock={clock as never}
            on={props.state}
        >
            <div ref={card.ref} style={card.style}>
                {String(half())}
            </div>
            <Show when={props.state.shown}>
                <b {...card.part('dim')} />
            </Show>
            <For each={each(props.state.rows)}>
                {(i) => (
                    <i ref={rows.ref(i)} style={rows.style(i)}>
                        <u {...rows.part('dot', i)} />
                    </i>
                )}
            </For>
            <Group handles={handles} />
            <ul>
                <Shared is={props.state.place === 0} />
                <AnimatePresence
                    each={rowsOf(props.state)}
                    keyed={(row) => row.name}
                    mode={props.state.mode}
                    initial={props.state.initial}
                    custom={props.state.custom}
                    onExitComplete={(row) => handles.log.push(row.name)}
                >
                    {(row) => (
                        <Row
                            name={row().name}
                            tall={row().tall}
                            clock={clock}
                        />
                    )}
                </AnimatePresence>
                <Shared is={props.state.place === 1} />
            </ul>
            <AnimatePresence
                when={props.state.tab}
                keyed={true}
                mode="wait"
                onExitComplete={(name) => handles.log.push(name)}
            >
                {(name) => <Tab name={name} clock={clock} />}
            </AnimatePresence>
        </LayoutGroup>
    )
}

export async function solidPage(container: HTMLElement, props: PageProps) {
    const [state, setState] = createSignal(props.state)
    const dispose = render(
        () => (
            <Page state={state()} clock={props.clock} handles={props.handles} />
        ),
        container
    )
    await act()
    return {
        show: (next: PageProps['state']) => act(() => setState(() => next)),
        act: (fn: () => void) => act(fn),
        update: (next: PageProps['state']) =>
            act(() => props.handles.update(() => setState(() => next))),
        unmount: () => act(dispose),
    }
}
