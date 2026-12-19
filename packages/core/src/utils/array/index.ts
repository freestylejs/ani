/*
 * Plain arrays that stand in for a typed array, a `Set` or a `Map` must not
 * reach `Array.prototype` or `Object.prototype` where the structure they
 * replace did not: user code may define a property there for an index
 * (`Object.defineProperty(Object.prototype, '0', { get, set })`). Reading a
 * hole or an index past the end reads it, and assigning an index the array
 * does not hold (`push` included) calls its setter or fails on a getter
 * alone. These arrays are therefore only read below their length, never
 * have holes once filled (an array made at its size is filled at once),
 * and gain elements only by being defined (`defineAt`).
 */

const define = Object.defineProperty
const ArrayOf = Array
const hasOwn = Object.hasOwn
const prototypeOf = Object.getPrototypeOf
const ARRAY_PROTOTYPE = Array.prototype
export const OBJECT_PROTOTYPE = Object.prototype

/**
 * The descriptor `defineAt` defines with: without a prototype, since
 * `defineProperty` reads its fields (an inherited `get` would make it an
 * accessor's). Holds a value only during a call, which runs no user code.
 */
const ELEMENT = /*@__PURE__*/ elementDescriptor()

function elementDescriptor(): PropertyDescriptor {
    const descriptor = Object.create(null) as PropertyDescriptor
    descriptor.writable = true
    descriptor.enumerable = true
    descriptor.configurable = true
    return descriptor
}

/**
 * `Object.prototype.__lookupGetter__`, bound at load: `getterOf(o, key)` is
 * the getter of `o`'s own accessor `key`, `undefined` for a data property,
 * running neither. Only called where `o` holds `key` itself (an inherited
 * one is looked for up the prototype chain, which may hold a proxy).
 */
export const getterOf = /*@__PURE__*/ lookupGetter()

function lookupGetter(): (o: object, key: string) => unknown {
    return Function.prototype.call.bind(
        (
            Object.prototype as unknown as {
                __lookupGetter__(this: object, key: string): unknown
            }
        ).__lookupGetter__
    ) as unknown as (o: object, key: string) => unknown
}

/**
 * Defines `value` at `index` of `array` (an index the array holds or its
 * length), as `push` and an array literal define an element but without an
 * assignment: no setter `Array.prototype` or `Object.prototype` holds for
 * the index runs, and nothing else of either is read (`concat` reads
 * `constructor` and `Symbol.isConcatSpreadable`).
 */
export function defineAt<T>(array: T[], index: number, value: T): void {
    if (storesAsDefines(array, index)) {
        array[index] = value
        return
    }
    ELEMENT.value = value
    define(array, index, ELEMENT)
    ELEMENT.value = undefined
}

const isExtensible = Object.isExtensible

/**
 * Whether `array[index] = value` defines exactly what `defineAt` defines:
 * the array (an ordinary extensible array of this realm, never a proxy:
 * the callers' own) does not hold `index`, so the assignment looks for a
 * setter up its prototype chain and, finding none, defines a writable,
 * enumerable, configurable data element on the array (OrdinarySet), the
 * descriptor `defineAt` passes. No setter can be there: the chain is
 * `Array.prototype` then `Object.prototype` (whose prototype is null), the
 * former holds no array index (an array's every index is below its
 * `length`, which is 0) and the latter not this one. Runs no user code: it
 * reads only ordinary objects' own properties and `Array.prototype`'s
 * `length`, a data property. Some 30 times cheaper than the definition.
 */
function storesAsDefines(array: unknown[], index: number): boolean {
    return (
        prototypeOf(array) === ARRAY_PROTOTYPE &&
        prototypeOf(ARRAY_PROTOTYPE) === OBJECT_PROTOTYPE &&
        (ARRAY_PROTOTYPE as unknown[]).length === 0 &&
        isExtensible(array) &&
        !hasOwn(array, index) &&
        !hasOwn(OBJECT_PROTOTYPE, index)
    )
}

/**
 * `length` numbers, each `value`, its store of that exact size: each
 * element defined (`defineAt`) as `-0`, a double, so the array holds
 * doubles from the start, then `value` assigned over it (an own element
 * now). An engine may canonicalize a NaN it stores while it changes an
 * array's kind of element, so no number stored later meets such a change.
 * For numbers only: V8 lets the arrays of one allocation site share the
 * most general kind of element any of them took, and an array of other
 * values made here would box every number held in the others.
 */
