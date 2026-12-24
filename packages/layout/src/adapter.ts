/**
 * `@freestylejs/ani-layout/adapter`: what a framework adapter needs from layout
 * and an application does not (ARCHITECTURE.md §7.1, §7.4). It is not
 * application API and is stable only within one release of the version group.
 */
export { ExitWatchdog, resolveMaxExit } from './exit_watchdog'
export { hasDOM } from './feature'
export {
    mergeMotion as mergeLayoutMotion,
    sameLayoutMotion,
    validateMotion,
    validateMotionLayers,
} from './motion'
export { enteringStyle } from './presence_next'
export { reconcilePresence, settlePresence } from './presence_state'
export { motioned as layoutMotioned } from './transition'
