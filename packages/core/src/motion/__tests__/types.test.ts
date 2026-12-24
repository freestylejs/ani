/** What the types take and refuse. `tsc` is the test: nothing here is called. */
import { expect, it } from 'vitest'
import { ani, type Style } from '..'

/** A state an application declares, with no index signature. */
interface State {
    readonly opacity: number
    readonly x: number
}

function taken(state: State, element: HTMLElement): void {
    const soft = ani.spring({ duration: 0.4, bounce: 0.2 })
    const quick = ani.curve({ duration: 0.2, ease: [0.2, 0, 0, 1] })
    const hidden = { opacity: 0, x: 20 }
    const card = ani.value(hidden)
    const cards = ani.list(hidden, { count: 3 })
    const enter = ani.delay(0.1, ani.to(state, soft))
    const pop = ani.sequence([ani.to(1.2, quick), 1])
    card.to(enter)
    card.to({ x: pop, opacity: 1 }, { transition: soft, velocity: { x: 1 } })
    card.to(ani.sequence([ani.set(state), state, ani.delay(1), { x: pop }]))
    card.to(ani.loop(ani.parallel([state, ani.stagger([state, state], 0.1)])))
    card.to(ani.sequence([1, 2].map((opacity) => ({ opacity }))))
    card.to(Math.random() > 0.5 ? enter : hidden)
    card.set(state)
    card.bind(element, ({ opacity }): Style => ({ opacity }))
    cards.to(ani.stagger(state, 0.1))
    cards.to(
        ani.stagger(
            (i, count) => ({ opacity: i / count }),
            (i) => i
        )
    )
    cards.to(ani.sequence([ani.set(hidden), ani.stagger(enter, 0.1)]))
    cards.to((i) => (i > 1 ? state : enter), { velocity: (i) => ({ x: i }) })
    const chip = ani.value({
        color: ani.color('#eee'),
        width: ani.length('0%'),
        p: [0, 0],
    })
    chip.to({ color: '#36f', p: [1, 2] })
    chip.to(ani.sequence([{ p: [1, 2] }, { width: '3%' }]))
    chip.to({ width: ani.sequence(['1%', '2%']) })
}

function refused(): void {
    const card = ani.value({ opacity: 0, x: 0 })
    const chip = ani.value({ color: ani.color('red'), p: [0, 0] })
    const list = ani.list({ x: 0 })
    // @ts-expect-error: a key it does not have
    card.to({ opacty: 1 })
    // @ts-expect-error
    card.to(ani.sequence([{ x: 1 }, ani.delay(1, { opacty: 1 })]))
    // @ts-expect-error
    card.to({ x: 1 }, { velocity: { opacty: 1 } })
    // @ts-expect-error
    list.to(ani.stagger((i) => ({ opacty: i }), 0.1))
    // @ts-expect-error: a text for a number
    card.to(ani.to({ x: '1' }))
    // @ts-expect-error: a number for a text
    chip.to(ani.to({ color: 1 }))
    // @ts-expect-error: no value at all
    ani.to({ x: true })
    // @ts-expect-error
    ani.loop([1, 'a'])
    // @ts-expect-error: a motion of keys for one value
    card.to({ x: ani.sequence([{ x: 1 }]) })
    // @ts-expect-error: a motion of a list for one thing
    card.to(ani.sequence([ani.stagger({ x: 1 }, 0.1), { x: 1 }]))
    // @ts-expect-error
    list.at(1).to(ani.stagger({ x: 1 }, 0.1))
    // @ts-expect-error: a motion where values are
    ani.set({ x: ani.to(1) })
    // @ts-expect-error: words of one way in the other
    ani.spring({ ease: 'in' })
    // @ts-expect-error
    ani.curve({ bounce: 1 })
    // @ts-expect-error
    ani.value({ x: 0 }, { count: 1 })
}

it('is told by the compiler', () => {
    expect([taken, refused]).toHaveLength(2)
})
