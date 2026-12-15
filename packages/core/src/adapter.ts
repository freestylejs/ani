/**
 * `@freestylejs/ani-core/adapter`: what Ani's own sibling packages (layout, the
 * framework adapters) need from core and an application does not. It is not
 * application API and is stable only within one release of the version group
 * (core `ARCHITECTURE.md` C-1.2, C-10.1). The product API is the root entry.
 */

export { normalizeRepeatCount, toIterationCount } from './ani/core'
export type { TimelineControllerHooks } from './binding'
export { createTimelineController } from './binding'
export { devKey, devWarn, noteOwnedWrite, ownedWritesOf } from './dev'
export { DEV } from './env'
export { createAniError } from './error'
export { sharedSpring } from './physics/registry'
export { createStyleSheet } from './style'
