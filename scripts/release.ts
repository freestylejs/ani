// The two steps of a release that changesets does not do (CONTRIBUTING.md, "Releasing"):
//
//   node scripts/release.ts sync    after `changeset version`: every Ani peer range is the caret of the
//                                   version beside it, and gesture says its own version
//   node scripts/release.ts ready   before `changeset publish`: no changeset waits for `changeset version`
import { readdir, readFile, writeFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'

export interface Manifest {
    readonly name: string
    readonly version: string
    readonly private?: boolean
    readonly peerDependencies?: Record<string, string>
}

const ROOT = new URL('../', import.meta.url)
const GESTURE = '@freestylejs/ani-gesture'

/** The changesets that no `changeset version` has consumed. */
export const pending = (files: readonly string[]): string[] =>
    files.filter((file) => file.endsWith('.md') && file !== 'README.md').sort()

/** A manifest whose Ani peers are the versions there are now. The packages of a group read each other's adapters. */
export function withPeers(
    manifest: Manifest,
    versions: ReadonlyMap<string, string>
): Manifest {
    const { peerDependencies } = manifest
    if (peerDependencies === undefined) return manifest
    return {
        ...manifest,
        peerDependencies: Object.fromEntries(
            Object.entries(peerDependencies).map(([name, range]) => {
                const version = versions.get(name)
                return [name, version === undefined ? range : `^${version}`]
            })
        ),
    }
}

/** `packages/gesture/src/version.ts` for a version. */
export function withVersion(source: string, version: string): string {
    const line = /(PACKAGE_VERSION = )'[^']*'/
    if (!line.test(source)) throw new Error('version.ts has no PACKAGE_VERSION')
    return source.replace(line, `$1'${version}'`)
}

async function sync(): Promise<void> {
    const packages = new URL('packages/', ROOT)
    const manifests = await Promise.all(
        (await readdir(packages)).map(async (dir) => {
            const url = new URL(`${dir}/package.json`, packages)
            return {
                url,
                manifest: JSON.parse(await readFile(url, 'utf8')) as Manifest,
            }
        })
    )
    const versions = new Map(
        manifests
            .filter(({ manifest }) => manifest.private !== true)
            .map(({ manifest }) => [manifest.name, manifest.version])
    )
    for (const { url, manifest } of manifests)
        if (versions.has(manifest.name))
            await writeFile(
                url,
                `${JSON.stringify(withPeers(manifest, versions), null, 4)}\n`
            )
    const file = new URL('gesture/src/version.ts', packages)
    await writeFile(
        file,
        withVersion(await readFile(file, 'utf8'), versions.get(GESTURE)!)
    )
}

async function ready(): Promise<void> {
    const waiting = pending(await readdir(new URL('.changeset/', ROOT)))
    if (waiting.length === 0) return
    console.error(
        `Not versioned: ${waiting.length} changesets wait (${waiting.join(', ')}). Run \`pnpm pkg:version\`, merge it, then publish.`
    )
    process.exitCode = 1
}

if (
    process.argv[1] &&
    import.meta.url === pathToFileURL(process.argv[1]).href
) {
    const [, , command] = process.argv
    if (command === 'sync') await sync()
    else if (command === 'ready') await ready()
    else {
        console.error('usage: node scripts/release.ts sync | ready')
        process.exitCode = 1
    }
}
