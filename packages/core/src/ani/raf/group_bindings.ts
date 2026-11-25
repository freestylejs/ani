// Owns RafAniGroup style-binding registry and write strategy; depends only on the prepared Run view.
import { createAniError } from '~/error'
import {
    createStyleSheet,
    type Resolver,
    type ValueStylePlan,
} from '~/style/create_sheet'
import { formatTransform, type StyleWriter } from '~/style/writer'
import type { Run } from './group_prepare'
import { reportAsync } from './shared'

declare const __ANI_DEV__: boolean

type Sheet = Record<string, unknown>
type StyleResolver = Resolver<Record<string, number>>

interface Binding {
    readonly writers: readonly StyleWriter[]
    readonly resolver: StyleResolver | undefined
    /** `bindAt`: the only position of `writers` that is set; `null` for `bind`. */
    readonly index: number | null
    /** `bindAt` writer (same as `writers[index]`), `null` for `bind`. */
    readonly writer: StyleWriter | null
}

const NO_WRITERS: readonly StyleWriter[] = []

export class GroupBindings {
    /** Array bindings (`bind`): one writer per target. */
    public readonly bindings = new Set<Binding>()
    /** `bindAt` bindings in insertion order: a dense list to write. */
    public readonly atBindings: Binding[] = []
    // how many `atBindings` use a resolver (rare: the plain loop is hot)
    #atResolved = 0
    // dense `bindAt` writers by target index; used only when indices are unique
    public readonly atWriters: Array<StyleWriter | undefined> = []
    #atDense = true
    readonly #report: (error: unknown) => void

    constructor(report: (error: unknown) => void = reportAsync) {
        this.#report = report
    }

    public boundCount(): number {
        let count = 0
        for (const binding of this.bindings) {
            if (binding.index !== null) continue
            if (binding.writers.length > count) count = binding.writers.length
        }
        return count
    }

