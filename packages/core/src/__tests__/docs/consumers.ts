// P8 phase E (E-01): every published usage example has an actual runtime consumer, or is identified by
// its real role. `consumerOf` is the one partition the inventory test and the runtime suites share: a suite
// takes the fences whose consumer it is, so a fence cannot be in no suite.
import type { ExtractedFence } from './extractor'

export type Consumer =
    /** declarations (functions without bodies, interfaces, types): checked as ambient declarations */
    | 'listing'
    /** imports only core: the generic harness runs it on a faked frame loop */
    | 'core-run'
    /** a recipe suite loads the exact body (`loadFence`) */
    | 'recipe'
    /** a framework suite mounts the page's component with its own asserts (`loadSmokeFence`) */
    | 'smoke'
    /** a test other than the generic ones runs this very fence */
    | 'own-runner'
    /** a React component: mounted, every element exercised, unmounted (`react/.../docs_runtime.test.tsx`) */
    | 'react'
    /** a Solid component, compiled by Solid's compiler (`solid/.../docs_runtime.test.ts`) */
    | 'solid'
    /** a Vue single-file component (`vue/.../docs_runtime.test.ts`) */
    | 'vue'
    /** a Svelte component (`svelte/.../docs_runtime.test.ts`) */
    | 'svelte'
    /** a plain script: run against the public entries with the DOM its selectors name (`react/.../docs_runtime.test.tsx`) */
    | 'script'
    /** not an example of usage: its real role is named in `ROLES` */
    | 'role'

/**
 * A fence that is not an example of usage and is run by no one, with its real role (configuration, a command, a
 * historical diff). Shell commands, text output, CSS and diffs are not extracted at all; this lists any
 * TypeScript or SFC fence that would need the same treatment. It is empty: every such fence has a consumer.
 */
export const ROLES: readonly {
    page: string
    contains: string
    role: string
}[] = []

/** The fences a dedicated test runs as written, with that test. */
export const OWN_RUNNERS: readonly {
    page: string
    contains: string
    runner: string
}[] = [
    {
        page: 'packages/gesture/README.md',
        contains: 'new Finger(',
        runner: 'packages/gesture/src/__tests__/readme_recipes.test.ts',
    },
    {
        // a timer clock runs on real time: the page's generic runner freezes it
        page: 'packages/web/content/docs/core-api/engine.mdx',
        contains: 'frames: "timer"',
        runner: 'packages/core/src/motion/__tests__/outside_dom.test.ts',
    },
]

export function consumerOf(fence: ExtractedFence): Consumer {
    if (fence.signature) return 'listing'
    if (fence.execution) return fence.execution
    const own = OWN_RUNNERS.find(
        (o) => o.page === fence.filePath && fence.rawCode.includes(o.contains)
    )
    if (own) return 'own-runner'
    const role = ROLES.find(
        (r) => r.page === fence.filePath && fence.rawCode.includes(r.contains)
    )
    if (role) return 'role'
    if (fence.isCoreOnly) return 'core-run'
    if (fence.sourceLang === 'vue') return 'vue'
    if (fence.sourceLang === 'svelte') return 'svelte'
    const solid =
        /\/solid\//.test(fence.filePath) ||
        fence.rawCode.includes('@freestylejs/ani-solid')
    if (solid) return 'solid'
    if (
        fence.lang === 'tsx' ||
        fence.rawCode.includes("from 'react'") ||
        fence.rawCode.includes('from "react"') ||
        fence.rawCode.includes('@freestylejs/ani-react')
    )
        return 'react'
    return 'script'
}
