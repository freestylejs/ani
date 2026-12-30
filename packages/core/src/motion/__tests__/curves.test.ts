/**
 * What the fitting hands the browser, to the digit: curves.json holds a hash of
 * the keyframes of each seed. The fitting tells most of its tries near enough or not without reading a
 * lane; these are the curves of the one that read every lane at every probe.
 */
import { expect, it } from 'vitest'
import { ani } from '..'
import recorded from './curves.json'
import { box, host, live } from './kit'

const SPREAD = {
    translateX: 600,
    translateY: 200,
    scale: 2,
    rotate: 360,
    opacity: 1.2,
    width: 400,
    borderRadius: 30,
}
type Key = keyof typeof SPREAD
const BOUNCES = [0, 0.2, 0.5, 0.8, -0.4]

/** Numbers from 0 to 1 that look random, the same for the same seed. */
function random(seed: number): () => number {
    let state = seed * 7919 + 5
    return () => {
        state = (state * 1664525 + 1013904223) >>> 0
        return state / 2 ** 32
    }
}

/** The keyframes of a motion from rest, and of where it is sent on its way. */
function curvesOf(seed: number): string[] {
    const next = random(seed)
    const names = (Object.keys(SPREAD) as Key[]).filter(() => next() < 0.5)
    if (names.length === 0) names.push('translateX')
    const goal = () =>
        Object.fromEntries(
            names.map((name) => [
                name,
                Math.round(next() * SPREAD[name] * 1000) / 1000,
            ])
        ) as Record<Key, number>
    const how = () =>
        ani.spring({
            duration: 0.1 + Math.round(next() * 1000) / 1000,
            bounce: BOUNCES[Math.floor(next() * BOUNCES.length)]!,
        })
    const h = host()
    const element = box()
    const value = ani.value(goal(), { engine: h.engine })
    value.bind(element)
    const texts: string[] = []
    const note = () => {
        live(element)
        for (const run of element.runs.filter((one) => one.live))
            for (const { offset, easing, ...styles } of run.frames)
                texts.push([offset, easing, ...Object.values(styles)].join('|'))
    }
    value.to(goal(), how())
    note()
    h.pass(120)
    value.to(goal(), how())
    note()
    value.dispose()
    return texts
}

/** FNV-1a, 32 bits. */
function hash(text: string): number {
    let sum = 0x811c9dc5
    for (let i = 0; i < text.length; i++)
        sum = Math.imul(sum ^ text.charCodeAt(i), 0x01000193)
    return sum >>> 0
}

it('hands over the curves it always did', () => {
    const wrong = recorded.filter(
        (sum, seed) => hash(curvesOf(seed).join()) !== sum
    )
    expect(recorded.length).toBe(150)
    expect(wrong).toEqual([])
})
