import { ani } from '@freestylejs/ani-core/next'
import { createLayoutGroup } from '@freestylejs/ani-layout/next'
import { useWaapiFollow } from '@freestylejs/ani-react'
import { createElement } from 'react'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { expectClose, expectEqual, nextFrame } from './assert'

// Independent critical spring solution, not the runtime's Channel or sampler.
function critical(from: number, to: number, velocity: number, t: number) {
    const w = (2 * Math.PI) / 0.5
    const d = from - to
    return to + (d + (velocity + w * d) * t) * Math.exp(-w * t)
}

// Two actual native effects, on distinct owned properties of one element.
// Both are paused and seeked, so no wall-clock race affects the oracle.
export async function NATIVE_COMPOSE(): Promise<string> {
    const element = document.createElement('div')
    element.style.cssText =
        'position:absolute;left:0;top:0;width:40px;height:40px;transform-origin:0 0'
    document.body.append(element)
    const group = createLayoutGroup({
        engine: 'waapi',
        transition: ani.spring({ duration: 0.5, bounce: 0 }),
    })
    const value = ani.value(
        { translateX: 0 },
        {
            engine: ani.browser,
            transition: ani.spring({ duration: 0.5, bounce: 0 }),
            reducedMotion: 'ignore',
        }
    )
    try {
        value.bind(element)
        group.add(element, { layout: 'position' })
        const origin = element.getBoundingClientRect().left
        group.capture()
        element.style.left = '300px'
        const layout = group.flush()
        const { finished: flight } = value.to(
            { translateX: 100 },
            { velocity: { translateX: 150 } }
        )
        // a value hands its run to the browser at the next frame
        await new Promise((resolve) => requestAnimationFrame(resolve))
        const effects = element.getAnimations()
        expectEqual(effects.length, 2, 'distinct native effects')
        const forProperty = (property: string) => {
            const matches = effects.filter((a) =>
                (a.effect as KeyframeEffect)
                    .getKeyframes()
                    .some((k) => property in k)
            )
            expectEqual(matches.length, 1, property + ' has one owner')
            return matches[0]!
        }
        const pose = forProperty('translate')
        const motion = forProperty('transform')
        pose.pause()
        motion.pause()
        let worst = 0
        for (let i = 0; i <= 30; i++) {
            const t = i / 100
            const u = (30 - i) / 100
            pose.currentTime = t * 1000
            motion.currentTime = u * 1000
            const expected =
                origin + critical(0, 300, 0, t) + critical(0, 100, 150, u)
            const measured = element.getBoundingClientRect().left
            worst = Math.max(worst, Math.abs(measured - expected))
            expectClose(measured, expected, 0.5, 'composed rect')
        }
        expectEqual(
            element.style.translate,
            '',
            'layout does not write inline pose'
        )
        expectEqual(
            element.style.transform,
            'translateX(0px)',
            'value remains native'
        )
        motion.currentTime = 100
        group.finish()
        expectEqual(element.getAnimations().length, 1, 'finish layout only')
        expectEqual(
            element.getAnimations()[0] === motion,
            true,
            'value effect survives'
        )
        expectClose(
            element.getBoundingClientRect().left,
            origin + 300 + critical(0, 100, 150, 0.1),
            0.5,
            'layout ends independently'
        )
        value.set({ translateX: 42 })
        expectEqual(await flight, 'interrupted', 'catch result')
        await layout
        expectEqual(element.getAnimations().length, 0, 'no residual effects')
        expectClose(
            element.getBoundingClientRect().left,
            origin + 342,
            0.01,
            'held rect'
        )
        return `two real native owners; independent seek/finish/catch; max error ${worst.toFixed(4)} px`
    } finally {
        value.dispose()
        group.dispose()
        element.remove()
    }
}

