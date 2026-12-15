/**
 * Measures the young-generation bytes a call allocates, for the C-4.5 tests
 * ("allocates no object, apart from the numbers the compiler may box").
 *
 * Method: a window of calls opens right after a forced full collection and
 * reads the young generation's used size before and after; an empty window
 * opened the same way is subtracted. Two things can corrupt one window:
 * optimization landing during it (V8 tiers up concurrently, so the same code
 * allocates more before it is optimized), and a scavenge during it (which
 * frees what the window allocated, so it reads low). Both make the windows of
 * one cycle disagree; a cycle counts only when its windows agree, and the
 * least agreeing cycle after warming is the reading. A reading is therefore
 * one steady state of the optimized code, whatever ran before it in the
 * process.
 */
import { getHeapSpaceStatistics, setFlagsFromString } from 'node:v8'
import { runInNewContext } from 'node:vm'

setFlagsFromString('--expose_gc')
const gc = runInNewContext('gc') as () => void

export interface AllocationProbeOptions {
    /** Calls per measured window. */
    readonly window?: number
    /** Windows per cycle that must agree. */
    readonly windows?: number
    /** Warm-then-measure cycles. */
    readonly cycles?: number
    /** Calls per warming round (five rounds per cycle, each followed by a yield). */
    readonly warm?: number
    /** Bytes per call within which the windows of a cycle agree. */
    readonly agreement?: number
}

export class AllocationProbe {
    private readonly window: number
    private readonly windows: number
    private readonly cycles: number
    private readonly warm: number
    private readonly agreement: number
    private readonly sink = new Float64Array(1)

    public constructor(options: AllocationProbeOptions = {}) {
        this.window = options.window ?? 2000
        this.windows = options.windows ?? 4
        this.cycles = options.cycles ?? 8
        this.warm = options.warm ?? 20_000
        this.agreement = options.agreement ?? 1
    }

    /**
     * Young-generation bytes per call of `call(i)` in its optimized steady
     * state. Throws when no cycle reaches agreeing windows, so an unsettled
     * measurement fails loudly instead of passing or failing by chance.
     */
    public async bytesPerCall(call: (i: number) => number): Promise<number> {
        const run = (n: number) => {
            let sum = 0
            for (let i = 0; i < n; i++) sum += call(i)
            this.sink[0] = this.sink[0]! + sum
        }
        let least = Number.POSITIVE_INFINITY
        const seen: string[] = []
        for (let cycle = 0; cycle < this.cycles; cycle++) {
            for (let round = 0; round < 5; round++) {
                run(this.warm)
                // yield so concurrent optimization can land
                await new Promise((resolve) => setTimeout(resolve, 20))
            }
            const empty = this.measure(run, 0)
            const readings: number[] = []
            for (let w = 0; w < this.windows; w++)
                readings.push(
                    (this.measure(run, this.window) - empty) / this.window
                )
            const low = Math.min(...readings)
            const high = Math.max(...readings)
            seen.push(readings.map((r) => r.toFixed(1)).join('/'))
            if (high - low <= this.agreement) least = Math.min(least, low)
        }
        if (least === Number.POSITIVE_INFINITY) {
            throw new Error(
                `allocation probe: no cycle reached agreeing windows (${seen.join('  ')})`
            )
        }
        return least
    }

    private measure(run: (n: number) => void, n: number): number {
        gc()
        const before = AllocationProbe.young()
        run(n)
        return AllocationProbe.young() - before
    }

    private static young(): number {
        let bytes = 0
        for (const space of getHeapSpaceStatistics())
            if (
                space.space_name === 'new_space' ||
                space.space_name === 'new_large_object_space'
            )
                bytes += space.space_used_size
        return bytes
    }
}
