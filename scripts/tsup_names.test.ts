import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { ownNames } from './tsup_names.ts'

const SURFACE = join(dirname(fileURLToPath(import.meta.url)), '../surface')

/** Whether the production build of a package writes a name in a letter or two. */
function shortens(dir: string): (name: string) => boolean {
    const options: { mangleProps?: RegExp } = {}
    ownNames(dir)(options, { format: 'esm' })
    return (name) => options.mangleProps!.test(name)
}

test('a build shortens the members only its package says', () => {
    const core = shortens('core')
    assert.ok(core('sleeper'))
    assert.ok(core('arrived'))
})

test('a build leaves every word of the public surface as it is', () => {
    const words = new Set(
        readdirSync(SURFACE).flatMap(
            (name) =>
                readFileSync(join(SURFACE, name), 'utf8').match(/[\w$]+/g) ?? []
        )
    )
    for (const dir of ['core', 'gesture', 'layout'])
        assert.deepEqual([...words].filter(shortens(dir)), [])
})

test('a build leaves what the adapters of the frameworks share as it is', () => {
    const layout = shortens('layout')
    for (const name of ['touch', 'commit', 'capture', 'exitToken'])
        assert.ok(!layout(name), name)
    const shared = readdirSync(join(SURFACE, '../packages/binding/src'))
        .filter((name) => name.endsWith('.ts'))
        .flatMap(
            (name) =>
                readFileSync(
                    join(SURFACE, '../packages/binding/src', name),
                    'utf8'
                ).match(/(?<=\.)[a-z]\w+/g) ?? []
        )
    assert.ok(shared.length > 50)
    for (const dir of ['core', 'gesture', 'layout'])
        assert.deepEqual(shared.filter(shortens(dir)), [])
})

test('a build leaves the names of the platform and of its own switches as they are', () => {
    for (const dir of ['core', 'gesture', 'layout'])
        assert.deepEqual(
            [
                'startTime',
                'playState',
                'pointerId',
                'getBoundingClientRect',
                'then',
                'toJSON',
                '__ANI_DEV__',
            ].filter(shortens(dir)),
            []
        )
})