// Diagnostic for F6: the contract is a common time origin, not identical
// quantization of timestamps. Measure both in the actual rAF callback.
export async function TIME_AXIS(): Promise<string> {
    const element = document.createElement('div')
    document.body.append(element)
    const animation = element.animate([{ opacity: 0 }, { opacity: 1 }], {
        duration: 10000,
    })
    try {
        await animation.ready
        let maxFrameDelta = 0
        let maxAnimationDelta = 0
        let maxEventDelta = 0
        const deltas = new Set<number>()
        for (let i = 0; i < 24; i++) {
            await nextFrame()
            const measurement = await new Promise<{
                ts: number
                timeline: number
                start: number
                current: number
                before: number
                event: number
                after: number
            }>((resolve) => {
                requestAnimationFrame((ts) => {
                    const timeline = Number(document.timeline.currentTime)
                    const start = Number(animation.startTime)
                    const current = Number(animation.currentTime)
                    const before = performance.now()
                    const event = new PointerEvent('pointerdown').timeStamp
                    const after = performance.now()
                    resolve({
                        ts,
                        timeline,
                        start,
                        current,
                        before,
                        event,
                        after,
                    })
                })
            })
            const { ts, timeline, start, current, before, event, after } =
                measurement
            const delta = ts - timeline
            deltas.add(delta)
            maxFrameDelta = Math.max(maxFrameDelta, Math.abs(delta))
            maxAnimationDelta = Math.max(
                maxAnimationDelta,
                Math.abs(current - (timeline - start))
            )
            maxEventDelta = Math.max(
                maxEventDelta,
                before - event,
                event - after
            )
            expectEqual(
                Number.isFinite(timeline + start + current),
                true,
                'finite time axis'
            )
            expectClose(delta, 0, 1, 'same frame time within 1 ms')
            expectClose(
                current,
                timeline - start,
                1,
                'same animation time origin'
            )
            expectClose(
                Math.max(before - event, event - after, 0),
                0,
                3,
                'event time origin'
            )
            expectEqual(
                before >= timeline - 1,
                true,
                'wall time on timeline axis'
            )
        }
        return `24 actual frame samples; rAF−timeline deltas [${[...deltas].join(', ')}] ms; max |delta|=${maxFrameDelta.toFixed(3)} ms; animation time delta=${maxAnimationDelta.toFixed(3)} ms; event outside bracket=${maxEventDelta.toFixed(3)} ms`
    } finally {
        animation.cancel()
        element.remove()
    }
}

// Public adapter observation: the core construction options are frozen,
// but the resolver is captured at each bind, not at the first render.
export async function REACT_RESOLVER_LIFETIME(): Promise<string> {
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    let current!: ReturnType<
        typeof useWaapiFollow<{ translateX: number }>
    >['follower']
    function Owner(props: {
        factor: number
        visible: boolean
        generation: number
    }) {
        const { ref, style, follower } = useWaapiFollow(
            { translateX: 5 },
            {
                resolver: {
                    translateX: (v) => ({
                        key: 'transform',
                        value: `translateX(${v * props.factor}px)`,
                    }),
                },
            }
        )
        current = follower
        return props.visible
            ? createElement('div', { key: props.generation, ref, style })
            : null
    }
    const render = (factor: number, visible: boolean, generation: number) =>
        flushSync(() =>
            root.render(createElement(Owner, { factor, visible, generation }))
        )
    const drawn = () =>
        (container.firstElementChild as HTMLElement).style.transform
    try {
        render(1, false, 0)
        const original = current
        render(2, true, 0)
        expectEqual(
            drawn(),
            'translateX(10px)',
            'late bind uses latest resolver'
        )
        render(3, true, 0)
        current.jump({ translateX: 6 })
        expectEqual(
            drawn(),
            'translateX(12px)',
            'existing binding retains resolver'
        )
        render(3, true, 1)
        expectEqual(
            drawn(),
            'translateX(18px)',
            'replacement bind uses latest resolver'
        )
        expectEqual(current === original, true, 'same follower')
        return 'first render 1×; late bind 2×; existing bind retains 2×; replacement bind 3×; stable owner'
    } finally {
        flushSync(() => root.unmount())
        container.remove()
    }
}
