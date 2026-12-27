// @vitest-environment jsdom

import { ani } from '@freestylejs/ani-core'
import { afterEach, describe, expect, it } from 'vitest'
import { createManualClock } from '../../../core/src/testing/index'
import { createPresence, enteringStyle, type PresenceMotion } from '../presence'
import { presenceOf } from '../presence_link'

const line = (duration: number) => ani.curve({ duration, ease: 'linear' })
const fade = {
    enter: { opacity: 1, translateY: 0 },
    exit: { opacity: 0, translateY: 10 },
}

function setup(motion: PresenceMotion, options = {}) {
    const mc = createManualClock(
        'reducedMotion' in options ? { reducedMotion: true } : {}
    )
    const node = document.createElement('div')
    document.body.append(node)
    const presence = createPresence(node, motion, {
        transition: line(1),
        clock: mc.clock,
        ...options,
    })
    return { mc, node, presence, style: node.style }
}

afterEach(() => {
    document.body.innerHTML = ''
})

describe('the motion of createPresence', () => {
    it('writes nothing until it enters or leaves', () => {
        const { mc, style, presence } = setup(fade)
        expect(style.length).toBe(0)
        expect(presence.phase).toBe('present')
        presence.dispose()
        expect(mc.clock.size).toBe(0)
    })

    it('comes in from where the exit ends, and leaves from where the enter does', async () => {
        const { mc, style, presence } = setup(fade)
        const entered = presence.enter()
        expect(presence.phase).toBe('entering')
        expect(style.opacity).toBe('0')
        mc.frames(5, 100)
        expect(style.transform).toBe('translateY(5px)')
        mc.frames(5, 100)
        expect(await entered).toBe('ended')
        expect(presence.phase).toBe('present')
        const exited = presence.exit()
        expect(presence.exit()).toBe(exited)
        mc.frames(5, 100)
        expect(style.opacity).toBe('0.5')
        mc.frames(5, 100)
        expect(await exited).toBe('exited')
        expect(presence.phase).toBe('exited')
        expect(mc.clock.size).toBe(0)
        presence.dispose()
    })

    it('an exit that is turned back goes on from where it is', async () => {
        const { mc, style, presence } = setup(fade)
        const exited = presence.exit()
        mc.frames(4, 100)
        const entered = presence.enter()
        expect(await exited).toBe('interrupted')
        expect(style.opacity).toBe('0.6')
        mc.frames(5, 100)
        expect(style.opacity).toBe('0.8')
        mc.frames(5, 100)
        expect(await entered).toBe('ended')
        expect(presence.phase).toBe('present')
        presence.dispose()
    })

    it('a phase that starts writes again what was written over it', () => {
        const { mc, style, presence } = setup(fade)
        const exited = presence.exit()
        mc.frames(4, 100)
        // a render that says the style the element has at rest
        style.opacity = '1'
        const entered = presence.enter()
        expect(style.opacity).toBe('0.6')
        void exited
        void entered
        presence.dispose()
    })

    it('`initial`, sequences and a key only one of them moves', async () => {
        const { mc, style, presence } = setup({
            initial: { opacity: 0.2 },
            enter: ani.delay(0.5, { opacity: 1, scale: 1 }),
            exit: ani.sequence([{ scale: 1.1 }, { scale: 0, opacity: 0 }]),
        })
        void presence.enter()
        expect(style.opacity).toBe('0.2')
        expect(style.transform).toBe('scale(0)')
        mc.frames(10, 100)
        expect(style.opacity).toBe('0.6')
        presence.dispose()
    })

    it('has to bring back what goes', () => {
        expect(() =>
            setup({ enter: { opacity: 1 }, exit: { x: 1, opacity: 0 } })
        ).toThrow('enter has to say where "x" ends, since exit moves it')
        expect(() =>
            setup({ initial: { y: 1 }, enter: { x: 1 }, exit: { x: 0 } })
        ).toThrow('since initial moves it')
    })

    it('takes what `enter` moves, whatever `exit` leaves out', () => {
        const element = document.createElement('div')
        createPresence(
            element,
            {
                initial: { x: 5 },
                enter: { opacity: 1, scale: 1, x: 0 },
                exit: ani.to({ opacity: 0 }),
            },
            { render: ({ scale }) => ({ width: `${scale}px` }) }
        ).dispose()
        expect(() =>
            createPresence(element, {
                enter: { opacity: 1 },
                // @ts-expect-error -- `enter` does not say where it ends
                exit: { opacity: 0, scale: 0 },
            })
        ).toThrow('scale')
    })

    it('a motion that is rejected changes nothing', async () => {
        const { presence } = setup({
            enter: { p: [0, 1] },
            exit: { p: [1, 0] },
        })
        expect(() => presence.exit()).toThrow('an array of numbers')
        expect(() => presence.exit()).toThrow('an array of numbers')
        expect(presence.phase).toBe('present')
        await expect(presence.enter()).rejects.toThrow('an array of numbers')
        expect(presence.phase).toBe('present')
    })

    it('texts are declared by `initial`', async () => {
        const { mc, style, presence } = setup({
            initial: { backgroundColor: ani.color('#000000') },
            enter: { backgroundColor: '#ffffff' },
            exit: { backgroundColor: '#ff0000' },
        })
        const exited = presence.exit()
        expect(style.backgroundColor).toBe('oklab(1 0 0)')
        mc.frames(10, 100)
        await exited
        expect(style.backgroundColor).toMatch(/^oklab\(0\.62/)
        presence.dispose()
    })

    it('an exit that does not end is let go after its limit', async () => {
        const { mc, presence } = setup({
            enter: { opacity: 1 },
            exit: ani.loop(ani.sequence([{ opacity: 0 }, { opacity: 0.5 }])),
        })
        const exited = presence.exit()
        mc.frames(99, 100)
        expect(presence.phase).toBe('exiting')
        mc.frames(2, 100)
        expect(await exited).toBe('timeout')
        expect(presence.phase).toBe('exited')
        expect(mc.clock.size).toBe(0)
        presence.dispose()
    })

    it('`maxExit`, reduced motion and dispose', async () => {
        const short = setup(fade, { maxExit: 0.3 })
        const exited = short.presence.exit()
        short.mc.frames(4, 100)
        expect(await exited).toBe('timeout')
        expect(() => setup(fade, { maxExit: -1 })).toThrow('maxExit')

        const reduced = setup(fade, { reducedMotion: 'jump' })
        expect(await reduced.presence.exit()).toBe('exited')
        expect(reduced.style.opacity).toBe('0')

        const gone = setup(fade)
        const leaving = gone.presence.exit()
        gone.presence.dispose()
        gone.presence.dispose()
        expect(await leaving).toBe('disposed')
        expect(gone.presence.disposed).toBe(true)
        expect(await gone.presence.exit()).toBe('disposed')
        expect(await gone.presence.enter()).toBe('disposed')
        expect(gone.mc.clock.size).toBe(0)
    })

    it('`render` draws it, and the style it starts with', () => {
        const render = ({ p }: { p: number }) => ({ width: `${p * 100}%` })
        const motion = { enter: { p: 1 }, exit: { p: 0 } }
        const { style, presence } = setup(motion, { render })
        void presence.enter()
        expect(style.width).toBe('0%')
        expect(enteringStyle(motion, { render })).toEqual({ width: '0%' })
        expect(enteringStyle(fade)).toEqual({
            opacity: 0,
            transform: 'translateY(10px)',
        })
        presence.dispose()
    })

    it('waits for a layout crossfade, and is known to layout', async () => {
        const { mc, node, presence } = setup(fade)
        const link = presenceOf(node)!
        expect(link.opacity).toBe(true)
        expect(link.exiting).toBe(false)
        let release!: () => void
        link.hold(new Promise((done) => (release = done)))
        const exited = presence.exit()
        expect(link.exiting).toBe(true)
        mc.frames(10, 100)
        await Promise.resolve()
        expect(presence.phase).toBe('exiting')
        release()
        expect(await exited).toBe('exited')
        presence.dispose()
        expect(presenceOf(node)).toBeUndefined()
    })
})
