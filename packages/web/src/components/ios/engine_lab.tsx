'use client'

import { waapiFollow } from '@freestylejs/ani-core'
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

export function EngineLab() {
    const stage = useRef<HTMLDivElement>(null)
    const [status, setStatus] = useState('')
    const [result, setResult] = useState('')
    const [running, setRunning] = useState(false)
    const [copied, setCopied] = useState('')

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
        const out: Record<string, unknown> = {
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
        }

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

        setStatus('Done')
        setResult(JSON.stringify(out, null, 1))
        setRunning(false)
    }

    const copy = () => {
        navigator.clipboard.writeText(result).then(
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
                .engine-lab-stage{position:relative;height:120px;overflow:hidden;border-radius:10px;background:#151a22;margin:12px 0}
                .engine-lab-dot{position:absolute;left:0;width:6px;height:6px;border-radius:2px;background:#7aa7ff}
                .engine-lab textarea{width:100%;height:240px;font:12px ui-monospace,Menlo,monospace;background:#151a22;color:#eef2f6;border:1px solid #262e3a;border-radius:10px;padding:8px}
            `}</style>
            <h1>WAAPI engine device lab</h1>
            <p>
                Open this page directly in Safari, press Run, and keep your
                hands off the screen for about 1.5 minutes. Then copy the
                result.
            </p>
            <button type="button" onClick={run} disabled={running}>
                Run
            </button>
            <button type="button" onClick={copy} disabled={!result}>
                Copy result
            </button>
            <span>{copied}</span>
            <p>{status}</p>
            <div className="engine-lab-stage" ref={stage} />
            <textarea readOnly={true} value={result} />
        </main>
    )
}
