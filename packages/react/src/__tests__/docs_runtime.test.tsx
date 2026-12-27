// @vitest-environment jsdom

// The generic runtime consumer of the published React examples and scripts (P8 phase E, E-01): every usage
// fence of a README or a docs page that no dedicated suite runs is executed here as the reader
// would. A component is mounted (with props sampled from its parameter type), every element receives the
// pointer events of a reader (press, move, click, hover) between frames of a fake loop, the component is
// unmounted, and nothing the page's own code throws may escape and no subscriber may outlive it. A plain
// script is run against the public entries with the elements its selectors name.
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as core from '@freestylejs/ani-core'
import * as coreAdapter from '@freestylejs/ani-core/adapter'
import * as coreNext from '@freestylejs/ani-core/next'
import * as testing from '@freestylejs/ani-core/testing'
import * as values from '@freestylejs/ani-core/values'
import * as gesture from '@freestylejs/ani-gesture'
import * as gestureTesting from '@freestylejs/ani-gesture/testing'
import * as layout from '@freestylejs/ani-layout'
import * as layoutAdapter from '@freestylejs/ani-layout/adapter'
import * as layoutNext from '@freestylejs/ani-layout/next'
import * as React from 'react'
import { act } from 'react'
import * as jsxRuntime from 'react/jsx-runtime'
import { createRoot } from 'react-dom/client'
import * as server from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
// the codemod is no dependency of this package: its source stands for the published entry
import * as codemod from '../../../codemod/src/index'
import { consumerOf } from '../../../core/src/__tests__/docs/consumers'
import {
    mockComputedStyle,
    placeEveryElement,
} from '../../../core/src/__tests__/docs/dom_geometry'
import {
    asComponent,
    captureErrors,
    componentsOf,
    exerciseElements,
    exposeComponents,
    installAmbient,
    installFixtures,
    runScript,
    samplePropsOf,
} from '../../../core/src/__tests__/docs/exercise'
import { extractDocsFences } from '../../../core/src/__tests__/docs/extractor'
import {
    type FrameLoop,
    installFrameLoop,
    runFence,
} from '../../../core/src/__tests__/docs/fence_runner'
import { installWaapiDomFake } from '../../../core/src/__tests__/docs/waapi_dom_fake'
import * as reactGesture from '../gesture/index'
import * as reactAni from '../index'
import * as reactLayout from '../layout/index'
import * as reactNext from '../next/index'
import * as reactNextLayout from '../next/layout/index'

