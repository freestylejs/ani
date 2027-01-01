// TEMPORARY probe: what the browser's side of starting n animations costs, by the shape they are given.
const nextFrame = () => new Promise<number>((r) => requestAnimationFrame(r))
function drawn(then: () => void): void {
    const { port1, port2 } = new MessageChannel()
    port1.onmessage = then
    port2.postMessage(0)
}
const frameWork = () =>
    new Promise<number>((resolve) =>
        requestAnimationFrame(() => {
            const start = performance.now()
            drawn(() => resolve(performance.now() - start))
        })
    )
/** A spring's way from 0 to 1, at rest at both ends. */
const w = (2 * Math.PI) / 0.5,
    z = 0.6
const wd = w * Math.sqrt(1 - z * z)
const p = (t: number) =>
    1 -
    Math.exp(-z * w * t) *
        (Math.cos(wd * t) + ((z * w) / wd) * Math.sin(wd * t))
const D = 0.9
const OFFS = [0, 0.039, 0.077, 0.137, 0.233, 0.33, 0.45, 0.58, 0.72, 0.86, 1]
function cubicFrames(i: number) {
    const X = 100 + (i % 200),
        Y = 50 + (i % 97),
        S = 1.1 + (i % 89) / 100,
        O = 0.5 + (i % 50) / 100
    return OFFS.map((o) => {
        const q = p(o * D)
        return {
            offset: o,
            easing: `cubic-bezier(.333333,${(0.3 + (i % 7) / 100).toFixed(5)},.666667,${(0.7 + (i % 5) / 100).toFixed(5)})`,
            transform: `translateX(${+(X * q).toFixed(3)}px) translateY(${+(Y * q).toFixed(3)}px) scale(${+(1 + (S - 1) * q).toFixed(6)})`,
            opacity: +(O * q).toFixed(4),
        }
    })
}
const indexed = (frames: Record<string, unknown>[]) => {
    const out: Record<string, unknown[]> = {}
    for (const k in frames[0]) out[k] = frames.map((f) => f[k])
    return out
}
let LIN = ''
function linear(): string {
    if (LIN) return LIN
    const pts: string[] = []
    const N = 60
    for (let k = 0; k <= N; k++)
        pts.push(
            `${+p((k / N) * D).toFixed(4)} ${+((k / N) * 100).toFixed(2)}%`
        )
    pts[pts.length - 1] = '1 100%'
    return (LIN = `linear(${pts.join(', ')})`)
}
function twoFrames(i: number) {
    const X = 100 + (i % 200),
        Y = 50 + (i % 97),
        S = 1.1 + (i % 89) / 100,
        O = 0.5 + (i % 50) / 100
    return [
        { transform: 'translateX(0px) translateY(0px) scale(1)', opacity: 0 },
        {
            transform: `translateX(${X}px) translateY(${Y}px) scale(${S})`,
            opacity: O,
        },
    ]
}
type Way = (el: HTMLElement, i: number) => Animation[]
const timing = { duration: D * 1000, fill: 'both' as const }
const ways: Record<string, Way> = {
    // as ani.browser does for one it bakes anew: a template and its copy
    copy: (el, i) => {
        const t = new KeyframeEffect(
            null,
            indexed(cubicFrames(i)) as PropertyIndexedKeyframes,
            timing
        )
        const e = new KeyframeEffect(t)
        e.target = el
        const a = new Animation(e, document.timeline)
        a.currentTime = 0
        a.play()
        return [a]
    },
    effect: (el, i) => {
        const e = new KeyframeEffect(
            el,
            indexed(cubicFrames(i)) as PropertyIndexedKeyframes,
            timing
        )
        const a = new Animation(e, document.timeline)
        a.currentTime = 0
        a.play()
        return [a]
    },
    animate11: (el, i) => [
        el.animate(indexed(cubicFrames(i)) as PropertyIndexedKeyframes, timing),
    ],
    animate11list: (el, i) => [el.animate(cubicFrames(i), timing)],
    lin2: (el, i) => [
        el.animate(twoFrames(i), { ...timing, easing: linear() }),
    ],
    lin2effect: (el, i) => {
        const e = new KeyframeEffect(el, twoFrames(i), {
            ...timing,
            easing: linear(),
        })
        const a = new Animation(e, document.timeline)
        a.currentTime = 0
        a.play()
        return [a]
    },
    lin2split: (el, i) => {
        const [a, b] = twoFrames(i)
        return [
            el.animate(
                [{ transform: a!.transform }, { transform: b!.transform }],
                { ...timing, easing: linear() }
            ),
            el.animate([{ opacity: a!.opacity }, { opacity: b!.opacity }], {
                ...timing,
                easing: linear(),
            }),
        ]
    },
    // the same keyframes for all, copied from one template
    shared: (el, i) => {
        sharedT ??= new KeyframeEffect(
            null,
            indexed(cubicFrames(0)) as PropertyIndexedKeyframes,
            timing
        )
        const e = new KeyframeEffect(sharedT)
        e.target = el
        const a = new Animation(e, document.timeline)
        a.currentTime = 0
        a.play()
        return [a]
    },
    // drawn by script each frame: what ani.frames does
    script: () => [],
}
let sharedT: KeyframeEffect | null = null
export async function probe(way: string, n: number) {
    const root = document.createElement('div')
    const boxes = Array.from({ length: n }, (_, i) => {
        const b = document.createElement('div')
        b.style.cssText = `position:absolute;width:24px;height:24px;background:#36f;left:${(i % 40) * 16}px;top:${Math.floor(i / 40) * 16}px;opacity:0`
        root.append(b)
        return b
    })
    document.body.append(root)
    await nextFrame()
    await nextFrame()
    const make = ways[way]!
    const first = frameWork()
    const at = performance.now()
    let all: Animation[] = []
    if (way === 'script') {
        const t0 = performance.now()
        const paint = () => {
            const q = p((performance.now() - t0) / 1000)
            for (let i = 0; i < n; i++) {
                boxes[i]!.style.transform =
                    `translateX(${(100 + (i % 200)) * q}px) translateY(${(50 + (i % 97)) * q}px) scale(${1 + 0.1 * q})`
                boxes[i]!.style.opacity = String(0.5 * q)
            }
        }
        paint()
        const loop = () => {
            if (performance.now() - t0 < 900) {
                paint()
                requestAnimationFrame(loop)
            }
        }
        requestAnimationFrame(loop)
    } else for (let i = 0; i < n; i++) all.push(...make(boxes[i]!, i))
    const call = performance.now() - at
    const res = { call, first: await first, next: 0 }
    for (let i = 0; i < 3; i++) res.next += await frameWork()
    for (const a of all) a.cancel()
    all = []
    root.remove()
    await nextFrame()
    return res
}
Object.assign(window, { __probe: probe })
