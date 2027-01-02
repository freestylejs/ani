// The motion engine of `@freestylejs/ani-core` (core ARCHITECTURE.md §6)
// in a real browser, drawn by the frame clock and by the browser itself. A
// picture is compared while its timelines are held, where a late frame changes
// nothing; what goes on by itself is compared within what one late frame can
// change.
import {
    ani,
    defaultClock,
    type Engine,
    type Playback,
} from '@freestylejs/ani-core'
import {
    createContainer,
    expectClose,
    expectEqual,
    frames,
    waitFor,
} from './assert'

const ENGINES: [string, { engine?: Engine }][] = [
    ['frame', { engine: ani.frames }],
    ['browser', { engine: ani.browser }],
    // whichever fits: here the browser
    ['auto', {}],
]
const linear = ani.curve({ duration: 0.6, ease: 'linear' })
const soft = ani.spring({ duration: 0.4, bounce: 0.3 })
const inOut = ani.curve({ duration: 0.25, ease: 'inOut' })

const sleep = (ms: number): Promise<void> =>
    new Promise((resolve) => setTimeout(resolve, ms))

function box(): HTMLElement {
    const element = document.createElement('div')
    element.style.cssText = 'position: absolute; width: 40px; height: 40px;'
    createContainer().append(element)
    return element
}

/** What the browser shows: the declarations and nothing Ani says about them. */
function seen(element: HTMLElement) {
    const style = getComputedStyle(element)
    const matrix = new DOMMatrixReadOnly(
        style.transform === 'none' ? '' : style.transform
    )
    return {
        translateX: matrix.e,
        translateY: matrix.f,
        scale: matrix.a,
        opacity: Number(style.opacity),
    }
}
type Seen = ReturnType<typeof seen>
/** How far a picture may be from its value: a tenth of a pixel, and what the text rounds. */
const WITHIN: Seen = {
    translateX: 0.15,
    translateY: 0.15,
    scale: 0.001,
    opacity: 0.002,
}

function same(value: Partial<Seen>, element: HTMLElement, name: string): void {
    const picture = seen(element)
    for (const [key, x] of Object.entries(value) as [keyof Seen, number][])
        expectClose(picture[key], x, WITHIN[key], `${name}: ${key}`)
}

/** Holds `line`, compares, and lets it go on. */
async function heldSame(
    line: Playback,
    value: { value: Partial<Seen> },
    element: HTMLElement,
    name: string
): Promise<void> {
    line.pause()
    await frames(2)
    same(value.value, element, name)
    line.play()
}

/** A sequence, interrupted: the picture is the value all along, and the speed goes on. */
export async function M1(): Promise<string> {
    for (const [name, options] of ENGINES) {
        const element = box()
        const value = ani.value({ translateX: 0, opacity: 0 }, options)
        value.bind(element)
        const first = value.to(
            ani.sequence([
                ani.to({ translateX: 100, opacity: 1 }, linear),
                ani.to({ translateX: 30 }, soft),
            ])
        )
        for (let i = 0; i < 6; i++) {
            await sleep(110)
            await heldSame(first, value, element, `${name} sequence`)
        }
        const before = value.velocity.translateX
        const second = value.to({ translateX: -50 }, soft)
        // one read later: what a spring changes in a few milliseconds
        expectClose(value.velocity.translateX, before, 60, `${name} velocity`)
        expectEqual(await first.finished, 'interrupted', `${name} first`)
        for (let i = 0; i < 4; i++) {
            await sleep(60)
            await heldSame(second, value, element, `${name} spring`)
        }
        expectEqual(await second.finished, 'ended', `${name} second`)
        await frames(2)
        expectEqual(seen(element).translateX, -50, `${name} landed`)
        value.dispose()
    }
    return 'held at 20 points'
}

/** Two timelines on one element: one is held, sought and played again, the other goes on. */
export async function M2(): Promise<string> {
    for (const [name, options] of ENGINES) {
        const element = box()
        const value = ani.value({ translateX: 0, scale: 1 }, options)
        value.bind(element)
        const x = value.to({ translateX: 100 }, linear)
        const scale = value.to({ scale: 2 }, linear)
        await sleep(200)
        x.pause()
        await frames(2)
        const a = seen(element)
        await sleep(150)
        const b = seen(element)
        expectClose(b.translateX, a.translateX, 0.01, `${name} held`)
        expectEqual(b.scale > a.scale + 0.1, true, `${name} the other goes on`)
        expectEqual(x.status, 'PAUSED')
        expectEqual(scale.status, 'PLAYING')
        x.seek(0.3)
        await frames(2)
        expectClose(seen(element).translateX, 50, 0.01, `${name} seek`)
        x.play()
        expectEqual(
            await Promise.all([x.finished, scale.finished]),
            ['ended', 'ended'],
            `${name} results`
        )
        await frames(2)
        expectEqual(seen(element).translateX, 100, `${name} end`)
        expectEqual(seen(element).scale, 2, `${name} end`)
        x.seek(0)
        await frames(2)
        expectClose(seen(element).translateX, 0, 0.01, `${name} sought back`)
        const at = performance.now()
        x.play()
        expectEqual(await x.finished, 'ended', `${name} replay`)
        const took = performance.now() - at
        expectEqual(took > 560 && took < 1500, true, `${name} took ${took} ms`)
        value.dispose()
    }
    return 'every engine'
}

