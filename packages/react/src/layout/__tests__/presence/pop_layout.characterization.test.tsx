// @vitest-environment jsdom

import { ani } from '@freestylejs/ani-core'
import type { CSSProperties } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createManualClock } from '../../../../../core/src/testing/index'
import { act, mount } from '../../../__tests__/helpers'
import { AnimatePresence, usePresence } from '../..'
import { fakeRect, fakeStyle } from './support'

afterEach(() => {
    vi.restoreAllMocks()
    document.body.innerHTML = ''
})

const fadeOut = {
    enter: { opacity: 1 },
    exit: ani.to({ opacity: 0 }, ani.curve({ duration: 0.2, ease: 'linear' })),
}

type Box = readonly [left: number, top: number, width: number, height: number]

interface GeometryCase {
    name: string
    blockStyle?: Partial<CSSStyleDeclaration>
    rowStyle?: Partial<CSSStyleDeclaration>
    rowRect?: Box
    blockRect?: Box
    scrollLeft?: number
    scrollTop?: number
    pageScroll?: readonly [x: number, y: number]
}

const containingBlockBase = {
    width: '200px',
    height: '100px',
    boxSizing: 'border-box',
} satisfies Partial<CSSStyleDeclaration>

const rowBase = {
    width: '40px',
    height: '20px',
    boxSizing: 'border-box',
    transformOrigin: '0px 0px',
} satisfies Partial<CSSStyleDeclaration>

const triggerCases: GeometryCase[] = [
    { name: 'contain position', blockStyle: { position: 'relative' } },
    {
        name: 'contain transform',
        blockStyle: { transform: 'matrix(1, 0, 0, 1, 0, 0)' },
    },
    { name: 'contain translate', blockStyle: { translate: '0px' } },
    { name: 'contain scale', blockStyle: { scale: '1' } },
    { name: 'contain rotate', blockStyle: { rotate: '0deg' } },
    { name: 'contain filter', blockStyle: { filter: 'blur(0px)' } },
    {
        name: 'contain backdropFilter',
        blockStyle: { backdropFilter: 'blur(0px)' },
    },
    { name: 'contain perspective', blockStyle: { perspective: '1000px' } },
    { name: 'contain layout', blockStyle: { contain: 'layout' } },
    { name: 'contain paint', blockStyle: { contain: 'paint' } },
    { name: 'contain strict', blockStyle: { contain: 'strict' } },
    { name: 'contain content', blockStyle: { contain: 'content' } },
    { name: 'contain container size', blockStyle: { containerType: 'size' } },
    {
        name: 'contain container inline-size',
        blockStyle: { containerType: 'inline-size' },
    },
    {
        name: 'contain will-change transform',
        blockStyle: { willChange: 'transform' },
    },
    {
        name: 'contain will-change translate',
        blockStyle: { willChange: 'translate' },
    },
    { name: 'contain will-change scale', blockStyle: { willChange: 'scale' } },
    {
        name: 'contain will-change rotate',
        blockStyle: { willChange: 'rotate' },
    },
    {
        name: 'contain will-change filter',
        blockStyle: { willChange: 'filter' },
    },
    {
        name: 'contain will-change perspective',
        blockStyle: { willChange: 'perspective' },
    },
]

