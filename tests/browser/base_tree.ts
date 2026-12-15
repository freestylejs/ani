/**
 * The one authority for "the sources of another revision, beside the head's":
 * a detached `git worktree` of the revision under `bench/perf/.trees/`
 * (gitignored), which `bundleForBrowser`'s `root` then bundles. Used by the
 * A/B gate (`bench/perf/ab.ts --base`) and the native harness
 * (`tests/native/run.ts --base`).
 *
 * The tree lives inside the repository on purpose: a bare import of its
 * sources (React, for instance) resolves through the repository's
 * `node_modules`, so the tree needs no install of its own. Only `src` is
 * bundled, so it needs no build either.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url))

/** A source tree to bundle: its root and the commit it holds. */
export interface SourceTree {
    readonly root: string
    /** The full commit id, or null for a directory that is not a git checkout. */
    readonly revision: string | null
    /** True when this call created the worktree. */
    readonly created: boolean
}

export class BaseTree {
    readonly #repo: string
    readonly #trees: string

    /**
     * @param repo the repository whose history holds the revision
     * @param trees where worktrees are kept (default `bench/perf/.trees`)
     */
    constructor(repo: string = REPO_ROOT, trees?: string) {
        this.#repo = resolve(repo)
        this.#trees = trees ?? join(this.#repo, 'bench/perf/.trees')
    }

    /**
     * The tree `spec` names: an existing directory as it is (a checkout made
     * elsewhere), otherwise a revision of this repository (a commit id, a
     * branch, `HEAD~1`), checked out once, detached, at `<trees>/<commit>`
     * and reused while it still holds that commit.
     */
    resolve(spec: string): SourceTree {
        const asDirectory = resolve(spec)
        if (existsSync(asDirectory) && statSync(asDirectory).isDirectory()) {
            this.#assertSources(asDirectory)
            return {
                root: asDirectory,
                revision: this.#commitOf(asDirectory),
                created: false,
            }
        }
        const revision = this.#commit(spec)
        const root = join(this.#trees, revision)
        if (existsSync(root)) {
            const held = this.#commitOf(root)
            if (held !== revision)
                throw new Error(
                    `${root} holds ${held ?? 'no commit'}, not ${revision}; remove it (git worktree remove --force ${root})`
                )
            this.#assertSources(root)
            return { root, revision, created: false }
        }
        this.#git(this.#repo, ['worktree', 'add', '--detach', root, revision])
        this.#assertSources(root)
        return { root, revision, created: true }
    }

    #commit(spec: string): string {
        try {
            return this.#git(this.#repo, [
                'rev-parse',
                '--verify',
                '--quiet',
                `${spec}^{commit}`,
            ])
        } catch {
            throw new Error(
                `${spec} is neither a directory nor a revision of ${this.#repo}`
            )
        }
    }

    #commitOf(dir: string): string | null {
        try {
            return this.#git(dir, ['rev-parse', 'HEAD'])
        } catch {
            return null
        }
    }

    #assertSources(root: string): void {
        for (const entry of [
            'packages/core/src/index.ts',
            'packages/layout/src/index.ts',
        ]) {
            if (!existsSync(join(root, entry)))
                throw new Error(`${root} has no ${entry}: not an Ani checkout`)
        }
    }

    #git(cwd: string, args: readonly string[]): string {
        return execFileSync('git', ['-C', cwd, ...args], {
            encoding: 'utf8',
            stdio: ['ignore', 'pipe', 'pipe'],
        }).trim()
    }
}
