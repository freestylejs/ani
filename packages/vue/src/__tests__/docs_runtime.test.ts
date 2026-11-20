// @vitest-environment jsdom

// The generic runtime consumer of the published Vue examples (P8 phase E, E-01): every Vue usage fence that no
// page suite mounts (the README, the API reference, the migration guide) is compiled with Vue's SFC compiler and
// mounted as published, every element receives the pointer events of a reader between frames, the app is
// unmounted, and nothing the page's own code throws may escape and no subscriber may outlive it.
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as core from '@freestylejs/ani-core'
import * as testing from '@freestylejs/ani-core/testing'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as vue from 'vue'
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
import { compileFence } from './docs_harness'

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
    (fence) => consumerOf(fence) === 'vue'
)

describe('Vue examples: every usage fence is mounted and exercised', () => {
    it('there are Vue examples to run', () => {
        expect(fences.length).toBeGreaterThan(5)
    })

    it.each(
        fences.map(
            (fence) => [`${fence.filePath}:${fence.codeLine}`, fence] as const
        )
    )('%s', async (_name, fence) => {
        const container = document.createElement('div')
        document.body.append(container)
        const app = vue.createApp(compileFence(fence.source))
        app.config.errorHandler = (error) => {
            errors.errors.push(error)
        }
        app.mount(container)
        await vue.nextTick()
        await exerciseElements(container, window, async () => {
            loop.frames(2, 16)
            await vue.nextTick()
        })
        for (let i = 0; i < 60; i++) {
            loop.frame(16)
            await vue.nextTick()
        }
        app.unmount()
        expect(errors.errors, 'what the page throws').toEqual([])
        expect(core.defaultClock.size, 'the owner released what it made').toBe(
            0
        )
    })
})
