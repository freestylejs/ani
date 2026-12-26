/**
 * The text of a number, digit for digit what `String(n)` says. A frame writes
 * a few of them an element, and three digits at a time from a table take
 * about two thirds of the time.
 */

const blank = (): string[] => new Array<string>(1000).fill('')

// three digits after a point, each worked out when first met: '120', and '12'
const PADDED = /*@__PURE__*/ blank()
const SHORT = /*@__PURE__*/ blank()

const padded = (i: number): string =>
    PADDED[i] || (PADDED[i] = String(i + 1000).slice(1))
const short = (i: number): string =>
    SHORT[i] || (SHORT[i] = padded(i).replace(/0+$/, ''))

/** `String(n)` of a number of at most six decimals. */
export function decimal(n: number): string {
    const whole = n | 0
    if (whole === n || !(n < 1e6 && n > -1e6)) return `${n}`
    // the fraction, in millionths
    const part = Math.round(Math.abs(n - whole) * 1e6)
    const high = (part / 1e3) | 0
    const low = part - high * 1e3
    return `${whole === 0 && n < 0 ? '-0' : whole}.${
        low === 0 ? short(high) : padded(high) + short(low)
    }`
}
