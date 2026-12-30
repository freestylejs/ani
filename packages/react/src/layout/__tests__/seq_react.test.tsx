// @vitest-environment jsdom

// Model-based sequence testing, context K5 (seq_adapter.ts): a React 19 tree
// with StrictMode subtrees.
import {
    act,
    type ReactNode,
    StrictMode,
    useCallback,
    useLayoutEffect,
    useRef,
    useState,
} from 'react'
import { createRoot } from 'react-dom/client'
import { describe, expect, it, vi } from 'vitest'
import {
    pairCases,
    SEQUENCE_TIMEOUT_MS,
    seedBudget,
    seededCase,
} from '../../../../layout/src/__tests__/sequence/generate'
import type { Box } from '../../../../layout/src/__tests__/sequence/types'
import {
    AnimatePresence,
    LayoutGroup,
    useLayout,
    useLayoutDrive,
    useLayoutTrigger,
    usePresence,
} from '..'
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
} from './seq_adapter'

vi.mock('../../../../layout/src/dev', async (original) =>
    (await import('../../../../layout/src/__tests__/sequence/jsdom')).mockDev(
        original
    )
)
;(
    globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true

const open: OpenPage = async ({
    container,
    place,
    clock,
    world,
    rendered,
    initial,
}) => {
    let setState!: (s: State) => void
    let drive!: ReturnType<typeof useLayoutDrive>

    function Item({ it, box }: { it: RItem; box: Box }): ReactNode {
        // the rect model follows the props before the engine reads them: at
        // attach (before `add`) and before useLayout's own layout effect
        const boxRef = useRef(box)
        boxRef.current = box
        const attach = useCallback((node: HTMLDivElement | null) => {
            if (node) place(node, boxRef.current)
        }, [])
        useLayoutEffect(() => {
            const el = container.querySelector<HTMLElement>(
                `[data-seq="${it.spec.name}"]`
            )
            if (el) place(el, box)
        })
        const ref = useLayout<HTMLDivElement>(
            it.spec.layoutId
                ? { layoutId: it.spec.layoutId, radius: false, ref: attach }
                : { radius: false, ref: attach }
        )
        return (
            <div ref={ref} data-seq={it.spec.name} style={styleOf(it, box)} />
        )
    }
    function Row({ name }: { name: string }): ReactNode {
        const presence = usePresence(ROW_MOTION, {
            render: DRAW,
            clock,
        })
        const target = presence.ref as unknown
        const attach = (e: HTMLDivElement | null) => {
            if (e && !rendered.has(name))
                rendered.set(name, {
                    filter: e.style.filter,
                    opacity: e.style.opacity,
                })
            if (typeof target === 'function') target(e)
            else if (target)
                (target as { current: HTMLDivElement | null }).current = e
        }
        return (
            <div
                ref={attach}
                data-seq={name}
                data-row=""
                style={presence.style}
            />
        )
    }
    function Scene(): ReactNode {
        const [s, set] = useState(initial)
        setState = set
        useLayoutTrigger()
        drive = useLayoutDrive()
        const boxes = layoutOf(s)
        const rows = s.order.filter(
            (n) =>
                s.items.get(n)!.spec.row &&
                world.ps.get(n)?.connected &&
                !world.ps.get(n)?.departing
        )
        return (
            <>
                <AnimatePresence initial={false}>
                    {rows.map((n) => (
                        <Row key={n} name={n} />
                    ))}
                </AnimatePresence>
                {s.order
                    .filter(
                        (n) =>
                            !s.items.get(n)!.spec.row &&
                            world.ps.get(n)?.connected
                    )
                    .map((n) => {
                        const it = s.items.get(n)!
                        const node = (
                            <Item key={n} it={it} box={boxes.get(n)!} />
                        )
                        return it.strict ? (
                            <StrictMode key={n}>{node}</StrictMode>
                        ) : (
                            node
                        )
                    })}
            </>
        )
    }

    const root = createRoot(container)
    await act(async () =>
        root.render(
            <LayoutGroup clock={clock} transition={MOTION}>
                <Scene />
            </LayoutGroup>
        )
    )
    return {
        drive,
        show: (next) => act(async () => setState(next)),
        act: (fn) => act(async () => fn()),
        unmount: () => act(async () => root.unmount()),
    }
}

describe('sequence K5 (React)', () => {
    // 5.A nightly row (PR tier): a sibling's commit re-plans a resizing node,
    // and its take keeps that size track to its end (§5.10)
    it('N-K5: a take keeps the size track a sibling commit re-planned (K5 3168)', async () => {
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
        'K5: every ordered pair of the alphabet, at each offset, keeps I2–I8',
        async () => {
            const offsets: ('now' | 'mid')[] =
                process.env.ANI_SEQUENCE_OFFSETS === 'mid'
                    ? ['mid']
                    : ['now', 'mid']
            const cases = pairCases('K5', offsets)
            const { rows, failures, known, ms } = await runCases(
                open,
                cases,
                false
            )
            // biome-ignore lint/suspicious/noConsole: the runtime record of the PR tier
            console.log(
                `[sequence] K5 pairs: ${cases.length} cases, ${failures} failing, known findings ${JSON.stringify([...known])}, ${ms.toFixed(0)} ms`
            )
            expect(rows, rows.join('\n\n')).toEqual([])
        },
        SEQUENCE_TIMEOUT_MS
    )

    it(
        'K5: seeded sequences keep I2–I9 (ANI_SEQUENCE_SEEDS)',
        async () => {
            const { seeds, only } = seedBudget(process.env)
            // K5 runs its own seeds: every fourth one of the budget
            const list: number[] = only === null ? [] : [only]
            if (only === null)
                for (let s = 1; s <= seeds; s++) if (s % 4 === 0) list.push(s)
            const cases = list.map((s) => seededCase('K5', s))
            const { rows, failures, known, ms } = await runCases(
                open,
                cases,
                true
            )
            // biome-ignore lint/suspicious/noConsole: the runtime record of the PR tier
            console.log(
                `[sequence] K5 seeds: ${cases.length} cases, ${failures} failing, known findings ${JSON.stringify([...known])}, ${ms.toFixed(0)} ms`
            )
            expect(rows, rows.join('\n\n')).toEqual([])
        },
        SEQUENCE_TIMEOUT_MS
    )
})
