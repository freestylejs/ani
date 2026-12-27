declare const __ANI_DEV__: boolean

/**
 * Whether this code is a development build.
 *
 * `true` when the sources run directly (tests, docs) and in the
 * `development` export (`dist/dev`); the production build replaces
 * `__ANI_DEV__` with `false`, so every `DEV ? text : ''` branch and every
 * `if (DEV)` block of dev-only text is removed from the bundle, exactly as in
 * `@freestylejs/ani-core`. Read here, not from core: core is a peer package,
 * so its flag cannot fold the text away in this package's own bundle.
 */
export const DEV: boolean =
    typeof __ANI_DEV__ === 'undefined' ? true : __ANI_DEV__
