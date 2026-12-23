'use client'

import { physics, waapiFollow } from '@freestylejs/ani-core'
import { animate } from 'motion'
import { useRef, useState } from 'react'

/**
 * Device lab for the WAAPI engine. One button runs every measurement in a
 * fixed order and prints one JSON result to copy back. Nothing is uploaded.
 *
 * - rate: requestAnimationFrame intervals over 5 s with nothing animating.
 * - idle: the longest frame gap over 5 s with nothing animating.
 * - baseline: the longest frame gap after starting a 2-keyframe animation.
 * - springs: the longest frame gap after one `waapiFollow.set`, every
 *   keyframe versus `keyframeTolerance: 0.1`, three interleaved rounds.
 * - many: the same for 150 elements set at once.
 * - curves: the longest frame gap after starting 150 elements with the same
 *   spring as 2 keyframes, as chords within 0.1 px, and as the chords and
 *   curved segments (`cubic-bezier(1/3, y1, 2/3, y2)` per keyframe) of
 *   ARCHITECTURE C-11.6, built here the way core's `fitRun` builds them;
 *   three interleaved rounds.
 * - block (its own button): three lanes run while the main thread is held
 *   for 1.2 s; whether the curved lane keeps moving shows whether the engine
 *   runs per-keyframe cubic-bezier easing off the main thread.
 * - motion (its own button): Ani against Motion 15.0.3 with the same
 *   physical spring (stiffness (2π/D)², damping 2(1−bounce)√k, mass 1).
 *   Motion runs its WAAPI path when given a `transform` string and its JS
 *   frame loop when given `x`; a plain 2-keyframe animation is the floor.
 *   For 1 and 150 elements it records the longest frame gap after the
 *   start and the time spent inside the start call; three rounds, the
 *   order rotating each round. A second block test runs Ani and both Motion
 *   paths while the main thread is held for 1.2 s.
 */

const SPRINGS = [
    { name: 'default', spring: undefined },
    { name: '0.6/0.25', spring: { duration: 0.6, bounce: 0.25 } },
    { name: '0.8/0.4', spring: { duration: 0.8, bounce: 0.4 } },
    { name: '1/0.6', spring: { duration: 1, bounce: 0.6 } },
] as const

const TOLERANCE = 0.1
const DISTANCE = 300

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

function quantile(values: number[], p: number): number | null {
    if (values.length === 0) return null
    const sorted = [...values].sort((a, b) => a - b)
    const v =
        sorted[
            Math.min(sorted.length - 1, Math.floor(p * (sorted.length - 1)))
        ]!
    return Math.round(v * 10) / 10
}

/** Frame timestamps (performance.now) until stopped. */
function frameRecorder() {
    const stamps: number[] = []
    let on = true
    const loop = () => {
        stamps.push(performance.now())
        if (on) requestAnimationFrame(loop)
    }
    requestAnimationFrame(loop)
    return {
        stamps,
        stop: () => {
            on = false
        },
    }
}

/** Longest gap between frames after `start`, waiting for 40 frames or 8 s. */
async function gapAfter(start: () => void): Promise<number> {
    const rec = frameRecorder()
    await wait(300)
    const t0 = performance.now()
    start()
    const until = t0 + 8000
    while (
        rec.stamps.filter((t) => t > t0).length < 40 &&
        performance.now() < until
    )
        await wait(100)
    rec.stop()
    const after = rec.stamps.filter((t) => t > t0)
    let gap = after.length > 0 ? after[0]! - t0 : 8000
    for (let i = 1; i < after.length; i++)
        gap = Math.max(gap, after[i]! - after[i - 1]!)
    return Math.round(gap * 10) / 10
}

function keyframeCount(el: HTMLElement): number {
    return el
        .getAnimations()
        .reduce(
            (n, a) =>
                n +
                ((a.effect as KeyframeEffect | null)?.getKeyframes().length ??
                    0),
            0
        )
}

