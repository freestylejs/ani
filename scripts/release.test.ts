import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { pending, withPeers, withVersion } from './release.ts'

test('a changeset that was not consumed waits; the readme and the settings are none', () => {
    assert.deepEqual(pending(['README.md', 'config.json', 'b.md', 'a.md']), [
        'a.md',
        'b.md',
    ])
    assert.deepEqual(pending(['README.md', 'config.json']), [])
})

test('an Ani peer range is the caret of the version there is; others stay', () => {
    const manifest = {
        name: '@freestylejs/ani-react',
        version: '3.1.0',
        peerDependencies: {
            '@freestylejs/ani-core': '^3.0.0',
            react: '>=18.0.0',
        },
    }
    const versions = new Map([['@freestylejs/ani-core', '3.1.0']])
    assert.deepEqual(withPeers(manifest, versions), {
        ...manifest,
        peerDependencies: {
            '@freestylejs/ani-core': '^3.1.0',
            react: '>=18.0.0',
        },
    })
    const alone = { name: '@freestylejs/ani-gesture', version: '1.0.0' }
    assert.equal(withPeers(alone, versions), alone)
})

test('gesture says the version it is given, and nothing else in the file changes', async () => {
    const source = await readFile(
        new URL('../packages/gesture/src/version.ts', import.meta.url),
        'utf8'
    )
    const next = withVersion(source, '9.8.7')
    assert.match(next, /PACKAGE_VERSION = '9\.8\.7'/)
    const now = /'([^']*)'/.exec(
        source.slice(source.indexOf('PACKAGE_VERSION'))
    )![1]!
    assert.equal(withVersion(next, now), source)
    assert.throws(() => withVersion('nothing', '1.0.0'))
})