const geometryCases: GeometryCase[] = [
    ...triggerCases,
    {
        name: 'non-trigger static',
        blockStyle: {
            position: 'static',
            transform: 'none',
            translate: 'none',
            scale: 'none',
            rotate: 'none',
            filter: 'none',
            backdropFilter: 'none',
            perspective: 'none',
        },
    },
    {
        name: 'non-trigger none',
        blockStyle: {
            position: '',
            transform: 'none',
            translate: 'none',
            scale: 'none',
            rotate: 'none',
            filter: 'none',
            backdropFilter: 'none',
            perspective: 'none',
        },
    },
    {
        name: 'non-trigger empty',
        blockStyle: {
            position: '',
            transform: '',
            translate: '',
            scale: '',
            rotate: '',
            filter: '',
            backdropFilter: '',
            perspective: '',
        },
    },
    {
        name: 'page coordinates with scroll',
        pageScroll: [17, 23],
        rowRect: [30, 10, 40, 20],
        blockStyle: {},
    },
    {
        name: 'zero-size containing block uses unit scale',
        blockStyle: { position: 'relative', width: '0px', height: '0px' },
        rowRect: [30, 10, 40, 20],
        blockRect: [0, 0, 400, 200],
    },
    {
        name: 'border-box block size excludes padding from scale',
        blockStyle: {
            position: 'relative',
            width: '200px',
            height: '100px',
            boxSizing: 'border-box',
            paddingLeft: '10px',
            paddingRight: '10px',
            paddingTop: '5px',
            paddingBottom: '5px',
            borderLeftWidth: '10px',
            borderRightWidth: '10px',
            borderTopWidth: '4px',
            borderBottomWidth: '6px',
        },
        rowRect: [100, 60, 80, 40],
        blockRect: [20, 10, 400, 200],
        scrollLeft: 5,
        scrollTop: 3,
    },
    {
        name: 'content-box block size includes padding and border',
        blockStyle: {
            position: 'relative',
            width: '160px',
            height: '70px',
            boxSizing: 'content-box',
            paddingLeft: '10px',
            paddingRight: '10px',
            paddingTop: '5px',
            paddingBottom: '5px',
            borderLeftWidth: '10px',
            borderRightWidth: '10px',
            borderTopWidth: '10px',
            borderBottomWidth: '10px',
        },
        rowRect: [100, 60, 80, 40],
        blockRect: [20, 10, 400, 200],
        scrollLeft: 5,
        scrollTop: 3,
    },
    {
        name: 'translate one value',
        rowStyle: { translate: '10px' },
        rowRect: [130, 80, 40, 20],
    },
    {
        name: 'translate two values',
        rowStyle: { translate: '10px 20px' },
        rowRect: [130, 80, 40, 20],
    },
    {
        name: 'translate percent',
        rowStyle: { translate: '25% 50%' },
        rowRect: [130, 80, 40, 20],
    },
    {
        name: 'rotate deg',
        rowStyle: { width: '40px', height: '40px', rotate: '90deg' },
        rowRect: [130, 80, 40, 40],
    },
    {
        name: 'rotate grad',
        rowStyle: { width: '40px', height: '40px', rotate: '100grad' },
        rowRect: [130, 80, 40, 40],
    },
    {
        name: 'rotate rad',
        rowStyle: {
            width: '40px',
            height: '40px',
            rotate: '1.5707963267948966rad',
        },
        rowRect: [130, 80, 40, 40],
    },
    {
        name: 'rotate turn',
        rowStyle: { width: '40px', height: '40px', rotate: '0.25turn' },
        rowRect: [130, 80, 40, 40],
    },
    {
        name: 'rotate z axis',
        rowStyle: { width: '40px', height: '40px', rotate: 'z 90deg' },
        rowRect: [130, 80, 40, 40],
    },
    {
        name: 'rotate 0 0 1 axis',
        rowStyle: { width: '40px', height: '40px', rotate: '0 0 1 90deg' },
        rowRect: [130, 80, 40, 40],
    },
    {
        name: 'rotate x axis is ignored',
        rowStyle: { rotate: 'x 90deg' },
        rowRect: [130, 80, 40, 20],
    },
    {
        name: 'rotate garbage is ignored',
        rowStyle: { rotate: 'garbage' },
        rowRect: [130, 80, 40, 20],
    },
    {
        name: 'scale one value',
        rowStyle: { scale: '2' },
        rowRect: [130, 80, 80, 40],
    },
    {
        name: 'scale two values',
        rowStyle: { scale: '2 0.5' },
        rowRect: [130, 80, 80, 10],
    },
    {
        name: 'scale percent',
        rowStyle: { scale: '50%' },
        rowRect: [130, 80, 20, 10],
    },
    {
        name: 'scale percent about center',
        rowStyle: { scale: '50%', transformOrigin: '50% 50%' },
        rowRect: [130, 80, 20, 10],
    },
    {
        name: 'transform matrix',
        rowStyle: { transform: 'matrix(2, 0, 0, 1, 10, 5)' },
        rowRect: [130, 80, 80, 20],
    },
    {
        name: 'transform matrix3d',
        rowStyle: {
            transform:
                'matrix3d(2, 0, 0, 0, 0, 3, 0, 0, 0, 0, 1, 0, 11, 13, 0, 1)',
        },
        rowRect: [130, 80, 80, 60],
    },
    {
        name: 'transform none',
        rowStyle: { transform: 'none' },
        rowRect: [130, 80, 40, 20],
    },
    {
        name: 'transform other function is identity',
        rowStyle: { transform: 'translateX(10px)' },
        rowRect: [130, 80, 40, 20],
    },
    {
        name: 'transform non-finite is identity',
        rowStyle: { transform: 'matrix(1, 0, 0, 1, Infinity, 0)' },
        rowRect: [130, 80, 40, 20],
    },
    {
        name: 'transform origin empty',
        rowStyle: { scale: '2', transformOrigin: '' },
        rowRect: [110, 70, 80, 40],
    },
    {
        name: 'transform origin px',
        rowStyle: { scale: '2', transformOrigin: '10px 5px' },
        rowRect: [110, 70, 80, 40],
    },
    {
        name: 'transform origin percent',
        rowStyle: { scale: '2', transformOrigin: '25% 25%' },
        rowRect: [110, 70, 80, 40],
    },
    {
        name: 'zero own width diagonal unscale',
        rowStyle: { width: '0px', height: '20px', scale: '2' },
        rowRect: [130, 80, 80, 40],
    },
    {
        name: 'zero own width off-diagonal keeps drawn width',
        rowStyle: { width: '0px', height: '20px', rotate: '90deg' },
        rowRect: [130, 80, 80, 40],
    },
    {
        name: 'zero own width zero scale keeps drawn width',
        rowStyle: { width: '0px', height: '20px', scale: '0' },
        rowRect: [130, 80, 80, 40],
    },
]

