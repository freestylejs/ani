// @vitest-environment jsdom

// The order in which the parts of a page come, over the real engine: what
// `packages/react/src/layout/__tests__/ordering_matrix.test.tsx` and
// `ordering_cases.test.tsx` hold React to. A presence P, elements X and Y, one
// in a portal Q, one that waits for data Z and a presence in a presence N, in
// every order of three (all 720 orders with `ANI_ORDERING_FULL=1`). In each
//   every flush has a capture, and there are as many of one as of the other,
//   nothing is asked of a group that is gone,
//   every element has the style it was written with once the page is gone,
//   and nobody has anything to say.
import { ani, type Clock } from '@freestylejs/ani-core'
import { type LayoutOptions, layoutRuntime } from '@freestylejs/ani-layout'
import { Portal, render } from '@solidjs/web'
import {
    type Accessor,
    createSignal,
    For,
    flush,
    Loading,
    Match,
    Show,
    Switch,
} from 'solid-js'
import { describe, expect, it, vi } from 'vitest'
import {
    createManualClock,
    type ManualClock,
} from '../../../core/src/testing/index'
import {
    coveringFamily,
    permutations,
    UNITS,
    type Unit,
} from '../../../react/src/layout/__tests__/ordering_orders'
import {
    type Tally,
    tallies,
} from '../../../react/src/layout/__tests__/ordering_tally'
import { AnimatePresence, LayoutGroup, useLayout, usePresence } from '../layout'
import { act, hearsNothing } from './helpers'

vi.mock('@freestylejs/ani-layout/adapter', async (original) => {
    const { wrapLayout } = await import(
        '../../../react/src/layout/__tests__/ordering_tally'
    )
    return wrapLayout(
        await original<typeof import('@freestylejs/ani-layout/adapter')>()
    )
})

hearsNothing()

const motion = {
    enter: { opacity: 1 },
    exit: ani.to({ opacity: 0 }, ani.curve({ duration: 0.2, ease: 'linear' })),
}
const AUTHORED = 'color: red;'

interface Env {
    readonly mc: ManualClock
    readonly clock: Clock
    /** Where the portal goes: another part of the same page. */
    readonly host: HTMLElement
    /** What Z waits for. */
    gate: Promise<void> | null
}

function Row(props: { id: string; env: Env }) {
    const own = usePresence(motion, { clock: props.env.clock })
    return <span ref={own.ref} data-unit={props.id} style={own.style} />
}
function Box(props: { id: string; options?: LayoutOptions }) {
    return (
        <div
            ref={useLayout(props.options)}
            data-unit={props.id}
            style={{ color: 'red' }}
        />
    )
}
/** A child of a presence that takes part in layout too: a toast. */
function Toast(props: { id: string; env: Env }) {
    const own = usePresence(motion, { clock: props.env.clock })
    return (
        <span
            ref={[own.ref, useLayout()]}
            data-unit={props.id}
            style={own.style}
        />
    )
}
function Late(props: { env: Env }) {
    const { gate } = props.env
    const [here] = createSignal(() =>
        gate === null ? 'Z' : gate.then(() => 'Z')
    )
    return <Box id={here()} />
}
function Nested(props: { env: Env }) {
    const own = usePresence(motion, { clock: props.env.clock })
    return (
        <span ref={own.ref} data-unit="N" style={own.style}>
            <AnimatePresence when={true}>
                <Row id="N.inner" env={props.env} />
            </AnimatePresence>
        </span>
    )
}

function Part(props: { name: Unit; env: Env }) {
    return (
        <Switch>
            <Match when={props.name === 'P'}>
                <AnimatePresence when={true}>
                    <Row id="P" env={props.env} />
                </AnimatePresence>
            </Match>
            <Match when={props.name === 'X' || props.name === 'Y'}>
                <Box id={props.name} />
            </Match>
            <Match when={props.name === 'Q'}>
                <Portal mount={props.env.host}>
                    <Box id="Q" />
                </Portal>
            </Match>
            <Match when={props.name === 'Z'}>
                <Loading fallback={<i data-unit="Z.fallback" />}>
                    <Late env={props.env} />
                </Loading>
            </Match>
            <Match when={props.name === 'N'}>
                <AnimatePresence when={true}>
                    <Nested env={props.env} />
                </AnimatePresence>
            </Match>
        </Switch>
    )
}

/** What a group was asked, and what the engine had to say, while `body` ran. */
async function observe(
    body: (env: Env) => Promise<unknown>
): Promise<{ tallies: Tally[]; diagnostics: string[] }> {
    tallies.length = 0
    const diagnostics: string[] = []
    const off = layoutRuntime.onDiagnostic(({ code }) => {
        diagnostics.push(code)
    })
    const mc = createManualClock()
    const host = document.createElement('div')
    document.body.append(host)
    await body({ mc, clock: mc.clock, host, gate: null })
    off()
    host.remove()
    return {
        tallies: tallies.map((t) => ({ ...t, calls: [...t.calls] })),
        diagnostics,
    }
}

