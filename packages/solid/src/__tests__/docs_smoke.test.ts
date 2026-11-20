// @vitest-environment jsdom

// The Solid recipe of the docs, run as published (P8 phase E, E-01): the module of the page runs under
// Solid's own runtime (`createRoot`, `createEffect`, `onCleanup`) in jsdom, on the default clock with a
// fake frame loop. The hook pages of Solid are JSX components; the repository has no Solid JSX
// transform (babel-preset-solid), so those fences are type-checked and their behavior is held by the
// acceptance suites of this package (see the documentation map).
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as core from '@freestylejs/ani-core'
import * as testing from '@freestylejs/ani-core/testing'
import * as gesture from '@freestylejs/ani-gesture'
import { Finger, stubPointerCapture } from '@freestylejs/ani-gesture/testing'
import * as layout from '@freestylejs/ani-layout'
import * as solid from 'solid-js'
import { afterEach, beforeEach, describe, vi } from 'vitest'
import {
    cardRecipeTests,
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
    runFence,
} from '../../../core/src/__tests__/docs/fence_runner'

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
    const recorder = recordLayoutGroups(layout)
    cardRecipeTests({
        layout: recorder,
        async mount() {
            const { mountCard } = runFence(
                loadSmokeFence(
                    ROOT,
                    'packages/web/content/docs/recipes/solid.mdx'
                ),
                {
                    'solid-js': solid,
                    '@freestylejs/ani-gesture': gesture,
                    '@freestylejs/ani-layout': recorder.module,
                }
            ) as { mountCard: (host: HTMLElement) => () => void }
            const host = document.createElement('div')
            document.body.append(host)
            dispose = mountCard(host)
            return host.querySelector('.card') as HTMLElement
        },
        async frames(count) {
            for (let i = 0; i < count; i++) {
                loop.frame(16)
                await Promise.resolve()
            }
        },
        async unmount() {
            dispose?.()
        },
        now: () => loop.now,
        finger: () =>
            new Finger({ kind: 'touch', clock: { now: () => loop.now } }),
        clockSize: () => core.defaultClock.size,
    })
})
