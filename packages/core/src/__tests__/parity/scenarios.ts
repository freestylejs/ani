/**
 * Byte-parity scenarios (perf/engine-efficiency): every observable output of
 * the frame path, logged as text. The golden digests in `golden.json` were
 * recorded from the engine before the efficiency work (PR #11 head c403e7a);
 * any byte of difference fails `parity.test.ts`.
 *
 * The module takes the core namespace as an argument and imports nothing from
 * the package, so the same scenarios run against another checkout of the
 * source (how the goldens are recorded: `bench/parity/record.mjs`).
 */

// biome-ignore lint/suspicious/noExplicitAny: the namespace of either checkout
type Core = any
// biome-ignore lint/suspicious/noExplicitAny: scenario plumbing
type AnyFn = (...args: any[]) => any

export interface ParityLog {
    lines: string[]
}

/** Exact text of a number: shortest round trip, with the sign of zero. */
export function num(value: unknown): string {
    if (typeof value !== 'number') return `<${typeof value}:${String(value)}>`
    return Object.is(value, -0) ? '-0' : String(value)
}

function text(value: unknown): string {
    if (typeof value === 'number') return num(value)
    if (value === null || value === undefined) return String(value)
    if (Array.isArray(value)) return `[${value.map(text).join(',')}]`
    if (typeof value === 'object') {
        const entries = Object.keys(value as object).map(
            (k) => `${k}:${text((value as Record<string, unknown>)[k])}`
        )
        return `{${entries.join(',')}}`
    }
    return JSON.stringify(value)
}

