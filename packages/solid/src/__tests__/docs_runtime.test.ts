// @vitest-environment jsdom

// The generic runtime consumer of the published Solid examples (P8 phase E, E-01): every Solid usage fence that
// no page suite mounts (the README, the migration guide) is compiled and rendered as published, every element
// receives the pointer events of a reader between frames, the owner is disposed, and nothing the page's own code
// throws may escape and no subscriber may outlive it.
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as core from '@freestylejs/ani-core'
import * as testing from '@freestylejs/ani-core/testing'
import {
    pointerEvent,
    stubPointerCapture,
} from '@freestylejs/ani-gesture/testing'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { consumerOf } from '../../../core/src/__tests__/docs/consumers'
import {
    mockComputedStyle,
    placeEveryElement,
} from '../../../core/src/__tests__/docs/dom_geometry'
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
import { act } from './act'
import { mountSolidFence } from './docs_harness'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../../..')

let loop: FrameLoop
let errors: ErrorLog
let warned: ReturnType<typeof vi.spyOn>
let restoreCapture: () => void

beforeEach(() => {
    testing.resetDefaultClock()
    loop = installFrameLoop(window)
    mockComputedStyle()
    placeEveryElement()
    restoreCapture = stubPointerCapture()
    errors = captureErrors(window)
    warned = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
})

afterEach(() => {
    errors.stop()
    restoreCapture()
    loop.restore()
    testing.resetDefaultClock()
    vi.restoreAllMocks()
    document.body.innerHTML = ''
})

const fences = extractDocsFences(ROOT).filter(
    (fence) => consumerOf(fence) === 'solid'
)

describe('Solid examples: every usage fence is rendered and exercised', () => {
    it('there are Solid examples to run', () => {
        expect(fences.length).toBeGreaterThan(1)
    })

    it.each(
        fences.map(
            (fence) => [`${fence.filePath}:${fence.codeLine}`, fence] as const
        )
    )('%s', async (_name, fence) => {
        const mounted = await mountSolidFence(fence)
        expect(mounted.length, 'a component to render').toBeGreaterThan(0)
        for (const m of mounted) {
            await exerciseElements(
                m.container,
                window,
                () => act(() => loop.frames(2, 16)),
                (type, x, y) =>
                    pointerEvent(type, x, y, loop.now, { kind: 'touch' })
            )
            await act(() => loop.frames(60, 16))
            await act(() => m.dispose())
        }
        expect(errors.errors, 'what the page throws').toEqual([])
        expect(warned.mock.calls, 'what development says of it').toEqual([])
        expect(core.defaultClock.size, 'the owner released what it made').toBe(
            0
        )
    })
})