/** A page, and what takes it away again. */
async function open(page: () => ReturnType<typeof Part>) {
    const container = document.createElement('div')
    document.body.append(container)
    const dispose = render(page, container) as () => void
    await act()
    return async () => {
        await act(dispose)
        container.remove()
    }
}

const SCENARIOS = ['initial', 'reveal', 'toggle'] as const
type Scenario = (typeof SCENARIOS)[number]

/** What does not hold of `order`: nothing, where all is well. */
async function wrongOf(
    order: readonly Unit[],
    scenario: Scenario
): Promise<string[]> {
    let styles: string[] = []
    const seen = await observe(async (env) => {
        let release = (): void => undefined
        if (scenario === 'reveal')
            env.gate = new Promise<void>((done) => {
                release = done
            })
        const [shown, show] = createSignal(
            scenario === 'toggle' ? [] : [...order]
        )
        const close = await open(() => (
            <LayoutGroup clock={env.clock}>
                <div>
                    <For each={shown()}>
                        {(name) => <Part name={name} env={env} />}
                    </For>
                </div>
            </LayoutGroup>
        ))
        await act(() => show([...order]))
        await act(release)
        const boxes = ['X', 'Y', 'Q', 'Z'].map((id) =>
            document.querySelector<HTMLElement>(`[data-unit="${id}"]`)
        )
        await close()
        styles = boxes.map((box) => box?.getAttribute('style') ?? 'none')
    })
    const wrong: string[] = []
    const adds = seen.tallies.reduce((sum, t) => sum + t.adds, 0)
    if (adds !== 4) wrong.push(`${adds} elements were added`)
    for (const t of seen.tallies) {
        const calls = t.calls.join(' ')
        if (t.afterDispose > 0) wrong.push(`a group that is gone: ${calls}`)
        if (t.captureLess > 0) wrong.push(`a flush of nothing: ${calls}`)
        if (t.captures !== t.flushes)
            wrong.push(`${t.captures} captures, ${t.flushes} flushes: ${calls}`)
    }
    if (styles.some((style) => style !== AUTHORED))
        wrong.push(`styles left behind: ${styles.join(' | ')}`)
    if (seen.diagnostics.length > 0) wrong.push(seen.diagnostics.join())
    return wrong
}

const ALL = permutations(UNITS)
const ORDERS = process.env.ANI_ORDERING_FULL === '1' ? ALL : coveringFamily(ALL)

describe(`the parts of a page in ${ORDERS.length} orders`, () => {
    const CHUNK = 60
    const from = Array.from(
        { length: Math.ceil(ORDERS.length / CHUNK) },
        (_, i) => i * CHUNK
    )
    describe.each(SCENARIOS)('%s', (scenario) => {
        it.each(from)('orders %i..+59', async (start) => {
            const failing: string[] = []
            for (const order of ORDERS.slice(start, start + CHUNK)) {
                const wrong = await wrongOf(order, scenario)
                if (wrong.length > 0)
                    failing.push(`${order.join('')}: ${wrong.join('; ')}`)
            }
            expect(failing.slice(0, 5), `${failing.length} fail`).toEqual([])
        })
    })
})

const counts = ({ captures, flushes, adds }: Tally) => [captures, flushes, adds]

/** Every flush had its capture, in groups that were there, in silence. */
function expectClean(seen: { tallies: Tally[]; diagnostics: string[] }): void {
    for (const t of seen.tallies) {
        expect(t.captureLess, t.calls.join(' ')).toBe(0)
        expect(t.afterDispose, t.calls.join(' ')).toBe(0)
    }
    expect(seen.diagnostics).toEqual([])
}

