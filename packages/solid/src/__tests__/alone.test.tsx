// @vitest-environment jsdom

// Hooks with no group and no `AnimatePresence` around them, what they are told
// as a function, and options that cannot be used.
import { ani } from '@freestylejs/ani-core/next'
import { type JSX, render } from '@solidjs/web'
import {
    createMemo,
    createSignal,
    Errored,
    flush,
    Loading,
    Show,
} from 'solid-js'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createManualClock } from '../../../core/src/testing/index'
import { usePan } from '../gesture'
import { useAni, useAniEngine } from '../index'
import {
    AnimatePresence,
    LayoutGroup,
    type LayoutGroupControl,
    useLayout,
    useLayoutGroup,
    useLayoutTrigger,
    usePresence,
    usePresenceControl,
} from '../layout'
import { act, hearsNothing } from './helpers'
import { layOut } from './homology/scene'

const taken = hearsNothing()

let undo: () => void
beforeAll(() => {
    undo = layOut()
})
afterAll(() => undo())

const line = (duration: number) => ani.curve({ duration, ease: 'linear' })
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
function show(Page: () => JSX.Element) {
    const container = document.createElement('div')
    document.body.append(container)
    const dispose = render(() => <Page />, container)
    flush()
    const rows = () =>
        [...container.querySelectorAll('li')].map((li) => li.style.translate)
    return { container, dispose, rows }
}

describe('with no LayoutGroup', () => {
    it('elements move in the group of the page, when a trigger says so', async () => {
        const [isTall, setTall] = createSignal(false)
        let group!: LayoutGroupControl
        const Page = () => {
            useLayoutTrigger(isTall)
            group = useLayoutGroup()
            return (
                <ul>
                    <li ref={useLayout()} data-tall={String(isTall())} />
                    <li ref={useLayout()} />
                </ul>
            )
        }
        const { dispose, rows } = show(Page)
        await act()
        expect(rows()).toEqual(['', ''])
        await act(() => setTall(true))
        expect(rows()[1]).toBe('0px -30px')
        await act(() => group.finish())
        expect(rows()[1]).toBe('')
        // `update` shows what it wrote before it returns
        let moved!: ReturnType<LayoutGroupControl['update']>
        await act(() => {
            moved = group.update(() => void setTall(false))
        })
        expect(rows()[1]).toBe('0px 30px')
        await act(() => group.finish())
        expect((await moved).status).toBe('ended')
        dispose()
        await act()
        // nothing is there to end by now
        group.finish()
    })

    it('options that read what moves the element say so themselves', async () => {
        const [isTall, setTall] = createSignal(false)
        const { dispose, rows } = show(() => (
            <ul>
                <li ref={useLayout()} data-tall={String(isTall())} />
                <li
                    ref={useLayout(() => ({
                        transition: line(isTall() ? 1 : 2),
                    }))}
                />
            </ul>
        ))
        await act()
        await act(() => setTall(true))
        expect(rows()[1]).toBe('0px -30px')
        dispose()
    })

    it('an element that is given back by hand takes no part any more', async () => {
        const [isTall, setTall] = createSignal(false)
        const second = { ref: undefined as unknown as (el: null) => void }
        const Page = () => {
            const ref = useLayout()
            second.ref = ref
            return (
                <LayoutGroup on={isTall()}>
                    <ul>
                        <li ref={useLayout()} data-tall={String(isTall())} />
                        <li ref={ref} />
                    </ul>
                </LayoutGroup>
            )
        }
        const { dispose, rows } = show(Page)
        await act()
        await act(() => second.ref(null))
        await act(() => setTall(true))
        expect(rows()[1]).toBe('')
        dispose()
    })
})

describe('with no AnimatePresence', () => {
    it('an element is there, looks as the page has it, and is told of no exit', async () => {
        let safeToRemove!: () => void
        const Page = () => {
            const card = usePresence(() => ({
                enter: { opacity: 1 },
                exit: { opacity: 0 },
            }))
            const control = usePresenceControl()
            safeToRemove = control.safeToRemove
            return (
                <p ref={card.ref} style={card.style}>
                    {[card.isPresent, card.custom, control.isPresent].join()}
                </p>
            )
        }
        const { container, dispose } = show(Page)
        await act()
        const p = container.querySelector('p')!
        expect(p.textContent).toBe('true,,true')
        expect(p.style.opacity).toBe('')
        safeToRemove()
        await act()
        expect(container.querySelector('p')).toBe(p)
        dispose()
    })
})

