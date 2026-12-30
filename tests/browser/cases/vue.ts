import { createSSRApp } from 'vue'
import { hydrated } from './hydration.ts'
import { Box, type BoxProbe } from './vue_box.ts'

// What every framework does alike is in `motion_bindings.ts`.

export const pageOptions = { Hydrate: { ssr: true } }

/** A server-rendered card keeps its element and its style, and moves from there. */
export const Hydrate = (): Promise<void> =>
    hydrated((container) => {
        const probe: BoxProbe = {}
        const app = createSSRApp(Box, { probe })
        app.mount(container)
        return { probe, unmount: () => app.unmount() }
    })
