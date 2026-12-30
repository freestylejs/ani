// Runs inside the temp consumer: server-renders a React layout scope from the
// packed packages (ESM). No window, no document; nothing may be logged.

import {
    AnimatePresence,
    LayoutGroup,
    useLayout,
    usePresence,
} from '@freestylejs/ani-react/layout'
import { createElement as h } from 'react'
import { renderToString } from 'react-dom/server'

const logged = []
for (const method of ['warn', 'error']) {
    console[method] = (...args) => void logged.push(args.join(' '))
}

function Item({ id }) {
    const ref = useLayout({ layoutId: id })
    return h('li', { ref, 'data-id': id })
}

function Row({ id }) {
    const presence = usePresence({
        enter: { opacity: 1 },
        exit: { opacity: 0 },
    })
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
process.stdout.write(`ssr(esm): ${markup}\n`)
