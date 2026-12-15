/**
 * Which jobs a session runs, in which order, and when the page must be loaded
 * afresh for one. The orchestrator and the page server ask it; it knows
 * nothing about capture or hosts.
 *
 * - With `--base`, every job runs once per side, the merge base's bundle and
 *   the head's, interleaved: base then head in odd runs, head then base in
 *   even ones, so a drift of the device (heat, load) falls on both sides.
 * - A scene whose shape is `cold` runs in rounds: a freshly loaded page whose
 *   script text it has never parsed runs the cold job first, then `warm`
 *   warm jobs of the same scene. A job of the other side needs that side's
 *   bundle, so it loads a page too.
 */
import { SCENE_SHAPES } from './scene_shapes.ts'

export type Side = 'head' | 'base'

export interface Job {
    readonly scene: string
    /** Run number within the job's side, scene and temperature, from 1. */
    readonly run: number
    readonly side: Side
    /** The first job in a freshly loaded page (the pre-JIT run). */
    readonly cold: boolean
}

/** A job's name in messages and result keys: `base:scene#2 cold`. */
export function jobId(job: Job): string {
    return `${job.side}:${job.scene}#${job.run}${job.cold ? ' cold' : ''}`
}

/**
 * A job's file-name tag. A head warm job keeps the name sessions A and B
 * always had (`scene_run`); the base side and cold runs are marked.
 */
export function jobTag(job: Job): string {
    return `${job.side === 'base' ? 'base_' : ''}${job.scene}_${job.cold ? 'cold' : ''}${job.run}`
}

export interface PlanOptions {
    readonly scenes: readonly string[]
    /** Rounds per scene and side (sessions A and B: runs). */
    readonly runs: number
    readonly sides: readonly Side[]
    /** Warm jobs after each cold job of a `cold` scene. */
    readonly warm: number
}

export function planJobs(options: PlanOptions): Job[] {
    const { scenes, runs, sides, warm } = options
    if (!Number.isSafeInteger(runs) || runs < 1)
        throw new Error('runs must be a positive integer')
    if (!Number.isSafeInteger(warm) || warm < 0)
        throw new Error('warm must be a non-negative integer')
    if (sides.length === 0 || new Set(sides).size !== sides.length)
        throw new Error('sides must name each side once')
    for (const scene of scenes) {
        if (!SCENE_SHAPES[scene]) throw new Error(`unknown scene ${scene}`)
    }
    const jobs: Job[] = []
    for (let round = 1; round <= runs; round++) {
        const order = round % 2 === 1 ? sides : [...sides].reverse()
        for (const scene of scenes) {
            const cold = SCENE_SHAPES[scene]!.cold === true
            for (const side of order) {
                if (!cold) {
                    jobs.push({ scene, run: round, side, cold: false })
                    continue
                }
                jobs.push({ scene, run: round, side, cold: true })
                for (let k = 1; k <= warm; k++)
                    jobs.push({
                        scene,
                        run: (round - 1) * warm + k,
                        side,
                        cold: false,
                    })
            }
        }
    }
    return jobs
}

/** A page to load: its number (in its URL) and the side whose bundle it runs. */
export interface PageLoad {
    readonly load: number
    readonly side: Side
}

/**
 * The page the host shows, and when a job needs another. Load 0 is the page
 * the host opens first: the head's bundle, fresh. A job needs a new load when
 * its side differs from the page's, or when it is cold and the page has
 * already run a job.
 */
export class PageLoads {
    readonly #sides = new Map<number, Side>([[0, 'head']])
    #load = 0
    #fresh = true

    /** The page to load before `job`, or undefined when the current page serves it. */
    before(job: Job): PageLoad | undefined {
        const side = this.#sides.get(this.#load)!
        if (job.side === side && (!job.cold || this.#fresh)) return undefined
        this.#load++
        this.#sides.set(this.#load, job.side)
        this.#fresh = true
        return { load: this.#load, side: job.side }
    }

    /** A job was handed to the current page: it is no longer fresh. */
    ran(): void {
        this.#fresh = false
    }

    /** The side a load number runs; undefined for one never issued. */
    sideOf(load: number): Side | undefined {
        return this.#sides.get(load)
    }

    /** The page the host should show now. */
    get current(): PageLoad {
        return { load: this.#load, side: this.#sides.get(this.#load)! }
    }
}
