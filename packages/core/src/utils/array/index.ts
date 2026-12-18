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
const OBJECT_PROTOTYPE = Object.prototype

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
    ELEMENT.value = value
    define(array, index, ELEMENT)
    ELEMENT.value = undefined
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
    for (let i = 0; i < length; i++) defineAt(array, i, -0)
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
    return (
        prototypeOf(ARRAY_PROTOTYPE) !== OBJECT_PROTOTYPE ||
        hasOwn(ARRAY_PROTOTYPE, index) ||
        hasOwn(OBJECT_PROTOTYPE, index)
    )
}