/** Deterministic PRNG (mulberry32). */
function rng(seed: number): () => number {
    let s = seed >>> 0
    return () => {
        s = (s + 0x6d2b79f5) >>> 0
        let t = s
        t = Math.imul(t ^ (t >>> 15), t | 1)
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
}

/**
 * 10 to the power e. `**` and Math.pow round differently from one V8 release
 * to the next (Node 22 and Node 24 disagree in the last digit), so the inputs
 * come from Math.exp, which every release computes the same way.
 */
function pow10(e: number): number {
    return Math.exp(e * Math.LN10)
}

/** A style object that logs every write, in order, as the browser receives it. */
function element(log: string[], name: string) {
    const store: Record<string, unknown> = {}
    const target = {
        setProperty(key: string, value: string) {
            log.push(`${name}.setProperty ${key}=${text(value)}`)
            store[key] = value
        },
        removeProperty(key: string) {
            log.push(`${name}.removeProperty ${key}`)
            delete store[key]
            return ''
        },
        getPropertyValue(key: string) {
            return (store[key] as string) ?? ''
        },
    }
    const style = new Proxy(target as Record<string, unknown>, {
        set(_t, key, value) {
            log.push(`${name}.${String(key)}=${text(value)}`)
            store[String(key)] = value
            return true
        },
        get(t, key) {
            if (key in t) return t[key as string]
            return store[key as string] ?? ''
        },
    })
    return { style, store }
}

/** A manual clock: frames are run by the scenario, time in ms. */
function manualClock(a: Core, options: Record<string, unknown> = {}) {
    let now = 1000
    let next = 1
    const frames = new Map<number, (t: number) => void>()
    const clock = a.createClock({
        requestFrame: (cb: (t: number) => void) => {
            const id = next++
            frames.set(id, cb)
            return id
        },
        cancelFrame: (id: number) => frames.delete(id),
        now: () => now,
        ...options,
    })
    return {
        clock,
        get now() {
            return now
        },
        advance(ms: number) {
            now += ms
        },
        frame(ms = 1000 / 60) {
            now += ms
            const callbacks = [...frames.values()]
            frames.clear()
            for (const cb of callbacks) cb(now)
        },
        get pending() {
            return frames.size
        },
    }
}

const flush = async () => {
    for (let i = 0; i < 6; i++) await Promise.resolve()
}

/** An error as text: an ani error by its code (its message differs by build), any other by name and message. */
function errorText(error: unknown): string {
    if (typeof error !== 'object' || error === null)
        return `non-error ${text(error)}`
    const e = error as { name?: unknown; code?: unknown; message?: unknown }
    return typeof e.code === 'string'
        ? `${String(e.name)}[${e.code}]`
        : `${String(e.name)}: ${String(e.message)}`
}

interface RawSubscriber {
    update(dt: number): void
    commit?(): void
}

/**
 * A bare clock object (no `createClock`): `frame(dt)` runs every
 * subscriber's update, then every commit, as the B2 adversarial scripts did.
 * With `timed`, it measures time (`now`, `startDelta`).
 */
function rawClock(timed?: {
    now(): number
    startDelta(origin: number): number
}) {
    const subscribers = new Set<RawSubscriber>()
    return {
        subscribe(x: RawSubscriber) {
            subscribers.add(x)
        },
        unsubscribe(x: RawSubscriber) {
            subscribers.delete(x)
        },
        get reducedMotion() {
            return false
        },
        read() {
            // nothing to read
        },
        ...timed,
        frame(dt: number, onError?: (error: unknown) => void) {
            const list = [...subscribers]
            for (const x of list) {
                try {
                    x.update(dt)
                } catch (error) {
                    if (!onError) throw error
                    onError(error)
                }
            }
            for (const x of list) x.commit?.()
        },
    }
}

/**
 * Runs `body` with every error the engine reports asynchronously (a microtask
 * that throws) logged in place, in the order they are reported.
 */
async function withReports(
    log: string[],
    body: () => Promise<void>
): Promise<void> {
    const g = globalThis as { queueMicrotask: (task: () => void) => void }
    const original = g.queueMicrotask
    g.queueMicrotask = (task) =>
        original(() => {
            try {
                task()
            } catch (error) {
                log.push(`reported ${errorText(error)}`)
            }
        })
    try {
        await body()
        await flush()
    } finally {
        g.queueMicrotask = original
    }
}

type Scenario = (a: Core, log: string[]) => void | Promise<void>

const SPRINGS = [
    { duration: 0.5, bounce: 0 },
    { duration: 0.35, bounce: 0.3 },
    { duration: 0.6, bounce: -0.4 },
    { duration: 0.25, bounce: 0.15 },
    { duration: 1.2, bounce: 0.6 },
]

const scenarios: Record<string, Scenario> = {
    'physics.spring grid'(a, log) {
        const r = rng(1)
        for (const options of SPRINGS) {
            const s = a.physics.spring(options)
            log.push(
                `spring ${text(options)} ω=${num(s.omega)} ζ=${num(s.zeta)}`
            )
            for (let i = 0; i < 160; i++) {
                const x0 = (r() - 0.5) * 2 * pow10(r() * 4)
                const v0 = i % 5 === 0 ? 0 : (r() - 0.5) * 2 * pow10(r() * 4)
                const tol =
                    i % 3 === 0
                        ? undefined
                        : {
                              position: pow10(-3 + r() * 3),
                              speed: pow10(-2 + r() * 3),
                          }
                const t = r() * 2
                log.push(
                    `${num(x0)} ${num(v0)} ${text(tol)} at=${num(s.at(t, x0, v0))} v=${num(s.velocity(t, x0, v0))} settle=${num(s.settleTime(x0, v0, tol))}`
                )
            }
        }
        for (let t = -0.1; t < 1.3; t += 0.05)
            log.push(`perceptual ${num(a.physics.perceptual?.(t, 1) ?? null)}`)
    },

    'channel commands'(a, log) {
        const r = rng(2)
        for (let run = 0; run < 12; run++) {
            const c = a.channel(
                r() * 100,
                run % 2 ? { position: 0.5, speed: 2 } : undefined
            )
            let time = 0
            for (let step = 0; step < 40; step++) {
                const roll = r()
                const to = (r() - 0.5) * 400
                const spring = SPRINGS[Math.floor(r() * SPRINGS.length)]
                const delay = r() < 0.2 ? r() * 0.3 : 0
                if (roll < 0.45)
                    c.retarget(to, time, { kind: 'spring', spring, delay })
                else if (roll < 0.7)
                    c.launch(
                        to,
                        time,
                        { kind: 'spring', spring, delay },
                        {
                            value: c.valueAt(time) + r() * 5,
                            velocity: (r() - 0.5) * 3000,
                        }
                    )
                else if (roll < 0.85)
                    c.retarget(to, time, {
                        kind: 'tween',
                        duration: r() * 0.5,
                        delay,
                    })
                else if (roll < 0.92) c.retarget(to, time, a.JUMP)
                else c.jump(to)
                const span = r() * 0.4
                for (let k = 0; k < 6; k++) {
                    time += span / 6
                    log.push(
                        `${run}.${step} t=${num(time)} v=${num(c.valueAt(time))} dv=${num(c.velocityAt(time))} s=${String(c.settledAt(time))} at=${num(c.settlesAt)} to=${num(c.target)}`
                    )
                }
            }
        }
    },

    async 'follow tracking (resolver)'(a, log) {
        const m = manualClock(a)
        for (const tolerance of [undefined, { position: 0.5, speed: 2 }]) {
            const fo = a.follow(
                { x: 0 },
                {
                    clock: m.clock,
                    spring: { duration: 0.5, bounce: 0 },
                    tolerance,
                }
            )
            const el = element(log, 'el')
            fo.bind(el, {
                resolver: {
                    x: (v: number) => ({
                        key: 'transform',
                        value: `translateX(${v}px)`,
                    }),
                },
            })
            fo.onUpdate((f: { state: unknown; status: string }) =>
                log.push(`upd ${text(f.state)} ${f.status}`)
            )
            for (let f = 0; f < 150; f++) {
                if (f < 110)
                    fo.set({ x: 200 * Math.sin(f / 15) }).then((r: string) =>
                        log.push(`run ${f} ${r}`)
                    )
                m.frame()
                await flush()
                log.push(
                    `v=${text(fo.value)} dv=${text(fo.velocity)} to=${text(fo.target)} ${fo.status}`
                )
            }
            fo.dispose()
        }
    },

    async 'follow plan keys'(a, log) {
        const m = manualClock(a)
        const r = rng(3)
        const initial = {
            translateX: 0,
            translateY: 10,
            scale: 1,
            rotate: 0,
            opacity: 1,
            width: 100,
            '--p': 0,
            zIndex: 1,
        }
        for (const spring of SPRINGS) {
            const fo = a.follow({ ...initial }, { clock: m.clock, spring })
            const e1 = element(log, 'a')
            const e2 = element(log, 'b')
            const unbind = fo.bind(e1)
            fo.bind(e2)
            for (let f = 0; f < 90; f++) {
                if (f % 7 === 0) {
                    const target: Record<string, number> = {}
                    for (const k of Object.keys(initial))
                        if (r() < 0.6)
                            target[k] =
                                (initial as Record<string, number>)[k]! +
                                (r() - 0.5) * 300
                    const opts =
                        r() < 0.3
                            ? { velocity: { translateX: (r() - 0.5) * 2000 } }
                            : undefined
                    fo.set(target, opts).then((x: string) =>
                        log.push(`run ${f} ${x}`)
                    )
                }
                if (f === 40) unbind()
                if (f === 55)
                    fo.jump({ translateY: 33.3333, opacity: 0.123456 })
                m.frame(f % 11 === 0 ? 33.4 : 1000 / 60)
                await flush()
                log.push(`v=${text(fo.value)} ${fo.status}`)
            }
            fo.dispose()
        }
    },

    async 'follow seeded release and reduced motion'(a, log) {
        let reduced = false
        const m = manualClock(a, {
            reducedMotion: {
                get matches() {
                    return reduced
                },
            },
        })
        const fo = a.follow(
            { y: 0, x: 5 },
            { clock: m.clock, spring: { duration: 0.45, bounce: 0.1 } }
        )
        const el = element(log, 'el')
        fo.bind(el, {
            resolver: {
                y: (v: number) => ({
                    key: 'transform',
                    value: `translateY(${v}px)`,
                }),
                x: (v: number) => ({ key: '--x', value: v }),
            },
        })
        for (let f = 0; f < 10; f++) {
            fo.jump({ y: f * 12.5 })
            m.frame()
        }
        m.advance(5)
        fo.set({ y: 400 }, { velocity: { y: 1800 } }).then((x: string) =>
            log.push(`release ${x}`)
        )
        for (let f = 0; f < 70; f++) {
            m.frame()
            await flush()
            log.push(`v=${text(fo.value)} dv=${text(fo.velocity)}`)
        }
        reduced = true
        fo.set({ y: 0, x: 9 }).then((x: string) => log.push(`reduced ${x}`))
        for (let f = 0; f < 4; f++) {
            m.frame()
            await flush()
            log.push(`v=${text(fo.value)} ${fo.status}`)
        }
        fo.dispose()
    },

    async 'follow default clock'(a, log) {
        const g = globalThis as Record<string, unknown>
        const saved = {
            raf: g.requestAnimationFrame,
            caf: g.cancelAnimationFrame,
            perf: Object.getOwnPropertyDescriptor(globalThis, 'performance'),
        }
        let now = 5000
        let queue: ((t: number) => void)[] = []
        g.requestAnimationFrame = (cb: (t: number) => void) => queue.push(cb)
        g.cancelAnimationFrame = () => undefined
        Object.defineProperty(globalThis, 'performance', {
            value: { now: () => now },
            configurable: true,
        })
        try {
            a.resetDefaultClock?.()
            const els = Array.from({ length: 5 }, (_, i) =>
                element(log, `e${i}`)
            )
            const fos = els.map((el, i) => {
                const fo = a.follow(
                    { translateX: i, opacity: 0 },
                    { spring: { duration: 0.3 + i * 0.1, bounce: i * 0.1 } }
                )
                fo.bind(el)
                return fo
            })
            for (let f = 0; f < 80; f++) {
                if (f % 9 === 0)
                    for (let i = 0; i < fos.length; i++)
                        fos[i].set({
                            translateX: (f + 1) * (i + 1) * 3.7,
                            opacity: (f % 2) * 0.9,
                        })
                now += f % 13 === 0 ? 40 : 16.67
                const q = queue
                queue = []
                for (const cb of q) cb(now)
                await flush()
            }
            for (const fo of fos) fo.dispose()
        } finally {
            g.requestAnimationFrame = saved.raf
            g.cancelAnimationFrame = saved.caf
            if (saved.perf)
                Object.defineProperty(globalThis, 'performance', saved.perf)
        }
    },

    async 'rafTimeline trees'(a, log) {
        const m = manualClock(a)
        const t = a.timing
        const trees: [string, AnyFn][] = [
            [
                'tween',
                () =>
                    a.ani({ to: { translateX: 100, opacity: 1 }, duration: 1 }),
            ],
            [
                'bezier',
                () =>
                    a.ani({
                        to: { translateX: 100, opacity: 1 },
                        duration: 0.7,
                        timing: t.ease(),
                    }),
            ],
            [
                'spring',
                () =>
                    a.ani({
                        to: { translateY: -50, scale: 1.2 },
                        duration: 1,
                        timing: t.spring({ duration: 0.4, bounce: 0.3 }),
                    }),
            ],
            [
                'sequence',
                () =>
                    a.sequence([
                        a.ani({ to: { x: 10, y: 0 }, duration: 0.3 }),
                        a.delay(0.1),
                        a.ani({
                            to: { x: 40, y: 20 },
                            duration: 0.4,
                            timing: t.easeInOut?.() ?? t.ease(),
                        }),
                    ]),
            ],
            [
                'parallel',
                () =>
                    a.parallel([
                        a.ani({ to: { x: 10 }, duration: 0.3 }),
                        a.ani({
                            to: { y: 30 },
                            duration: 0.6,
                            timing: t.linear(),
                        }),
                    ]),
            ],
            [
                'stagger',
                () =>
                    a.stagger(
                        [
                            a.ani({ to: { x: 10 }, duration: 0.3 }),
                            a.ani({ to: { x: 20 }, duration: 0.3 }),
                            a.ani({ to: { x: 5 }, duration: 0.3 }),
                        ],
                        { offset: 0.1 }
                    ),
            ],
            [
                'loop',
                () => a.loop(a.ani({ to: { rotate: 360 }, duration: 0.25 }), 3),
            ],
        ]
        for (const [name, make] of trees) {
            for (const resolved of [false, true]) {
                const tl = a.rafTimeline(make(), { clock: m.clock })
                const el = element(log, `${name}${resolved ? 'R' : ''}`)
                tl.bind(
                    el,
                    resolved
                        ? {
                              resolver: {
                                  x: (v: number) => ({
                                      key: 'left',
                                      value: `${v}px`,
                                  }),
                              },
                          }
                        : undefined
                )
                tl.onUpdate((f: { state: unknown; status: string }) =>
                    log.push(`upd ${text(f.state)} ${f.status}`)
                )
                const keys = Object.keys(
                    make().props?.to ?? { x: 0, y: 0, rotate: 0 }
                )
                const from: Record<string, number> = {}
                for (const k of [
                    'x',
                    'y',
                    'translateX',
                    'translateY',
                    'scale',
                    'opacity',
                    'rotate',
                ])
                    from[k] = 0
                for (const k of Object.keys(from))
                    if (
                        !keys.includes(k) &&
                        name !== 'sequence' &&
                        name !== 'parallel' &&
                        name !== 'stagger' &&
                        name !== 'loop'
                    )
                        delete from[k]
                let fromUse: Record<string, number> = from
                if (name === 'sequence' || name === 'parallel')
                    fromUse = { x: 0, y: 0 }
                if (name === 'stagger') fromUse = { x: 0 }
                if (name === 'loop') fromUse = { rotate: 0 }
                tl.play({
                    from: fromUse,
                    repeat: name === 'tween' ? 1 : 0,
                }).then((x: string) => log.push(`run ${x}`))
                for (let f = 0; f < 140; f++) {
                    m.frame(f % 17 === 0 ? 50 : 1000 / 60)
                    if (f === 30 && name === 'bezier') tl.pause()
                    if (f === 35 && name === 'bezier') tl.resume()
                    if (f === 20 && name === 'spring')
                        tl.play({
                            from: { translateY: 30, scale: 0.5 },
                            velocity: { translateY: 900 },
                        }).then((x: string) => log.push(`run2 ${x}`))
                    if (f === 50 && name === 'tween') tl.seek(0.25)
                    await flush()
                    log.push(
                        `${tl.status} v=${text(tl.value)} dv=${text(tl.velocity)}`
                    )
                }
                tl.dispose()
            }
        }
    },

    async rafGroup(a, log) {
        const m = manualClock(a)
        const g = a.rafGroup(
            a.ani({
                to: { opacity: 1, translateY: 0 },
                duration: 0.35,
                timing: a.timing.easeOut(),
            }),
            { clock: m.clock, stagger: (i: number) => Math.min(i, 4) * 0.03 }
        )
        const els = Array.from({ length: 6 }, (_, i) => element(log, `g${i}`))
        g.bind(els.slice(0, 5))
        g.bindAt(5, els[5], {
            resolver: {
                translateY: (v: number) => ({ key: 'top', value: `${v}px` }),
            },
        })
        g.onUpdate(() => log.push(`upd ${g.status} ${text(g.valueAt(2))}`))
        g.play({
            from: (i: number) => ({ opacity: 0, translateY: 12 + i }),
        }).then((x: string) => log.push(`run ${x}`))
        for (let f = 0; f < 50; f++) {
            m.frame()
            await flush()
        }
        g.dispose()
    },

    async createStates(a, log) {
        const m = manualClock(a)
        const states = a.createStates({
            initial: 'off',
            initialValue: { translateX: 0, opacity: 0.5 },
            states: {
                off: a.ani({
                    to: { translateX: 0, opacity: 0.5 },
                    duration: 0.3,
                }),
                on: a.ani({
                    to: { translateX: 120, opacity: 1 },
                    duration: 0.4,
                    timing: a.timing.spring({ duration: 0.4, bounce: 0.2 }),
                }),
            },
            clock: m.clock,
        })
        const el = element(log, 's')
        states.bind(el)
        for (let f = 0; f < 80; f++) {
            if (f === 2) states.transitionTo('on')
            if (f === 20) states.transitionTo('off')
            if (f === 26) states.transitionTo('on')
            m.frame()
            await flush()
        }
        states.dispose()
    },

    async FrameEngine(a, log) {
        const m = manualClock(a)
        class Sheet extends (a.FrameEngine as new (clock: unknown) => Core) {
            y = a.channel(0)
            el = element(log, 'sheet')
            open() {
                this.y.retarget(-400, this.now, {
                    kind: 'spring',
                    spring: { duration: 0.5, bounce: 0.1 },
                })
                this.wake()
            }
            release(value: number, velocity: number) {
                this.y.launch(
                    0,
                    this.now,
                    { kind: 'spring', spring: { duration: 0.45, bounce: 0 } },
                    { value, velocity }
                )
                this.wake()
            }
            step() {
                // the source steps nothing itself
            }
            moving(time: number) {
                return !this.y.settledAt(time)
            }
            draw(time: number) {
                this.el.style.transform = `translateY(${this.y.valueAt(time)}px)`
            }
        }
        const s = new Sheet(m.clock)
        s.open()
        for (let f = 0; f < 80; f++) {
            if (f === 15) s.release(-200, -2500)
            m.frame()
            await flush()
        }
    },

    async 'waapi timeline and follower keyframes'(a, log) {
        const W = a.__waapiFake
        if (!W) {
            log.push('no fake')
            return
        }
        const fake = new W.WaapiFake()
        fake.install()
        try {
            const dump = () => {
                for (const anim of fake.animations.splice(0)) {
                    // a targetless clock is internal timing, not output: the
                    // follower's legs time themselves on their element
                    // animations since c403e7a (C-11.5)
                    if (anim.effect.target === null) continue
                    log.push(
                        `anim target=${anim.effect.target === null ? 'clock' : 'el'} opts=${text(anim.effect.options)} kf=${text(anim.effect.keyframes)}`
                    )
                }
            }
            const plan = a.sequence([
                a.ani({
                    to: { translateX: 100, opacity: 1 },
                    duration: 0.4,
                    timing: a.timing.spring({ duration: 0.4, bounce: 0.2 }),
                }),
                a.ani({
                    to: { translateX: 0, opacity: 0.2 },
                    duration: 0.3,
                    timing: a.timing.ease(),
                }),
            ])
            const el = W.fakeElement()
            const tl = a.waapiTimeline(plan)
            tl.play(el.element, { from: { translateX: 0, opacity: 0 } })
            dump()
            const fo = a.waapiFollow(
                { translateY: 0 },
                // every 1/120 s keyframe, as at c403e7a (the default thins since)
                {
                    spring: { duration: 0.45, bounce: 0.1 },
                    keyframeTolerance: 0,
                }
            )
            const e2 = W.fakeElement()
            fo.bind(e2.element)
            fo.set({ translateY: 400 }, { velocity: { translateY: -1200 } })
            fake.frame()
            fake.resolvePending()
            dump()
            fake.advance(120)
            fake.frame()
            fo.set({ translateY: 120 })
            fake.frame()
            fake.resolvePending()
            dump()
            fake.advance(2000)
            fake.frame()
            await flush()
            log.push(`writes ${text(e2.writes)}`)
            fo.dispose()
        } finally {
            a.__vi?.unstubAllGlobals()
        }
    },
    'channel: mutated tolerance, spring fields and wrappers (T1-T3)'(a, log) {
        const T = Array.from({ length: 40 }, (_, i) => i * 0.1)
        const grid = (c: Core) =>
            T.map(
                (t) =>
                    `${num(c.valueAt(t))}/${num(c.velocityAt(t))}/${String(c.settledAt(t))}`
            ).join(' ')
        // T1: the public channel keeps the caller's tolerance object
        {
            const tol = { position: 0.01, speed: 0.5 }
            const c = a.channel(0, tol)
            c.retarget(100, 0, { kind: 'spring', spring: { duration: 0.5 } })
            tol.position = 5
            tol.speed = 50
            log.push(`T1 ${grid(c)} at=${num(c.settlesAt)}`)
            c.retarget(40, 0.3, { kind: 'spring', spring: { duration: 0.5 } })
            log.push(`T1 relaunch ${grid(c)} at=${num(c.settlesAt)}`)
        }
        // T1b: a tolerance with getters: reads per launch and per query
        {
            let reads = 0
            const tol = {
                get position() {
                    reads++
                    return 0.01
                },
                get speed() {
                    reads++
                    return 0.5
                },
            }
            const c = a.channel(0, tol)
            log.push(`T1b construct ${reads}`)
            reads = 0
            for (let i = 0; i < 10; i++)
                c.retarget(100 + i, i * 0.016, {
                    kind: 'spring',
                    spring: { duration: 0.5 },
                })
            const atLaunch = reads
            grid(c)
            log.push(
                `T1b launch ${atLaunch} total ${reads} at=${num(c.settlesAt)}`
            )
        }
        // T2: public fields of a physics spring, mutated (the solver ignores them)
        for (const [field, value] of [
            ['omega', 1e-3],
            ['zeta', 50],
            ['zeta', 0.001],
        ] as const) {
            const s = a.physics.spring({ duration: 0.5 })
            s[field] = value
            const c = a.channel(0)
            c.retarget(100, 0, { kind: 'spring', spring: s })
            log.push(`T2 ${field}=${value} ${grid(c)} at=${num(c.settlesAt)}`)
        }
        // T3: a Proxy-wrapped spring: the trap log is observable
        {
            const traps: string[] = []
            const s = new Proxy(a.physics.spring({ duration: 0.5 }), {
                get(t, k) {
                    traps.push(String(k))
                    const v = Reflect.get(t, k)
                    return typeof v === 'function' ? v.bind(t) : v
                },
                getPrototypeOf(t) {
                    traps.push('getPrototypeOf')
                    return Reflect.getPrototypeOf(t)
                },
                has(t, k) {
                    traps.push(`has ${String(k)}`)
                    return Reflect.has(t, k)
                },
            })
            const c = a.channel(0)
            c.retarget(100, 0, { kind: 'spring', spring: s })
            log.push(`T3 launch ${traps.join(',')}`)
            log.push(`T3 ${grid(c)}`)
            log.push(`T3 total ${traps.length}`)
        }
        // T3b: an own settleTime on a genuine instance
        {
            const calls: string[] = []
            const s = a.physics.spring({ duration: 0.5 })
            const own = s.settleTime.bind(s)
            s.settleTime = (x: number, v: number, t: unknown) => {
                calls.push(`${num(x)},${num(v)}`)
                return own(x, v, t)
            }
            const c = a.channel(0)
            c.retarget(100, 0, { kind: 'spring', spring: s })
            log.push(`T3b launch ${calls.join(' ')}`)
            log.push(`T3b ${grid(c)} calls ${calls.length}`)
        }
        // subnormal state and tolerance (no early end, no endless leg)
        {
            const c = a.channel(0, {
                position: 9.196856066834312e-11,
                speed: 5e-324,
            })
            c.launch(
                0,
                0,
                {
                    kind: 'spring',
                    spring: { duration: 1810.3465804909897, bounce: 0 },
                },
                { value: 0, velocity: 1.5e-323 }
            )
            log.push(
                `subnormal ${[100, 199, 200, 300, 1e4].map((t) => String(c.settledAt(t))).join(',')} at=${num(c.settlesAt)}`
            )
            const d = a.channel(1e-310)
            d.retarget(-1e-310, 0, {
                kind: 'spring',
                spring: { duration: 0.3, bounce: 0.2 },
            })
            log.push(`subnormal2 ${grid(d)} at=${num(d.settlesAt)}`)
        }
    },

    'channel: getters, re-entrant and odd user springs'(a, log) {
        const T = [-0.1, 0, 0.05, 0.1, 0.2, 0.35, 0.5, 0.8, 1.2, 3]
        const grid = (c: Core) =>
            T.map(
                (t) =>
                    `${num(c.valueAt(t))}/${num(c.velocityAt(t))}/${String(c.settledAt(t))}`
            ).join(' ')
        // every property read of a motion and a launch state, in order
        {
            const reads: string[] = []
            const watch = <O extends object>(name: string, o: O): O =>
                new Proxy(o, {
                    get(t, k) {
                        reads.push(`${name}.${String(k)}`)
                        return Reflect.get(t, k)
                    },
                })
            const c = a.channel(5)
            for (const [kind, delay] of [
                ['spring', 0],
                ['spring', 0.1],
                ['tween', 0],
                ['tween', 0.2],
                ['jump', 0],
            ] as const) {
                const motion =
                    kind === 'spring'
                        ? {
                              kind,
                              spring: { duration: 0.4, bounce: 0.1 },
                              delay,
                          }
                        : kind === 'tween'
                          ? { kind, duration: 0.3, delay }
                          : { kind }
                reads.length = 0
                c.launch(
                    30,
                    0.05,
                    watch('motion', motion),
                    watch('from', { value: 3, velocity: -40 })
                )
                log.push(`launch ${kind}/${delay} ${reads.join(' ')}`)
                log.push(`  ${grid(c)} at=${num(c.settlesAt)}`)
                reads.length = 0
                c.retarget(-10, 0.2, watch('motion', motion))
                log.push(`retarget ${kind}/${delay} ${reads.join(' ')}`)
                log.push(`  ${grid(c)} at=${num(c.settlesAt)}`)
            }
        }
        // a user spring that re-enters the channel from its own calls
        {
            const base = a.physics.spring({ duration: 0.3, bounce: 0.2 })
            let c: Core = null
            let depth = 0
            let turns = 0
            const s = {
                at: (t: number, x: number, v: number) => base.at(t, x, v),
                velocity: (t: number, x: number, v: number) =>
                    base.velocity(t, x, v),
                settleTime(x: number, v: number, tol: unknown) {
                    log.push(`settleTime ${num(x)} ${num(v)} depth ${depth}`)
                    if (depth === 0 && turns++ < 4) {
                        depth++
                        try {
                            if (turns === 1) c.retarget(7, 0.01, a.JUMP)
                            else if (turns === 2)
                                c.retarget(70, 0.02, {
                                    kind: 'tween',
                                    duration: 0.1,
                                })
                            else if (turns === 3) c.jump(-3)
                            else
                                c.launch(
                                    12,
                                    0.03,
                                    { kind: 'spring', spring: base },
                                    { value: 1, velocity: 2 }
                                )
                        } finally {
                            depth--
                        }
                    }
                    return base.settleTime(x, v, tol)
                },
            }
            c = a.channel(0)
            c.retarget(50, 0, { kind: 'spring', spring: s })
            log.push(`reenter1 ${grid(c)} to=${num(c.target)}`)
            c.launch(
                -20,
                0.1,
                { kind: 'spring', spring: s, delay: 0.15 },
                { value: 4, velocity: 30 }
            )
            log.push(`reenter2 ${grid(c)} to=${num(c.target)}`)
            c.launch(
                90,
                0.2,
                { kind: 'spring', spring: s, delay: 0.05 },
                { value: -2, velocity: -10 }
            )
            log.push(`reenter3 ${grid(c)} to=${num(c.target)}`)
            c.retarget(1, 0.3, { kind: 'spring', spring: s })
            log.push(`reenter4 ${grid(c)} to=${num(c.target)}`)
        }
        // a spring at() that re-enters with a jump
        {
            const base = a.physics.spring({ duration: 0.3 })
            let c: Core = null
            let armed = true
            const s = {
                at(t: number, x: number, v: number) {
                    if (armed) {
                        armed = false
                        c.jump(99)
                    }
                    return base.at(t, x, v)
                },
                velocity: (t: number, x: number, v: number) =>
                    base.velocity(t, x, v),
                settleTime: (x: number, v: number, tol: unknown) =>
                    base.settleTime(x, v, tol),
            }
            c = a.channel(0)
            c.retarget(10, 0, { kind: 'spring', spring: s })
            c.retarget(20, 0.1, { kind: 'spring', spring: s })
            log.push(`reenter at ${grid(c)} to=${num(c.target)}`)
        }
        // settle times a user spring may return: NaN, a string, an object, -1
        for (const settle of [
            Number.NaN,
            '0.25',
            { valueOf: () => 0.3 },
            -1,
            Number.POSITIVE_INFINITY,
            undefined,
        ]) {
            const base = a.physics.spring({ duration: 0.3 })
            const s = {
                at: (t: number, x: number, v: number) => base.at(t, x, v),
                velocity: (t: number, x: number, v: number) =>
                    base.velocity(t, x, v),
                settleTime: () => settle,
            }
            try {
                const c = a.channel(1)
                c.retarget(10, 0, { kind: 'spring', spring: s })
                c.launch(
                    20,
                    0.1,
                    { kind: 'spring', spring: s, delay: 0.1 },
                    { value: 3, velocity: 1 }
                )
                log.push(
                    `settle ${text(String(settle))} ${grid(c)} at=${text(c.settlesAt)}`
                )
            } catch (error) {
                log.push(
                    `settle ${text(String(settle))} threw ${errorText(error)}`
                )
            }
        }
        // a settleTime that throws leaves the plan as it was
        {
            const base = a.physics.spring({ duration: 0.3 })
            let calls = 0
            const s = {
                at: (t: number, x: number, v: number) => base.at(t, x, v),
                velocity: (t: number, x: number, v: number) =>
                    base.velocity(t, x, v),
                settleTime(x: number, v: number, tol: unknown) {
                    if (++calls % 2 === 0) throw new Error('settle boom')
                    return base.settleTime(x, v, tol)
                },
            }
            const c = a.channel(0)
            c.retarget(10, 0, { kind: 'spring', spring: s })
            for (let i = 0; i < 4; i++) {
                try {
                    c.launch(
                        20 + i,
                        0.05 * i,
                        { kind: 'spring', spring: s, delay: 0.1 },
                        { value: i, velocity: 3 }
                    )
                    log.push(`throwing ${i} ok`)
                } catch (error) {
                    log.push(`throwing ${i} ${errorText(error)}`)
                }
                log.push(
                    `  ${grid(c)} at=${num(c.settlesAt)} to=${num(c.target)}`
                )
            }
        }
    },

    async 'follow: spring at() throws once mid-update (T4)'(a, log) {
        const base = a.physics.spring({ duration: 0.4 })
        let boom = false
        const s = {
            at: (t: number, x: number, v: number) => {
                if (boom && x < 0) {
                    boom = false
                    throw new Error('boom')
                }
                return base.at(t, x, v)
            },
            velocity: (t: number, x: number, v: number) =>
                base.velocity(t, x, v),
            settleTime: (x: number, v: number, tol: unknown) =>
                base.settleTime(x, v, tol),
        }
        const clock = rawClock()
        const fo = a.follow({ a: 0, b: 0 }, { clock, spring: s })
        const el = element(log, 'el')
        fo.bind(el, {
            resolver: {
                a: (v: number) => ({ key: 'left', value: `${v}px` }),
                b: (v: number) => ({ key: 'top', value: `${v}px` }),
            },
        })
        fo.onUpdate((f: { state: unknown; status: string }) =>
            log.push(`upd ${text(f.state)} ${f.status}`)
        )
        const frame = () =>
            clock.frame(1 / 60, (error) =>
                log.push(`update threw ${errorText(error)}`)
            )
        fo.set({ a: 100, b: 100 }).then((r: string) => log.push(`run1 ${r}`))
        for (let i = 0; i < 5; i++) frame()
        boom = true
        frame()
        fo.set({ a: 200, b: 200 }).then((r: string) => log.push(`run2 ${r}`))
        for (let i = 0; i < 40; i++) frame()
        await flush()
        log.push(`v=${text(fo.value)} to=${text(fo.target)} ${fo.status}`)
        fo.dispose()
    },

    'clock: re-entrant manual tick (T5)'(a, log) {
        let saved: ((t: number) => void) | null = null
        let t = 0
        const clock = a.createClock({
            requestFrame: (cb: (t: number) => void) => {
                saved = cb
                return 1
            },
            cancelFrame() {
                // frames are driven by hand
            },
            now: () => t,
            onError: (e: unknown) => log.push(`onError ${errorText(e)}`),
        })
        let nested = 2
        const A = {
            update(dt: number) {
                log.push(`A.u ${num(dt)}`)
                if (nested > 0) {
                    nested--
                    const cb = saved!
                    t += 16
                    cb(t)
                }
            },
            commit() {
                log.push('A.c')
            },
        }
        const B = {
            update(dt: number) {
                log.push(`B.u ${num(dt)}`)
                clock.unsubscribe(C)
            },
            commit() {
                log.push('B.c')
            },
        }
        const C = {
            update(dt: number) {
                log.push(`C.u ${num(dt)}`)
            },
            commit() {
                log.push('C.c')
                clock.subscribe(C)
            },
        }
        clock.subscribe(A)
        clock.subscribe(B)
        clock.subscribe(C)
        for (let f = 0; f < 4; f++) {
            try {
                t += 16
                saved!(t)
                log.push(`tick ${f} ok size ${clock.size}`)
            } catch (error) {
                log.push(`tick ${f} threw ${errorText(error)}`)
            }
        }
    },

    async 'follow: resolver under a polluted Object.prototype (S1, S2)'(
        a,
        log
    ) {
        const clock = rawClock()
        try {
            a.follow(JSON.parse('{"__proto__": 0}'), { clock })
            log.push('S1 constructed')
        } catch (error) {
            log.push(`S1 ${errorText(error)}`)
        }
        const proto = Object.prototype as Record<string, unknown>
        proto.polyfilled = 'zz'
        try {
            const fo = a.follow({ x: 0 }, { clock })
            fo.bind(element(log, 'S2'), {
                resolver: {
                    x: (v: number) => ({
                        key: 'transform',
                        value: `translateX(${v}px)`,
                    }),
                },
            })
            fo.set({ x: 10 })
            for (let i = 0; i < 3; i++) clock.frame(1 / 60)
            const plain = a.follow({ translateX: 0 }, { clock })
            plain.bind(element(log, 'S2p'))
            plain.set({ translateX: 10 })
            clock.frame(1 / 60)
            const tl = a.rafTimeline(
                a.ani({ to: { x: 10, opacity: 1 }, duration: 0.1 }),
                { clock }
            )
            tl.bind(element(log, 'S2t'), {
                resolver: { x: (v: number) => ({ key: 'left', value: v }) },
            })
            tl.play({ from: { x: 0, opacity: 0 } })
            for (let i = 0; i < 3; i++) clock.frame(1 / 60)
        } finally {
            delete proto.polyfilled
        }
        await flush()
    },

    async 'follow: mutated, wrapped and overridden springs'(a, log) {
        const run = async (spring: unknown, label: string) => {
            const clock = rawClock()
            const fo = a.follow(
                { x: 0 },
                { clock, spring, tolerance: { position: 0.01, speed: 0.5 } }
            )
            let result = 'pending'
            fo.set({ x: 100 }).then((r: string) => {
                result = r
            })
            const values: number[] = []
            for (let f = 0; f < 400; f++) {
                clock.frame(1 / 60)
                values.push(fo.value.x)
            }
            await flush()
            log.push(
                `${label} tail ${values.slice(-3).map(num).join(',')} ${fo.status} ${result} first100 ${values.indexOf(100)}`
            )
            log.push(
                `${label} ${values
                    .filter((_, i) => i % 7 === 0)
                    .map(num)
                    .join(',')}`
            )
            fo.dispose()
        }
        const s1 = a.physics.spring({ duration: 0.5 })
        s1.omega = 1e-3
        await run(s1, 'mutatedOmega')
        const s1b = a.physics.spring({ duration: 0.5, bounce: 0.3 })
        s1b.zeta = 5
        await run(s1b, 'mutatedZeta')
        const traps: string[] = []
        const s2 = new Proxy(a.physics.spring({ duration: 0.5 }), {
            get(t, k) {
                traps.push(String(k))
                const v = Reflect.get(t, k)
                return typeof v === 'function' ? v.bind(t) : v
            },
        })
        await run(s2, 'proxy')
        log.push(`proxy traps ${traps.length} ${traps.slice(0, 12).join(',')}`)
        const s3 = a.physics.spring({ duration: 0.5 })
        let calls = 0
        const own = s3.settleTime.bind(s3)
        s3.settleTime = (...args: unknown[]) => {
            calls++
            return own(...args)
        }
        await run(s3, 'ownOverride')
        log.push(`ownOverride calls ${calls}`)
    },

    async 'bind and unbind inside a style setter'(a, log) {
        for (const kind of ['follow', 'timeline']) {
            for (let seed = 0; seed < 6; seed++) {
                const r = rng(100 + seed)
                const m = manualClock(a)
                const subject =
                    kind === 'follow'
                        ? a.follow(
                              { translateX: 0, opacity: 0.5 },
                              { clock: m.clock }
                          )
                        : a.rafTimeline(
                              a.ani({
                                  to: { translateX: 100, opacity: 1 },
                                  duration: 0.3,
                              }),
                              { clock: m.clock }
                          )
                const unbinds: (() => void)[] = []
                let id = 0
                let depth = 0
                let nestedLeft = 3
                let disposeAt = seed % 3 === 0 ? 40 + seed * 7 : -1
                let acts = 0
                const act = () => {
                    acts++
                    if (acts === disposeAt) {
                        disposeAt = -1
                        log.push('dispose in setter')
                        subject.dispose()
                        return
                    }
                    const roll = r()
                    if (roll < 0.15) add()
                    else if (roll < 0.27 && unbinds.length > 0)
                        unbinds[Math.floor(r() * unbinds.length)]!()
                    else if (roll < 0.3 && depth === 0 && nestedLeft > 0) {
                        nestedLeft--
                        depth++
                        try {
                            if (kind === 'follow')
                                subject.jump({ translateX: r() * 50 })
                            else subject.seek(r() * 0.3)
                        } finally {
                            depth--
                        }
                    }
                }
                const target = (n: number) => {
                    const style = {
                        setProperty(k: string, v: unknown) {
                            log.push(`${n}:${k}=${text(v)}`)
                            act()
                        },
                        set transform(v: unknown) {
                            log.push(`${n}:t=${text(v)}`)
                            act()
                        },
                        get transform() {
                            return ''
                        },
                        set opacity(v: unknown) {
                            log.push(`${n}:o=${text(v)}`)
                            act()
                        },
                        set left(v: unknown) {
                            log.push(`${n}:l=${text(v)}`)
                            act()
                        },
                    }
                    return { style }
                }
                function add() {
                    if (unbinds.length >= 8) return
                    const n = id++
                    const options =
                        r() < 0.5
                            ? {
                                  resolver: {
                                      translateX: (v: number) => ({
                                          key: 'left',
                                          value: `${v}px`,
                                      }),
                                  },
                              }
                            : undefined
                    log.push(`bind ${n}${options ? ' resolver' : ''}`)
                    unbinds.push(subject.bind(target(n) as never, options))
                }
                add()
                add()
                if (kind === 'timeline')
                    subject.play({ from: { translateX: 0, opacity: 0 } })
                else subject.set({ translateX: 100 })
                for (let f = 0; f < 25; f++) {
                    m.frame()
                    if (kind === 'follow' && f % 7 === 3)
                        subject.set({ translateX: r() * 300, opacity: r() })
                }
                log.push(`${kind} ${seed} done ${subject.status}`)
                subject.dispose()
                await flush()
            }
        }
    },

    async 'rafTimeline: second resolver and shared sheets'(a, log) {
        const m = manualClock(a)
        const calls: string[] = []
        const A = {
            x: (v: number) => {
                calls.push(`A${num(v)}`)
                return { key: 'left', value: `${v}px` }
            },
        }
        const B = {
            x: (v: number) => {
                calls.push(`B${num(v)}`)
                return { key: 'top', value: v }
            },
            opacity: (v: number) => {
                calls.push(`Bo${num(v)}`)
                return { key: '--o', value: v }
            },
        }
        const tl = a.rafTimeline(
            a.ani({
                to: { x: 100, y: 5, opacity: 1 },
                duration: 0.4,
                timing: a.timing.ease(),
            }),
            { clock: m.clock }
        )
        const unA1 = tl.bind(element(log, 'a1'), { resolver: A })
        tl.bind(element(log, 'b1'), { resolver: B })
        const unA2 = tl.bind(element(log, 'a2'), { resolver: A })
        tl.bind(element(log, 'p'))
        tl.onUpdate((f: { state: unknown; status: string }) =>
            log.push(
                `upd ${text(f.state)} ${f.status} same=${String(f.state === tl.value)}`
            )
        )
        let late: (() => void) | null = null
        tl.play({ from: { x: 0, y: 0, opacity: 0 } }).then((r: string) =>
            log.push(`run ${r}`)
        )
        for (let f = 0; f < 30; f++) {
            if (f === 5) unA1()
            if (f === 8) late = tl.bind(element(log, 'b2'), { resolver: B })
            if (f === 12) unA2()
            if (f === 16) late?.()
            if (f === 18) tl.bind(element(log, 'a3'), { resolver: A })
            m.frame()
            log.push(`calls ${calls.join(' ')}`)
            calls.length = 0
            await flush()
        }
        tl.dispose()
    },

    async 'rafTimeline: seek and play inside a style setter'(a, log) {
        for (const resolved of [true, false]) {
            const m = manualClock(a)
            const tl = a.rafTimeline(
                a.sequence([
                    a.ani({ to: { x: 50, opacity: 1 }, duration: 0.3 }),
                    a.ani({
                        to: { x: 10, opacity: 0.4 },
                        duration: 0.3,
                        timing: a.timing.spring({ duration: 0.3, bounce: 0.2 }),
                    }),
                ]),
                { clock: m.clock }
            )
            let writes = 0
            const plan = [7, 13, 21]
            const style = {
                setProperty(k: string, v: unknown) {
                    log.push(`sp ${k}=${text(v)}`)
                },
                set left(v: unknown) {
                    log.push(`left=${text(v)}`)
                    poke()
                },
                set transform(v: unknown) {
                    log.push(`transform=${text(v)}`)
                    poke()
                },
                set opacity(v: unknown) {
                    log.push(`opacity=${text(v)}`)
                },
            }
            function poke() {
                writes++
                if (writes === plan[0]) {
                    tl.seek(0.45)
                    log.push(`after seek value=${text(tl.value)} ${tl.status}`)
                } else if (writes === plan[1]) {
                    tl.resume()
                    log.push(`after resume ${tl.status}`)
                } else if (writes === plan[2]) {
                    tl.play({ from: { x: -5, opacity: 0.2 } }).then(
                        (r: string) => log.push(`run2 ${r}`)
                    )
                    log.push(`after play value=${text(tl.value)}`)
                }
            }
            tl.bind(
                { style } as never,
                resolved
                    ? {
                          resolver: {
                              x: (v: number) => ({ key: 'left', value: v }),
                          },
                      }
                    : undefined
            )
            tl.bind(element(log, 'other'), {
                resolver: { x: (v: number) => ({ key: 'top', value: v }) },
            })
            tl.onUpdate((f: { state: unknown; status: string }) =>
                log.push(`upd ${text(f.state)} ${f.status} v=${text(tl.value)}`)
            )
            tl.play({ from: { x: 0, opacity: 0 } }).then((r: string) =>
                log.push(`run ${r}`)
            )
            for (let f = 0; f < 50; f++) {
                if (f === 15 || f === 30) tl.resume()
                m.frame()
                await flush()
                log.push(
                    `${tl.status} v=${text(tl.value)} dv=${text(tl.velocity)}`
                )
            }
            tl.dispose()
        }
    },

    async 'custom clocks: NaN now and negative dt'(a, log) {
        // a timed clock whose now() is NaN (A2-nanclock)
        {
            const clock = rawClock({
                now: () => Number.NaN,
                startDelta: (o: number) => {
                    log.push(`startDelta(${num(o)})`)
                    return 0.004
                },
            })
            const fo = a.follow(
                { x: 0 },
                { clock, spring: { duration: 0.5, bounce: 0 } }
            )
            fo.onUpdate((f: { state: { x: number } }) =>
                log.push(`upd ${num(f.state.x)}`)
            )
            fo.set({ x: 100 }, { velocity: { x: 50 } })
            for (let i = 0; i < 3; i++) clock.frame(1 / 60)
            fo.jump({ x: 3 })
            fo.set({ x: -40 }, { velocity: { x: -500 } })
            for (let i = 0; i < 3; i++) clock.frame(1 / 60)
            const tl = a.rafTimeline(a.ani({ to: { x: 10 }, duration: 0.2 }), {
                clock,
            })
            tl.onUpdate((f: { state: unknown }) =>
                log.push(`tl ${text(f.state)}`)
            )
            tl.play({ from: { x: 0 }, velocity: { x: 30 } })
            for (let i = 0; i < 4; i++) clock.frame(1 / 60)
            fo.dispose()
            tl.dispose()
        }
        // raw updates with negative, zero and NaN dt
        {
            const clock = rawClock({ now: () => 0, startDelta: () => 0.01 })
            const fo = a.follow(
                { x: 0, y: 5 },
                { clock, spring: { duration: 0.3, bounce: 0.2 } }
            )
            fo.bind(element(log, 'raw'))
            fo.onUpdate((f: { state: unknown; status: string }) =>
                log.push(`upd ${text(f.state)} ${f.status}`)
            )
            fo.set({ x: 100, y: -5 }, { velocity: { x: 10 } }).then(
                (r: string) => log.push(`run ${r}`)
            )
            const dts = [1 / 60, 1 / 60, -1 / 60, 0, 1 / 30, -0.5, 1 / 30, 0.2]
            for (const dt of [
                ...dts,
                -1e-9,
                2,
                -3,
                1 / 60,
                Number.NaN,
                1 / 60,
            ]) {
                clock.frame(dt, (error) =>
                    log.push(`threw ${errorText(error)}`)
                )
                try {
                    log.push(
                        `dt ${num(dt)} v=${text(fo.value)} dv=${text(fo.velocity)} ${fo.status}`
                    )
                } catch (error) {
                    log.push(`dt ${num(dt)} read threw ${errorText(error)}`)
                }
            }
            await flush()
            fo.dispose()
        }
        // a frame clock whose now() steps backwards
        {
            const m = manualClock(a)
            const fo = a.follow(
                { translateX: 0 },
                { clock: m.clock, spring: { duration: 0.4, bounce: 0.1 } }
            )
            fo.bind(element(log, 'back'))
            const tl = a.rafTimeline(
                a.ani({ to: { translateY: 40 }, duration: 0.5 }),
                { clock: m.clock }
            )
            tl.bind(element(log, 'backTl'))
            fo.set({ translateX: 80 }, { velocity: { translateX: 300 } })
            tl.play({ from: { translateY: 0 } })
            for (const ms of [16, 16, -40, 16, -5, 0, 100, -1000, 16, 16, 16]) {
                m.frame(ms)
                log.push(
                    `ms ${ms} fo=${text(fo.value)} tl=${text(tl.value)} ${fo.status}/${tl.status}`
                )
            }
            await flush()
            fo.dispose()
            tl.dispose()
        }
    },

    async 'writers: throwing setter and throwing toString'(a, log) {
        await withReports(log, async () => {
            const m = manualClock(a)
            let boomB = 1
            let boomOpacity = 1
            let boomTransform = 1
            const store: Record<string, unknown> = {}
            const style = {
                setProperty(k: string, v: unknown) {
                    log.push(`sp ${k}=${text(v)}`)
                },
                set left(v: unknown) {
                    log.push(`left=${text(v)}`)
                    store.left = v
                },
                set top(v: unknown) {
                    if (boomB-- > 0) throw new Error('top setter')
                    log.push(`top=${text(v)}`)
                },
                set opacity(v: unknown) {
                    if (boomOpacity-- > 0) throw new Error('opacity setter')
                    log.push(`opacity=${text(v)}`)
                },
                set transform(v: unknown) {
                    if (boomTransform-- > 0) throw new Error('transform setter')
                    log.push(`transform=${text(v)}`)
                },
            }
            let tostrings = 0
            const value = (v: number) => ({
                toString() {
                    tostrings++
                    if (tostrings === 3 || tostrings === 8)
                        throw new Error('toString')
                    return `${v}u`
                },
            })
            const fo = a.follow({ a: 0, b: 0, c: 1 }, { clock: m.clock })
            fo.bind({ style } as never, {
                resolver: {
                    a: (v: number) => ({ key: 'left', value: v }),
                    b: (v: number) => ({ key: 'top', value: `${v}px` }),
                    c: (v: number) => ({
                        key: '--c',
                        value: value(v) as never,
                    }),
                },
            })
            fo.bind({ style } as never)
            fo.set({ a: 10, b: 20, c: 3 })
            for (let f = 0; f < 6; f++) {
                m.frame()
                await flush()
            }
            log.push(`tostrings ${tostrings}`)
            boomOpacity = 1
            boomTransform = 1
            const tl = a.rafTimeline(
                a.ani({
                    to: { translateX: 30, opacity: 1, left: 9 },
                    duration: 0.1,
                }),
                { clock: m.clock }
            )
            tl.bind({ style } as never)
            tl.play({ from: { translateX: 0, opacity: 0, left: 0 } })
            for (let f = 0; f < 8; f++) {
                if (f === 3) boomTransform = 1
                m.frame()
                await flush()
            }
            boomOpacity = 2
            const g = a.rafGroup(
                a.ani({ to: { opacity: 1, translateY: 4 }, duration: 0.1 }),
                {
                    clock: m.clock,
                }
            )
            g.bind([{ style } as never, element(log, 'g1')])
            g.play({ from: { opacity: 0, translateY: 0 } })
            for (let f = 0; f < 8; f++) {
                m.frame()
                await flush()
            }
            fo.dispose()
            tl.dispose()
            g.dispose()
        })
    },

    async 'keys holding U+0000'(a, log) {
        const m = manualClock(a)
        const layouts: Record<string, number>[] = [
            { 'a\u0000b': 1 },
            { a: 1, b: 2 },
            { 'translateX\u0000': 3, translateX: 4 },
            { '\u0000': 5, opacity: 0.5 },
        ]
        for (const initial of layouts) {
            try {
                const fo = a.follow({ ...initial }, { clock: m.clock })
                fo.bind(element(log, 'p'))
                fo.bind(element(log, 'r'), {
                    resolver: Object.fromEntries(
                        Object.keys(initial).map((k) => [
                            k,
                            (v: number) => ({ key: `--${k.length}`, value: v }),
                        ])
                    ),
                })
                const target: Record<string, number> = {}
                for (const k of Object.keys(initial))
                    target[k] = initial[k]! * 10
                fo.set(target)
                for (let f = 0; f < 4; f++) m.frame()
                log.push(`fo ${text(fo.value)}`)
                fo.dispose()
            } catch (error) {
                log.push(`follow threw ${errorText(error)}`)
            }
            try {
                const to: Record<string, number> = {}
                for (const k of Object.keys(initial)) to[k] = initial[k]! * 3
                const tl = a.rafTimeline(a.ani({ to, duration: 0.1 }), {
                    clock: m.clock,
                })
                tl.bind(element(log, 'tp'))
                tl.play({ from: { ...initial } })
                for (let f = 0; f < 4; f++) m.frame()
                log.push(`tl ${text(tl.value)}`)
                tl.dispose()
            } catch (error) {
                log.push(`timeline threw ${errorText(error)}`)
            }
        }
        await flush()
    },

    'api snapshot: rafTimeline, rafGroup, waapiTimeline'(a, log) {
        const m = manualClock(a)
        const make: [string, () => Core][] = [
            [
                'rafTimeline',
                () =>
                    a.rafTimeline(a.ani({ to: { x: 1 }, duration: 1 }), {
                        clock: m.clock,
                    }),
            ],
            [
                'rafGroup',
                () =>
                    a.rafGroup(a.ani({ to: { x: 1 }, duration: 1 }), {
                        clock: m.clock,
                    }),
            ],
            [
                'waapiTimeline',
                () => a.waapiTimeline(a.ani({ to: { x: 1 }, duration: 1 })),
            ],
        ]
        for (const [name, create] of make) {
            const x = create()
            log.push(`${name} keys ${Object.keys(x).join(',')}`)
            log.push(`${name} own ${Reflect.ownKeys(x).map(String).join(',')}`)
            for (const key of Reflect.ownKeys(x)) {
                const d = Object.getOwnPropertyDescriptor(x, key)!
                const kind =
                    'value' in d
                        ? `data w=${d.writable} ${typeof d.value}${typeof d.value === 'function' ? ` ${d.value.name}/${d.value.length}` : ''}`
                        : `accessor get=${typeof d.get} set=${typeof d.set}`
                log.push(
                    `${name}.${String(key)} ${kind} e=${d.enumerable} c=${d.configurable}`
                )
            }
            const names: string[] = []
            for (
                let o = Object.getPrototypeOf(x);
                o && o !== Object.prototype;
                o = Object.getPrototypeOf(o)
            ) {
                for (const key of Object.getOwnPropertyNames(o)) {
                    // the public surface: `_` members are internal
                    if (key.startsWith('_')) continue
                    const d = Object.getOwnPropertyDescriptor(o, key)!
                    names.push(
                        `${key}:${'value' in d ? `${typeof d.value}${typeof d.value === 'function' ? `/${d.value.name}/${d.value.length}` : ''}` : `get=${typeof d.get},set=${typeof d.set}`}:${d.enumerable}`
                    )
                }
                names.push('|')
            }
            log.push(`${name} proto ${names.join(' ')}`)
            const read: string[] = []
            for (const key of [
                'play',
                'pause',
                'resume',
                'seek',
                'reset',
                'dispose',
                'bind',
                'drive',
                'onUpdate',
                'bindAt',
                'valueAt',
                'cancel',
                'finish',
            ]) {
                const v = x[key]
                read.push(
                    `${key}=${typeof v}${typeof v === 'function' ? `/${v.name}` : ''}/${String(v === x[key])}`
                )
            }
            log.push(`${name} read ${read.join(' ')}`)
            const spread = { ...x }
            log.push(`${name} spread ${Object.keys(spread).join(',')}`)
            const proxy = new Proxy(create(), {})
            const viaProxy: string[] = []
            for (const key of ['play', 'pause', 'onUpdate', 'status']) {
                try {
                    const v = proxy[key]
                    viaProxy.push(`${key}=${typeof v}`)
                    if (key === 'pause' && typeof v === 'function') v()
                    if (key === 'onUpdate' && typeof v === 'function')
                        v.call(proxy, () => undefined)
                } catch (error) {
                    viaProxy.push(`${key} threw ${(error as Error).name}`)
                }
            }
            log.push(`${name} proxy ${viaProxy.join(' ')}`)
            const frozen = Object.freeze(create())
            const assigned: string[] = []
            for (const key of [
                'play',
                'pause',
                'bind',
                'onUpdate',
                'status',
                'fresh',
            ]) {
                try {
                    frozen[key] = 1
                    assigned.push(`${key} ok ${typeof frozen[key]}`)
                } catch (error) {
                    assigned.push(`${key} ${(error as Error).name}`)
                }
            }
            log.push(`${name} frozen ${assigned.join(' ')}`)
            x.dispose?.()
        }
    },
}

/** Runs every scenario; returns their logs by name. */
export async function runParity(a: Core): Promise<Record<string, string[]>> {
    const out: Record<string, string[]> = {}
    for (const [name, scenario] of Object.entries(scenarios)) {
        const log: string[] = []
        try {
            await scenario(a, log)
        } catch (error) {
            log.push(`THREW ${(error as Error)?.message ?? String(error)}`)
        }
        out[name] = log
    }
    return out
}