/** Keyframe sets for one spring move: 2 keyframes, chords, chords and curves (C-11.6). */
function springForms(
    spring: { duration: number; bounce: number },
    from: number,
    to: number,
    limit = 0.1
) {
    const sp = physics.spring(spring)
    const x0 = from - to
    const T = sp.settleTime(x0, 0, { position: limit, speed: 1 })
    const n = Math.ceil(T * 120)
    const t = (k: number) => Math.min(k / 120, T)
    const val = (q: number) => to + sp.at(q, x0, 0)
    const der = (q: number) => sp.velocity(q, x0, 0)
    const frame = (k: number) => (k === n ? to : val(t(k)))
    const hermite = (a: number, b: number) => {
        const ta = t(a)
        const dt = t(b) - ta
        const span = frame(b) - frame(a)
        if (Math.abs(span) <= limit) return null
        const y1 = (der(ta) * dt) / (3 * span)
        const y2 = 1 - (der(t(b)) * dt) / (3 * span)
        const at = (q: number) => {
            const u = (q - ta) / dt
            const v = 1 - u
            return frame(a) + span * (3 * u * v * (v * y1 + u * y2) + u * u * u)
        }
        for (let k = a; k < b; k++) {
            if (k > a && Math.abs(at(t(k)) - frame(k)) > limit) return null
            const mid = (t(k) + t(k + 1)) / 2
            if (Math.abs(at(mid) - val(mid)) > limit) return null
        }
        return [y1, y2] as const
    }
    const chord = (a: number, b: number) => {
        for (let k = a + 1; k < b; k++) {
            const u = (t(k) - t(a)) / (t(b) - t(a))
            const x = frame(a) + (frame(b) - frame(a)) * u
            if (Math.abs(x - frame(k)) > limit) return false
        }
        return true
    }
    const thin = (curves: boolean) => {
        const keep: number[] = [0]
        const ease: string[] = []
        let a = 0
        while (a < n) {
            let b = a + 1
            let e = 'linear'
            for (let c = a + 2; c <= n; c++) {
                if (chord(a, c)) {
                    b = c
                    e = 'linear'
                    continue
                }
                const fit = curves ? hermite(a, c) : null
                if (fit === null) break
                b = c
                e = `cubic-bezier(${1 / 3}, ${fit[0]}, ${2 / 3}, ${fit[1]})`
            }
            ease.push(e)
            keep.push(b)
            a = b
        }
        ease.push('linear')
        return {
            transform: keep.map((k) => `translateX(${frame(k)}px)`),
            offset: keep.map((k) => t(k) / T),
            easing: ease,
        }
    }
    return {
        duration: T * 1000,
        kf2: {
            transform: [`translateX(${from}px)`, `translateX(${to}px)`],
            easing: 'cubic-bezier(0.25, 0.1, 0.25, 1)',
        },
        chords: thin(false),
        curves: thin(true),
        linear: (() => {
            // the same spring as one linear() easing on 2 keyframes
            const stops: string[] = []
            for (let k = 0; k <= n; k++)
                stops.push(
                    `${((frame(k) - from) / (to - from)).toFixed(5)} ${((100 * t(k)) / T).toFixed(3)}%`
                )
            return {
                transform: [`translateX(${from}px)`, `translateX(${to}px)`],
                easing: `linear(${stops.join(', ')})`,
            }
        })(),
    }
}

const RIVALS = ['kf2', 'ani', 'motionTransform', 'motionX'] as const
type Rival = (typeof RIVALS)[number]

/** Motion options for the same physical spring as Ani's. */
function motionSpring({
    duration,
    bounce,
}: {
    duration: number
    bounce: number
}) {
    const stiffness = ((2 * Math.PI) / duration) ** 2
    return {
        type: 'spring' as const,
        stiffness,
        damping: 2 * (1 - bounce) * Math.sqrt(stiffness),
        mass: 1,
    }
}

