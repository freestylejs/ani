import { describe, expect, it } from 'vitest'
import {
    type PopReaders,
    type PopRect,
    type PopStyle,
    type PopView,
    popBox,
} from '../pop_geometry'

type Box = readonly [left: number, top: number, width: number, height: number]

interface GeometryCase {
    name: string
    blockStyle?: Partial<PopStyle>
    rowStyle?: Partial<PopStyle>
    rowRect?: Box
    blockRect?: Box
    scrollLeft?: number
    scrollTop?: number
    pageScroll?: readonly [x: number, y: number]
    viewNull?: boolean
    omitContainerType?: boolean
}

const containingBlockBase = {
    width: '200px',
    height: '100px',
    boxSizing: 'border-box',
} satisfies Partial<PopStyle>

const rowBase = {
    width: '40px',
    height: '20px',
    boxSizing: 'border-box',
    transformOrigin: '0px 0px',
} satisfies Partial<PopStyle>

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
        name: 'rotate unknown unit is ignored',
        rowStyle: { rotate: '1foo' },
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
    {
        name: 'zero own height diagonal unscale',
        rowStyle: { width: '40px', height: '0px', scale: '2' },
        rowRect: [130, 80, 80, 40],
    },
    {
        name: 'zero own height off-diagonal keeps drawn height',
        rowStyle: { width: '40px', height: '0px', rotate: '90deg' },
        rowRect: [130, 80, 80, 40],
    },
    {
        name: 'zero own height zero scale keeps drawn height',
        rowStyle: { width: '40px', height: '0px', scale: '0' },
        rowRect: [130, 80, 80, 40],
    },
    {
        name: 'null view page coordinates',
        blockStyle: {},
        rowRect: [30, 10, 40, 20],
        viewNull: true,
    },
    {
        name: 'missing containerType non-trigger',
        blockStyle: {},
        omitContainerType: true,
    },
]

type ExpectedStyle = Record<'left' | 'top' | 'width' | 'height', string>

