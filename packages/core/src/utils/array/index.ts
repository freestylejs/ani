/** `length` doubles, each `value` (`-0` first, so the array holds unboxed doubles from the start). */
export function filledArray(length: number, value: number): number[] {
    const array: number[] = new Array(length)
    for (let i = 0; i < length; i++) array[i] = -0
    for (let i = 0; i < length; i++) array[i] = value
    return array
}