type PopStyle = Record<'left' | 'top' | 'width' | 'height', string>

const baseExpected: Record<string, PopStyle> = {
    // base 4d917f4
    'contain position': {
        left: '30px',
        top: '20px',
        width: '40px',
        height: '20px',
    },
    // base 4d917f4
    'contain transform': {
        left: '30px',
        top: '20px',
        width: '40px',
        height: '20px',
    },
    // base 4d917f4
    'contain translate': {
        left: '30px',
        top: '20px',
        width: '40px',
        height: '20px',
    },
    // base 4d917f4
    'contain scale': {
        left: '30px',
        top: '20px',
        width: '40px',
        height: '20px',
    },
    // base 4d917f4
    'contain rotate': {
        left: '30px',
        top: '20px',
        width: '40px',
        height: '20px',
    },
    // base 4d917f4
    'contain filter': {
        left: '30px',
        top: '20px',
        width: '40px',
        height: '20px',
    },
    // base 4d917f4
    'contain backdropFilter': {
        left: '30px',
        top: '20px',
        width: '40px',
        height: '20px',
    },
    // base 4d917f4
    'contain perspective': {
        left: '30px',
        top: '20px',
        width: '40px',
        height: '20px',
    },
    // base 4d917f4
    'contain layout': {
        left: '30px',
        top: '20px',
        width: '40px',
        height: '20px',
    },
    // base 4d917f4
    'contain paint': {
        left: '30px',
        top: '20px',
        width: '40px',
        height: '20px',
    },
    // base 4d917f4
    'contain strict': {
        left: '30px',
        top: '20px',
        width: '40px',
        height: '20px',
    },
    // base 4d917f4
    'contain content': {
        left: '30px',
        top: '20px',
        width: '40px',
        height: '20px',
    },
    // no longer a containing block by itself: this page's browser says so
    // (`sizesContain`; both answers are in binding's pop_geometry.test.ts)
    'contain container size': {
        left: '160px',
        top: '90px',
        width: '40px',
        height: '20px',
    },
    'contain container inline-size': {
        left: '160px',
        top: '90px',
        width: '40px',
        height: '20px',
    },
    // base 4d917f4
    'contain will-change transform': {
        left: '30px',
        top: '20px',
        width: '40px',
        height: '20px',
    },
    // base 4d917f4
    'contain will-change translate': {
        left: '30px',
        top: '20px',
        width: '40px',
        height: '20px',
    },
    // base 4d917f4
    'contain will-change scale': {
        left: '30px',
        top: '20px',
        width: '40px',
        height: '20px',
    },
    // base 4d917f4
    'contain will-change rotate': {
        left: '30px',
        top: '20px',
        width: '40px',
        height: '20px',
    },
    // base 4d917f4
    'contain will-change filter': {
        left: '30px',
        top: '20px',
        width: '40px',
        height: '20px',
    },
    // base 4d917f4
    'contain will-change perspective': {
        left: '30px',
        top: '20px',
        width: '40px',
        height: '20px',
    },
    // base 4d917f4
    'non-trigger static': {
        left: '160px',
        top: '90px',
        width: '40px',
        height: '20px',
    },
    // base 4d917f4
    'non-trigger none': {
        left: '160px',
        top: '90px',
        width: '40px',
        height: '20px',
    },
    // base 4d917f4
    'non-trigger empty': {
        left: '160px',
        top: '90px',
        width: '40px',
        height: '20px',
    },
    // base 4d917f4
    'page coordinates with scroll': {
        left: '47px',
        top: '33px',
        width: '40px',
        height: '20px',
    },
    // base 4d917f4
    'zero-size containing block uses unit scale': {
        left: '30px',
        top: '10px',
        width: '40px',
        height: '20px',
    },
    // base 4d917f4
    'border-box block size excludes padding from scale': {
        left: '35px',
        top: '24px',
        width: '40px',
        height: '20px',
    },
    // base 4d917f4
    'content-box block size includes padding and border': {
        left: '35px',
        top: '18px',
        width: '40px',
        height: '20px',
    },
    // base 4d917f4
    'translate one value': {
        left: '5px',
        top: '15px',
        width: '40px',
        height: '20px',
    },
    // base 4d917f4
    'translate two values': {
        left: '5px',
        top: '-5px',
        width: '40px',
        height: '20px',
    },
    // base 4d917f4
    'translate percent': {
        left: '5px',
        top: '5px',
        width: '40px',
        height: '20px',
    },
    // base 4d917f4
    'rotate deg': { left: '55px', top: '15px', width: '40px', height: '40px' },
    // base 4d917f4
    'rotate grad': {
        left: '55.00000000000001px',
        top: '15.000000000000007px',
        width: '40px',
        height: '40px',
    },
    // base 4d917f4
    'rotate rad': { left: '55px', top: '15px', width: '40px', height: '40px' },
    // base 4d917f4
    'rotate turn': { left: '55px', top: '15px', width: '40px', height: '40px' },
    // base 4d917f4
    'rotate z axis': {
        left: '55px',
        top: '15px',
        width: '40px',
        height: '40px',
    },
    // base 4d917f4
    'rotate 0 0 1 axis': {
        left: '55px',
        top: '15px',
        width: '40px',
        height: '40px',
    },
    // base 4d917f4
    'rotate x axis is ignored': {
        left: '15px',
        top: '15px',
        width: '40px',
        height: '20px',
    },
    // base 4d917f4
    'rotate garbage is ignored': {
        left: '15px',
        top: '15px',
        width: '40px',
        height: '20px',
    },
    // base 4d917f4
    'scale one value': {
        left: '15px',
        top: '15px',
        width: '40px',
        height: '20px',
    },
    // base 4d917f4
    'scale two values': {
        left: '15px',
        top: '15px',
        width: '40px',
        height: '20px',
    },
    // base 4d917f4
    'scale percent': {
        left: '15px',
        top: '15px',
        width: '40px',
        height: '20px',
    },
    // base 4d917f4
    'scale percent about center': {
        left: '5px',
        top: '10px',
        width: '40px',
        height: '20px',
    },
    // base 4d917f4
    'transform matrix': {
        left: '5px',
        top: '10px',
        width: '40px',
        height: '20px',
    },
    // base 4d917f4
    'transform matrix3d': {
        left: '4px',
        top: '2px',
        width: '40px',
        height: '20px',
    },
    // base 4d917f4
    'transform none': {
        left: '15px',
        top: '15px',
        width: '40px',
        height: '20px',
    },
    // base 4d917f4
    'transform other function is identity': {
        left: '15px',
        top: '15px',
        width: '40px',
        height: '20px',
    },
    // base 4d917f4
    'transform non-finite is identity': {
        left: '15px',
        top: '15px',
        width: '40px',
        height: '20px',
    },
    // base 4d917f4
    'transform origin empty': {
        left: '25px',
        top: '20px',
        width: '40px',
        height: '20px',
    },
    // base 4d917f4
    'transform origin px': {
        left: '15px',
        top: '15px',
        width: '40px',
        height: '20px',
    },
    // base 4d917f4
    'transform origin percent': {
        left: '15px',
        top: '15px',
        width: '40px',
        height: '20px',
    },
    // base 4d917f4
    'zero own width diagonal unscale': {
        left: '15px',
        top: '15px',
        width: '20px',
        height: '20px',
    },
    // base 4d917f4
    'zero own width off-diagonal keeps drawn width': {
        left: '35px',
        top: '15px',
        width: '40px',
        height: '20px',
    },
    // base 4d917f4
    'zero own width zero scale keeps drawn width': {
        left: '15px',
        top: '15px',
        width: '40px',
        height: '20px',
    },
}

