/**
 * Ani 3, beside the API it replaces: one name to import, `ani`, and the types
 * of what it gives. The entry goes away when the package root takes it over.
 */
import type { AnimationClockInterface } from './loop'

export * from './motion'

/**
 * What `clock` takes. It is declared here because an entry with nothing of its
 * own is folded into the declarations of `ani.d.ts`, which then exports the
 * whole namespace once more, under a letter.
 */
export type Clock = AnimationClockInterface
