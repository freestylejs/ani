'use client'

import { ani } from '@freestylejs/ani-core/next'
import { useAniList } from '@freestylejs/ani-react/next'
import { APPEAR, HIDDEN } from './appear'

const COUNT = 5

/** One dot's way: a step each second. */
const wander = ani.stagger(
    [
        { translateX: 20, translateY: -20 },
        { translateX: -20, translateY: 20 },
        { translateX: 0, translateY: 0 },
    ],
    1
)
const springy = ani.spring({ duration: 0.2, bounce: 0.78 })

export const StaggerDemo = () => {
    const dots = useAniList(
        { ...HIDDEN, translateX: 0, translateY: 0 },
        { count: COUNT, to: APPEAR, engine: ani.browser }
    )

    return (
        <div
            className="flex size-full items-center justify-center space-x-2"
            // each dot sets off a little after the one before
            onClick={() => dots.to(ani.stagger(wander, 0.05), springy)}
        >
            {Array.from({ length: COUNT }, (_, i) => (
                <div
                    key={i}
                    ref={dots.ref(i)}
                    style={dots.style(i)}
                    className="size-7 cursor-pointer rounded-full bg-green-500 transition-colors duration-200 hover:bg-green-400"
                />
            ))}
        </div>
    )
}

export const staggerCode = `
const COUNT = 5

/** One dot's way: a step each second. */
const wander = ani.stagger(
    [
        { translateX: 20, translateY: -20 },
        { translateX: -20, translateY: 20 },
        { translateX: 0, translateY: 0 },
    ],
    1
)
const springy = ani.spring({ duration: 0.2, bounce: 0.78 })

export const StaggerDemo = () => {
    const dots = useAniList(
        { translateX: 0, translateY: 0 },
        { count: COUNT, engine: ani.browser }
    )

    return (
        <div
            className="flex size-full items-center justify-center space-x-2"
            // each dot sets off a little after the one before
            onClick={() => dots.to(ani.stagger(wander, 0.05), springy)}
        >
            {Array.from({ length: COUNT }, (_, i) => (
                <div
                    key={i}
                    ref={dots.ref(i)}
                    style={dots.style(i)}
                    className="size-7 cursor-pointer rounded-full bg-green-500"
                />
            ))}
        </div>
    )
}
`
