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

const geometryCases: GeometryCase[] = [
    {
        name: 'page coordinates with scroll',
        pageScroll: [17, 23],
        rowRect: [30, 10, 40, 20],
        blockStyle: {},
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
    'page coordinates with scroll': {
        left: '47px',
        top: '33px',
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
        left: '55px',
        top: '15px',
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

/** The scale of the row's containing block (the page without one), and where its padding box starts. */
function frameOf(row: GeometryCase, [left, top, width, height]: Box) {
    const [pageX, pageY] = row.pageScroll ?? [0, 0]
    if (row.blockStyle && Object.keys(row.blockStyle).length === 0)
        return [1, 1, -pageX, -pageY] as const
    const style: Partial<CSSStyleDeclaration> = {
        ...containingBlockBase,
        ...row.blockStyle,
    }
    const px = (value?: string) => Number.parseFloat(value ?? '') || 0
    const around = (...values: (string | undefined)[]) =>
        style.boxSizing === 'border-box'
            ? 0
            : values.reduce((sum, value) => sum + px(value), 0)
    const sx =
        width /
        (px(style.width) +
            around(
                style.paddingLeft,
                style.paddingRight,
                style.borderLeftWidth,
                style.borderRightWidth
            ))
    const sy =
        height /
        (px(style.height) +
            around(
                style.paddingTop,
                style.paddingBottom,
                style.borderTopWidth,
                style.borderBottomWidth
            ))
    return [
        sx,
        sy,
        left + (px(style.borderLeftWidth) - (row.scrollLeft ?? 0)) * sx,
        top + (px(style.borderTopWidth) - (row.scrollTop ?? 0)) * sy,
    ] as const
}

async function runPopCase(row: GeometryCase) {
    const clock = createManualClock()
    const styles = new Map<Element, CSSStyleDeclaration>()
    let viewContainer: HTMLElement | null = null
    let rects: { mockRestore(): void } | null = null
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
        // the browser's part: where it draws a point that is set in the block
        const frame = frameOf(row, blockRect)
        rects = vi
            .spyOn(Element.prototype, 'getBoundingClientRect')
            .mockImplementation(function (this: HTMLElement) {
                expect(this.localName).toBe('ani-point')
                const [sx, sy, left, top] = frame
                return fakeRect(
                    left + Number.parseFloat(this.style.left) * sx,
                    top + Number.parseFloat(this.style.top) * sy,
                    0,
                    0
                )
            })

        await view.rerender(<App show={false} />)
        const exiting = view.container.querySelector(
            '[data-node="row"]'
        ) as HTMLElement
        // nothing of the measuring is left in the page
        expect(view.container.querySelector('ani-point')).toBeNull()
        const px = (value: string) =>
            `${Number(Number.parseFloat(value).toFixed(6)) + 0}px`
        const actual = {
            left: px(exiting.style.left),
            top: px(exiting.style.top),
            width: px(exiting.style.width),
            height: px(exiting.style.height),
        }
        await act(async () => clock.frames(20))
        return actual
    } finally {
        rects?.mockRestore()
        styleSpy.mockRestore()
        await view.unmount()
    }
}

describe('popLayout geometry characterization', () => {
    it.each(geometryCases)('$name', async (row) => {
        expect(await runPopCase(row)).toEqual(baseExpected[row.name])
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
