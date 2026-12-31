// Page side of `engine_gain.ts`: the same motions of the same elements, by
// every frame of the clock, by the browser, or by whichever a value that names
// no engine is given.

import { ani, type Engine } from '@freestylejs/ani-core'

export type EngineName = 'frames' | 'auto' | 'browser'

const engineOf = (name: EngineName): { engine?: Engine } =>
    name === 'auto'
        ? {}
        : { engine: name === 'frames' ? ani.frames : ani.browser }

const FROM = { translateX: 0, translateY: 0, scale: 1, opacity: 0 }
const spring = ani.spring({ duration: 0.5, bounce: 0.2 })

/** Where element `i` goes: no two go to the same place. */
const goalOf = (i: number, turn = 0) => ({
    translateX: 100 + ((i * 7919 + turn * 101) % 997) / 5,
    translateY: 50 + ((i * 104729 + turn * 211) % 991) / 9,
    scale: 1.1 + ((i * 31 + turn * 7) % 89) / 100,
    opacity: 0.5 + ((i * 17 + turn * 3) % 50) / 100,
})

const nextFrame = () =>
    new Promise<number>((resolve) => requestAnimationFrame(resolve))
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** Runs once the page has drawn the frame at hand. */
function drawn(then: () => void): void {
    const { port1, port2 } = new MessageChannel()
    port1.onmessage = then
    port2.postMessage(0)
}

/** How long the page is at work on the next frame, in ms: its callbacks, styles and paint. */
const frameWork = () =>
    new Promise<number>((resolve) =>
        requestAnimationFrame(() => {
            const start = performance.now()
            drawn(() => resolve(performance.now() - start))
        })
    )

interface Scene {
    go(turn: number): void
    readonly over: boolean
    end(): void
}

async function scene(name: EngineName, n: number): Promise<Scene> {
    const root = document.createElement('div')
    const boxes = Array.from({ length: n }, (_, i) => {
        const box = document.createElement('div')
        box.style.cssText = `position:absolute;width:24px;height:24px;background:#36f;left:${(i % 40) * 16}px;top:${Math.floor(i / 40) * 16}px`
        root.append(box)
        return box
    })
    document.body.append(root)
    const values = boxes.map((box) => {
        const value = ani.value(FROM, engineOf(name))
        value.bind(box)
        return value
    })
    await nextFrame()
    await nextFrame()
    return {
        go(turn) {
            for (let i = 0; i < n; i++) values[i]!.to(goalOf(i, turn), spring)
        },
        get over() {
            return values.every(({ status }) => status === 'IDLE')
        },
        end() {
            for (const value of values) value.dispose()
            root.remove()
        },
    }
}

/** The same elements as rows of one list, each a little after the one before. */
async function rows(name: EngineName, n: number): Promise<Scene> {
    const root = document.createElement('div')
    const boxes = Array.from({ length: n }, () => {
        const box = document.createElement('div')
        box.style.cssText = 'width:200px;height:4px;background:#36f'
        root.append(box)
        return box
    })
    document.body.append(root)
    const list = ani.list({ opacity: 0, translateY: 24 }, engineOf(name))
    list.bind(boxes)
    await nextFrame()
    await nextFrame()
    const shown = ani.stagger({ opacity: 1, translateY: 0 }, 0.005)
    return {
        go() {
            list.to(shown, spring)
        },
        get over() {
            return list.status === 'IDLE'
        },
        end() {
            list.dispose()
            root.remove()
        },
    }
}

/** What a start costs: the calls, the frame that draws it first, and the three after; then a frame on the way. In ms. */
async function start(
    name: EngineName,
    n: number,
    asRows: boolean
): Promise<{ call: number; first: number; next: number; steady: number }> {
    const page = await (asRows ? rows : scene)(name, n)
    const first = frameWork()
    const at = performance.now()
    page.go(0)
    const call = performance.now() - at
    const result = { call, first: await first, next: 0, steady: 0 }
    for (let i = 0; i < 3; i++) result.next += await frameWork()
    const steady: number[] = []
    for (let i = 0; i < 9; i++) steady.push(await frameWork())
    result.steady = steady.sort((a, b) => a - b)[4]!
    page.end()
    await nextFrame()
    return result
}

/** A whole motion between two marks, and nothing else of the page: what `ms` of it cost is read from the trace. */
async function whole(name: EngineName, n: number): Promise<void> {
    const page = await scene(name, n)
    await sleep(100)
    performance.mark('gain-start')
    page.go(0)
    await sleep(1800)
    performance.mark('gain-end')
    if (!page.over) throw Error(`${name} ${n}: it goes on after 1.8 seconds`)
    page.end()
}

/** A loader that turns for two seconds. */
async function loop(name: EngineName, n: number): Promise<void> {
    const page = document.createElement('div')
    const values = Array.from({ length: n }, () => {
        const box = document.createElement('div')
        box.style.cssText = 'width:24px;height:24px;background:#36f'
        page.append(box)
        const value = ani.value({ rotate: 0 }, engineOf(name))
        value.bind(box)
        return value
    })
    document.body.append(page)
    const turn = ani.curve({ duration: 1, ease: 'linear' })
    for (const value of values)
        value.to(
            ani.loop(
                ani.sequence([
                    ani.set({ rotate: 0 }),
                    ani.to({ rotate: 360 }, turn),
                ])
            )
        )
    await sleep(200)
    performance.mark('gain-start')
    await sleep(2000)
    performance.mark('gain-end')
    for (const value of values) value.dispose()
    page.remove()
}

/** Goes somewhere else with every frame for a second, as under a pointer. */
async function chase(name: EngineName, n: number): Promise<void> {
    const page = await scene(name, n)
    await sleep(100)
    performance.mark('gain-start')
    const until = performance.now() + 1000
    for (let turn = 0; performance.now() < until; turn++) {
        page.go(turn)
        await nextFrame()
    }
    performance.mark('gain-end')
    page.end()
}

/** A page that is at work for `task` ms again and again while things move. */
async function busy(name: EngineName, n: number, task: number): Promise<void> {
    const root = await scene(name, 0)
    const boxes = Array.from({ length: n }, (_, i) => {
        const box = document.createElement('div')
        box.style.cssText = `position:absolute;width:24px;height:24px;background:#36f;left:0;top:${i * 26}px`
        document.body.append(box)
        return box
    })
    const values = boxes.map((box) => {
        const value = ani.value({ translateX: 0 }, engineOf(name))
        value.bind(box)
        return value
    })
    await nextFrame()
    await nextFrame()
    const line = ani.curve({ duration: 1.5, ease: 'linear' })
    values.forEach((value, i) => {
        value.to({ translateX: 400 + i }, line)
    })
    await nextFrame()
    await nextFrame()
    await sleep(50)
    performance.mark('gain-start')
    const until = performance.now() + 1000
    while (performance.now() < until) {
        const start = performance.now()
        while (performance.now() - start < task);
        // whatever waits runs between two tasks: a frame too
        await sleep(0)
    }
    performance.mark('gain-end')
    for (const value of values) value.dispose()
    for (const box of boxes) box.remove()
    root.end()
}

/** What `engine_gain.ts` runs here. */
const runs = { busy, chase, loop, start, whole }
export type Runs = typeof runs
Object.assign(window, { __gain: runs })