describe('what may still go wrong', () => {
    it('one that waits for data comes in a task of its own', async () => {
        const seen = await observe(async (env) => {
            let release = (): void => undefined
            env.gate = new Promise<void>((done) => {
                release = done
            })
            const close = await open(() => (
                <LayoutGroup clock={env.clock}>
                    <Box id="X" />
                    <Part name="P" env={env} />
                    <Part name="Z" env={env} />
                </LayoutGroup>
            ))
            await act(release)
            expect(document.querySelector('[data-unit="Z"]')).not.toBeNull()
            await close()
        })
        expectClean(seen)
        expect(seen.tallies.map(counts)).toEqual([[2, 2, 2]])
    })

    it('a group in a group is one group, and one pair', async () => {
        const seen = await observe(async (env) => {
            const close = await open(() => (
                <LayoutGroup clock={env.clock} id="g1">
                    <Box id="X" />
                    <LayoutGroup id="g2">
                        <Part name="P" env={env} />
                        <Box id="Y" />
                    </LayoutGroup>
                </LayoutGroup>
            ))
            await close()
        })
        expectClean(seen)
        expect(seen.tallies.map(counts)).toEqual([[1, 1, 2]])
    })

    it('one `layoutId` in two groups beside each other is two', async () => {
        const seen = await observe(async (env) => {
            const close = await open(() => (
                <For each={['a', 'b']}>
                    {(id) => (
                        <LayoutGroup clock={env.clock} id={id}>
                            <Box id={id} options={{ layoutId: 'card' }} />
                        </LayoutGroup>
                    )}
                </For>
            ))
            await close()
        })
        expectClean(seen)
        expect(seen.tallies.map(counts)).toEqual([
            [1, 1, 1],
            [1, 1, 1],
        ])
    })

    it.each([
        'in the task it came in',
        'later',
    ])('a group made again %s', async (when) => {
        const seen = await observe(async (env) => {
            const [maxDuration, set] = createSignal(0.1)
            const Page = () => (
                <LayoutGroup
                    clock={env.clock}
                    reducedMotion={{ maxDuration: maxDuration() }}
                >
                    <Box id="X" />
                    <Box id="Y" />
                </LayoutGroup>
            )
            if (when === 'later') {
                const close = await open(Page)
                await act(() => set(0.2))
                await close()
                return
            }
            const container = document.createElement('div')
            const dispose = render(Page, container)
            flush()
            flush(() => void set(0.2))
            await act()
            await act(dispose)
        })
        expectClean(seen)
        const last = seen.tallies.at(-1)!
        expect(seen.tallies).toHaveLength(2)
        expect(counts(last), last.calls.join(' ')).toEqual([1, 1, 2])
        expect(last.calls.indexOf('capture')).toBeLessThan(
            last.calls.indexOf('flush')
        )
    })

    it('a change and the end of the page in one task', async () => {
        const seen = await observe(async (env) => {
            const [on, set] = createSignal(0)
            const container = document.createElement('div')
            const dispose = render(
                () => (
                    <LayoutGroup clock={env.clock} on={on()}>
                        <Box id="X" />
                        <Part name="P" env={env} />
                        <Part name="N" env={env} />
                    </LayoutGroup>
                ),
                container
            )
            await act()
            flush(() => void set(1))
            dispose()
            await act()
        })
        expectClean(seen)
    })

    it('a presence alone makes no group; an element that comes later does', async () => {
        const seen = await observe(async (env) => {
            const [is, set] = createSignal(false)
            const close = await open(() => (
                <LayoutGroup clock={env.clock}>
                    <Part name="P" env={env} />
                    <Show when={is()}>
                        <Box id="X" />
                    </Show>
                </LayoutGroup>
            ))
            expect(tallies).toHaveLength(0)
            await act(() => set(true))
            await close()
        })
        expectClean(seen)
        expect(seen.tallies.map(counts)).toEqual([[1, 1, 1]])
    })

    it('a change that waits for data is flushed once it is there', async () => {
        const seen = await observe(async (env) => {
            const [n, set] = createSignal(0)
            let release = (): void => undefined
            const gate = new Promise<void>((done) => {
                release = done
            })
            function Waiting(props: { n: Accessor<number> }) {
                const [text] = createSignal(() =>
                    props.n() === 0 ? 'now' : gate.then(() => 'then')
                )
                return <p>{text()}</p>
            }
            const close = await open(() => (
                <LayoutGroup clock={env.clock} on={n()}>
                    <Loading fallback={<i />}>
                        <Box id="X" />
                        <Waiting n={n} />
                    </Loading>
                </LayoutGroup>
            ))
            expect(tallies.map(counts)).toEqual([[1, 1, 1]])
            await act(() => set(1))
            // the page is as it was: nothing is flushed for it
            expect(tallies[0]!.flushes).toBe(1)
            await act(release)
            expect(document.querySelector('p')!.textContent).toBe('then')
            await close()
        })
        expectClean(seen)
        expect(seen.tallies.map(counts)).toEqual([[2, 2, 1]])
    })

    it.each([
        'wait',
        'popLayout',
    ] as const)('one that enters later, `%s`', async (mode) => {
        const seen = await observe(async (env) => {
            const [id, set] = createSignal('a')
            const close = await open(() => (
                <LayoutGroup clock={env.clock}>
                    <Box id="X" />
                    <AnimatePresence when={id()} keyed={true} mode={mode}>
                        {(name) => <Toast id={name} env={env} />}
                    </AnimatePresence>
                </LayoutGroup>
            ))
            await act(() => set('b'))
            for (let i = 0; i < 30; i++) await act(() => env.mc.frame(16))
            expect(document.querySelector('[data-unit="b"]')).not.toBeNull()
            await close()
        })
        expectClean(seen)
        for (const t of seen.tallies)
            expect(t.captures, t.calls.join(' ')).toBe(t.flushes)
    })
})
