declare const __ANI_DEV__: boolean

/**
 * Whether this code is a development build (G-8.1).
 *
 * `true` when the sources run directly (tests, docs) and in the `development`
 * export (`dist/dev`); the production build replaces `__ANI_DEV__` with
 * `false`, so every `DEV ? text : null` expression and every `if (DEV)` block
 * is removed from the bundle. Read here, not from core: this package imports
 * no other Ani package (G-1.2).
 */
export const DEV: boolean =
    typeof __ANI_DEV__ === 'undefined' ? true : __ANI_DEV__
