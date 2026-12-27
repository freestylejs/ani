// @vitest-environment jsdom

// The generic runtime consumer of the published Svelte examples (P8 phase E, E-01): every Svelte usage fence that
// no page suite mounts (the README, the other examples of a page) is compiled with Svelte's compiler and
// mounted as published, every element receives the pointer events of a reader between frames, the component is
// destroyed, and nothing the page's own code throws may escape and no subscriber may outlive it.
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as core from '@freestylejs/ani-core'
import * as testing from '@freestylejs/ani-core/testing'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { consumerOf } from '../../../core/src/__tests__/docs/consumers'
import {
    captureErrors,
    type ErrorLog,
    exerciseElements,
} from '../../../core/src/__tests__/docs/exercise'
import { extractDocsFences } from '../../../core/src/__tests__/docs/extractor'
import {
    type FrameLoop,
    installFrameLoop,
} from '../../../core/src/__tests__/docs/fence_runner'
import { mountSource } from './docs_harness'

// the client build of `svelte`: the default entry of a node run is the server one, which has no components
vi.mock(
    'svelte',
    async () =>
        await import('../../../../node_modules/svelte/src/index-client.js')
)
// and its stores, which know the state of a component
vi.mock(
    'svelte/store',
    async () =>
        await import(
            '../../../../node_modules/svelte/src/store/index-client.js'
        )
)

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../../..')

let loop: FrameLoop
let errors: ErrorLog

beforeEach(() => {
    testing.resetDefaultClock()
    loop = installFrameLoop(window)
    errors = captureErrors(window)
})

afterEach(() => {
    errors.stop()
    loop.restore()
    testing.resetDefaultClock()
    vi.restoreAllMocks()
    document.body.innerHTML = ''
})

const fences = extractDocsFences(ROOT).filter(
    (fence) => consumerOf(fence) === 'svelte'
)

describe('Svelte examples: every usage fence is mounted and exercised', () => {
    it('there are Svelte examples to run', () => {
        expect(fences.length).toBeGreaterThan(5)
    })

    it.each(
        fences.map(
            (fence) => [`${fence.filePath}:${fence.codeLine}`, fence] as const
        )
    )('%s', async (_name, fence) => {
        const target = document.createElement('div')
        document.body.append(target)
        const { svelte, instance } = await mountSource(fence.source, target)
        await exerciseElements(target, window, async () => {
            loop.frames(2, 16)
            await svelte.tick()
        })
        for (let i = 0; i < 60; i++) {
            loop.frame(16)
            await svelte.tick()
        }
        await svelte.unmount(instance)
        expect(errors.errors, 'what the page throws').toEqual([])
        expect(core.defaultClock.size, 'the owner released what it made').toBe(
            0
        )
    })
})