async function runPopCase(row: GeometryCase) {
    const clock = createManualClock()
    const styles = new Map<Element, CSSStyleDeclaration>()
    let viewContainer: HTMLElement | null = null
    const styleSpy = vi
        .spyOn(window, 'getComputedStyle')
        .mockImplementation((node: Element) => styles.get(node) ?? fakeStyle())

    function Row() {
        const presence = usePresence(fadeOut, { clock: clock.clock })
        return (
            <div
                ref={presence.ref}
                data-node="row"
                style={presence.style as CSSProperties}
            />
        )
    }

    function App({ show }: { show: boolean }) {
        return (
            <div data-node="block">
                <div data-node="near">
                    <AnimatePresence initial={false} mode="popLayout">
                        {show && <Row key="row" />}
                    </AnimatePresence>
                </div>
            </div>
        )
    }

    const scrollXDescriptor = Object.getOwnPropertyDescriptor(window, 'scrollX')
    const scrollYDescriptor = Object.getOwnPropertyDescriptor(window, 'scrollY')
    if (row.pageScroll) {
        Object.defineProperty(window, 'scrollX', {
            configurable: true,
            value: row.pageScroll[0],
        })
        Object.defineProperty(window, 'scrollY', {
            configurable: true,
            value: row.pageScroll[1],
        })
    }

    const view = await mount(<App show={true} />)
    viewContainer = view.container
    try {
        const element = view.container.querySelector(
            '[data-node="row"]'
        ) as HTMLElement
        const near = view.container.querySelector(
            '[data-node="near"]'
        ) as HTMLElement
        const block = view.container.querySelector(
            '[data-node="block"]'
        ) as HTMLElement
        const blockStyle = fakeStyle({
            ...containingBlockBase,
            ...(row.blockStyle ?? { position: 'relative' }),
        })
        const elementStyle = fakeStyle({ ...rowBase, ...row.rowStyle })
        styles.set(element, elementStyle)
        styles.set(near, fakeStyle())
        styles.set(block, blockStyle)
        styles.set(viewContainer, fakeStyle())
        styles.set(document.body, fakeStyle())
        styles.set(document.documentElement, fakeStyle())

        const rowRect = row.rowRect ?? ([160, 90, 80, 40] as const)
        const blockRect = row.blockRect ?? ([100, 50, 400, 200] as const)
        element.getBoundingClientRect = () => fakeRect(...rowRect)
        block.getBoundingClientRect = () => fakeRect(...blockRect)
        block.scrollLeft = row.scrollLeft ?? 0
        block.scrollTop = row.scrollTop ?? 0

        await view.rerender(<App show={false} />)
        const exiting = view.container.querySelector(
            '[data-node="row"]'
        ) as HTMLElement
        const actual = {
            left: exiting.style.left,
            top: exiting.style.top,
            width: exiting.style.width,
            height: exiting.style.height,
        }
        await act(async () => clock.frames(20))
        return actual
    } finally {
        styleSpy.mockRestore()
        await view.unmount()
        if (scrollXDescriptor)
            Object.defineProperty(window, 'scrollX', scrollXDescriptor)
        if (scrollYDescriptor)
            Object.defineProperty(window, 'scrollY', scrollYDescriptor)
    }
}

