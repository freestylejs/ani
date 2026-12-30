/**
 * `@freestylejs/ani-core/adapter`: what Ani's own sibling packages (layout, the
 * framework adapters) need from core and an application does not. It is not
 * application API and is stable only within one release of the version group
 * (core `ARCHITECTURE.md` C-1.2, C-10.1). The product API is the root entry.
 */

export { devKey, devWarn, noteOwnedWrite, ownedWritesOf } from './dev'
export { createAniError } from './error'
export { endOf } from './motion/end'
export {
    type Asked,
    type ComponentLink,
    styleOf,
} from './motion/link'
export {
    askItems,
    behind,
    drawnAgain,
    Link,
    ListLink,
    styled,
    styleNow,
    watchLooks,
} from './motion/link_face'
export type { Drawing } from './motion/look'
export { same } from './motion/node'
export type { Drawable, OnlyStyles } from './motion/styles'
export { layoutWay } from './motion/timing'
export type {
    Draw,
    Draws,
    Initial,
    ListOn,
    Shown,
    Shows,
    ValueOn,
    ValuesOf,
} from './motion/types'
export type { SettleTolerance, Spring, SpringOptions } from './physics'
export { physics } from './physics'
export {
    dampingGap,
    MAX_SETTLE,
    SETTLE_POSITION,
    SETTLE_SPEED,
} from './physics/regime'
export { sharedSpring } from './physics/registry'
export { decimal } from './style/decimal'
export { sheetOf } from './style/keys'
export {
    BezierTimingFunction,
    LinearTimingFunction,
    TimingFunction,
    timing,
} from './timing'
