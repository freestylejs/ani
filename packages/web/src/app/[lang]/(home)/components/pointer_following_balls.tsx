'use client'

import { ani } from '@freestylejs/ani-core/next'
import { useAniList } from '@freestylejs/ani-react/next'
import type { PointerEvent } from 'react'
import { cn } from '@/lib/utils'

const BALL_SIZE = 25
const COLORS = ['#4285F4', '#DB4437', '#F4B400', '#0F9D58', '#4285F4']

const follow = ani.spring({ duration: 0.89, bounce: 0.58 })
const press = ani.spring({ duration: 0.63, bounce: 0.25 })

export const PointerFollowingBalls = ({
    ballCount,
    className,
}: {
    ballCount: number
    className?: string
}) => {
    const balls = useAniList(
        { translateX: 0, translateY: 0, scale: 1 },
        { count: ballCount }
    )

    // Springs keep their speed: each move only says where they go now.
    const gather = (event: PointerEvent<HTMLDivElement>) => {
        const area = event.currentTarget.getBoundingClientRect()
        const x = event.clientX - area.left
        const y = event.clientY - area.top
        const columns = Math.ceil(Math.sqrt(ballCount))
        const spacing = BALL_SIZE * 1.25
        const offset = ((columns - 1) * spacing) / 2

        balls.to(
            (i) => ({
                translateX: x + (i % columns) * spacing - offset,
                translateY: y + Math.floor(i / columns) * spacing - offset,
                scale: ani.to(1, press),
            }),
            follow
        )
    }

    return (
        <div
            onPointerMove={gather}
            onPointerDown={() => balls.to({ scale: 0.5 }, press)}
            className={cn(
                className,
                'glass-3 group relative h-full min-h-52 w-full cursor-pointer rounded-xl border border-transparent border-dashed transition-colors duration-200 hover:border-zinc-200 hover:bg-zinc-50 dark:hover:border-zinc-800 hover:dark:bg-transparent'
            )}
        >
            <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 text-center text-gray-500 opacity-100 transition-opacity duration-300 group-hover:opacity-50 dark:text-gray-400">
                <p className="font-semibold text-lg">Move your mouse</p>
                <p>The balls will follow you.</p>
            </div>

            {Array.from({ length: ballCount }, (_, i) => (
                <div
                    key={i}
                    ref={balls.ref(i)}
                    className="absolute rounded-full"
                    style={{
                        ...balls.style(i),
                        width: BALL_SIZE,
                        height: BALL_SIZE,
                        backgroundColor: COLORS[i % COLORS.length],
                        left: -BALL_SIZE / 2,
                        top: -BALL_SIZE / 2,
                    }}
                />
            ))}
        </div>
    )
}

export const pointerFollowingCode = `
const follow = ani.spring({ duration: 0.89, bounce: 0.58 })
const press = ani.spring({ duration: 0.63, bounce: 0.25 })

export const PointerFollowingBalls = ({ ballCount }: { ballCount: number }) => {
    const balls = useAniList(
        { translateX: 0, translateY: 0, scale: 1 },
        { count: ballCount }
    )

    // Springs keep their speed: each move only says where they go now.
    const gather = (event: PointerEvent<HTMLDivElement>) => {
        const area = event.currentTarget.getBoundingClientRect()
        const x = event.clientX - area.left
        const y = event.clientY - area.top
        const columns = Math.ceil(Math.sqrt(ballCount))
        const spacing = BALL_SIZE * 1.25
        const offset = ((columns - 1) * spacing) / 2

        balls.to(
            (i) => ({
                translateX: x + (i % columns) * spacing - offset,
                translateY: y + Math.floor(i / columns) * spacing - offset,
                scale: ani.to(1, press),
            }),
            follow
        )
    }

    return (
        <div
            onPointerMove={gather}
            onPointerDown={() => balls.to({ scale: 0.5 }, press)}
        >
            {Array.from({ length: ballCount }, (_, i) => (
                <div
                    key={i}
                    ref={balls.ref(i)}
                    className="absolute rounded-full"
                    style={{
                        ...balls.style(i),
                        width: BALL_SIZE,
                        height: BALL_SIZE,
                        backgroundColor: COLORS[i % COLORS.length],
                        left: -BALL_SIZE / 2,
                        top: -BALL_SIZE / 2,
                    }}
                />
            ))}
        </div>
    )
}
`
