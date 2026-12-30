// @vitest-environment jsdom

// The model-based sequences React is held to (context K5,
// `packages/react/src/layout/__tests__/seq_adapter.ts`), of a page of Solid:
// changes, presences, holds, janks, a hidden page and reduced motion, one after
// another in every order of two, and at random. `strict` has no meaning here.
import { sheetOf } from '@freestylejs/ani-core/adapter'
import { render } from '@solidjs/web'
import { createMemo, createRenderEffect, createSignal, For } from 'solid-js'
import { describe, expect, it, vi } from 'vitest'
import {
    pairCases,
    SEQUENCE_TIMEOUT_MS,
    seedBudget,
    seededCase,
} from '../../../layout/src/__tests__/sequence/generate'
import {
    DRAW,
    layoutOf,
    MOTION,
    type OpenPage,
    type RItem,
    ROW_MOTION,
    runCases,
    runSequence,
    type State,
    styleOf,
} from '../../../react/src/layout/__tests__/seq_adapter'
import { toCssNames } from '../css'
import {
    AnimatePresence,
    LayoutGroup,
    useLayout,
    useLayoutDrive,
    usePresence,
} from '../layout'
import { act } from './act'

vi.mock('../../../layout/src/dev', async (original) =>
    (await import('../../../layout/src/__tests__/sequence/jsdom')).mockDev(
        original
    )
)

const open: OpenPage = async ({ container, place, clock, world, initial }) => {
    const [state, setState] = createSignal<State>(initial)
    let drive!: ReturnType<typeof useLayoutDrive>

    function Item(props: { name: string }) {
        const it = createMemo((): RItem => state().items.get(props.name)!)
        const box = createMemo(() => layoutOf(state()).get(props.name)!)
        let own: HTMLElement | undefined
        // the page changes, and the rect model with it
        createRenderEffect(box, (now) => {
            if (own) place(own, now)
        })
        return (
            <div
                ref={[
                    (element) => {
                        own = element
                        place(element, box())
                    },
                    useLayout(() => {
                        const { layoutId } = it().spec
                        return { radius: false, ...(layoutId && { layoutId }) }
                    }),
                ]}
                data-seq={props.name}
                style={toCssNames(sheetOf(styleOf(it(), box())))}
            />
        )
    }
    function Row(props: { name: string }) {
        const row = usePresence(ROW_MOTION, { render: DRAW, clock })
        return (
            <div
                ref={row.ref}
                data-seq={props.name}
                data-row=""
                style={row.style}
            />
        )
    }
    function Scene() {
        drive = useLayoutDrive()
        // the world is a plain object: a change of the state is what tells of it
        const names = (row: boolean) =>
            state().order.filter((name) => {
                const there = world.ps.get(name)
                return (
                    !!state().items.get(name)!.spec.row === row &&
                    there?.connected &&
                    !(row && there.departing)
                )
            })
        return (
            <>
                <AnimatePresence each={names(true)}>
                    {(name) => <Row name={name} />}
                </AnimatePresence>
                <For each={names(false)}>{(name) => <Item name={name} />}</For>
            </>
        )
    }

    const dispose = render(
        () => (
            <LayoutGroup clock={clock} transition={MOTION} on={state()}>
                <Scene />
            </LayoutGroup>
        ),
        container
    )
    await act()
    return {
        drive,
        show: (next) => act(() => setState(() => next)),
        act,
        unmount: () => act(dispose),
    }
}

describe('sequences of a page', () => {
    it('a hold keeps the size on its way that a change of another gave it', async () => {
        const { violations } = await runSequence(open, [
            ['capture'],
            ['c.move', 'a'],
            ['c.resize', 'a'],
            ['flush'],
            ['f60'],
            ['jank'],
            ['capture'],
            ['c.class', 'b'],
            ['flush'],
            ['f60'],
            ['f60'],
            ['take', 'a'],
            ['f60'],
            ['jank'],
        ])
        expect(
            violations.map((v) => `${v.invariant} ${v.subject}: ${v.detail}`)
        ).toEqual([])
    })

    it(
        'every two things that may happen, one after the other or on the way',
        async () => {
            const { rows } = await runCases(
                open,
                pairCases(
                    'K5',
                    process.env.ANI_SEQUENCE_OFFSETS === 'mid'
                        ? ['mid']
                        : ['now', 'mid']
                ),
                false
            )
            expect(rows, rows.join('\n\n')).toEqual([])
        },
        SEQUENCE_TIMEOUT_MS
    )

    it(
        'at random, and the same again (ANI_SEQUENCE_SEEDS)',
        async () => {
            const { seeds, only } = seedBudget(process.env)
            const all = Array.from({ length: seeds }, (_, i) => i + 1)
            const { rows } = await runCases(
                open,
                (only === null ? all.filter((s) => s % 4 === 0) : [only]).map(
                    (s) => seededCase('K5', s)
                ),
                true
            )
            expect(rows, rows.join('\n\n')).toEqual([])
        },
        SEQUENCE_TIMEOUT_MS
    )
})