async function runReadOrder(containingBlock: boolean): Promise<string[]> {
    const clock = createManualClock()
    const log: string[] = []
    const styles = new Map<Element, CSSStyleDeclaration>()
    const labels = new Map<Element, string>()
    let recording = false
    let element: HTMLElement | null = null

    const styleSpy = vi
        .spyOn(window, 'getComputedStyle')
        .mockImplementation((node: Element) => {
            if (recording) log.push(`style:${labels.get(node) ?? 'unknown'}`)
            const style = styles.get(node) ?? fakeStyle()
            if (recording && node === element) recording = false
            return style
        })

    function Row() {
        const presence = usePresence(fadeOut, { clock: clock.clock })
        return (
            <div
                ref={presence.ref}
                data-node="row"
                style={presence.style as CSSProperties}
            />
        )
    }

    function App({ show }: { show: boolean }) {
        return (
            <div data-node="block">
                <div data-node="far">
                    <div data-node="near">
                        <AnimatePresence initial={false} mode="popLayout">
                            {show && <Row key="row" />}
                        </AnimatePresence>
                    </div>
                </div>
            </div>
        )
    }

    const view = await mount(<App show={true} />)
    try {
        element = view.container.querySelector(
            '[data-node="row"]'
        ) as HTMLElement
        const near = view.container.querySelector(
            '[data-node="near"]'
        ) as HTMLElement
        const far = view.container.querySelector(
            '[data-node="far"]'
        ) as HTMLElement
        const block = view.container.querySelector(
            '[data-node="block"]'
        ) as HTMLElement

        for (const [node, label] of [
            [element, 'row'],
            [near, 'near'],
            [far, 'far'],
            [block, 'block'],
            [view.container, 'container'],
            [document.body, 'body'],
            [document.documentElement, 'html'],
        ] as const) {
            labels.set(node, label)
        }

        styles.set(element, fakeStyle(rowBase))
        styles.set(near, fakeStyle())
        styles.set(far, fakeStyle())
        styles.set(
            block,
            fakeStyle(
                containingBlock
                    ? {
                          ...containingBlockBase,
                          position: 'relative',
                      }
                    : {}
            )
        )
        styles.set(view.container, fakeStyle())
        styles.set(document.body, fakeStyle())
        styles.set(document.documentElement, fakeStyle())

        element.getBoundingClientRect = () => {
            recording = true
            log.push('rect:row')
            return fakeRect(160, 90, 80, 40)
        }
        block.getBoundingClientRect = () => {
            if (recording) log.push('rect:block')
            return fakeRect(100, 50, 400, 200)
        }

        await view.rerender(<App show={false} />)
        await act(async () => clock.frames(20))
        return log
    } finally {
        styleSpy.mockRestore()
        await view.unmount()
    }
}

