import { readFileSync, writeFileSync } from 'node:fs'
import { brotliCompressSync, brotliDecompressSync } from 'node:zlib'
import type { Trace } from './motion_traces'

/**
 * How the beds moved before they were on `ani.value`: what their engines of
 * 97b6f204, which drew every number of a frame by hand from spring channels,
 * wrote in the scripted interactions, every declaration of every element in
 * every frame at 120 Hz. A change that means to move otherwise records it
 * anew: `MOTION_GOLDEN=write` with `motion_parity.test.ts`.
 */
const PATH = './fixtures/motion_golden.json.br'
const FILE = new URL(PATH, import.meta.url)
/** A run of frames that show the same: the text, and how many. */
export type Runs = (string | number)[]
export type Golden = Record<string, Record<string, Runs>>

const NUMBER = /-?\d+(?:\.\d+)?(?:e[-+]?\d+)?/g
/** Numbers that are written as they are, unrounded, hold here what can be seen. */
const DIGITS = 4

/** The neck between two circles on one centre is a line there and back: nothing. */
function drawn(key: string, text: string): string {
    if (key !== 'neck@d') return text
    const xs = [...text.matchAll(/(-?[\d.]+) -?[\d.]+/g)].map((m) => m[1])
    return new Set(xs).size === 1 ? '' : text
}

const rounded = (text: string) =>
    text.replace(NUMBER, (number) =>
        (number.split('.')[1]?.length ?? 0) > DIGITS || number.includes('e')
            ? String(Number(Number(number).toFixed(DIGITS)))
            : number
    )

export function pack(trace: Trace): Record<string, Runs> {
    return Object.fromEntries(
        Object.entries(trace).map(([key, line]) => {
            const runs: Runs = []
            for (const text of line) {
                const shown = rounded(drawn(key, text))
                if (runs.at(-2) === shown)
                    runs[runs.length - 1] = Number(runs.at(-1)) + 1
                else runs.push(shown, 1)
            }
            return [key, runs]
        })
    )
}

export function unpack(runs: Runs): string[] {
    const line: string[] = []
    for (let i = 0; i < runs.length; i += 2)
        for (let n = 0; n < Number(runs[i + 1]); n++) line.push(String(runs[i]))
    return line
}

export const readGolden = (): Golden =>
    JSON.parse(brotliDecompressSync(readFileSync(FILE)).toString())
export const writeGolden = (golden: Golden) =>
    writeFileSync(FILE, brotliCompressSync(JSON.stringify(golden)))

/** How far two numbers are apart, in units of the last digit either is written with. */
function digitsApart(a: string, b: string): number {
    const digits = Math.max(
        a.split('.')[1]?.length ?? 0,
        b.split('.')[1]?.length ?? 0
    )
    return Math.abs(Number(a) - Number(b)) * 10 ** digits
}

/** How far two texts are apart: 0 the same, else in last digits; never where their words differ. */
export function apart(was: string, text: string): number {
    if (was === text) return 0
    if (was.replace(NUMBER, '#') !== text.replace(NUMBER, '#')) return Infinity
    const now = text.match(NUMBER) ?? []
    return Math.max(
        ...(was.match(NUMBER) ?? []).map((n, i) => digitsApart(n, now[i]!))
    )
}

/**
 * Every text of every frame that is not what it was. `beneath`: what an
 * element shows of a style it wears none of.
 */
export function compare(
    was: Record<string, Runs>,
    now: Record<string, Runs>,
    beneath: Readonly<Record<string, string>> = {}
) {
    let values = 0
    const off: { line: string; apart: number }[] = []
    // a style that is never written shows nothing, and so does an empty one
    const shows = (runs?: Runs) =>
        runs?.some(
            (text) => typeof text === 'string' && !/^(\(gone\))?$/.test(text)
        )
    for (const key of new Set([...Object.keys(was), ...Object.keys(now)])) {
        if (!shows(was[key]) && !shows(now[key])) continue
        const before = unpack(was[key] ?? [])
        const after = unpack(now[key] ?? [])
        for (let i = 0; i < Math.max(before.length, after.length); i++) {
            values++
            const none = beneath[key.split('.')[1]!] ?? ''
            const [a, b] = [before[i] || none, after[i] || none]
            if (a !== b)
                off.push({
                    line: `${key} in frame ${i}: ${a} → ${b}`,
                    apart: apart(a, b),
                })
        }
    }
    return { values, off }
}