/** Loops, one that waits its turn, and a staggered list: held anywhere, the picture is the value. */
export async function M3(): Promise<string> {
    const pulse = ani.loop(
        ani.sequence([
            ani.to({ translateX: 60 }, inOut),
            ani.to({ translateX: 0 }, inOut),
        ])
    )
    for (const [name, options] of ENGINES) {
        const element = box()
        const boxes = [box(), box(), box()]
        const value = ani.value({ translateX: 0, opacity: 0 }, options)
        const list = ani.list({ translateX: 0 }, options)
        value.bind(element)
        list.bind(boxes)
        const one = value.to(ani.delay(0.13, pulse))
        const all = list.to(ani.stagger(pulse, 0.1))
        for (let i = 0; i < 8; i++) {
            await sleep(130)
            if (i === 3) value.to({ opacity: 1 }, linear)
            one.pause()
            all.pause()
            await frames(2)
            same(
                { translateX: value.value.translateX },
                element,
                `${name} loop`
            )
            boxes.forEach((item, k) => {
                same(list.value[k]!, item, `${name} item ${k}`)
            })
            one.play()
            all.play()
        }
        if (options.engine !== ani.frames) {
            await frames(3)
            for (const item of [element, ...boxes]) {
                const endless = item
                    .getAnimations()
                    .some(
                        (animation) =>
                            animation.playState === 'running' &&
                            animation.effect?.getTiming().iterations ===
                                Number.POSITIVE_INFINITY
                    )
                expectEqual(endless, true, 'the browser repeats by itself')
            }
        }
        value.dispose()
        list.dispose()
        for (const item of [element, ...boxes])
            expectEqual(item.getAnimations().length, 0, `${name} left behind`)
    }
    return 'eight holds on each engine'
}

/** The page is busy for 300 ms: the browser's animation is not, and the value knows. */
export async function M4(): Promise<string> {
    const moved = [await busy({ engine: ani.browser }), await busy({})]
    return `${moved.join(', ')} ms`
}

async function busy(options: { engine?: Engine }): Promise<string> {
    const element = box()
    const value = ani.value({ translateX: 0 }, options)
    value.bind(element)
    const line = value.to({ translateX: 100 }, linear)
    await sleep(80)
    const [animation] = element.getAnimations()
    const from = Number(animation!.currentTime)
    const start = performance.now()
    while (performance.now() - start < 300);
    await frames(2)
    const moved = Number(animation!.currentTime) - from
    expectEqual(moved > 290, true, `the animation moved ${moved} ms`)
    await heldSame(line, value, element, 'after the block')
    value.dispose()
    return moved.toFixed(0)
}

/** Scrubbed by a number of the page, then let go. */
export async function M5(): Promise<string> {
    const element = box()
    const value = ani.value({ translateY: 0 })
    value.bind(element)
    let progress = 0
    const line = value.scrub({ translateY: 200 }, () => progress)
    for (const at of [0.25, 0.75, 0.5]) {
        progress = at
        await frames(3)
        expectClose(seen(element).translateY, 200 * at, 0.01, `at ${at}`)
    }
    line.play()
    expectEqual(await line.finished, 'ended')
    await frames(2)
    expectEqual(seen(element).translateY, 200, 'end')
    value.dispose()
    return 'three points and the end'
}

/** Rows one after another: each draws what the first that waits was worked out to, after its own wait. */
export async function M6(): Promise<string> {
    const rows = Array.from({ length: 6 }, box)
    const list = ani.list(
        { translateX: 0, scale: 1, opacity: 0 },
        { engine: ani.browser }
    )
    list.bind(rows)
    let line = list.to(
        ani.stagger({ translateX: 120, scale: 1.4, opacity: 1 }, 0.09),
        soft
    )
    for (let i = 0; i < 7; i++) {
        await sleep(90)
        line.pause()
        await frames(2)
        rows.forEach((row, k) => {
            const { opacity, ...value } = list.value[k]!
            // the page ends an opacity at 1, a spring goes past it
            same(
                { ...value, opacity: Math.min(1, Math.max(0, opacity)) },
                row,
                `row ${k}`
            )
        })
        line.play()
        // back from where they are, each at a speed of its own
        if (i === 3)
            line = list.to(
                ani.stagger({ translateX: -30, scale: 1, opacity: 0.5 }, 0.05),
                soft
            )
    }
    expectEqual(await line.finished, 'ended')
    await frames(2)
    for (const row of rows) expectEqual(seen(row).translateX, -30, 'landed')
    list.dispose()

    // why the engine hands its keyframes over one by one in WebKit, and a list a style elsewhere
    const offsets = Array.from({ length: 24 }, (_, i) => i / 23)
    let rowwise = 0
    let listwise = 0
    for (let n = 0; n < 40; n++) {
        const frame = (offset: number) => ({
            offset,
            easing: `cubic-bezier(.333333,${0.3 + n / 997},.666667,.71)`,
            transform: `translateX(${offset * n * 7.13}px) scale(${1 + offset})`,
            opacity: offset,
        })
        const one = offsets.map(frame)
        const all = {
            offset: offsets,
            easing: one.map((f) => f.easing),
            transform: one.map((f) => f.transform),
            opacity: offsets,
        }
        const at = performance.now()
        for (let i = 0; i < 50; i++) new KeyframeEffect(null, one, 1000)
        const between = performance.now()
        for (let i = 0; i < 50; i++) new KeyframeEffect(null, all, 1000)
        rowwise += between - at
        listwise += performance.now() - between
    }
    return `7 holds of 6 rows; 24 keyframes are read in ${(rowwise / 2).toFixed(0)} µs one by one, ${(listwise / 2).toFixed(0)} µs a list a style`
}