describe('popLayout geometry characterization', () => {
    it.each(geometryCases)('$name', async (row) => {
        expect(await runPopCase(row)).toEqual(baseExpected[row.name])
    })

    it.each([
        [
            'with containing block',
            true,
            // base 4d917f4
            [
                'rect:row',
                'style:near',
                'style:far',
                'style:block',
                'rect:block',
                'style:row',
            ],
        ],
        [
            'without containing block',
            false,
            // base 4d917f4
            [
                'rect:row',
                'style:near',
                'style:far',
                'style:block',
                'style:container',
                'style:body',
                'style:html',
                'style:row',
            ],
        ],
    ] as const)('read order %s', async (_name, containing, expected) => {
        expect(await runReadOrder(containing)).toEqual(expected)
    })
})

it('characterizes a containing block scaled 2x horizontally and 1x vertically', async () => {
    expect(
        await runPopCase({
            name: 'non-uniform block scale x',
            blockStyle: { position: 'relative' },
            blockRect: [100, 50, 400, 100],
            rowStyle: { width: '0px', height: '0px' },
            rowRect: [160, 90, 80, 40],
        })
    ).toEqual(
        // base 4d917f4
        { left: '30px', top: '40px', width: '40px', height: '40px' }
    )
})

it('characterizes a containing block scaled 1x horizontally and 2x vertically', async () => {
    expect(
        await runPopCase({
            name: 'non-uniform block scale y',
            blockStyle: { position: 'relative' },
            blockRect: [100, 50, 200, 200],
            rowStyle: { width: '0px', height: '0px' },
            rowRect: [160, 90, 80, 40],
        })
    ).toEqual(
        // base 4d917f4
        { left: '60px', top: '20px', width: '80px', height: '20px' }
    )
})