;(
    globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../../..')

const MODULES = {
    '@freestylejs/ani-core': core,
    '@freestylejs/ani-core/next': coreNext,
    '@freestylejs/ani-core/adapter': coreAdapter,
    '@freestylejs/ani-core/testing': testing,
    '@freestylejs/ani-core/values': values,
    '@freestylejs/ani-codemod': codemod,
    '@freestylejs/ani-gesture': gesture,
    '@freestylejs/ani-gesture/testing': gestureTesting,
    '@freestylejs/ani-layout': layout,
    '@freestylejs/ani-layout/next': layoutNext,
    '@freestylejs/ani-layout/adapter': layoutAdapter,
    '@freestylejs/ani-react': reactAni,
    '@freestylejs/ani-react/next': reactNext,
    '@freestylejs/ani-react/next/layout': reactNextLayout,
    '@freestylejs/ani-react/gesture': reactGesture,
    '@freestylejs/ani-react/layout': reactLayout,
    react: React,
    'react/jsx-runtime': jsxRuntime,
    'react-dom/server': server,
    vitest: { expect, vi },
}

let loop: FrameLoop
let native: ReturnType<typeof installWaapiDomFake>
let errors: ReturnType<typeof captureErrors>
let restoreCapture: () => void

beforeEach(() => {
    testing.resetDefaultClock()
    loop = installFrameLoop(window)
    mockComputedStyle()
    placeEveryElement()
    restoreCapture = gestureTesting.stubPointerCapture()
    errors = captureErrors(window)
    window.matchMedia = ((query: string) =>
        ({
            matches: false,
            media: query,
            addEventListener: () => undefined,
            removeEventListener: () => undefined,
        }) as unknown as MediaQueryList) as typeof window.matchMedia
    installAmbient(window)
    native = installWaapiDomFake(window, () => loop.now)
    const frame = loop.frame
    loop.frame = (ms) => {
        frame(ms)
        native.tick()
    }
    loop.frames = (count, ms) => {
        for (let i = 0; i < count; i++) loop.frame(ms)
    }
    vi.spyOn(console, 'log').mockImplementation(() => undefined)
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
})

afterEach(() => {
    errors.stop()
    restoreCapture()
    native.restore()
    loop.restore()
    testing.resetDefaultClock()
    vi.restoreAllMocks()
    document.body.innerHTML = ''
})

const fences = extractDocsFences(ROOT)
const here = (fence: { filePath: string; codeLine: number }) =>
    `${fence.filePath}:${fence.codeLine}`

/** Examples that leave an owner running on purpose, with the reason (the clock check is skipped for them). */
const LEAVES_RUNNING: Record<string, string> = {}

const makePointer = (type: string, x: number, y: number) =>
    gestureTesting.pointerEvent(type, x, y, loop.now, { kind: 'touch' })

async function frames(count: number): Promise<void> {
    for (let i = 0; i < count; i++) await act(async () => loop.frame(16))
}

describe('React examples: every usage fence is mounted and exercised', () => {
    const react = fences.filter((fence) => consumerOf(fence) === 'react')

    it('there are React examples to run', () => {
        expect(react.length).toBeGreaterThan(20)
    })

    it.each(
        react.map((fence) => [here(fence), fence] as const)
    )('%s', async (_name, fence) => {
        installFixtures(fence.rawCode, document)
        const { all, roots } = componentsOf(fence.rawCode)
        const wrapped = all.length === 0
        const code = wrapped ? asComponent(fence.rawCode) : fence.rawCode
        const mod = runFence(
            { ...fence, rawCode: code },
            MODULES,
            wrapped
                ? 'exports.__components = { __Fence }'
                : exposeComponents(code)
        ) as {
            __components: Record<
                string,
                React.ComponentType<Record<string, unknown>>
            >
        }
        const names = wrapped ? ['__Fence'] : roots.length > 0 ? roots : all
        expect(names.length, 'a component to mount').toBeGreaterThan(0)
        for (const name of names) {
            const container = document.createElement('div')
            document.body.append(container)
            const root = createRoot(container)
            const props = samplePropsOf(fence.rawCode, name)
            try {
                await act(async () => {
                    root.render(
                        React.createElement(
                            mod.__components[name] as React.ComponentType<
                                Record<string, unknown>
                            >,
                            props
                        )
                    )
                })
                await exerciseElements(
                    container,
                    window,
                    () => frames(2),
                    makePointer
                )
                await frames(60)
            } finally {
                await act(async () => root.unmount())
                container.remove()
            }
        }
        expect(errors.errors, 'what the page throws').toEqual([])
        if (!(here(fence) in LEAVES_RUNNING))
            expect(
                core.defaultClock.size,
                'no subscriber outlives the unmounted example'
            ).toBe(0)
    })
})

describe('Scripts: every plain usage fence is run against the public entries', () => {
    const scripts = fences.filter((fence) => consumerOf(fence) === 'script')

    it('there are scripts to run', () => {
        expect(scripts.length).toBeGreaterThan(10)
    })

    it.each(
        scripts.map((fence) => [here(fence), fence] as const)
    )('%s', async (_name, fence) => {
        installFixtures(fence.rawCode, document)
        await runScript(fence, MODULES, loop, () => act(async () => undefined))
        await exerciseElements(
            document.body,
            window,
            () => frames(2),
            makePointer
        )
        await frames(30)
        expect(errors.errors, 'what the page throws').toEqual([])
    })
})
