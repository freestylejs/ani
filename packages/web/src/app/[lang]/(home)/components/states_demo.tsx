'use client'

import { ani } from '@freestylejs/ani-core/next'
import { useAni } from '@freestylejs/ani-react/next'
import { useState } from 'react'
import { Button } from '@/components/ui/button'

const STATES = {
    idle: { opacity: 1, scale: 1, rotate: 0 },
    loading: ani.loop(
        ani.parallel([
            ani.to(
                ani.sequence([{ opacity: 0.5 }, { opacity: 0.25 }]),
                ani.curve({ duration: 0.5, ease: 'linear' })
            ),
            ani.to(
                ani.sequence([{ rotate: 5 }, { rotate: -7 }]),
                ani.spring({ duration: 0.5, bounce: 0.5 })
            ),
        ])
    ),
    success: ani.sequence([
        { opacity: 1, scale: 1.5, rotate: 0 },
        ani.delay(0.75),
        { scale: 1 },
    ]),
}

const TEXT = { idle: 'Submit', loading: 'Loading...', success: 'Success!' }
const LOOK = { idle: 'outline', loading: 'ghost', success: 'glow' } as const

export const StatesDemo = () => {
    const [state, setState] = useState<keyof typeof STATES>('idle')

    // It goes to the state's motion, from wherever it is.
    const button = useAni(
        { opacity: 0, scale: 0, rotate: 0 },
        {
            to: STATES[state],
            transition: ani.spring({ duration: 0.23, bounce: 0.5 }),
        }
    )

    const submit = () => {
        setState('loading')
        setTimeout(() => {
            setState('success')
            setTimeout(() => setState('idle'), 1500)
        }, 2000)
    }

    return (
        <div className="flex size-full items-center justify-center">
            <Button
                ref={button.ref}
                style={button.style}
                className="inline-flex cursor-pointer text-xl transition-none"
                onClick={submit}
                variant={LOOK[state]}
                disabled={state !== 'idle'}
            >
                {TEXT[state]}
            </Button>
        </div>
    )
}

export const statesCode = `
const STATES = {
    idle: { opacity: 1, scale: 1, rotate: 0 },
    loading: ani.loop(
        ani.parallel([
            ani.to(
                ani.sequence([{ opacity: 0.5 }, { opacity: 0.25 }]),
                ani.curve({ duration: 0.5, ease: 'linear' })
            ),
            ani.to(
                ani.sequence([{ rotate: 5 }, { rotate: -7 }]),
                ani.spring({ duration: 0.5, bounce: 0.5 })
            ),
        ])
    ),
    success: ani.sequence([
        { opacity: 1, scale: 1.5, rotate: 0 },
        ani.delay(0.75),
        { scale: 1 },
    ]),
}

const TEXT = { idle: 'Submit', loading: 'Loading...', success: 'Success!' }
const LOOK = { idle: 'outline', loading: 'ghost', success: 'glow' } as const

const StatesDemo = () => {
    const [state, setState] = useState<keyof typeof STATES>('idle')

    // It goes to the state's motion, from wherever it is.
    const button = useAni({ opacity: 1, scale: 1, rotate: 0 }, {
        to: STATES[state],
        transition: ani.spring({ duration: 0.23, bounce: 0.5 }),
    })

    return (
        <div className="flex size-full items-center justify-center">
            <Button
                ref={button.ref}
                style={button.style}
                className="cursor-pointer text-xl"
                onClick={() => setState('loading')}
                variant={LOOK[state]}
                disabled={state !== 'idle'}
            >
                {TEXT[state]}
            </Button>
        </div>
    )
}
`
