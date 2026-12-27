'use client'

import { ani } from '@freestylejs/ani-core/next'
import { useAni } from '@freestylejs/ani-react/next'
import { APPEAR, HIDDEN } from './appear'

const walk = ani.sequence([
    { translateX: 50, translateY: 0, rotate: 0, borderRadius: 10 },
    { translateX: 0, translateY: 50, rotate: -90, borderRadius: 15 },
    { translateX: -50, translateY: 0, rotate: 0, borderRadius: 25 },
    { translateX: 0, translateY: -50, rotate: 90, borderRadius: 15 },
    { translateX: 0, translateY: 0, rotate: 0, borderRadius: 30 },
])
const bouncy = ani.spring({ duration: 0.5, bounce: 0.32 })

export const SequenceDemo = () => {
    const box = useAni(
        {
            ...HIDDEN,
            translateX: 0,
            translateY: 0,
            rotate: 0,
            borderRadius: 10,
        },
        { to: APPEAR, engine: ani.browser }
    )

    return (
        <div className="flex size-full items-center justify-center">
            <div
                ref={box.ref}
                style={box.style}
                className="size-16 cursor-pointer bg-blue-500 transition-colors duration-200 hover:bg-blue-400"
                onClick={() => box.to(ani.loop(walk), bouncy)}
            />
        </div>
    )
}

export const sequenceCode = `
const walk = ani.sequence([
    { translateX: 50, translateY: 0, rotate: 0, borderRadius: 10 },
    { translateX: 0, translateY: 50, rotate: -90, borderRadius: 15 },
    { translateX: -50, translateY: 0, rotate: 0, borderRadius: 25 },
    { translateX: 0, translateY: -50, rotate: 90, borderRadius: 15 },
    { translateX: 0, translateY: 0, rotate: 0, borderRadius: 30 },
])
const bouncy = ani.spring({ duration: 0.5, bounce: 0.32 })

const SequenceDemo = () => {
    const box = useAni(
        { translateX: 0, translateY: 0, rotate: 0, borderRadius: 10 },
        { engine: ani.browser }
    )

    return (
        <div className="flex size-full items-center justify-center">
            <div
                ref={box.ref}
                style={box.style}
                className="size-16"
                onClick={() => box.to(ani.loop(walk), bouncy)}
            />
        </div>
    )
}
`
