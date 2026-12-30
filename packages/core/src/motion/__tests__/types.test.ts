/** What the types take and refuse. `tsc` is the test: nothing here is called. */
import { expect, it } from 'vitest'
import { type AniValue, ani, type Style } from '..'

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

/** A key a style has the name of is drawn as it is; any other by a render function. */
function drawn(element: HTMLElement, phone: boolean): void {
    const numbers = ani.value({
        opacity: 0,
        translateY: 8,
        scale: 1,
        gap: 8,
        borderTopLeftRadius: 4,
        zIndex: 1,
        WebkitLineClamp: 2,
        '--progress': 0,
    })
    numbers.bind(element)
    const texts = ani.value({
        color: ani.color('red'),
        width: ani.length('50%'),
        '--accent': ani.color('red'),
    })
    texts.bind(element)
    const data = ani.value({ x: 0, p: [0, 0] })
    data.scrub({ x: 1 }, () => 0.5)
    data.bind(element, ({ x }) => ({
        transform: `translateX(${x}px)`,
        width: x,
        rotate: `${x}deg`,
        '--x': x,
    }))
    data.bind(element, ({ x }) => {
        if (x > 1) return { opacity: x }
        return { opacity: 1, width: 'auto' }
    })
    ani.list({ opacity: 0 }).bind([element])
    ani.list({ x: 0 }).bind([element], ({ x }, i) => ({ opacity: x * i }))
    /** Whoever hands a render function on need not know the keys. */
    function show<G>(
        value: AniValue<G>,
        render?: (value: Readonly<G>) => Style
    ): void {
        value.bind({ style: {} }, render)
    }
    show(data, ({ x }) => ({ opacity: x }))
    const either = ani.value(
        { x: 0 },
        { engine: phone ? undefined : ani.browser }
    )
    either.to({ x: 1 }).pause().play()
    const motion = ani.sequence([ani.set({ x: 0 }), { x: 1 }])
    ani.keyframes(motion, ({ x }) => ({ opacity: x }))
}

function undrawn(element: HTMLElement, phone: boolean): void {
    // @ts-expect-error: no style of an HTML element
    ani.value({ x: 0 }).bind(element)
    // @ts-expect-error: a slip
    ani.value({ opactiy: 0 }).bind(element)
    // @ts-expect-error: an array
    ani.value({ opacity: [0, 0] }).bind(element)
    // @ts-expect-error: a style no number says anything of
    ani.value({ display: 0 }).bind(element)
    // @ts-expect-error: a text no transform is made of
    ani.value({ translateX: ani.length('50%') }).bind(element)
    // @ts-expect-error
    ani.list({ x: 0 }).bind([element])
    // @ts-expect-error
    ani.list({ x: 0 }).bindAt(0, element)
    // @ts-expect-error
    ani.keyframes(ani.sequence([ani.set({ x: 0 }), { x: 1 }]))
    const data = ani.value({ x: 0 })
    // @ts-expect-error: a slip beside what is right
    data.bind(element, ({ x }) => ({ opacity: x, opactiy: x }))
    // @ts-expect-error: a function of `transform`
    data.bind(element, ({ x }) => ({ translateX: x }))
    // @ts-expect-error: a key of the value
    data.bind(element, ({ x }) => ({ x }))
    // @ts-expect-error: an angle needs its unit
    data.bind(element, ({ x }) => ({ rotate: x }))
    const native = ani.value({ x: 0 }, { engine: ani.browser })
    // @ts-expect-error: no input scrubs what the browser draws
    native.scrub({ x: 1 }, () => 1)
    // @ts-expect-error
    native.to({ x: 1 }).scrub(() => 1)
    const either = ani.value(
        { x: 0 },
        { engine: phone ? ani.browser : undefined }
    )
    // @ts-expect-error: it may be the browser that draws
    either.scrub({ x: 1 }, () => 1)
    const row = ani.list({ x: 0 }, { engine: ani.browser }).at(0)
    // @ts-expect-error
    row.scrub({ x: 1 }, () => 1)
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
    expect([taken, refused, drawn, undrawn]).toHaveLength(4)
})
