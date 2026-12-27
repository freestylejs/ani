/**
 * What a framework's adapter of `@freestylejs/ani-layout` needs beside the
 * framework: when boxes are read, who owns an element, and which children
 * enter and leave. The React and the Solid adapter bundle it, so both move
 * the same way because they run the same code.
 */
export { layoutDrive } from './drive'
export { namespaceOf, OwnedScope, warnNested } from './group'
export { Participant } from './participant'
export { presenceClock } from './phase_clock'
export {
    type AnyPresenceOptions,
    PresenceBinding,
    type PresenceContextValue,
    type PresenceEngine,
    popStyle,
} from './presence_binding'
export {
    PresenceList,
    type PresenceMode,
    type PresencePairs,
} from './presence_list'
export {
    existingScope,
    existingScopes,
    hasDOM,
    type LayoutContextValue,
    type LayoutScope,
    mergeMotion,
    scopeOf,
} from './scopes'
