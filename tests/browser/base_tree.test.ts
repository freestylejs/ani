// BaseTree: a revision becomes a detached worktree beside the head, reused
// while it holds that commit; a directory is used as it is.
//
//   node --test tests/browser/base_tree.test.ts
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { BaseTree } from './base_tree.ts'

const git = (cwd: string, ...args: string[]) =>
    execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8' }).trim()

/** A throwaway repository shaped like an Ani checkout, with two commits. */
function fixture(): { repo: string; first: string; second: string } {
    const repo = mkdtempSync(join(tmpdir(), 'ani-base-tree-'))
    git(repo, 'init', '-q')
    git(repo, 'config', 'user.email', 'test@example.invalid')
    git(repo, 'config', 'user.name', 'test')
    for (const pkg of ['core', 'layout']) {
        mkdirSync(join(repo, 'packages', pkg, 'src'), { recursive: true })
        writeFileSync(
            join(repo, 'packages', pkg, 'src/index.ts'),
            'export {}\n'
        )
    }
    git(repo, 'add', '.')
    git(repo, 'commit', '-qm', 'first')
    const first = git(repo, 'rev-parse', 'HEAD')
    writeFileSync(
        join(repo, 'packages/core/src/index.ts'),
        'export const x = 1\n'
    )
    git(repo, 'commit', '-qam', 'second')
    return { repo, first, second: git(repo, 'rev-parse', 'HEAD') }
}

const made: string[] = []
after(() => {
    for (const dir of made) rmSync(dir, { recursive: true, force: true })
})

test('a revision is checked out once, detached, and reused', () => {
    const { repo, first } = fixture()
    made.push(repo)
    const trees = new BaseTree(repo)
    const created = trees.resolve('HEAD~1')
    assert.equal(created.revision, first)
    assert.equal(created.created, true)
    assert.equal(created.root, join(repo, 'bench/perf/.trees', first))
    assert.equal(git(created.root, 'rev-parse', 'HEAD'), first)
    const again = trees.resolve(first)
    assert.equal(again.root, created.root)
    assert.equal(again.created, false)
})

test('a directory is used as it is; anything else is refused', () => {
    const { repo, second } = fixture()
    made.push(repo)
    const trees = new BaseTree(repo)
    const used = trees.resolve(repo)
    assert.equal(used.root, repo)
    assert.equal(used.revision, second)
    assert.equal(used.created, false)
    assert.throws(
        () => trees.resolve('no-such-revision'),
        /neither a directory nor a revision/
    )
    const empty = mkdtempSync(join(tmpdir(), 'ani-not-a-checkout-'))
    made.push(empty)
    assert.throws(() => trees.resolve(empty), /not an Ani checkout/)
})
