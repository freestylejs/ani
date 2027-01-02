import { presenceClock } from '@freestylejs/ani-binding'
import { ExitWatchdog, resolveMaxExit } from '@freestylejs/ani-layout/adapter'
import { useContext, useRef } from 'react'
import { useIsoInsertionEffect, useIsoLayoutEffect } from '../../owned'
import { LayoutContext, PresenceContext } from '../context'

/** `usePresenceControl`'s watchdog limit (s) without `maxExit` (§9.6). */
const CONTROL_MAX_EXIT = 10

/**
 * A presence registrant without a presence handle (a custom exit). Its
 * watchdog (`maxExit` seconds, default 10) runs on the clock of the one-clock
 * rule and, at expiry, reports the exit exactly as `safeToRemove()` does.
 */
export function usePresenceControl(options?: { maxExit?: number }): {
    isPresent: boolean
    safeToRemove: () => void
} {
    const maxExit =
        resolveMaxExit(options?.maxExit, 'usePresenceControl') ??
        CONTROL_MAX_EXIT
    const context = useContext(PresenceContext)
    const contextRef = useRef(context)
    const groupClock = useContext(LayoutContext)?.presenceClock
    const groupClockRef = useRef(groupClock)
    useIsoInsertionEffect(() => {
        contextRef.current = context
        groupClockRef.current = groupClock
    })
    const exit = useRef<{ token: number; watchdog: ExitWatchdog } | null>(null)

    const registration = useRef<number | null>(null)
    useIsoLayoutEffect(() => {
        const current = contextRef.current
        if (!current) return
        const id = current.register()
        registration.current = id
        return () => {
            current.unregister(id)
            registration.current = null
        }
    }, [])

    useIsoLayoutEffect(() => {
        const current = contextRef.current
        if (!current || current.present) {
            exit.current = null
            return
        }
        const token = current.token
        const watchdog =
            exit.current?.token === token
                ? exit.current.watchdog
                : new ExitWatchdog(
                      presenceClock(undefined, groupClockRef.current)
                  )
        exit.current = { token, watchdog }
        watchdog.arm(maxExit, () => {
            const active = contextRef.current
            const id = registration.current
            if (active && id !== null && active.token === token) {
                active.reportExit(id, token)
            }
        })
        return () => watchdog.disarm()
    }, [context?.present, context?.token, maxExit])

    const token = context?.token
    return {
        isPresent: context?.present ?? true,
        safeToRemove: () => {
            const current = contextRef.current
            const id = registration.current
            if (!current || id === null || current.token !== token) return
            exit.current?.watchdog.disarm()
            current.reportExit(id, token)
        },
    }
}