it('the time an exit has goes by the clock of its group, and may be given anew', async () => {
    const mc = createManualClock()
    const [is, set] = createSignal(true)
    const [maxExit, limit] = createSignal(10)
    const Card = () => {
        usePresenceControl(() => ({ maxExit: maxExit() }))
        return <p />
    }
    const { container, dispose } = show(() => (
        <LayoutGroup clock={mc.clock as never}>
            <AnimatePresence when={is()}>
                <Card />
            </AnimatePresence>
        </LayoutGroup>
    ))
    await act(() => set(false))
    await act(() => mc.frames(5, 100))
    expect(container.querySelector('p')).not.toBeNull()
    await act(() => limit(1))
    await act(() => mc.frames(20, 100))
    expect(container.querySelector('p')).toBeNull()
    dispose()
})

it('an engine is made again when one of several `deps` changes', async () => {
    const [a, setA] = createSignal(1)
    const [b, setB] = createSignal(1)
    let made = 0
    const Page = () => {
        const engine = useAniEngine(
            () => ({ n: ++made, dispose: () => undefined }),
            () => [a() > 0, b()]
        )
        return <p>{engine().n}</p>
    }
    const { container, dispose } = show(Page)
    await act(() => setA(2))
    expect(container.textContent).toBe('1')
    await act(() => setB(2))
    expect(container.textContent).toBe('2')
    dispose()
})

describe('options', () => {
    const slowly = <T,>(value: T) =>
        createMemo(async () => {
            await wait(5)
            return value
        })
    const caught = (error: unknown) => (
        <b>{String((error as () => Error)().message)}</b>
    )

    it('all of them may wait for data, and `to` is followed once it is there', async () => {
        const mc = createManualClock()
        const Card = () => {
            const goal = slowly(1)
            const card = useAni({ opacity: 0 }, () => ({
                to: { opacity: goal() },
            }))
            return <p ref={card.ref} style={card.style} />
        }
        const { container, dispose } = show(() => (
            <Loading fallback="...">
                <Card />
            </Loading>
        ))
        await wait(20)
        await act()
        await wait(1000)
        expect(container.querySelector('p')!.style.opacity).toBe('1')
        expect(mc.clock.size).toBe(0)
        dispose()
    })

    it('a clock that comes with the data comes too late, and says so', async () => {
        const mc = createManualClock()
        const Card = () => {
            const goal = slowly(1)
            const card = useAni({ opacity: 0 }, () => ({
                to: { opacity: goal() },
                clock: mc.clock,
            }))
            return <p ref={card.ref} />
        }
        const { dispose } = show(() => (
            <Loading fallback="...">
                <Card />
            </Loading>
        ))
        await wait(20)
        await act()
        expect(taken().join()).toContain(
            '`clock` is read as the component is made'
        )
        dispose()
    })

    it('a recognizer is there while its options wait', async () => {
        const Card = () => {
            const slop = slowly(3)
            const pan = usePan(() => ({ slop: slop() }))
            return <p ref={pan.attach} />
        }
        const { container, dispose } = show(() => (
            <Loading fallback="...">
                <Card />
            </Loading>
        ))
        await wait(20)
        await act()
        expect(container.querySelector('p')!.style.touchAction).toBe('none')
        dispose()
    })

    it.each([
        ['a value', () => useAni({ x: Number.NaN }, () => ({})) as unknown],
        ['a recognizer', () => usePan(() => ({ slop: Number.NaN })) as unknown],
    ])('%s that cannot be made of them throws where it is used', async (_, use) => {
        const Card = () => {
            use()
            return <p />
        }
        const { container, dispose } = show(() => (
            <Errored fallback={caught as never}>
                <Show when={true}>
                    <Card />
                </Show>
            </Errored>
        ))
        await act()
        expect(container.querySelector('p')).toBeNull()
        expect(container.querySelector('b')!.textContent).not.toBe('')
        dispose()
    })
})
