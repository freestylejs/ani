import { describe, it } from 'vitest'
import { cssOf } from '~/style/keys'
import { ani } from '..'
import type { LengthName, PlainName } from '../styles'
import { bench, box, host, is, line, near } from './kit'

describe('drawing', () => {
    it('a render function draws all keys at once', () => {
        const b = bench(),
            e = box(),
            m = ani.value({ p: 0 }, { clock: b.clock })
        m.bind(e, (v) => ({
            clipPath: `inset(0 ${100 - v.p * 100}% 0 0)`,
            '--p': v.p,
        }))
        m.to({ p: 1 })
        b.run(3)
        is([e.style.clipPath, e.style['--p']], ['inset(0 0% 0 0)', '1'])
    })

    it('a color goes its way in any style, and counts as none of its lengths', () => {
        const b = bench(),
            e = box(),
            m = ani.value(
                { c: ani.color('#fff'), y: 0, b: 4 },
                { clock: b.clock }
            )
        m.bind(
            e,
            ani.style({
                color: ani.css`${'c'}`,
                borderColor: ani.css`${'c'}`,
                boxShadow: ani.css`${'c'} 0px ${'y'}px ${'b'}px`,
            })
        )
        m.set({ c: '#00f', y: -3, b: -2 })
        b.run(0.1)
        // blue is below 0 on both of its axes
        is(
            [e.style.borderColor, e.style.boxShadow],
            [e.style.color, `${e.style.color} 0px -3px 0px`]
        )
        is(/^oklab\(0\.45\d* -0\.03\d* -0\.31/.test(e.style.color!), true)
    })

    it('a color half transparent is the color still: CSS mixes them so', () => {
        const b = bench(),
            e = box(),
            m = ani.value({ color: ani.color('red') }, { clock: b.clock })
        m.bind(e)
        m.to(
            { color: 'transparent' },
            ani.curve({ duration: 1, ease: 'linear' })
        )
        b.run(0.5)
        is(
            e.style.color,
            ani.value({ color: ani.color('rgb(255 0 0 / 0.5)') }).value.color
        )
        b.run(0.6)
        is(e.style.color, 'oklab(0 0 0 / 0)')
    })

    it('a number past what CSS takes is drawn as the nearest it does', () => {
        const b = bench(),
            plain = box(),
            text = box(),
            m = ani.value({ width: 300, b: 10 }, { clock: b.clock })
        m.bind(
            plain,
            ani.style({
                width: ani.css`${'width'}px`,
                filter: ani.css`blur(${'b'}px)`,
                opacity: ani.css`${'width'}%`,
            })
        )
        m.bind(
            text,
            ani.style({
                // the sum is what CSS has to take, and not its parts
                width: ani.css`calc(400px - ${'b'}px)`,
                translate: ani.css`-${'b'}px 0`,
            })
        )
        const seen = () => [
            plain.style.width,
            plain.style.filter,
            plain.style.opacity,
            text.style.width,
            text.style.translate,
        ]
        is(seen(), [
            '300px',
            'blur(10px)',
            '100%',
            'calc(400px - 10px)',
            '-10px 0',
        ])
        m.set({ width: -20, b: -4 })
        b.run(0.1)
        is(seen(), ['0px', 'blur(0px)', '0%', 'calc(400px - -4px)', '4px 0'])
    })

    it('onUpdate draws text, SVG or a canvas', () => {
        const b = bench(),
            m = ani.value({ n: 0 }, { clock: b.clock })
        let text = ''
        m.onUpdate(({ value }) => (text = String(Math.round(value.n))))
        m.to({ n: 100 }, line(1))
        b.run(0.5)
        is(text, '50')
    })

    it('the first style is there before anything moves', () => {
        const e = box()
        ani.value(
            { opacity: 0, translateY: 20 },
            { clock: bench().clock }
        ).bind(e)
        is([e.style.opacity, e.style.transform], ['0', 'translateY(20px)'])
    })

    it('redraw() draws the same values after a resize', () => {
        const e = box(),
            m = ani.value({ p: 0.5 }, { clock: bench().clock })
        let w = 100
        m.bind(e, (v) => ({ width: `${v.p * w}px` }))
        w = 300
        m.redraw()
        is(e.style.width, '150px')
    })

    it('an element bound in flight starts from the values now', () => {
        const b = bench(),
            e = box(),
            m = ani.value({ opacity: 0 }, { clock: b.clock })
        m.to({ opacity: 1 }, line(1))
        b.run(0.5)
        m.bind(e)
        near(+e.style.opacity, 0.5)
    })

    it('styles that move alike and styles that part are written as each one says', () => {
        const b = bench(),
            e = box(),
            m = ani.value(
                { translateX: 0, translateY: 0, scale: 1 },
                { clock: b.clock }
            )
        m.bind(e)
        const drawn = (x: string, y: string, scale: string) =>
            is(
                e.style.transform,
                `translateX(${x}px) translateY(${y}px) scale(${scale})`
            )
        m.to({ translateX: 100, translateY: 100 }, line(1))
        b.run(0.25)
        drawn('25', '25', '1')
        m.to({ translateY: 0, scale: 2 }, line(1))
        b.run(0.25)
        drawn('50', '18.75', '1.25')
        // back on one number
        m.set({ translateX: 7, translateY: 7, scale: 7 })
        drawn('7', '7', '7')
    })

    it('an element is no longer written once unbound', () => {
        const b = bench(),
            e = box(),
            m = ani.value({ opacity: 0 }, { clock: b.clock }),
            off = m.bind(e)
        off()
        m.to({ opacity: 1 })
        b.run(1)
        is(e.style.opacity, '0')
    })
})

describe('what a number means', () => {
    /** A key, a number, and what CSS is given. */
    const table = [
        ['gap', 8, '8px'],
        ['fontSize', 12.5, '12.5px'],
        ['maxHeight', 40, '40px'],
        ['borderTopLeftRadius', 4, '4px'],
        ['insetInlineStart', 2, '2px'],
        ['letterSpacing', -0.5, '-0.5px'],
        ['lineHeight', 1.5, '1.5'],
        ['fontWeight', 450.5, '450.5'],
        ['strokeDashoffset', 0.25, '0.25'],
        ['--gap', 8, '8'],
        ['zIndex', 2.6, '3'],
        ['order', -1.2, '-1'],
    ] as const

    it('is the same as a key, from a render function, first and later', () => {
        for (const [key, number, text] of table) {
            const b = bench()
            const own = box()
            const said = box()
            const m = ani.value({ [key]: 0 }, { clock: b.clock })
            m.bind(own)
            m.bind(said, (v) => ({ [key]: v[key]! }))
            m.to({ [key]: number }, line(0.1))
            b.run(0.2)
            is([key, own.style[key], said.style[key]], [key, text, text])

            const start = ani.value({ [key]: number }, { clock: b.clock })
            const first = box()
            start.bind(first)
            is([key, first.style[key]], [key, text])
        }
    })

    it('is the same as the browser draws it, and as keyframes', () => {
        for (const [key, number, text] of table) {
            const page = host()
            const own = box()
            const said = box()
            const m = ani.value({ [key]: 0 }, { engine: page.engine })
            m.bind(own)
            m.bind(said, (v) => ({ [key]: v[key]! }))
            m.to({ [key]: number }, line(0.1))
            page.pass(10)
            for (const element of [own, said]) {
                const last = element.runs[0]!.frames.at(-1) as Record<
                    string,
                    unknown
                >
                is([key, String(last[key])], [key, text])
            }
            const { keyframes } = ani.keyframes(
                ani.sequence([
                    ani.set({ [key]: 0 }),
                    ani.to({ [key]: number }, line(0.1)),
                ])
            )
            is([key, String(keyframes.at(-1)![key])], [key, text])
        }
    })

    it('is what the types say of the name', () => {
        // all of them: one too few or too many does not compile
        const plain: Record<PlainName, true> = {
            animationIterationCount: true,
            aspectRatio: true,
            borderImageOutset: true,
            borderImageSlice: true,
            borderImageWidth: true,
            columnCount: true,
            columns: true,
            fillOpacity: true,
            flex: true,
            flexGrow: true,
            flexShrink: true,
            floodOpacity: true,
            fontWeight: true,
            gridArea: true,
            gridColumn: true,
            gridColumnEnd: true,
            gridColumnStart: true,
            gridRow: true,
            gridRowEnd: true,
            gridRowStart: true,
            lineClamp: true,
            lineHeight: true,
            opacity: true,
            order: true,
            orphans: true,
            scale: true,
            stopOpacity: true,
            strokeDasharray: true,
            strokeDashoffset: true,
            strokeMiterlimit: true,
            strokeOpacity: true,
            strokeWidth: true,
            tabSize: true,
            WebkitLineClamp: true,
            widows: true,
            zIndex: true,
            zoom: true,
        }
        for (const name of Object.keys(plain))
            is([name, cssOf(name, 2)], [name, 2])
        const lengths: readonly LengthName[] = [
            'borderBottomWidth',
            'borderEndStartRadius',
            'borderInlineStartWidth',
            'borderRadius',
            'borderSpacing',
            'columnGap',
            'columnRuleWidth',
            'columnWidth',
            'flexBasis',
            'fontSize',
            'gap',
            'insetBlock',
            'marginInlineEnd',
            'minBlockSize',
            'offsetDistance',
            'outlineOffset',
            'perspective',
            'r',
            'rowGap',
            'scrollMarginTop',
            'scrollPaddingInlineEnd',
            'textUnderlineOffset',
            'width',
            'wordSpacing',
        ]
        for (const name of lengths) is([name, cssOf(name, 2)], [name, '2px'])
        // the names an element also knows them by
        is(cssOf('grid-row-start', 1.6), 2)
        is(cssOf('grid-column-gap', 1.6), '1.6px')
        is(cssOf('-webkit-line-clamp', 1.6), 2)
        is(cssOf('webkitLineClamp', 1.6), 2)
        is(cssOf('--size', 1.6), 1.6)
    })

    it('a whole number is never drawn with a fraction on its way', () => {
        const b = bench()
        const e = box()
        const m = ani.value({ zIndex: 0 }, { clock: b.clock })
        m.bind(e)
        m.to({ zIndex: 5 }, line(1))
        const seen = new Set<string>()
        for (let i = 0; i < 100; i++) {
            b.run(0.01)
            seen.add(e.style.zIndex!)
        }
        is([...seen], ['0', '1', '2', '3', '4', '5'])
    })

    it('`columns` is a count by itself and a length before a unit', () => {
        is(cssOf('columns', 2.4), 2)
        const b = bench()
        const e = box()
        const m = ani.value({ n: 2.4, w: 100.5 }, { clock: b.clock })
        m.bind(e, ani.style({ columns: ani.css`${'n'} ${'w'}px` }))
        is(e.style.columns, '2 100.5px')
    })

    it('a keyframe has the name of a prefixed style the browser knows', () => {
        for (const name of ['webkitLineClamp', '-webkit-line-clamp']) {
            const page = host()
            const e = box()
            const m = ani.value({ [name]: 1 }, { engine: page.engine })
            m.bind(e)
            m.to({ [name]: 3 }, line(0.1))
            page.pass(10)
            const last = e.runs[0]!.frames.at(-1) as Record<string, unknown>
            is([name, String(last.WebkitLineClamp)], [name, '3'])
        }
    })
})
