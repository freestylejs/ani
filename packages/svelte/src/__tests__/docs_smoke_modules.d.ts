// The files of the Svelte package that the Svelte smoke test imports by path, so that its compiled
// components and its `svelte` mock share one runtime instance (see docs_smoke.test.ts).
declare module '*/svelte/src/index-client.js' {
    const module: typeof import('svelte')
    export = module
}
declare module '*/svelte/src/store/index-client.js' {
    const module: typeof import('svelte/store')
    export = module
}
declare module '*/svelte/src/internal/client/index.js' {
    const module: typeof import('svelte/internal/client')
    export = module
}
declare module '*/svelte/src/internal/flags/legacy.js' {
    const module: Record<string, unknown>
    export = module
}
