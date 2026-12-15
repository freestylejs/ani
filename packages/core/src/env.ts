declare const __ANI_DEV__: boolean

// Absent when the sources run directly (tests, docs): default to development.
// Both builds replace `__ANI_DEV__` at build time, so this guard vanishes.
// Core sources read the replaced flag directly, so each long message folds
// away in its own module. Every other package reads a flag of its own build
// (its `env.ts`): a flag read from core, a peer package, cannot fold the text
// away in that package's bundle.
if (typeof __ANI_DEV__ === 'undefined') {
    ;(globalThis as { __ANI_DEV__?: boolean }).__ANI_DEV__ = true
}