/** Prepares one contestant on `els`; `start` moves every element to `to(i)`. */
function rival(
    name: Rival,
    els: HTMLElement[],
    spring: { duration: number; bounce: number },
    to: (i: number) => number
) {
    if (name === 'ani') {
        const followers = els.map((el) => {
            const f = waapiFollow({ translateX: 0 }, { spring })
            f.bind(el)
            return f
        })
        return {
            start: () => {
                for (const [i, f] of followers.entries())
                    void f.set({ translateX: to(i) })
            },
            stop: () => {
                for (const f of followers) f.dispose()
            },
        }
    }
    if (name === 'kf2') {
        let anims: Animation[] = []
        return {
            start: () => {
                anims = els.map((el, i) =>
                    el.animate(
                        [
                            { transform: 'translateX(0px)' },
                            { transform: `translateX(${to(i)}px)` },
                        ],
                        { duration: spring.duration * 1000, fill: 'forwards' }
                    )
                )
            },
            stop: () => {
                for (const a of anims) a.cancel()
            },
        }
    }
    const options = motionSpring(spring)
    let controls: { stop: () => void }[] = []
    return {
        start: () => {
            controls = els.map((el, i) =>
                name === 'motionX'
                    ? animate(el, { x: to(i) }, options)
                    : animate(
                          el,
                          { transform: `translateX(${to(i)}px)` },
                          options
                      )
            )
        },
        stop: () => {
            for (const c of controls) c.stop()
        },
    }
}

function busy(ms: number): void {
    const end = performance.now() + ms
    while (performance.now() < end) {
        // hold the main thread on purpose
    }
}

