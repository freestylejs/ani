// @vitest-environment jsdom

import { ani, defaultClock } from '@freestylejs/ani-core'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createManualClock } from '../../../core/src/testing/index'
import { ExitWatchdog } from '../exit_watchdog'
import { createPresence, type PresenceMotion } from '../presence'
import { presenceOf } from '../presence_link'

const motion: PresenceMotion = {
    enter: { opacity: 1, translateY: 0 },
    exit: { opacity: 0, translateY: 8 },
}
const transition = ani.curve({ duration: 0.2, ease: 'linear' })

function element(): HTMLElement {
    const node = document.createElement('div')
    document.body.append(node)
    return node
}

afterEach(() => {
    document.body.innerHTML = ''
    vi.useRealTimers()
    vi.restoreAllMocks()
})

describe('createPresence', () => {
    it('does not write styles on mount', () => {
        const clock = createManualClock()
        const node = element()
        const presence = createPresence(node, motion, {
            transition,
            clock: clock.clock,
        })
        expect(node.style.length).toBe(0)
        expect(presence.phase).toBe('present')
        presence.dispose()
        expect(clock.clock.size).toBe(0)
    })

    it('enters from initial values and exits to the exit target', async () => {
        const clock = createManualClock()
        const node = element()
        const presence = createPresence(node, motion, {
            transition,
            clock: clock.clock,
        })

        const enter = presence.enter()
        expect(presence.phase).toBe('entering')
        clock.frames(20)
        expect(await enter).toBe('ended')
        expect(presence.phase).toBe('present')
        expect(node.style.opacity).toBe('1')

        const exit = presence.exit()
        clock.frames(20)
        expect(await exit).toBe('exited')
        expect(node.style.opacity).toBe('0')
        expect(presence.phase).toBe('exited')
        expect(clock.clock.size).toBe(0)
        presence.dispose()
    })

    it('re-enters from the current value and interrupts the exit', async () => {
        const clock = createManualClock()
        const node = element()
        const presence = createPresence(node, motion, {
            transition,
            clock: clock.clock,
        })

        const enter = presence.enter()
        clock.frames(20)
        await enter

        const exit = presence.exit()
        clock.frames(5)
        const reenter = presence.enter()
        expect(await exit).toBe('interrupted')
        clock.frames(20)
        expect(await reenter).toBe('ended')
        expect(node.style.opacity).toBe('1')
        expect(presence.phase).toBe('present')
        presence.dispose()
    })

    it('releases on the clock watchdog: the sum of frame dt reaches maxExit', async () => {
        const clock = createManualClock()
        const node = element()
        const presence = createPresence(node, motion, {
            transition,
            clock: clock.clock,
            maxExit: 0.05,
        })

        const exit = presence.exit()
        // the machine and the armed watchdog
        expect(clock.clock.size).toBe(2)
        clock.frames(3, 16)
        expect(presence.phase).toBe('exiting')
        clock.frame(16)
        expect(await exit).toBe('timeout')
        expect(presence.phase).toBe('exited')
        expect(clock.clock.size).toBe(0)
        presence.dispose()
    })

    it('an element that was let go by its limit can enter again, from where it is', async () => {
        const clock = createManualClock()
        const node = element()
        const presence = createPresence(node, motion, {
            transition,
            clock: clock.clock,
            maxExit: 0.05,
        })

        const exit = presence.exit()
        clock.frames(4, 16)
        await expect(exit).resolves.toBe('timeout')
        expect(presence.phase).toBe('exited')

        const left = Number(node.style.opacity)
        expect(left).toBeGreaterThan(0)
        const entered = presence.enter()
        expect(presence.phase).toBe('entering')
        expect(Number(node.style.opacity)).toBe(left)
        clock.frames(20, 16)
        expect(await entered).toBe('ended')
        expect(presence.phase).toBe('present')
        presence.dispose()
    })

    it('no frames, no expiry: wall time alone never times an exit out', async () => {
        vi.useFakeTimers()
        const clock = createManualClock()
        const node = element()
        const presence = createPresence(node, motion, {
            transition,
            clock: clock.clock,
            maxExit: 0.01,
        })
        let settled = false
        void presence.exit().then(() => {
            settled = true
        })
        vi.advanceTimersByTime(60_000)
        await Promise.resolve()
        expect(settled).toBe(false)
        expect(presence.phase).toBe('exiting')
        presence.dispose()
    })

    it('follows the clock timeScale: a slowed exit inside maxExit is not timed out', async () => {
        // 0.2 s of exit at timeScale 0.25 takes 0.8 s of frames; a wall-time
        // watchdog of 0.3 s would cut it, the clock-time sum does not
        const clock = createManualClock({ timeScale: 0.25 })
        const node = element()
        const presence = createPresence(node, motion, {
            transition,
            clock: clock.clock,
            maxExit: 0.3,
        })
        const exit = presence.exit()
        clock.frames(60, 16)
        expect(await exit).toBe('exited')
        presence.dispose()
    })

    it('defaults to exit duration + 1 s of clock time for a held exit', async () => {
        const clock = createManualClock()
        const node = element()
        const presence = createPresence(node, motion, {
            transition,
            clock: clock.clock,
        })
        const exit = presence.exit()
        // a crossfade that never releases holds the ended exit
        presenceOf(node)!.hold(new Promise<void>(() => undefined))
        clock.frames(118, 10)
        await Promise.resolve()
        expect(presence.phase).toBe('exiting')
        clock.frames(3, 10)
        expect(await exit).toBe('timeout')
        expect(presence.phase).toBe('exited')
        expect(clock.clock.size).toBe(0)
        presence.dispose()
    })

    it('a later exit starts a fresh sum; enter disarms', async () => {
        const clock = createManualClock()
        const node = element()
        const presence = createPresence(node, motion, {
            transition,
            clock: clock.clock,
            maxExit: 0.1,
        })
        const first = presence.exit()
        clock.frames(4, 16)
        // the machine before the change, plus the armed watchdog
        expect(clock.clock.size).toBe(2)
        const enter = presence.enter()
        // enter disarms at once: only the machine's enter is subscribed
        expect(clock.clock.size).toBe(1)
        expect(await first).toBe('interrupted')
        clock.frames(20, 16)
        expect(await enter).toBe('ended')
        expect(clock.clock.size).toBe(0)
        const second = presence.exit()
        clock.frames(5, 16)
        expect(presence.phase).toBe('exiting')
        clock.frames(2, 16)
        expect(await second).toBe('timeout')
        presence.dispose()
    })

    it('a paused clock does not expire the exit; resumed, the sum goes on', async () => {
        const clock = createManualClock()
        const presence = createPresence(element(), motion, {
            transition,
            clock: clock.clock,
            maxExit: 0.05,
        })
        const exit = presence.exit()
        clock.frames(2, 16)
        clock.clock.pause()
        clock.frames(50, 16)
        await Promise.resolve()
        expect(presence.phase).toBe('exiting')
        clock.clock.resume()
        clock.frames(3, 16)
        expect(await exit).toBe('timeout')
        presence.dispose()
    })

    it('without a clock option the exit and its watchdog run on defaultClock', () => {
        const subscribe = vi.spyOn(defaultClock, 'subscribe')
        const unsubscribe = vi.spyOn(defaultClock, 'unsubscribe')
        const presence = createPresence(element(), motion, {
            transition,
            maxExit: 5,
        })
        void presence.exit()
        const watchdogs = subscribe.mock.calls.filter(
            ([animatable]) => animatable instanceof ExitWatchdog
        )
        expect(watchdogs).toHaveLength(1)
        presence.dispose()
        expect(unsubscribe).toHaveBeenCalledWith(watchdogs[0]![0])
    })

    it('maxExit Infinity arms nothing', () => {
        const clock = createManualClock()
        const presence = createPresence(element(), motion, {
            transition,
            clock: clock.clock,
            maxExit: Infinity,
        })
        void presence.exit()
        expect(clock.clock.size).toBe(1)
        presence.dispose()
    })

    it.each([
        ['negative', -1, RangeError],
        ['NaN', Number.NaN, RangeError],
    ] as const)('maxExit %s throws ANI_INVALID_OPTIONS at creation', (_label, value, kind) => {
        let error: unknown
        try {
            createPresence(element(), motion, { transition, maxExit: value })
        } catch (caught) {
            error = caught
        }
        expect(error).toBeInstanceOf(kind)
        expect((error as { code?: string }).code).toBe('ANI_INVALID_OPTIONS')
    })

    it('re-enters from the live exit value when no enter ran first', async () => {
        const clock = createManualClock()
        const node = element()
        const presence = createPresence(node, motion, {
            transition,
            clock: clock.clock,
        })

        const exit = presence.exit()
        clock.frames(5)
        const before = Number.parseFloat(node.style.opacity || '0')
        expect(before).toBeGreaterThan(0)
        expect(before).toBeLessThan(1)

        const enter = presence.enter()
        expect(Number.parseFloat(node.style.opacity || '0')).toBe(before)
        expect(await exit).toBe('interrupted')
        clock.frames(20)
        expect(await enter).toBe('ended')
        expect(node.style.opacity).toBe('1')
        presence.dispose()
    })

    it('ignores a late completion from an older exit', async () => {
        const clock = createManualClock()
        const node = element()
        const presence = createPresence(node, motion, {
            transition,
            clock: clock.clock,
        })

        const firstExit = presence.exit()
        clock.frames(2)
        const enter = presence.enter()
        clock.frames(2)
        const secondExit = presence.exit()
        clock.frames(30)

        expect(await secondExit).toBe('exited')
        expect(await firstExit).toBe('interrupted')
        expect(await enter).toBe('interrupted')
        expect(presence.phase).toBe('exited')
        expect(clock.clock.size).toBe(0)
        presence.dispose()
    })

    it('does not let a stale enter completion clear a newer entering phase', async () => {
        const clock = createManualClock()
        const node = element()
        const presence = createPresence(node, motion, {
            transition,
            clock: clock.clock,
        })

        const firstEnter = presence.enter()
        clock.frames(2)
        const exit = presence.exit()
        const secondEnter = presence.enter()
        expect(await firstEnter).toBe('interrupted')
        expect(await exit).toBe('interrupted')
        expect(presence.phase).toBe('entering')

        clock.frames(20)
        expect(await secondEnter).toBe('ended')
        expect(presence.phase).toBe('present')
        presence.dispose()
    })

    it('disposes idempotently and resolves exit as disposed', async () => {
        const clock = createManualClock()
        const node = element()
        const presence = createPresence(node, motion, {
            transition,
            clock: clock.clock,
        })
        const exit = presence.exit()
        presence.dispose()
        presence.dispose()
        expect(await exit).toBe('disposed')
        expect(clock.clock.size).toBe(0)
    })

    it('lets core reduced-motion jump complete the exit without frames', async () => {
        const clock = createManualClock({ reducedMotion: true })
        const node = element()
        const presence = createPresence(node, motion, {
            transition,
            clock: clock.clock,
        })
        expect(await presence.exit()).toBe('exited')
        expect(presence.phase).toBe('exited')
        expect(clock.clock.size).toBe(0)
        presence.dispose()
    })
})

