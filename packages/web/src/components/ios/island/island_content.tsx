'use client'

import {
    ani,
    type Clock,
    physics,
    rafTimeline,
    timing,
} from '@freestylejs/ani-core'
import { useFollow } from '@freestylejs/ani-react'
import { useEffect, useRef, useState } from 'react'
import { clockOf } from '../kit/clock_driven'
import { useCommitEffect } from '../shared'

/**
 * In-place content of the island: numbers that turn over digit by digit and a
 * progress fill on a spring, both on the island's Ani clock, as the phone
 * animates content that changes without changing layer.
 */

/**
 * Playback of the Now Playing track on the bed clock: the track's position,
 * and the time played since the island began, which a track change does not
 * reset and a pause holds (the equalizer's phase, shared by every layer).
 */
export class Playback {
    private base: number
    private since: number | null
    private playedBase = 0

    constructor(
        private readonly clock: Clock,
        start: number,
        playing: boolean
    ) {
        this.base = start
        this.since = playing ? clock.now() : null
    }

    get playing(): boolean {
        return this.since !== null
    }

    position(length: number): number {
        const extra =
            this.since === null ? 0 : (this.clock.now() - this.since) / 1000
        return Math.min(length, this.base + extra)
    }

    /** Seconds played since the island began; it stands still while paused. */
    played(): number {
        return (
            this.playedBase +
            (this.since === null ? 0 : (this.clock.now() - this.since) / 1000)
        )
    }

    setPlaying(playing: boolean, length: number) {
        if (playing === this.playing) return
        if (playing) this.since = this.clock.now()
        else {
            this.base = this.position(length)
            this.playedBase = this.played()
            this.since = null
        }
    }

    restart() {
        this.playedBase = this.played()
        this.base = 0
        if (this.since !== null) this.since = this.clock.now()
    }
}

/** Re-renders its caller once a second (1 Hz content: a countdown, a position). */
export function useSecond(): void {
    const [, tick] = useState(0)
    useEffect(() => {
        const id = setInterval(() => tick((n) => n + 1), 1000)
        return () => clearInterval(id)
    }, [])
}

/**
 * The phone's number turnover (islandcn `IslandNumber`, measured on alert-t1):
 * only the characters that changed turn over. The old one shrinks toward 0.7
 * and blurs over 0.21 s, still bright, then fades out by 0.26 s; the new one
 * starts at 0.2 s, fades in over 0.08 s, grows from 0.72 over 0.25 s and is
 * sharp by 0.48 s. Under reduced motion a changed character crossfades.
 */
const TURN = 0.48
const clamp01 = (v: number) => Math.min(1, Math.max(0, v))
const easeOut = (u: number) => 1 - (1 - u) ** 3

export function turnoverStyle(
    t: number,
    reduced: boolean
): {
    old: { opacity: number; scale: number; blur: number }
    next: { opacity: number; scale: number; blur: number }
} {
    if (reduced) {
        const u = clamp01(t / 0.08)
        return {
            old: { opacity: 1 - u, scale: 1, blur: 0 },
            next: { opacity: u, scale: 1, blur: 0 },
        }
    }
    const shrink = clamp01(t / 0.21)
    const grow = clamp01((t - 0.2) / 0.25)
    return {
        old: {
            opacity: 1 - clamp01((t - 0.18) / 0.08),
            scale: 1 - 0.3 * easeOut(shrink),
            blur: 3.5 * shrink,
        },
        next: {
            opacity: clamp01((t - 0.2) / 0.08),
            scale: 0.72 + 0.28 * easeOut(grow),
            blur: 4 * (1 - clamp01((t - 0.2) / 0.28)),
        },
    }
}

const blurCss = (px: number) =>
    px > 0.01 ? `blur(${px.toFixed(2)}px)` : 'none'

export function IslandNumber({
    value,
    clock,
    className,
}: {
    value: string
    clock?: Clock | undefined
    className?: string | undefined
}) {
    const [turn, setTurn] = useState<{
        from: string
        to: string
        id: number
    } | null>(null)
    const last = useRef(value)
    const host = useRef<HTMLSpanElement | null>(null)
    const id = useRef(0)
    useCommitEffect(() => {
        if (last.current === value) return
        const from = last.current
        last.current = value
        id.current += 1
        setTurn({ from, to: value, id: id.current })
    }, [value])
    useCommitEffect(() => {
        if (!turn) return
        const ticking = clockOf(clock)
        const reduced = ticking.reducedMotion
        const timeline = rafTimeline(
            ani({ to: { t: TURN }, duration: TURN, timing: timing.linear() }),
            { clock: ticking }
        )
        const paint = (t: number) => {
            const look = turnoverStyle(t, reduced)
            for (const node of host.current?.querySelectorAll<HTMLElement>(
                '[data-turn]'
            ) ?? []) {
                const s = node.dataset.turn === 'old' ? look.old : look.next
                node.style.opacity = s.opacity.toFixed(3)
                node.style.transform = `scale(${s.scale.toFixed(3)})`
                node.style.filter = blurCss(s.blur)
                node.style.willChange =
                    s.blur > 0.01
                        ? 'transform, opacity, filter'
                        : 'transform, opacity'
            }
        }
        paint(0)
        const off = timeline.onUpdate(({ state }) => paint(state.t))
        let live = true
        void timeline.play({ from: { t: 0 } }).then((result) => {
            if (live && result === 'ended')
                setTurn((current) => (current?.id === turn.id ? null : current))
        })
        return () => {
            live = false
            off()
            timeline.dispose()
        }
    }, [turn?.id])
    const text = turn ? turn.to : value
    const old = turn ? turn.from.padStart(text.length, ' ') : null
    return (
        <span ref={host} className={className} data-island-number={value}>
            {[...text].map((char, i) => {
                const was = old?.[i + (old.length - text.length)]
                if (!turn || was === char)
                    return (
                        // biome-ignore lint/suspicious/noArrayIndexKey: a position of a fixed-width number
                        <span key={i} className="ani-island-char">
                            {char}
                        </span>
                    )
                return (
                    // biome-ignore lint/suspicious/noArrayIndexKey: a position of a fixed-width number
                    <span
                        key={`${i}-${turn.id}`}
                        className="ani-island-char is-turning"
                    >
                        <span data-turn="next">{char}</span>
                        <span data-turn="old" aria-hidden="true">
                            {was === ' ' ? '' : was}
                        </span>
                    </span>
                )
            })}
        </span>
    )
}

/** islandcn `IslandProgress`: the fill springs to each new value (response 0.97, damping 0.74). */
const FILL = physics.springConstants({ duration: 0.97, bounce: 1 - 0.74 })

export function IslandProgress({
    value,
    reset,
    clock,
}: {
    value: number
    /** Changes when the track changes: the fill lands at the new value at once. */
    reset: string | number
    clock?: Clock | undefined
}) {
    const { ref, follower } = useFollow(
        { p: value },
        {
            spring: FILL,
            clock: clockOf(clock),
            resolver: {
                p: (v: number) => ({
                    key: 'transform',
                    value: `scaleX(${Math.min(1, Math.max(0, v)).toFixed(4)})`,
                }),
            },
        }
    )
    const seen = useRef(reset)
    useCommitEffect(() => {
        if (seen.current === reset) void follower.set({ p: value })
        else {
            seen.current = reset
            follower.jump({ p: value })
        }
    }, [value, reset, follower])
    return (
        <span className="ani-island-bar" aria-hidden="true">
            <span ref={ref} className="ani-island-fill" />
        </span>
    )
}

export function formatTime(seconds: number): string {
    const s = Math.max(0, Math.floor(seconds))
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}
