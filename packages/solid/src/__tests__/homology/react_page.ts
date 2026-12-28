import {
    type AniElement,
    type AniItems,
    type AniParts,
    useAni,
    useAniList,
    useAniValue,
} from '@freestylejs/ani-react'
import {
    AnimatePresence,
    LayoutGroup,
    useLayout,
    useLayoutGroup,
    usePresence,
} from '@freestylejs/ani-react/layout'
import { act, createElement as h, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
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

;(
    globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true

const each = (n: number): number[] => Array.from({ length: n }, (_, i) => i)

function Row({
    name,
    tall,
    clock,
}: {
    name: string
    tall: boolean
    clock: PageProps['clock']
}) {
    const row = usePresence(FADE, { transition: WAYS[0]!, clock })
    const layout = useLayout()
    return h(
        'li',
        {
            ref: (el: HTMLElement | null) => {
                row.ref(el)
                layout(el)
            },
            style: row.style,
            'data-tall': String(tall),
        },
        `${name} ${row.isPresent} ${String(row.custom)}`
    )
}

function One({ name }: { name: string }) {
    return h('li', { ref: useLayout({ layoutId: name }) }, name)
}

/** In a group of its own: its names are not the page's. */
function Shared({ is }: { is: boolean }): ReactNode {
    return h(
        LayoutGroup,
        { id: 'shared', transition: SOFT } as never,
        is ? h(One, { name: 'a' }) : null,
        is ? h(One, { name: 'b' }) : null
    )
}

function Tab({ name, clock }: { name: string; clock: PageProps['clock'] }) {
    const tab = usePresence(SLIDE, { transition: SOFT, clock })
    return h(
        'p',
        { ref: tab.ref, style: tab.style },
        `${name} ${tab.isPresent}`
    )
}

function Group({ handles }: { handles: PageProps['handles'] }): ReactNode {
    const group = useLayoutGroup()
    handles.finish = () => group.finish()
    handles.update = (fn) => void group.update(fn)
    return null
}

function Page({ state, clock, handles }: PageProps): ReactNode {
    const card = useAni(START, {
        to: GOALS[state.goal] as never,
        transition: WAYS[state.way]!,
        parts: LOOKS[state.look] as never,
        clock,
    }) as unknown as AniElement &
        PageProps['handles']['card'] & {
            part(name: string): AniElement
        }
    handles.card = card
    const half = useAniValue(card as never, (v: { opacity: number }) =>
        Math.round(v.opacity * 4)
    )
    const rows = useAniList((i) => ({ opacity: i / 10 }), {
        to: toOf(state.picked),
        transition: WAYS[state.way]!,
        clock,
        count: state.count,
        ...(drawOf(state.tint) as object),
    }) as unknown as AniItems & AniParts<'dot'>
    handles.list = rows as never
    return h(
        LayoutGroup,
        { transition: WAYS[0]!, clock } as never,
        h('div', { ref: card.ref, style: card.style }, String(half)),
        state.shown ? h('b', card.part('dim')) : null,
        ...each(state.rows).map((i) =>
            h(
                'i',
                { key: i, ref: rows.ref(i), style: rows.style(i) },
                h('u', rows.part('dot', i))
            )
        ),
        h(Group, { key: 'group', handles }),
        h(
            'ul',
            { key: 'list' },
            h(Shared, { key: 'before', is: state.place === 0 }),
            h(
                AnimatePresence,
                {
                    mode: state.mode,
                    initial: state.initial,
                    custom: state.custom,
                    onExitComplete: (key: string) => void handles.log.push(key),
                } as never,
                rowsOf(state).map((row) =>
                    h(Row, { key: row.name, ...row, clock })
                )
            ),
            h(Shared, { key: 'after', is: state.place === 1 })
        ),
        h(
            AnimatePresence,
            {
                key: 'tabs',
                mode: 'wait',
                onExitComplete: (key: string) => void handles.log.push(key),
            } as never,
            state.tab === null
                ? null
                : h(Tab, { key: state.tab, name: state.tab, clock })
        )
    )
}

export async function reactPage(container: HTMLElement, props: PageProps) {
    const root = createRoot(container)
    const show = (state: PageProps['state']) =>
        act(async () => root.render(h(Page, { ...props, state })))
    await show(props.state)
    return {
        show,
        act: (fn: () => void) => act(async () => fn()),
        update: (state: PageProps['state']) =>
            act(async () =>
                props.handles.update(() =>
                    flushSync(() => root.render(h(Page, { ...props, state })))
                )
            ),
        unmount: () => act(async () => root.unmount()),
    }
}
