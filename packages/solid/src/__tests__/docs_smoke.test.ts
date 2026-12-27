// @vitest-environment jsdom

// The Solid recipe of the docs, run as published: the component of the page, compiled by Solid's compiler,
// in jsdom, on the default clock with a fake frame loop.
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as core from '@freestylejs/ani-core'
import * as testing from '@freestylejs/ani-core/testing'
import { Finger, stubPointerCapture } from '@freestylejs/ani-gesture/testing'
import type * as layout from '@freestylejs/ani-layout/adapter'
import { flush } from 'solid-js'
import { afterEach, beforeEach, describe, vi } from 'vitest'
import {
    cardRecipeTests,
    type LayoutRecorder,
    recordLayoutGroups,
} from '../../../core/src/__tests__/docs/card_recipe'
import {
    mockComputedStyle,
    placeCardsByOrder,
} from '../../../core/src/__tests__/docs/dom_geometry'
import {
    type FrameLoop,
    installFrameLoop,
    loadSmokeFence,
} from '../../../core/src/__tests__/docs/fence_runner'
import { mountSolidFence } from './docs_harness'

const recorded = vi.hoisted(() => ({}) as { layout: LayoutRecorder })
// the groups the adapter makes, seen by the scenario
vi.mock('@freestylejs/ani-layout/adapter', async (original) => {
    recorded.layout = recordLayoutGroups(
        await original<typeof layout>(),
        'createEngineGroup'
    )
    return recorded.layout.module
})

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../../..')

let loop: FrameLoop
let restoreCapture: () => void = () => undefined

beforeEach(() => {
    testing.resetDefaultClock()
    loop = installFrameLoop(window)
    restoreCapture = stubPointerCapture()
    mockComputedStyle()
    placeCardsByOrder()
})

afterEach(() => {
    restoreCapture()
    loop.restore()
    testing.resetDefaultClock()
    vi.restoreAllMocks()
    document.body.innerHTML = ''
})

describe('recipes/solid.mdx: the published Solid recipe', () => {
    let dispose: (() => void) | null = null
    cardRecipeTests({
        layout: recorded.layout,
        async mount() {
            const [app] = await mountSolidFence(
                loadSmokeFence(
                    ROOT,
                    'packages/web/content/docs/recipes/solid.mdx'
                )
            )
            dispose = app!.dispose
            return app!.container.querySelector('.card') as HTMLElement
        },
        async frames(count) {
            for (let i = 0; i < count; i++) {
                loop.frame(16)
                flush()
                await Promise.resolve()
            }
        },
        async unmount() {
            dispose?.()
            await Promise.resolve()
        },
        now: () => loop.now,
        finger: () =>
            new Finger({ kind: 'touch', clock: { now: () => loop.now } }),
        clockSize: () => core.defaultClock.size,
    })
})
