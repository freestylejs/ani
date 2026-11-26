// @vitest-environment jsdom

// The generic runtime consumer of the published React examples and scripts (P8 phase E, E-01): every usage
// fence of a README, an API.md or a docs page that no dedicated suite runs is executed here as the reader
// would. A component is mounted (with props sampled from its parameter type), every element receives the
// pointer events of a reader (press, move, click, hover) between frames of a fake loop, the component is
// unmounted, and nothing the page's own code throws may escape and no subscriber may outlive it. A plain
// script is run against the public entries with the elements its selectors name.
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as core from '@freestylejs/ani-core'
import * as coreAdapter from '@freestylejs/ani-core/adapter'
import * as testing from '@freestylejs/ani-core/testing'
import * as values from '@freestylejs/ani-core/values'
import * as gesture from '@freestylejs/ani-gesture'
import * as gestureTesting from '@freestylejs/ani-gesture/testing'
import * as layout from '@freestylejs/ani-layout'
import * as layoutAdapter from '@freestylejs/ani-layout/adapter'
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

;(
    globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../../..')

const MODULES = {
    '@freestylejs/ani-core': core,
    '@freestylejs/ani-core/adapter': coreAdapter,
    '@freestylejs/ani-core/testing': testing,
    '@freestylejs/ani-core/values': values,
    '@freestylejs/ani-codemod': codemod,
    '@freestylejs/ani-gesture': gesture,
    '@freestylejs/ani-gesture/testing': gestureTesting,
    '@freestylejs/ani-layout': layout,
    '@freestylejs/ani-layout/adapter': layoutAdapter,
    '@freestylejs/ani-react': reactAni,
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

type SheetFollower = core.WaapiFollower<{ translateY: number }>

/** The actual published vertical example: the generic driver's horizontal
 * displacement is mapped to y. Observe the synchronous handlers, not just
 * that the component mounted and threw nothing. */
async function exerciseNativeSheet(
    element: HTMLElement,
    follower: SheetFollower,
    rerender?: () => Promise<void>
): Promise<void> {
    const inline = () =>
        Number(/^translateY\((.+)px\)$/.exec(element.style.transform)?.[1])
    const held = (value: number) => {
        expect(follower.status).toBe('IDLE')
        expect(follower.value.translateY).toBeCloseTo(value, 8)
        expect(inline()).toBeCloseTo(value, 8)
        expect(native.live()).toHaveLength(0)
    }
    const released = (value: number, velocity: number) => {
        expect(follower.status).toBe('PLAYING')
        expect(follower.value.translateY).toBeCloseTo(value, 8)
        expect(follower.velocity.translateY).toBeCloseTo(velocity, 8)
        expect(follower.target.translateY).toBe(0)
        const live = native.live()
        expect(live).toHaveLength(2)
        expect(live.filter((a) => a.effect.target === null)).toHaveLength(1)
        expect(live.filter((a) => a.effect.target === element)).toHaveLength(1)
        expect(
            live.every((a) => a.playState === 'paused' && a.currentTime === 0)
        ).toBe(true)
        expect(core.defaultClock.size).toBe(0)
    }
    held(0)
    let eventType = ''
    let moves = 0
    let releases = 0
    await exerciseElements(
        element,
        window,
        async () => {
            if (eventType === 'pointerdown') held(0)
            if (eventType === 'pointermove') {
                moves++
                // Recognition consumes the first 20 px; travel is begin-relative.
                held(moves === 1 ? 0 : 20)
                if (moves === 1) await rerender?.()
            }
            if (eventType === 'pointerup') {
                // Last 32 ms span: 20 px, including the stationary lift.
                released(20, 625)
                releases++
            }
            eventType = ''
            await frames(1)
        },
        (type, x) => {
            eventType = type
            return makePointer(type, 30, x)
        }
    )
    expect(moves).toBe(2)
    expect(releases).toBe(1)
    expect(follower.status).toBe('PLAYING')
    const firstRun = native.live()
    const scheduled = follower.value.translateY
    expect(Math.abs(scheduled - inline())).toBeGreaterThan(0.1)
    const fire = (type: string, y: number) =>
        element.dispatchEvent(makePointer(type, 30, y))
    // A tap catches a running release immediately, even before recognition.
    fire('pointerdown', 40)
    held(scheduled)
    expect(firstRun.every((a) => a.playState === 'idle')).toBe(true)
    await frames(1)
    fire('pointerup', 40)
    released(scheduled, 0)
    await frames(3)
    const second = follower.value.translateY
    fire('pointerdown', 40)
    held(second)
    await frames(1)
    fire('pointermove', 60)
    held(second)
    await rerender?.()
    await frames(1)
    fire('pointermove', 80)
    held(second + 20)
    await frames(1)
    fire('pointercancel', 80)
    released(second + 20, 0)
    // Completion must occur on the fake document timeline without finish()
    // or a manual follower jump from the harness.
    for (let i = 0; i < 640 && follower.status === 'PLAYING'; i++)
        await frames(1)
    held(0)
    // Leave a live gesture to the example's actual teardown.
    fire('pointerdown', 40)
    await frames(1)
    fire('pointermove', 60)
    await frames(1)
    fire('pointermove', 80)
    held(20)
}

describe('React examples: every usage fence is mounted and exercised', () => {
    const react = fences.filter((fence) => consumerOf(fence) === 'react')

    it('there are React examples to run', () => {
        expect(react.length).toBeGreaterThan(20)
        expect(
            react.filter(
                (fence) =>
                    fence.filePath === 'packages/react/src/API.md' &&
                    fence.title === 'Native follower drag'
            )
        ).toHaveLength(1)
    })

    it.each(
        react.map((fence) => [here(fence), fence] as const)
    )('%s', async (_name, fence) => {
        installFixtures(fence.rawCode, document)
        const nativeSheet =
            fence.filePath === 'packages/react/src/API.md' &&
            fence.title === 'Native follower drag'
        let follower: SheetFollower | undefined
        const modules = nativeSheet
            ? {
                  ...MODULES,
                  '@freestylejs/ani-react': {
                      ...reactAni,
                      useWaapiFollow(
                          initial: { translateY: number },
                          options?: Parameters<
                              typeof reactAni.useWaapiFollow
                          >[1]
                      ) {
                          const result = reactAni.useWaapiFollow(
                              initial,
                              options
                          )
                          follower = result.follower
                          return result
                      },
                  },
              }
            : MODULES
        const { all, roots } = componentsOf(fence.rawCode)
        const wrapped = all.length === 0
        const code = wrapped ? asComponent(fence.rawCode) : fence.rawCode
        const mod = runFence(
            { ...fence, rawCode: code },
            modules,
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
            const render = () =>
                act(async () => {
                    root.render(
                        React.createElement(
                            mod.__components[name] as React.ComponentType<
                                Record<string, unknown>
                            >,
                            props
                        )
                    )
                })
            try {
                await render()
                if (nativeSheet) {
                    expect(follower).toBeDefined()
                    const owner = follower!
                    const element = container.firstElementChild as HTMLElement
                    await exerciseNativeSheet(element, owner, async () => {
                        await render()
                        expect(follower).toBe(owner)
                        expect(container.firstElementChild).toBe(element)
                    })
                } else {
                    await exerciseElements(
                        container,
                        window,
                        () => frames(2),
                        makePointer
                    )
                    await frames(60)
                }
            } finally {
                const count = native.animations.length
                await act(async () => root.unmount())
                if (nativeSheet) {
                    expect(follower?.disposed).toBe(true)
                    expect(native.live()).toHaveLength(0)
                    expect(native.animations).toHaveLength(count)
                }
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
        expect(
            scripts.filter(
                (fence) =>
                    fence.filePath === 'packages/core/src/API.md' &&
                    fence.title === 'Native follower drag'
            )
        ).toHaveLength(1)
    })

    it.each(
        scripts.map((fence) => [here(fence), fence] as const)
    )('%s', async (_name, fence) => {
        installFixtures(fence.rawCode, document)
        if (
            fence.filePath === 'packages/core/src/API.md' &&
            fence.title === 'Native follower drag'
        ) {
            const element = document.createElement('div')
            document.body.append(element)
            const ambient = window as unknown as Record<string, unknown>
            const previous = ambient.element
            ambient.element = element
            const { sheet, disposeSheet } = runFence(
                fence,
                MODULES,
                'exports.sheet = sheet; exports.disposeSheet = disposeSheet'
            ) as {
                sheet: SheetFollower
                disposeSheet: () => void
            }
            try {
                await exerciseNativeSheet(element, sheet)
            } finally {
                const count = native.animations.length
                disposeSheet()
                await act(async () => undefined)
                expect(sheet.disposed).toBe(true)
                expect(native.live()).toHaveLength(0)
                expect(native.animations).toHaveLength(count)
                element.remove()
                ambient.element = previous
            }
            expect(errors.errors, 'what the page throws').toEqual([])
            return
        }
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
