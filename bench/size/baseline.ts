// The accepted budget a change started from (CP3-J-001): `bench/size/budget.json`
// at the merge base, read through git at the edge, behind an injectable reader
// so `budget.ts`'s decision stays pure and unit-testable.
//
// Which ref (`resolveBaseRef`):
//   1. `ANI_SIZE_BASE` when set. CI sets it in the `test` job: the pull
//      request's merge base, or a push's previous tip (`github.event.before`).
//      A ref that does not resolve is an error: it never degrades to a pass.
//   2. In CI (`CI`/`GITHUB_ACTIONS`) with no `ANI_SIZE_BASE` it is an error:
//      defaulting to HEAD would compare the file with itself.
//   3. Locally: the merge base with `origin/main` when that exists, else HEAD
//      (so an uncommitted edit of `budget.json` is still checked).
// A baseline that does not exist at the ref makes every entry new (printed).
import { spawnSync } from 'node:child_process'
import type { Budget } from './budget.ts'
import { REPO_ROOT } from './measure.ts'

export const BUDGET_PATH = 'bench/size/budget.json'

/** Runs `git <args>`: its stdout, or `null` when it fails. */
export type Git = (args: readonly string[]) => string | null

export const runGit: Git = (args) => {
    const done = spawnSync('git', [...args], {
        cwd: REPO_ROOT,
        encoding: 'utf8',
        maxBuffer: 16 * 1024 * 1024,
    })
    return done.status === 0 ? done.stdout : null
}

export type BaseRef =
    | { readonly ref: string; readonly error?: undefined }
    | { readonly ref?: undefined; readonly error: string }

export function resolveBaseRef(
    env: Readonly<Record<string, string | undefined>>,
    git: Git
): BaseRef {
    const set = env.ANI_SIZE_BASE?.trim()
    if (set) {
        return git(['rev-parse', '--verify', `${set}^{commit}`]) === null
            ? {
                  error: `ANI_SIZE_BASE=${set} is not a commit in this checkout (a shallow clone needs fetch-depth: 0)`,
              }
            : { ref: set }
    }
    if (env.CI || env.GITHUB_ACTIONS) {
        return {
            error: 'ANI_SIZE_BASE is not set in CI: the size baseline would be this commit itself (the workflow sets it to the merge base)',
        }
    }
    const merged = git(['merge-base', 'origin/main', 'HEAD'])?.trim()
    return { ref: merged || 'HEAD' }
}

export interface Baseline {
    /** The accepted budgets, or `null` when there are none (every entry is new). */
    readonly budget: Budget | null
    readonly notice: string
    /** A baseline that could not be established: the gate must fail. */
    readonly error?: string
}

export function readBaseline(
    env: Readonly<Record<string, string | undefined>>,
    git: Git
): Baseline {
    const base = resolveBaseRef(env, git)
    if (base.error !== undefined) {
        return { budget: null, notice: base.error, error: base.error }
    }
    const text = git(['show', `${base.ref}:${BUDGET_PATH}`])
    if (text === null) {
        return {
            budget: null,
            notice: `size baseline: ${BUDGET_PATH} does not exist at ${base.ref}; every entry is new (measured + 3 % only)`,
        }
    }
    try {
        return {
            budget: JSON.parse(text) as Budget,
            notice: `size baseline: ${BUDGET_PATH} at ${base.ref}`,
        }
    } catch {
        const error = `${BUDGET_PATH} at ${base.ref} is not valid JSON`
        return { budget: null, notice: error, error }
    }
}
