'use client'

import { ani } from '@freestylejs/ani-core/next'
import { useAni } from '@freestylejs/ani-react/next'
import type { PointerEvent } from 'react'
import { APPEAR, HIDDEN } from './appear'

export const DynamicDemo = () => {
    const box = useAni(
        { ...HIDDEN, translateX: 0, translateY: 0 },
        {
            to: APPEAR,
            transition: ani.spring({ duration: 0.32, bounce: 0.29 }),
            engine: ani.browser,
        }
    )

    const move = (event: PointerEvent<HTMLDivElement>) => {
        const area = event.currentTarget.getBoundingClientRect()
        box.to({
            translateX: event.clientX - area.left - 32,
            translateY: event.clientY - area.top - 32,
        })
    }

    return (
        <div
            onPointerDown={move}
            className="glass-3 group relative h-full min-h-52 w-full cursor-pointer rounded-xl border border-transparent border-dashed transition-colors duration-200 hover:border-zinc-200 hover:bg-zinc-50 dark:hover:border-zinc-800 hover:dark:bg-transparent"
        >
            <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 text-center text-gray-500 opacity-100 transition-opacity duration-300 group-hover:opacity-50 dark:text-gray-400">
                <p className="font-semibold text-lg">Click anywhere</p>
                <p>Move to new dynamic keyframe.</p>
            </div>

            <div
                ref={box.ref}
                style={box.style}
                className="absolute h-16 w-16 cursor-auto rounded-lg border-2 border-pink-300 bg-pink-500"
            />
        </div>
    )
}

export const dynamicCode = `
export const DynamicDemo = () => {
    const box = useAni(
        { translateX: 0, translateY: 0 },
        {
            transition: ani.spring({ duration: 0.32, bounce: 0.29 }),
            engine: ani.browser,
        }
    )

    const move = (event: PointerEvent<HTMLDivElement>) => {
        const area = event.currentTarget.getBoundingClientRect()
        box.to({
            translateX: event.clientX - area.left - 32,
            translateY: event.clientY - area.top - 32,
        })
    }

    return (
        <div
            onPointerDown={move}
            className="relative h-full min-h-52 w-full cursor-pointer"
        >
            <div
                ref={box.ref}
                style={box.style}
                className="absolute h-16 w-16"
            />
        </div>
    )
}
`
