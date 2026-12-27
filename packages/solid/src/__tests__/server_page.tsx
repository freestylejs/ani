/** A page of everything, as a server renders it and a browser takes it over. */
import { createSignal, For } from 'solid-js'
import { useAni, useAniList, useAniValue } from '../index'
import { AnimatePresence, LayoutGroup, useLayout, usePresence } from '../layout'

const line = { opacity: 0.25, translateX: 8 }

function Note(props: { text: string }) {
    const note = usePresence({ enter: { opacity: 1 }, exit: { opacity: 0 } })
    return (
        <li ref={note.ref} style={note.style}>
            {props.text}
        </li>
    )
}

export function Page() {
    const [isOpen, setOpen] = createSignal(false)
    const [items, setItems] = createSignal(['a', 'b'])
    const card = useAni(line, () => ({
        to: { opacity: isOpen() ? 1 : 0.25 },
        parts: {
            half: ({ opacity }: { opacity: number }) => ({
                opacity: opacity / 2,
            }),
        },
    }))
    const opacity = useAniValue(card, (v) => v.opacity)
    const rows = useAniList((i) => ({ borderRadius: i }))
    return (
        <main>
            <button type="button" onClick={() => setOpen(true)}>
                open
            </button>
            <p id="card" ref={card.ref} style={card.style}>
                {String(opacity())}
            </p>
            <i {...card.part('half')} />
            <For each={items()}>
                {(item, i) => (
                    <b ref={rows.ref(i)} style={rows.style(i)}>
                        {item}
                    </b>
                )}
            </For>
            <LayoutGroup on={items()}>
                <s ref={useLayout()}>{items().join()}</s>
                <ul onClick={() => setItems(['b', 'c'])}>
                    <AnimatePresence initial={true} each={items()}>
                        {(item) => <Note text={item} />}
                    </AnimatePresence>
                </ul>
            </LayoutGroup>
        </main>
    )
}