    public attachAll(
        writers: readonly StyleWriter[],
        resolver: StyleResolver | undefined,
        run: Run | null
    ): () => void {
        return this.#attach(
            {
                writers,
                resolver,
                index: null,
                writer: null,
            },
            run
        )
    }

    public attachAt(
        index: number,
        writer: StyleWriter,
        resolver: StyleResolver | undefined,
        run: Run | null
    ): () => void {
        if (index <= 100_000) {
            if (this.atWriters[index] === undefined)
                this.atWriters[index] = writer
            else this.#atDense = false
        } else {
            this.#atDense = false
        }
        const detach = this.#attach(
            {
                writers: NO_WRITERS,
                resolver,
                index,
                writer,
            },
            run
        )
        return () => {
            detach()
            if (this.atWriters[index] === writer) {
                this.atWriters[index] = undefined
            }
        }
    }

    /** Writes the targets of every runtime that changed since the last notification. */
    public writeChanged(run: Run): void {
        if (run.keys === null) {
            for (const binding of this.bindings) this.#drop(binding, true)
            const at = this.atBindings
            for (let b = at.length - 1; b >= 0; b--) this.#drop(at[b]!, true)
            return
        }

        const { changed, members, memberStart, transforms } = run
        const plan = run.valuePlan!
        if (plan.parts.length > 0) {
            for (let c = 0; c < changed.length; c++) {
                const r = changed[c]!
                transforms[r] = formatTransform(plan, run.runtimes[r]!.values)
            }
        }

        // The common case: every target shares one runtime, so no binding
        // needs a runtime lookup or a dirty check.
        const at = this.atBindings
        if (run.runtimes.length === 1 && run.dirty[0] !== 0) {
            const values = run.runtimes[0]!.values
            const transform = transforms[0]
            if (this.#atResolved === 0) {
                if (this.#atDense) {
                    const writers = this.atWriters
                    const limit = Math.min(run.count, writers.length)
                    for (let i = 0; i < limit; i++) {
                        const writer = writers[i]
                        if (writer === undefined) continue
                        try {
                            writer.writeValues(plan, values, transform)
                        } catch (error) {
                            this.#report(error)
                        }
                    }
                } else {
                    for (let b = 0; b < at.length; b++) {
                        const binding = at[b]!
                        const index = binding.index!
                        if (index >= run.count) continue
                        try {
                            binding.writer!.writeValues(plan, values, transform)
                        } catch (error) {
                            this.#report(error)
                        }
                    }
                }
            } else {
                for (let b = 0; b < at.length; b++) {
                    const binding = at[b]!
                    const index = binding.index!
                    if (index >= run.count) continue
                    if (binding.resolver === undefined) {
                        try {
                            binding.writer!.writeValues(plan, values, transform)
                        } catch (error) {
                            this.#report(error)
                        }
                    } else {
                        const sheet = this.#sheet(run, binding.resolver, 0)
                        if (sheet !== undefined) {
                            this.#writeOne(binding.writer!, sheet)
                        }
                    }
                }
            }
        } else {
            for (let b = 0; b < at.length; b++) {
                const binding = at[b]!
                const index = binding.index!
                if (index >= run.count) continue
                const r = run.runtimeOf[index]!
                if (!run.dirty[r]) continue
                if (binding.resolver === undefined) {
                    this.#writeValues(
                        binding.writer!,
                        plan,
                        run.runtimes[r]!.values,
                        transforms[r]
                    )
                } else {
                    const sheet = this.#sheet(run, binding.resolver, r)
                    if (sheet !== undefined) {
                        this.#writeOne(binding.writer!, sheet)
                    }
                }
            }
        }

        for (const binding of this.bindings) {
            const { writers, resolver } = binding
            for (let c = 0; c < changed.length; c++) {
                const r = changed[c]!
                const start = memberStart[r]!
                if (members[start]! >= writers.length) continue
                if (resolver === undefined) {
                    const values = run.runtimes[r]!.values
                    const transform = transforms[r]
                    for (let m = start; m < memberStart[r + 1]!; m++) {
                        const target = members[m]!
                        if (target >= writers.length) break
                        this.#writeValues(
                            writers[target]!,
                            plan,
                            values,
                            transform
                        )
                    }
                    continue
                }
                const sheet = this.#sheet(run, resolver, r)
                if (sheet === undefined) continue
                for (let m = start; m < memberStart[r + 1]!; m++) {
                    const target = members[m]!
                    if (target >= writers.length) break
                    this.#writeOne(writers[target]!, sheet)
                }
            }
        }
    }

    public dispose(): void {
        for (const binding of [...this.bindings]) this.#drop(binding)
        for (let b = this.atBindings.length - 1; b >= 0; b--)
            this.#drop(this.atBindings[b]!)
        this.atWriters.length = 0
        this.#atDense = true
        this.#atResolved = 0
    }

    #attach(binding: Binding, run: Run | null): () => void {
        const index = binding.index
        if (index === null) this.bindings.add(binding)
        else {
            this.atBindings.push(binding)
            if (binding.resolver !== undefined) this.#atResolved++
        }
        if (run) this.#writeAll(run, binding)
        return () => {
            this.#drop(binding)
        }
    }

    #sheet(
        run: Run,
        resolver: StyleResolver | undefined,
        runtime: number
    ): Sheet | undefined {
        let cache = run.caches.get(resolver)
        if (cache === undefined) {
            cache = {
                sheets: new Array<Sheet | undefined>(run.runtimes.length),
                stamps: new Int32Array(run.runtimes.length).fill(-1),
            }
            run.caches.set(resolver, cache)
        }
        const rev = run.rev[runtime]!
        if (cache.stamps[runtime] === rev) return cache.sheets[runtime]
        const keys = run.keys!
        const values = run.runtimes[runtime]!.values
        const scratch = run.scratch
        for (let i = 0; i < keys.length; i++) scratch[keys[i]!] = values[i]!
        let sheet: Sheet | undefined
        try {
            sheet = createStyleSheet(scratch, resolver)
        } catch (error) {
            this.#report(error)
        }
        cache.sheets[runtime] = sheet
        cache.stamps[runtime] = rev
        return sheet
    }

    #drop(binding: Binding, report = false): void {
        if (binding.writer === null)
            for (const writer of binding.writers) writer.release()
        else binding.writer.release()
        if (binding.index === null) {
            this.bindings.delete(binding)
        } else {
            const at = this.atBindings
            const position = at.indexOf(binding)
            if (position !== -1) {
                at.splice(position, 1)
                if (binding.resolver !== undefined) this.#atResolved--
            }
            if (this.atWriters[binding.index] === binding.writer) {
                this.atWriters[binding.index] = undefined
            }
        }
        if (report) {
            this.#report(
                createAniError(
                    TypeError,
                    'ANI_INVALID_OPTIONS',
                    __ANI_DEV__
                        ? '[Group] `bind()` can only style record values; positional (array) values have no style property.'
                        : ''
                )
            )
        }
    }

    #writeOne(writer: StyleWriter, sheet: Sheet): void {
        try {
            writer.write(sheet)
        } catch (error) {
            this.#report(error)
        }
    }

    #writeValues(
        writer: StyleWriter,
        plan: ValueStylePlan,
        values: ArrayLike<number>,
        transform?: string
    ): void {
        try {
            writer.writeValues(plan, values, transform)
        } catch (error) {
            this.#report(error)
        }
    }

    #writeAll(run: Run, binding: Binding): void {
        if (run.keys === null) {
            this.#drop(binding, true)
            return
        }
        const plan = run.valuePlan!
        if (binding.writer !== null) {
            const index = binding.index!
            if (index >= run.count) return
            const r = run.runtimeOf[index]!
            if (binding.resolver === undefined) {
                const values = run.runtimes[r]!.values
                const transform =
                    plan.parts.length === 0
                        ? undefined
                        : formatTransform(plan, values)
                this.#writeValues(binding.writer, plan, values, transform)
                return
            }
            const sheet = this.#sheet(run, binding.resolver, r)
            if (sheet !== undefined) this.#writeOne(binding.writer, sheet)
            return
        }
        const length = Math.min(binding.writers.length, run.count)
        for (let i = binding.index ?? 0; i < length; i++) {
            const r = run.runtimeOf[i]!
            if (binding.resolver === undefined) {
                const values = run.runtimes[r]!.values
                const transform =
                    plan.parts.length === 0
                        ? undefined
                        : formatTransform(plan, values)
                this.#writeValues(binding.writers[i]!, plan, values, transform)
                continue
            }
            const sheet = this.#sheet(run, binding.resolver, r)
            if (sheet !== undefined) this.#writeOne(binding.writers[i]!, sheet)
        }
    }
}