describe('createPresence handle lifecycle (PresenceHandle, types.ts; README "createPresence ... its disposed is true once dispose() ran")', () => {
    it('exit() called twice while exiting returns the same promise, and an exit then dispose() resolves it "disposed"', async () => {
        const clock = createManualClock()
        const presence = createPresence(element(), motion, {
            transition,
            clock: clock.clock,
        })
        const first = presence.exit()
        const second = presence.exit()
        expect(second).toBe(first)
        clock.frames(3)
        presence.dispose()
        expect(await first).toBe('disposed')
        expect(presence.disposed).toBe(true)
        expect(clock.clock.size).toBe(0)
    })

    it('enter() and exit() after dispose() resolve "disposed" and change nothing; dispose() is idempotent', async () => {
        const clock = createManualClock()
        const node = element()
        const presence = createPresence(node, motion, {
            transition,
            clock: clock.clock,
        })
        presence.dispose()
        presence.dispose()
        const style = node.style.cssText
        await expect(presence.enter()).resolves.toBe('disposed')
        await expect(presence.exit()).resolves.toBe('disposed')
        expect(node.style.cssText).toBe(style)
        expect(presence.phase).toBe('exited')
        expect(clock.clock.size).toBe(0)
    })

    it('a reduced-motion exit still resolves "exited" (the result mapping keeps ended runs as exited)', async () => {
        const clock = createManualClock({ reducedMotion: true })
        const presence = createPresence(element(), motion, {
            transition,
            clock: clock.clock,
        })
        const exit = presence.exit()
        clock.frames(3)
        await expect(exit).resolves.toBe('exited')
        expect(presence.phase).toBe('exited')
        presence.dispose()
    })
})