export function filledArray(length: number, value: number): number[] {
    const array: number[] = new ArrayOf(length)
    // defined, never stored, whatever `defineAt` would do: a store here
    // feeds this allocation site's element kind back to every array it
    // makes, and a moving binding's frame then boxed a double (measured by
    // the frame allocation test)
    for (let i = 0; i < length; i++) {
        ELEMENT.value = -0
        define(array, i, ELEMENT)
        ELEMENT.value = undefined
    }
    for (let i = 0; i < length; i++) array[i] = value
    return array
}

/** Appends `value` to `list`, as `push` does but by `defineAt`. */
export function appendOwn<T>(list: T[], value: T): void {
    defineAt(list, list.length, value)
}

/**
 * Whether an array holds no element at `index` would reach a property of
 * `Array.prototype` or of `Object.prototype` there, through a read or an
 * assignment. Looks only at own properties of the two, which are ordinary
 * objects, so nothing runs: no getter or setter, and no proxy trap. A chain
 * with anything else between them (a proxy put there by user code is met
 * by every read and assignment past an array's elements) answers `true`,
 * so the caller takes the form that meets it where base's did.
 */
export function inheritsIndex(index: number | string): boolean {
    if (windowDepth > 0 && typeof index === 'number' && index >= -1) {
        if (index <= MEMO_LAST) {
            const k = index + 1
            if (memoAt[k] === windowEpoch) return memoValue[k]!
            const found = lookIndex(index === -1 ? MINUS_ONE : index)
            memoAt[k] = windowEpoch
            memoValue[k] = found
            return found
        }
    }
    return lookIndex(index === -1 ? MINUS_ONE : index)
}

/** `-1` as the property key it converts to, made once. */
const MINUS_ONE = '-1'

function lookIndex(index: number | string): boolean {
    return (
        prototypeOf(ARRAY_PROTOTYPE) !== OBJECT_PROTOTYPE ||
        hasOwn(ARRAY_PROTOTYPE, index) ||
        hasOwn(OBJECT_PROTOTYPE, index)
    )
}

/*
 * A guard window: a stretch of engine code that the caller has shown runs no
 * user code (every object it reads is the engine's own or was checked to
 * hold plain data, every method it calls is this package's). Nothing can
 * change `Array.prototype`, `Object.prototype` or a checked object inside
 * it, so a guard asked twice in one window answers the same: the first
 * answer is kept for the rest of the window (`windowEpoch` tells windows
 * apart). Opened and closed in `try`/`finally` by its caller.
 */
let windowDepth = 0
let windowEpoch = 0
/** Indices -1 .. MEMO_LAST are kept, at `index + 1`. */
const MEMO_LAST = 6
/** Slots for indices -1 .. MEMO_LAST (a literal: a bundler drops an unused call only on plain arguments, C-1.4). */
const MEMO_SLOTS = 8
const memoAt: number[] = /*@__PURE__*/ filledArray(MEMO_SLOTS, -1)
const memoValue: boolean[] = [
    false,
    false,
    false,
    false,
    false,
    false,
    false,
    false,
]

/**
 * Opens a guard window (see above). With `carry`, the window continues the
 * last one's epoch, so the answers kept there stand: the caller has shown
 * that no user code ran since that window was opened (a quiet turn, below).
 */
export function openGuardWindow(carry = false): void {
    windowDepth++
    if (!carry) windowEpoch++
}

/** Closes the window `openGuardWindow` opened. */
export function closeGuardWindow(): void {
    windowDepth--
}

/** The current window's epoch, or -1 outside a window. */
export function guardEpoch(): number {
    return windowDepth > 0 ? windowEpoch : -1
}

/** The epoch of the last window opened, inside a window or not. */
export function lastGuardEpoch(): number {
    return windowEpoch
}

/**
 * Whether storing indices `[0, length)` of a fresh array of this realm
 * defines them (no setter on its prototype chain): see `storesAsDefines`.
 */
export function storesDefine(length: number): boolean {
    if (
        prototypeOf(ARRAY_PROTOTYPE) !== OBJECT_PROTOTYPE ||
        (ARRAY_PROTOTYPE as unknown[]).length !== 0
    )
        return false
    for (let i = 0; i < length; i++)
        if (hasOwn(OBJECT_PROTOTYPE, i)) return false
    return true
}