const playing = (element: Element): number =>
    element
        .getAnimations()
        .filter(
            (one) =>
                !(one instanceof CSSTransition) && one.playState === 'running'
        ).length

/** A value that names no engine: the browser has it where it can, and the clock as soon as it cannot. */
export async function M7(): Promise<string> {
    const long = ani.curve({ duration: 1.2, ease: 'linear' })
    const jumps: string[] = []
    /** Asks for something on its way, and holds the picture against the one before. */
    const handed = async (
        name: string,
        ask: (value: any, element: HTMLElement) => (() => void) | void,
        back = 0
    ) => {
        const element = box()
        const value = ani.value({ translateX: 0, opacity: 1, width: 40 })
        value.bind(element)
        const line = value.to({ translateX: 240 }, long)
        await sleep(200)
        expectEqual(playing(element), 1, `${name}: the browser has it`)
        expectEqual(defaultClock.size, 0, `${name}: no frame is asked for`)
        const before = seen(element).translateX
        const undo = ask(value, element)
        const after = seen(element).translateX
        // it goes on from the picture the browser showed: 0.2 px in a millisecond
        expectClose(after, before, 8, `${name}: no jump`)
        jumps.push(`${name} ${(after - before).toFixed(1)}`)
        await frames(2)
        expectEqual(playing(element), back, `${name}: who has it now`)
        await sleep(100)
        const at = seen(element).translateX
        expectEqual(at > after + 5, true, `${name}: it goes on, ${at}`)
        undo?.()
        expectEqual(await line.finished, 'ended', name)
        // what was asked for on the way began later, and ends later
        await waitFor(() => value.status === 'IDLE', 2000, `${name}: at rest`)
        await frames(2)
        const { translateX, opacity } = value.value
        expectEqual(translateX, 240, `${name}: the end`)
        same({ translateX, opacity }, element, `${name}: the end`)
        expectEqual(element.getAnimations().length, 0, `${name}: left behind`)
        value.dispose()
    }
    await handed('onUpdate', (value) => value.onUpdate(() => undefined))
    await handed('set', (value) => value.set({ opacity: 0.5 }))
    await handed('timeScale', () => {
        defaultClock.timeScale = 2
        return () => {
            defaultClock.timeScale = 1
        }
    })
    await handed('width', (value) => void value.to({ width: 90 }, long))
    await handed('opacity', (value) => void value.to({ opacity: 0 }, long), 1)

    // a page that moves the same style by itself would play the end again
    const slow = box()
    slow.style.transition = 'all 0.2s'
    const value = ani.value({ translateX: 0 })
    value.bind(slow)
    const line = value.to({ translateX: 100 }, soft)
    await sleep(100)
    expectEqual(playing(slow), 0, 'left to the clock')
    await line.finished
    await sleep(300)
    expectEqual(seen(slow).translateX, 100, 'and there')
    value.dispose()

    // under a pointer it is the clock's, and the browser has the last of it
    const chased = box()
    const follows = ani.value({ translateX: 0 })
    follows.bind(chased)
    for (let i = 1; i <= 12; i++) {
        follows.to({ translateX: i * 20 }, soft)
        await frames(1)
    }
    expectEqual(playing(chased), 0, 'it follows by frames')
    await sleep(80)
    const speed = follows.velocity.translateX
    follows.to({ translateX: 0 }, soft)
    expectClose(follows.velocity.translateX, speed, 400, 'as fast as it was')
    await frames(2)
    expectEqual(playing(chased), 1, 'and then the browser has it')
    follows.dispose()

    // more than it starts in time: 30 a frame, and the clock has the others until then
    const many = Array.from({ length: 140 }, () => {
        const element = box()
        const one = ani.value({ translateX: 0 })
        one.bind(element)
        one.to({ translateX: 50 }, long)
        return { element, one }
    })
    let given = 30
    for (let i = 0; i < 10; i++) {
        await frames(1)
        const now = many.filter(({ element }) => playing(element) > 0).length
        expectEqual(now <= given + 30, true, `${now} after ${given}`)
        given = now
    }
    expectEqual(given, many.length, 'the browser has all of a crowd')
    expectEqual(defaultClock.size, 0, 'a crowd asks for no frame any more')
    for (const { one } of many) one.dispose()
    return jumps.join(', ')
}
