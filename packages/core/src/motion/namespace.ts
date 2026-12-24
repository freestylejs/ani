/** What stands behind `ani.`. A namespace of modules, so a bundler keeps only the names an app says. */
export { defaultClock as clock } from '~/loop'
export {
    delay,
    loop,
    parallel,
    sequence,
    set,
    stagger,
    to,
} from './grammar'
export { curve, spring } from './how'
export { keyframes } from './keyframes'
export { list } from './list'
export { browser } from './native'
export { color, length } from './text'
export { value } from './value'
