'use client'

import { ani } from '@freestylejs/ani-core/next'
import { useAni } from '@freestylejs/ani-react/next'
import { APPEAR, HIDDEN } from './appear'

const pulse = ani.to(
    ani.sequence([
        { scale: 1.5, opacity: 0.5 },
        { scale: 1, opacity: 1 },
    ]),
    ani.spring({ duration: 0.3, bounce: 0.5 })
)

const knock = ani.sequence([
    { rotate: -15, scale: 1.1 },
    ani.loop(pulse, 3),
    ani.delay(0.5),
    { rotate: 0, scale: 1 },
])

export const LoopDelayDemo = () => {
    const box = useAni(
        { ...HIDDEN, rotate: 0 },
        {
            to: APPEAR,
            transition: ani.spring({ duration: 0.3, bounce: 0.58 }),
            engine: ani.browser,
        }
    )

    return (
        <div className="flex size-full items-center justify-center">
            <div
                ref={box.ref}
                style={box.style}
                className="flex size-16 cursor-pointer items-center justify-center rounded-lg bg-purple-500 transition-colors duration-200 hover:bg-purple-400"
                onClick={() => box.to(knock)}
            />
        </div>
    )
}

export const loopDelayDemoCodeString = `
const pulse = ani.to(
    ani.sequence([
        { scale: 1.5, opacity: 0.5 },
        { scale: 1, opacity: 1 },
    ]),
    ani.spring({ duration: 0.3, bounce: 0.5 })
)

const knock = ani.sequence([
    { rotate: -15, scale: 1.1 },
    ani.loop(pulse, 3),
    ani.delay(0.5),
    { rotate: 0, scale: 1 },
])

const LoopDelayDemo = () => {
    const box = useAni(
        { opacity: 1, scale: 1, rotate: 0 },
        {
            transition: ani.spring({ duration: 0.3, bounce: 0.58 }),
            engine: ani.browser,
        }
    )

    return (
        <div className="flex size-full items-center justify-center">
            <div
                ref={box.ref}
                style={box.style}
                className="size-16 rounded-lg bg-purple-500"
                onClick={() => box.to(knock)}
            />
        </div>
    )
}
`
