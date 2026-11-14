// Runs inside the temp consumer: the same server render through require() (CJS).
const { createElement: h } = require('react')
const {
    AnimatePresence,
    LayoutGroup,
    useLayout,
    usePresence,
} = require('@freestylejs/ani-react/layout')
const { renderToString } = require('react-dom/server')

const logged = []
for (const method of ['warn', 'error']) {
    console[method] = (...args) => void logged.push(args.join(' '))
}

function Item({ id }) {
    const ref = useLayout({ layoutId: id })
    return h('li', { ref, 'data-id': id })
}

function Row({ id }) {
    const presence = usePresence({ present: { opacity: 1 } })
    return h('li', { ref: presence.ref, 'data-row': id })
}

const markup = renderToString(
    h(
        LayoutGroup,
        { id: 'page' },
        h('ul', null, h(Item, { id: 'a' }), h(Item, { id: 'b' })),
        h(AnimatePresence, null, h(Row, { key: 'r', id: 'r' }))
    )
)

const failures = []
if (typeof window !== 'undefined' || typeof document !== 'undefined') {
    failures.push('the render saw a DOM')
}
if (!markup.includes('data-id="a"') || !markup.includes('data-id="b"')) {
    failures.push(`unexpected markup: ${markup}`)
}
if (!markup.includes('data-row="r"'))
    failures.push(`presence row missing: ${markup}`)
if (logged.length > 0) failures.push(`logged: ${logged.join(' | ')}`)
if (failures.length > 0) {
    process.stderr.write(`${failures.join('\n')}\n`)
    process.exit(1)
}
process.stdout.write(`ssr(cjs): ${markup}\n`)