it('characterizes zero CSS size with non-uniform own scale 2 3', async () => {
    expect(
        await runPopCase({
            name: 'own scale 2 3 with zero CSS size',
            blockStyle: {},
            rowStyle: { width: '0px', height: '0px', scale: '2 3' },
            rowRect: [130, 80, 80, 60],
        })
    ).toEqual(
        // base 4d917f4
        { left: '130px', top: '80px', width: '40px', height: '20px' }
    )
})

it('characterizes zero CSS width through a negative own scale', async () => {
    expect(
        await runPopCase({
            name: 'negative own scale',
            blockStyle: {},
            rowStyle: { width: '0px', height: '20px', scale: '-2' },
            rowRect: [130, 80, 80, 40],
        })
    ).toEqual(
        // base 4d917f4
        { left: '210px', top: '120px', width: '40px', height: '20px' }
    )
})

it('characterizes zero CSS width through a negative transform matrix', async () => {
    expect(
        await runPopCase({
            name: 'negative own matrix',
            blockStyle: {},
            rowStyle: {
                width: '0px',
                height: '20px',
                transform: 'matrix(-1, 0, 0, 1, 0, 0)',
            },
            rowRect: [130, 80, 40, 20],
        })
    ).toEqual(
        // base 4d917f4
        { left: '170px', top: '80px', width: '40px', height: '20px' }
    )
})

it('characterizes a 90deg rotation with explicit CSS size', async () => {
    expect(
        await runPopCase({
            name: 'rotate 90 with CSS size',
            blockStyle: {},
            rowStyle: { width: '40px', height: '20px', rotate: '90deg' },
            rowRect: [130, 80, 20, 40],
        })
    ).toEqual(
        // base 4d917f4
        { left: '150px', top: '80px', width: '40px', height: '20px' }
    )
})

it('characterizes a 90deg rotation with zero CSS width and height', async () => {
    expect(
        await runPopCase({
            name: 'rotate 90 without CSS size',
            blockStyle: {},
            rowStyle: { width: '0px', height: '0px', rotate: '90deg' },
            rowRect: [130, 80, 20, 40],
        })
    ).toEqual(
        // base 4d917f4
        { left: '170px', top: '80px', width: '20px', height: '40px' }
    )
})

it('characterizes a 90deg rotation with zero CSS height', async () => {
    expect(
        await runPopCase({
            name: 'rotate 90 with zero CSS height',
            blockStyle: {},
            rowStyle: { width: '40px', height: '0px', rotate: '90deg' },
            rowRect: [130, 80, 20, 40],
        })
    ).toEqual(
        // base 4d917f4
        { left: '170px', top: '80px', width: '40px', height: '40px' }
    )
})

it('characterizes the unique minimum corner of a 90deg rotated authored matrix', async () => {
    expect(
        await runPopCase({
            name: 'rotate 90 unique minimum corner',
            blockStyle: {},
            rowStyle: {
                width: '40px',
                height: '20px',
                rotate: '90deg',
                transform: 'matrix(-1, -1, 1, 6.123233995736766e-17, 0, 0)',
            },
            rowRect: [130, 80, 40, 40],
        })
    ).toEqual(
        // base 4d917f4
        { left: '130px', top: '120px', width: '40px', height: '20px' }
    )
})

it('characterizes the off-diagonal zero-height fallback after a 90deg rotation', async () => {
    expect(
        await runPopCase({
            name: 'rotate 90 zero-height off-diagonal fallback',
            blockStyle: {},
            rowStyle: {
                width: '40px',
                height: '0px',
                rotate: '90deg',
                transform: 'matrix(-6.123233995736766e-17, 1, 2, 1, 0, 0)',
            },
            rowRect: [130, 80, 80, 80],
        })
    ).toEqual(
        // base 4d917f4
        { left: '250px', top: '80px', width: '40px', height: '80px' }
    )
})
