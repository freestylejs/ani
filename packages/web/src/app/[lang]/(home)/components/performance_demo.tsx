'use client'

import { ani } from '@freestylejs/ani-core'
import { useAni } from '@freestylejs/ani-react'
import Link from 'fumadocs-core/link'
import { Loader } from 'lucide-react'
import { useEffect, useRef } from 'react'

const STRESS_DURATION = 1000 // ms to block thread

const START = { translateX: 0, rotate: 0, scale: 1 }

/** To the end of the track and back, for ever. */
const shuttle = (track: number) =>
    ani.to(
        ani.loop(
            ani.sequence([
                { translateX: track, rotate: 180, scale: 1.5 },
                START,
            ])
        ),
        ani.curve({ duration: 1, ease: 'linear' })
    )

export const performanceCode = `
const START = { translateX: 0, rotate: 0, scale: 1 }

/** To the end of the track and back, for ever. */
const shuttle = (track: number) =>
    ani.to(
        ani.loop(
            ani.sequence([
                { translateX: track, rotate: 180, scale: 1.5 },
                START,
            ])
        ),
        ani.curve({ duration: 1, ease: 'linear' })
    )

// 1. Every frame, by JavaScript (main thread)
const frames = useAni(START, { engine: ani.frames })
// 2. The same definition, by the browser (compositor thread)
const native = useAni(START, { engine: ani.browser })

useEffect(() => {
    frames.to(shuttle(200))
    native.to(shuttle(200))
}, [frames, native])

return (
    <>
        <div ref={frames.ref} style={frames.style} />
        <div ref={native.ref} style={native.style} />
    </>
)
`

export function PerformanceDemo() {
    const track = useRef<HTMLDivElement>(null)

    // 1. Every frame, by JavaScript (main thread)
    const frames = useAni(START, { engine: ani.frames })
    // 2. The same definition, by the browser (compositor thread)
    const native = useAni(START, { engine: ani.browser })

    useEffect(() => {
        const start = () => {
            if (!track.current) return
            const motion = shuttle(track.current.offsetWidth)
            for (const box of [frames, native]) {
                box.set(START)
                box.to(motion)
            }
        }
        start()
        window.addEventListener('resize', start)
        return () => window.removeEventListener('resize', start)
    }, [frames, native])

    const blockMainThread = () => {
        const start = performance.now()
        while (performance.now() - start < STRESS_DURATION) {
            //
        }
    }

    return (
        <div className="flex size-full flex-col items-center justify-center gap-8 p-4">
            <div ref={track} className="w-full max-w-md space-y-6">
                {/* JS Track */}
                <div className="space-y-2">
                    <div className="flex items-center justify-between font-medium text-muted-foreground text-xs uppercase tracking-wider">
                        <span>JS Engine (Main Thread)</span>
                        <span className="text-red-500/80">Janky</span>
                    </div>
                    <div className="relative h-3 w-full rounded-full bg-secondary/30">
                        <div
                            ref={frames.ref}
                            style={frames.style}
                            className="absolute -top-2.5 size-8 rounded-lg bg-linear-to-br from-red-500 to-pink-600 shadow-lg dark:from-red-500 dark:to-pink-600"
                        />
                    </div>
                </div>

                {/* WAAPI Track */}
                <div className="space-y-2">
                    <div className="flex items-center justify-between font-medium text-muted-foreground text-xs uppercase tracking-wider">
                        <span>
                            <Link
                                href="/en/docs/core-api/browser"
                                className="transition-colors hover:text-primary hover:underline"
                            >
                                WAAPI (Native Compositor) ↗
                            </Link>
                        </span>
                        <span className="text-green-500/80">Smooth</span>
                    </div>
                    <div className="relative h-3 w-full rounded-full bg-secondary/30">
                        <div
                            ref={native.ref}
                            style={native.style}
                            className="absolute -top-2.5 size-8 rounded-lg bg-linear-to-br from-green-500 to-emerald-600 shadow-lg dark:from-green-500 dark:to-emerald-600"
                        />
                    </div>
                </div>
            </div>

            <button
                onClick={() => {
                    blockMainThread()
                }}
                className={`group relative flex items-center gap-2 rounded-lg border-transparent px-6 py-3 font-semibold text-sm shadow-lg ring-2 ring-zinc-500 transition-all hover:scale-105 hover:shadow-xl active:scale-95 ${'bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700'}`}
            >
                <Loader className="size-4 animate-spin" />
                <span>Freezing UI...</span>
            </button>
        </div>
    )
}