const baseExpected: Record<string, ExpectedStyle> = {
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
    // base 4d917f4
    'contain container size': {
        left: '30px',
        top: '20px',
        width: '40px',
        height: '20px',
    },
    // base 4d917f4
    'contain container inline-size': {
        left: '30px',
        top: '20px',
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
    'rotate unknown unit is ignored': {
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
    // base 4d917f4
    'zero own height diagonal unscale': {
        left: '15px',
        top: '15px',
        width: '40px',
        height: '10px',
    },
    // base 4d917f4
    'zero own height off-diagonal keeps drawn height': {
        left: '35px',
        top: '15px',
        width: '40px',
        height: '20px',
    },
    // base 4d917f4
    'zero own height zero scale keeps drawn height': {
        left: '15px',
        top: '15px',
        width: '40px',
        height: '20px',
    },
    // base 4d917f4
    'null view page coordinates': {
        left: '30px',
        top: '10px',
        width: '40px',
        height: '20px',
    },
    // base 4d917f4
    'missing containerType non-trigger': {
        left: '160px',
        top: '90px',
        width: '40px',
        height: '20px',
    },
}

interface FakeNode {
    label: string
    parent: FakeNode | null
    style: PopStyle
    rect: PopRect
    scrollLeft: number
    scrollTop: number
    view: PopView | null
}

function fakeStyle(partial: Partial<PopStyle> = {}): PopStyle {
    return {
        position: 'static',
        transform: 'none',
        translate: 'none',
        scale: 'none',
        rotate: 'none',
        filter: 'none',
        backdropFilter: 'none',
        perspective: 'none',
        contain: '',
        containerType: '',
        willChange: '',
        width: '0px',
        height: '0px',
        boxSizing: 'border-box',
        paddingLeft: '0px',
        paddingRight: '0px',
        paddingTop: '0px',
        paddingBottom: '0px',
        borderLeftWidth: '0px',
        borderRightWidth: '0px',
        borderTopWidth: '0px',
        borderBottomWidth: '0px',
        transformOrigin: '',
        ...partial,
    }
}

function fakeRect(
    left: number,
    top: number,
    width: number,
    height: number
): PopRect {
    return { left, top, width, height }
}

function fakeNode(label: string, parent: FakeNode | null): FakeNode {
    return {
        label,
        parent,
        style: fakeStyle(),
        rect: fakeRect(0, 0, 0, 0),
        scrollLeft: 0,
        scrollTop: 0,
        view: null,
    }
}

function createReaders(
    log?: string[],
    sizesContain = true
): PopReaders<FakeNode> {
    return {
        sizesContain: () => sizesContain,
        zoom: () => 1,
        parent: (node) => {
            log?.push(`parent:${node.label}`)
            return node.parent
        },
        style: (node) => {
            log?.push(`style:${node.label}`)
            return node.style
        },
        rect: (node) => {
            log?.push(`rect:${node.label}`)
            return node.rect
        },
        scrollLeft: (node) => {
            log?.push(`scrollLeft:${node.label}`)
            return node.scrollLeft
        },
        scrollTop: (node) => {
            log?.push(`scrollTop:${node.label}`)
            return node.scrollTop
        },
        view: (node) => {
            log?.push(`view:${node.label}`)
            return node.view
        },
    }
}

function geometryGraph(row: GeometryCase): FakeNode {
    const html = fakeNode('html', null)
    const body = fakeNode('body', html)
    const container = fakeNode('container', body)
    const block = fakeNode('block', container)
    const near = fakeNode('near', block)
    const element = fakeNode('row', near)

    block.style = fakeStyle({
        ...containingBlockBase,
        ...(row.blockStyle ?? { position: 'relative' }),
    })
    if (row.omitContainerType) delete block.style.containerType
    element.style = fakeStyle({ ...rowBase, ...row.rowStyle })
    element.rect = fakeRect(...(row.rowRect ?? ([160, 90, 80, 40] as const)))
    block.rect = fakeRect(...(row.blockRect ?? ([100, 50, 400, 200] as const)))
    block.scrollLeft = row.scrollLeft ?? 0
    block.scrollTop = row.scrollTop ?? 0
    const [scrollX, scrollY] = row.pageScroll ?? [0, 0]
    element.view = row.viewNull ? null : { scrollX, scrollY }

    return element
}

function expectedStyle(box: PopRect): ExpectedStyle {
    return {
        left: `${box.left}px`,
        top: `${box.top}px`,
        width: `${box.width}px`,
        height: `${box.height}px`,
    }
}

function readOrderGraph(containingBlock: boolean): FakeNode {
    const html = fakeNode('html', null)
    const body = fakeNode('body', html)
    const container = fakeNode('container', body)
    const block = fakeNode('block', container)
    const far = fakeNode('far', block)
    const near = fakeNode('near', far)
    const element = fakeNode('row', near)

    element.style = fakeStyle(rowBase)
    element.rect = fakeRect(160, 90, 80, 40)
    block.style = fakeStyle(
        containingBlock
            ? {
                  ...containingBlockBase,
                  position: 'relative',
              }
            : {}
    )
    block.rect = fakeRect(100, 50, 400, 200)
    element.view = { scrollX: 0, scrollY: 0 }
    return element
}

describe('pop geometry', () => {
    it.each(geometryCases)('$name', (row) => {
        const element = geometryGraph(row)
        expect(expectedStyle(popBox(element, createReaders()))).toEqual(
            baseExpected[row.name]
        )
    })

    it.each<Partial<PopStyle>>([
        { contentVisibility: 'auto' },
        { transformStyle: 'preserve-3d' },
        { willChange: 'position' },
        { willChange: 'contain' },
    ])('counts from a block of %j', (blockStyle) => {
        const row = { name: '', blockStyle }
        expect(popBox(geometryGraph(row), createReaders())).toEqual(
            popBox(
                geometryGraph({
                    name: '',
                    blockStyle: { position: 'relative' },
                }),
                createReaders()
            )
        )
    })

    it('passes a size container by, in a browser that does', () => {
        const row = { name: '', blockStyle: { containerType: 'inline-size' } }
        expect(popBox(geometryGraph(row), createReaders([], false))).toEqual(
            popBox(geometryGraph({ name: '', blockStyle: {} }), createReaders())
        )
    })

    it('counts from the middle of a block that is turned', () => {
        // 200 x 100 with a 2px border at 50, 50, turned by 30deg about its
        // middle (150, 100); a child of 40 x 20 at 30, 10 in its padding box
        const turn = Math.PI / 6
        const cos = Math.cos(turn)
        const sin = Math.sin(turn)
        const drawn = (w: number, h: number, x: number, y: number) => {
            const width = w * cos + h * sin
            const height = w * sin + h * cos
            return [
                150 + x * cos - y * sin - width / 2,
                100 + x * sin + y * cos - height / 2,
                width,
                height,
            ] as const
        }
        const row = {
            name: '',
            blockStyle: {
                position: 'relative',
                rotate: '30deg',
                width: '200px',
                height: '100px',
                borderLeftWidth: '2px',
                borderTopWidth: '2px',
                paddingLeft: '0px',
                paddingTop: '0px',
                transformOrigin: '100px 50px',
            },
            blockRect: drawn(200, 100, 0, 0),
            rowStyle: { width: '40px', height: '20px' },
            rowRect: drawn(40, 20, 2 + 30 + 20 - 100, 2 + 10 + 10 - 50),
        }
        const box = popBox(geometryGraph(row), createReaders())
        expect(box.left).toBeCloseTo(30, 9)
        expect(box.top).toBeCloseTo(10, 9)
        expect([box.width, box.height]).toEqual([40, 20])
    })

    it.each([
        [
            'with containing block',
            true,
            // base 4d917f4 style/rect order, with the injected reads made explicit
            [
                'rect:row',
                'parent:row',
                'style:near',
                'parent:near',
                'style:far',
                'parent:far',
                'style:block',
                'rect:block',
                'scrollLeft:block',
                'scrollTop:block',
                'style:row',
            ],
        ],
        [
            'without containing block',
            false,
            // base 4d917f4 style/rect order, with the injected reads made explicit
            [
                'rect:row',
                'parent:row',
                'style:near',
                'parent:near',
                'style:far',
                'parent:far',
                'style:block',
                'parent:block',
                'style:container',
                'parent:container',
                'style:body',
                'parent:body',
                'style:html',
                'parent:html',
                'view:row',
                'style:row',
            ],
        ],
    ] as const)('reader order %s', (_name, containing, expected) => {
        const log: string[] = []
        const element = readOrderGraph(containing)
        popBox(element, createReaders(log))
        expect(log).toEqual(expected)
    })
})

it('handles a containing block scaled 2x horizontally and 1x vertically', () => {
    const element = geometryGraph({
        name: 'handles a containing block scaled 2x horizontally and 1x vertically',
        blockStyle: { position: 'relative' },
        blockRect: [100, 50, 400, 100],
        rowStyle: { width: '0px', height: '0px' },
        rowRect: [160, 90, 80, 40],
    })
    expect(expectedStyle(popBox(element, createReaders()))).toEqual(
        // base 4d917f4
        { left: '30px', top: '40px', width: '40px', height: '40px' }
    )
})

it('handles a containing block scaled 1x horizontally and 2x vertically', () => {
    const element = geometryGraph({
        name: 'handles a containing block scaled 1x horizontally and 2x vertically',
        blockStyle: { position: 'relative' },
        blockRect: [100, 50, 200, 200],
        rowStyle: { width: '0px', height: '0px' },
        rowRect: [160, 90, 80, 40],
    })
    expect(expectedStyle(popBox(element, createReaders()))).toEqual(
        // base 4d917f4
        { left: '60px', top: '20px', width: '80px', height: '20px' }
    )
})

it('unscales zero CSS size with non-uniform own scale 2 3', () => {
    const element = geometryGraph({
        name: 'unscales zero CSS size with non-uniform own scale 2 3',
        blockStyle: {},
        rowStyle: { width: '0px', height: '0px', scale: '2 3' },
        rowRect: [130, 80, 80, 60],
    })
    expect(expectedStyle(popBox(element, createReaders()))).toEqual(
        // base 4d917f4
        { left: '130px', top: '80px', width: '40px', height: '20px' }
    )
})

it('unscales zero CSS width through a negative own scale', () => {
    const element = geometryGraph({
        name: 'unscales zero CSS width through a negative own scale',
        blockStyle: {},
        rowStyle: { width: '0px', height: '20px', scale: '-2' },
        rowRect: [130, 80, 80, 40],
    })
    expect(expectedStyle(popBox(element, createReaders()))).toEqual(
        // base 4d917f4
        { left: '210px', top: '120px', width: '40px', height: '20px' }
    )
})

it('unscales zero CSS width through a negative transform matrix', () => {
    const element = geometryGraph({
        name: 'unscales zero CSS width through a negative transform matrix',
        blockStyle: {},
        rowStyle: {
            width: '0px',
            height: '20px',
            transform: 'matrix(-1, 0, 0, 1, 0, 0)',
        },
        rowRect: [130, 80, 40, 20],
    })
    expect(expectedStyle(popBox(element, createReaders()))).toEqual(
        // base 4d917f4
        { left: '170px', top: '80px', width: '40px', height: '20px' }
    )
})

it('lifts a 90deg rotation with explicit CSS size', () => {
    const element = geometryGraph({
        name: 'lifts a 90deg rotation with explicit CSS size',
        blockStyle: {},
        rowStyle: { width: '40px', height: '20px', rotate: '90deg' },
        rowRect: [130, 80, 20, 40],
    })
    expect(expectedStyle(popBox(element, createReaders()))).toEqual(
        // base 4d917f4
        { left: '150px', top: '80px', width: '40px', height: '20px' }
    )
})

it('lifts a 90deg rotation with zero CSS width and height', () => {
    const element = geometryGraph({
        name: 'lifts a 90deg rotation with zero CSS width and height',
        blockStyle: {},
        rowStyle: { width: '0px', height: '0px', rotate: '90deg' },
        rowRect: [130, 80, 20, 40],
    })
    expect(expectedStyle(popBox(element, createReaders()))).toEqual(
        // base 4d917f4
        { left: '170px', top: '80px', width: '20px', height: '40px' }
    )
})

it('lifts a 90deg rotation with zero CSS height', () => {
    const element = geometryGraph({
        name: 'lifts a 90deg rotation with zero CSS height',
        blockStyle: {},
        rowStyle: { width: '40px', height: '0px', rotate: '90deg' },
        rowRect: [130, 80, 20, 40],
    })
    expect(expectedStyle(popBox(element, createReaders()))).toEqual(
        // base 4d917f4
        { left: '170px', top: '80px', width: '40px', height: '40px' }
    )
})

it('keeps the unique minimum corner of a 90deg rotated authored matrix', () => {
    const element = geometryGraph({
        name: 'keeps the unique minimum corner of a 90deg rotated authored matrix',
        blockStyle: {},
        rowStyle: {
            width: '40px',
            height: '20px',
            rotate: '90deg',
            transform: 'matrix(-1, -1, 1, 6.123233995736766e-17, 0, 0)',
        },
        rowRect: [130, 80, 40, 40],
    })
    expect(expectedStyle(popBox(element, createReaders()))).toEqual(
        // base 4d917f4
        { left: '130px', top: '120px', width: '40px', height: '20px' }
    )
})

it('keeps the off-diagonal zero-height fallback after a 90deg rotation', () => {
    const element = geometryGraph({
        name: 'keeps the off-diagonal zero-height fallback after a 90deg rotation',
        blockStyle: {},
        rowStyle: {
            width: '40px',
            height: '0px',
            rotate: '90deg',
            transform: 'matrix(-6.123233995736766e-17, 1, 2, 1, 0, 0)',
        },
        rowRect: [130, 80, 80, 80],
    })
    expect(expectedStyle(popBox(element, createReaders()))).toEqual(
        // base 4d917f4
        { left: '250px', top: '80px', width: '40px', height: '80px' }
    )
})
