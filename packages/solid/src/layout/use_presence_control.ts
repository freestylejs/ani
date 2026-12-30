import { presenceClock } from '@freestylejs/ani-binding'
import { ExitWatchdog, resolveMaxExit } from '@freestylejs/ani-layout/adapter'
import { createEffect, untrack, useContext } from 'solid-js'
import { follow, read, type Said } from '../reading'
import { LayoutContext, PresenceContext } from './context'

/** `usePresenceControl`'s watchdog limit (s) without `maxExit` (§9.6). */
const CONTROL_MAX_EXIT = 10

export interface PresenceControl {
    readonly isPresent: boolean
    /** Of the exit there is as it is read, or of the one that comes: one that was turned back ends no later one. */
    readonly safeToRemove: () => void
}

/**
 * A presence registrant without a presence handle (a custom exit). Its
 * watchdog (`maxExit` seconds, default 10) runs on the clock of the one-clock
 * rule and, at expiry, reports the exit exactly as `safeToRemove()` does.
 */
export function usePresenceControl(
    options: Said<{ readonly maxExit?: number | undefined }> = {}
): PresenceControl {
    const limit = (): number =>
        resolveMaxExit(read(options).maxExit, 'usePresenceControl') ??
        CONTROL_MAX_EXIT
    const context = useContext(PresenceContext)
    const group = useContext(LayoutContext)
    let registration: number | null = null
    let exit: {
        readonly token: number
        readonly watchdog: ExitWatchdog
    } | null = null
    /** The exit of `token` is over, if it is the one there is. */
    const report = (token: number): void => {
        const now = context && untrack(context)
        if (now && registration !== null && now.token === token)
            now.reportExit(registration, token)
    }

    if (context) {
        createEffect(
            () => undefined,
            () => {
                const { register, unregister } = untrack(context)
                const id = register()
                registration = id
                return () => {
                    unregister(id)
                    registration = null
                }
            }
        )
        follow(
            () => ({ now: context(), maxExit: limit() }),
            ({ now: { present, token }, maxExit }) => {
                if (present) {
                    exit = null
                    return
                }
                const watchdog =
                    exit?.token === token
                        ? exit.watchdog
                        : new ExitWatchdog(
                              presenceClock(
                                  undefined,
                                  group
                                      ? untrack(group).presenceClock
                                      : undefined
                              )
                          )
                exit = { token, watchdog }
                watchdog.arm(maxExit, () => report(token))
                return () => watchdog.disarm()
            }
        )
    } else follow(limit, () => undefined)

    return {
        get isPresent() {
            return context?.().present ?? true
        },
        get safeToRemove() {
            const now = context && untrack(context)
            const read = now && !now.present ? now.token : null
            return () => {
                const token = read ?? (context ? untrack(context).token : 0)
                if (exit?.token === token) exit.watchdog.disarm()
                report(token)
            }
        },
    }
}