export function EngineLab() {
    const stage = useRef<HTMLDivElement>(null)
    const lanes = useRef<HTMLDivElement>(null)
    const [status, setStatus] = useState('')
    const [result, setResult] = useState('')
    const [running, setRunning] = useState(false)
    const [copied, setCopied] = useState('')
    const motionLanes = useRef<HTMLDivElement>(null)
    const motionStop = useRef<(() => void) | null>(null)
    const [motion, setMotion] = useState<Record<string, unknown> | null>(null)
    const [motionSeen, setMotionSeen] = useState<Rival[]>([])

    const header = (): Record<string, unknown> => ({
        page: 'ani-engine-lab/1',
        revision: process.env.NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA ?? null,
        at: new Date().toString(),
        env: {
            ua: navigator.userAgent,
            dpr: devicePixelRatio,
            screen: [screen.width, screen.height],
            inIframe: window.self !== window.top,
            reducedMotion: matchMedia('(prefers-reduced-motion: reduce)')
                .matches,
            cores: navigator.hardwareConcurrency ?? null,
        },
    })

    const dots = (count: number): HTMLElement[] => {
        const box = stage.current!
        box.replaceChildren()
        for (let i = 0; i < count; i++) {
            const dot = document.createElement('i')
            dot.className = 'engine-lab-dot'
            dot.style.top = `${(i * 7) % 114}px`
            box.append(dot)
        }
        return [...box.children] as HTMLElement[]
    }

    const clear = () => {
        const box = stage.current!
        for (const el of box.children)
            for (const a of (el as HTMLElement).getAnimations()) a.cancel()
        box.replaceChildren()
    }

    /** One `set` on `count` followers; returns the gap and the first element's keyframes. */
    const runFollow = async (
        count: number,
        spring: (typeof SPRINGS)[number]['spring'],
        tolerance: number
    ) => {
        const els = dots(count)
        const followers = els.map((el) => {
            const f = waapiFollow(
                { translateX: 0 },
                { ...(spring && { spring }), keyframeTolerance: tolerance }
            )
            f.bind(el)
            return f
        })
        const gap = await gapAfter(() => {
            for (const [i, f] of followers.entries())
                void f.set({ translateX: DISTANCE + (i % 7) })
        })
        const keyframes = keyframeCount(els[0]!)
        for (const f of followers) f.dispose()
        clear()
        await wait(300)
        return { gap, keyframes }
    }

    const run = async () => {
        setRunning(true)
        setResult('')
        setCopied('')
        const out: Record<string, unknown> = header()

        setStatus('Refresh rate (5 s)')
        {
            const rec = frameRecorder()
            await wait(5000)
            rec.stop()
            const iv = rec.stamps
                .slice(1)
                .map((t, i) => t - rec.stamps[i]!)
                .slice(10)
            const med = quantile(iv, 0.5)!
            out.rate = {
                fps: Math.round(10000 / med) / 10,
                p50: med,
                p95: quantile(iv, 0.95),
                p99: quantile(iv, 0.99),
                max: quantile(iv, 1),
                late:
                    Math.round(
                        (iv.filter((d) => d > med * 1.5).length / iv.length) *
                            1000
                    ) / 1000,
            }
        }

        setStatus('Baseline: 2-keyframe animation (4×)')
        const baseline: number[] = []
        for (let r = 0; r < 4; r++) {
            const [el] = dots(1)
            baseline.push(
                await gapAfter(() => {
                    el!.animate(
                        [
                            { transform: 'translateX(0px)' },
                            { transform: `translateX(${DISTANCE}px)` },
                        ],
                        { duration: 1500, fill: 'forwards' }
                    )
                })
            )
            clear()
            await wait(300)
        }
        out.baseline = baseline

        const springs: Record<
            string,
            { keyframes: number[]; full: number[]; thin: number[] }
        > = {}
        let step = 0
        for (let round = 0; round < 3; round++) {
            for (const { name, spring } of SPRINGS) {
                setStatus(`Springs ${++step}/${SPRINGS.length * 3}: ${name}`)
                const entry = (springs[name] ??= {
                    keyframes: [],
                    full: [],
                    thin: [],
                })
                const order = round % 2 === 0 ? [0, TOLERANCE] : [TOLERANCE, 0]
                for (const tolerance of order) {
                    const { gap, keyframes } = await runFollow(
                        1,
                        spring,
                        tolerance
                    )
                    if (tolerance === 0) entry.full.push(gap)
                    else entry.thin.push(gap)
                    if (round === 0) entry.keyframes.push(keyframes)
                }
            }
        }
        out.springs = springs

        setStatus('150 elements')
        const many = { full: 0, thin: 0 }
        many.full = (await runFollow(150, SPRINGS[1].spring, 0)).gap
        many.thin = (await runFollow(150, SPRINGS[1].spring, TOLERANCE)).gap
        out.many = many

        const forms = springForms(SPRINGS[1].spring, 0, DISTANCE)
        const curves: Record<string, number[] | number> = {
            kf2: [],
            chords: [],
            curves: [],
            keyframesChords: forms.chords.offset.length,
            keyframesCurves: forms.curves.offset.length,
        }
        for (let round = 0; round < 3; round++) {
            for (const name of ['kf2', 'chords', 'curves'] as const) {
                setStatus(`Curves ${round + 1}/3: ${name}`)
                const els = dots(150)
                const keyframes = forms[name] as PropertyIndexedKeyframes
                const gap = await gapAfter(() => {
                    const template = new KeyframeEffect(null, keyframes, {
                        duration: forms.duration,
                        fill: 'forwards',
                    })
                    for (const el of els) {
                        const effect = new KeyframeEffect(template)
                        effect.target = el
                        new Animation(effect, document.timeline).play()
                    }
                })
                ;(curves[name] as number[]).push(gap)
                clear()
                await wait(300)
            }
        }
        out.curves = curves

        setStatus('Done')
        setResult(JSON.stringify(out, null, 1))
        setRunning(false)
    }

    const [seen, setSeen] = useState('')
    const block = async () => {
        setRunning(true)
        setSeen('')
        const box = lanes.current!
        const forms = springForms({ duration: 2.4, bounce: 0 }, 0, DISTANCE)
        for (const lane of box.children) {
            const el = lane.firstElementChild as HTMLElement
            for (const a of el.getAnimations()) a.cancel()
            const name = (lane as HTMLElement).dataset.form as
                | 'curves'
                | 'linear'
                | 'kf2'
            el.animate(forms[name] as PropertyIndexedKeyframes, {
                duration: forms.duration,
                fill: 'forwards',
            })
        }
        await wait(400)
        busy(1200)
        await wait(1600)
        setRunning(false)
    }

    const runMotion = async () => {
        setRunning(true)
        setCopied('')
        const spring = SPRINGS[1].spring
        const gaps: Record<string, Record<Rival, number[]>> = {}
        const handler: Record<string, Record<Rival, number[]>> = {}
        for (let round = 0; round < 3; round++) {
            const order = RIVALS.map(
                (_, i) => RIVALS[(i + round) % RIVALS.length]!
            )
            for (const count of [1, 150]) {
                const key = count === 1 ? 'one' : 'many'
                for (const name of order) {
                    setStatus(`Motion ${round + 1}/3: ${count} × ${name}`)
                    const els = dots(count)
                    const r = rival(
                        name,
                        els,
                        spring,
                        (i) => DISTANCE + (i % 7)
                    )
                    let spent = 0
                    const gap = await gapAfter(() => {
                        const t = performance.now()
                        r.start()
                        spent = performance.now() - t
                    })
                    ;((gaps[key] ??= {} as Record<Rival, number[]>)[name] ??=
                        []).push(gap)
                    ;((handler[key] ??= {} as Record<Rival, number[]>)[name] ??=
                        []).push(Math.round(spent * 10) / 10)
                    r.stop()
                    clear()
                    await wait(300)
                }
            }
        }
        setMotion({ version: '15.0.3', spring, gaps, handler })
        setStatus('Done')
        setRunning(false)
    }

    const motionBlock = async () => {
        setRunning(true)
        setMotionSeen([])
        motionStop.current?.()
        const lanesEls = [...motionLanes.current!.children] as HTMLElement[]
        const stops = lanesEls.map((lane) => {
            const el = document.createElement('i')
            lane.firstElementChild!.replaceWith(el)
            const r = rival(
                lane.dataset.rival as Rival,
                [el],
                { duration: 2.4, bounce: 0 },
                () => DISTANCE
            )
            r.start()
            return r.stop
        })
        motionStop.current = () => {
            for (const stop of stops) stop()
        }
        await wait(400)
        busy(1200)
        await wait(1600)
        setRunning(false)
    }

    const toggleSeen = (name: Rival) =>
        setMotionSeen((list) =>
            list.includes(name)
                ? list.filter((n) => n !== name)
                : [...list, name]
        )

    const merged = (): string => {
        if (!result && !motion) return ''
        const base = result
            ? (JSON.parse(result) as Record<string, unknown>)
            : header()
        if (seen) base.blockSeen = seen
        if (motion) base.motion = motion
        if (motion || motionSeen.length > 0)
            base.motionBlockKeptMoving = motionSeen
        return JSON.stringify(base, null, 1)
    }

    const copy = () => {
        const text = merged()
        navigator.clipboard.writeText(text).then(
            () => setCopied('Copied'),
            () => setCopied('Copy failed: select the text below')
        )
    }

    return (
        <main className="engine-lab">
            <style>{`
                .engine-lab{font:16px/1.5 -apple-system,system-ui,sans-serif;max-width:720px;margin:0 auto;padding:24px 16px 64px;color:#eef2f6;background:#0c0f14;min-height:100vh}
                .engine-lab h1{font-size:28px;line-height:1.15;margin:0 0 8px}
                .engine-lab p{color:#9aa6b2;margin:8px 0}
                .engine-lab button{font:600 16px system-ui;min-height:44px;padding:0 18px;border-radius:10px;border:0;background:#ff4d6d;color:#fff;margin:8px 8px 8px 0}
                .engine-lab button:disabled{opacity:.45}
                .engine-lab button.engine-lab-toggle{background:#262e3a}
                .engine-lab button.engine-lab-toggle[aria-pressed=true]{background:#2fbf71}
                .engine-lab-stage{position:relative;height:120px;overflow:hidden;border-radius:10px;background:#151a22;margin:12px 0}
                .engine-lab-dot{position:absolute;left:0;width:6px;height:6px;border-radius:2px;background:#7aa7ff}
                .engine-lab h2{font-size:20px;margin:28px 0 4px}
                .engine-lab-lanes{margin:12px 0}
                .engine-lab-lane{position:relative;height:44px;border-radius:10px;background:#151a22;margin:6px 0;overflow:hidden}
                .engine-lab-lane i{position:absolute;left:8px;top:8px;width:28px;height:28px;border-radius:8px;background:#ff4d6d}
                .engine-lab-lane span{position:absolute;right:10px;top:10px;font-size:13px;color:#9aa6b2}
                .engine-lab textarea{width:100%;height:240px;font:12px ui-monospace,Menlo,monospace;background:#151a22;color:#eef2f6;border:1px solid #262e3a;border-radius:10px;padding:8px}
            `}</style>
            <h1>WAAPI engine device lab</h1>
            <p>
                Open this page directly in Safari, press Run, and keep your
                hands off the screen for about 2 minutes. Then copy the result.
            </p>
            <button type="button" onClick={run} disabled={running}>
                Run
            </button>
            <button type="button" onClick={copy} disabled={!result && !motion}>
                Copy result
            </button>
            <span>{copied}</span>
            <p>{status}</p>
            <div className="engine-lab-stage" ref={stage} />
            <textarea readOnly={true} value={merged()} />
            <h2>Block test</h2>
            <p>
                After Run, press Block test and watch the three bars. The page
                holds the main thread for 1.2 s while they move. Then tap what
                the first bar did, and copy the result again.
            </p>
            <div className="engine-lab-lanes" ref={lanes}>
                <div className="engine-lab-lane" data-form="curves">
                    <i />
                    <span>1 curved keyframes</span>
                </div>
                <div className="engine-lab-lane" data-form="linear">
                    <i />
                    <span>2 linear() easing</span>
                </div>
                <div className="engine-lab-lane" data-form="kf2">
                    <i />
                    <span>3 two keyframes</span>
                </div>
            </div>
            <button type="button" onClick={block} disabled={running}>
                Block test
            </button>
            <button
                type="button"
                onClick={() => setSeen('curves kept moving')}
                disabled={running}
            >
                Bar 1 kept moving
            </button>
            <button
                type="button"
                onClick={() => setSeen('curves stopped')}
                disabled={running}
            >
                Bar 1 stopped
            </button>
            <span>{seen}</span>
            <h2>Motion comparison</h2>
            <p>
                Press Run Motion comparison and keep your hands off the screen
                for about 1 minute. It starts the same spring on 1 and on 150
                elements with Ani, with Motion, and as a plain 2-keyframe
                animation.
            </p>
            <button type="button" onClick={runMotion} disabled={running}>
                Run Motion comparison
            </button>
            <p>
                Then press Motion block test and watch the three bars while the
                page holds the main thread for 1.2 s. Tap each bar that kept
                moving the whole time, and copy the result.
            </p>
            <div className="engine-lab-lanes" ref={motionLanes}>
                <div className="engine-lab-lane" data-rival="ani">
                    <i />
                    <span>1 Ani</span>
                </div>
                <div className="engine-lab-lane" data-rival="motionTransform">
                    <i />
                    <span>2 Motion transform</span>
                </div>
                <div className="engine-lab-lane" data-rival="motionX">
                    <i />
                    <span>3 Motion x</span>
                </div>
            </div>
            <button type="button" onClick={motionBlock} disabled={running}>
                Motion block test
            </button>
            {(['ani', 'motionTransform', 'motionX'] as const).map((name, i) => (
                <button
                    key={name}
                    type="button"
                    className="engine-lab-toggle"
                    aria-pressed={motionSeen.includes(name)}
                    onClick={() => toggleSeen(name)}
                    disabled={running}
                >
                    Bar {i + 1} kept moving
                </button>
            ))}
        </main>
    )
}
