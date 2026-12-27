import { type AniValue, ani } from '@freestylejs/ani-core'
import { useAni } from '@freestylejs/ani-react'
import { createElement, useEffect } from 'react'

/** What the page reads back from the component. */
export interface BoxProbe {
    card?: AniValue<{ translateX: number; opacity: number }>
    mounted?: boolean
}

/** Also rendered to a string in Node, so it must render the same on both sides. */
export function Box({ probe }: { probe?: BoxProbe }) {
    const card = useAni(
        { translateX: 0, opacity: 0.5 },
        { transition: ani.curve({ duration: 0.2, ease: 'linear' }) }
    )
    useEffect(() => {
        if (!probe) return
        probe.card = card
        probe.mounted = true
    }, [probe, card])
    return createElement('div', { ref: card.ref, style: card.style })
}
