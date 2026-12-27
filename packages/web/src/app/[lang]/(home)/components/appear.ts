import { ani } from '@freestylejs/ani-core/next'

/** What a demo's element starts from. */
export const HIDDEN = { opacity: 0, scale: 0 }

/** How it comes in. */
export const APPEAR = ani.to(
    ani.sequence([
        { opacity: 0, scale: 0.75 },
        { opacity: 1, scale: 1 },
    ]),
    ani.spring({ duration: 0.5, bounce: 0.65 })
)
