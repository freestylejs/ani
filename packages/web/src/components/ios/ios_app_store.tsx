'use client'

import { useAniEngine } from '@freestylejs/ani-react'
import { useTap } from '@freestylejs/ani-react/gesture'
import { useCallback, useRef, useState } from 'react'
import {
    DetentSheetAxis,
    NATIVE_SCROLLER_CLASS,
    NATIVE_SCROLLER_CSS,
    SheetListBinding,
} from './scroll_binding'
import { clockOf, useCommitEffect } from './shared'
import { type ArticleSurface, StoreEngine } from './store/store_engine'
import type { Photo } from './store/store_geometry'
import {
    type IosAppStoreProps,
    type IosStoreItem,
    STORE_CSS,
    StoreClose,
    StoreContents,
    StoreHeader,
    StoreModal,
    useStoreSelection,
} from './store_shared'

const CSS = `${STORE_CSS}
@property --ani-store-fade{syntax:"<number>";inherits:true;initial-value:1}
${NATIVE_SCROLLER_CSS}
.ani-ios-store-slot .ani-ios-store-surface{will-change:transform}
.ani-ios-store-modal[data-engine="frames"],.ani-ios-store-modal[data-engine="frames"][open]{display:block;padding:0;overflow:hidden}
.ani-ios-store-scroller{position:absolute;inset:0}
.ani-ios-store-page{padding:40px 0;min-height:calc(100% + 1px);box-sizing:border-box}
.ani-ios-store-modal[data-engine="frames"] .ani-ios-store-scrim{opacity:0}
.ani-ios-store-article{visibility:hidden;position:relative;width:min(700px,90vw);margin:0 auto;border-radius:20px;overflow:hidden;transform-origin:0 0;will-change:transform;cursor:default}
.ani-ios-store-article::before{content:"";position:absolute;inset:0;z-index:-1;background:#fff;opacity:var(--ani-store-fade)}
.ani-ios-store-article>:not([data-store-close]){opacity:var(--ani-store-fade)}
.ani-ios-store-article .ani-ios-store-image img{will-change:transform}
.ani-ios-store-article .ani-ios-store-close{opacity:0;display:grid;place-items:center;width:30px;height:30px;padding:0;background:#00000052;color:#fff;-webkit-backdrop-filter:blur(12px);backdrop-filter:blur(12px)}
.ani-ios-store-article .ani-ios-store-close svg{width:14px;height:14px}
.ani-ios-store-article .ani-ios-store-body{width:auto}
@media(max-width:990px){
 .ani-ios-store-page{padding:0}
 .ani-ios-store-article{width:100vw;border-radius:0;min-height:100dvh}
}
`

function photoOf(item: IosStoreItem): Photo {
    return {
        width: item.imageWidth ?? 750,
        height: item.imageHeight ?? 1200,
        focus: item.imageFocus ?? { x: 0.5, y: 0.5 },
    }
}

function GridCard({
    item,
    engine,
    onOpen,
}: {
    item: IosStoreItem
    engine: StoreEngine
    onOpen: () => void
}) {
    // The card sinks under the finger and comes back up when it lifts; a
    // scroll that starts on it fails the tap and lifts it too. A touch sinks
    // it a moment later, so a flick that starts on it leaves it still.
    const tap = useTap({
        onPress: (event) =>
            engine.press(item.id, event.pointerType === 'touch'),
        onRecognize: () => engine.release(item.id),
        onFail: () => engine.release(item.id),
    })
    const ref = useCallback(
        (element: HTMLButtonElement | null) => {
            engine.card(item.id, element)
            tap.attach(element)
        },
        [engine, item.id, tap]
    )
    return (
        <button
            type="button"
            ref={ref}
            className="ani-ios-store-surface"
            data-store-card={item.id}
            data-dark-text={!!item.darkText}
            onClick={onOpen}
        >
            <StoreContents item={item} detailed={false} />
        </button>
    )
}

/**
 * The open article: a full-screen native scroller (the recipe of
 * `scroll_binding`) whose one Pan scrolls the article and, at its top, pulls
 * it down to dismiss.
 */
function Article({
    item,
    engine,
    surfaceRef,
    onClose,
    onUnmount,
}: {
    item: IosStoreItem
    engine: StoreEngine
    surfaceRef: { current: ArticleSurface | null }
    onClose: () => void
    onUnmount: () => void
}) {
    const scrim = useRef<HTMLButtonElement | null>(null)
    const scroller = useRef<HTMLDivElement | null>(null)
    const page = useRef<HTMLDivElement | null>(null)
    const surface = useRef<HTMLDivElement | null>(null)
    const latest = useRef(onClose)
    latest.current = onClose
    useCommitEffect(() => {
        const s = scroller.current
        const a = surface.current
        const sheet = s?.closest('dialog') ?? null
        if (!s || !a || !scrim.current || !page.current || !sheet) return
        surfaceRef.current = {
            scroller: s,
            scrim: scrim.current,
            surface: a,
            photo: a.querySelector<HTMLElement>('[data-store-bitmap]')!,
            chrome: a.querySelector<HTMLElement>('[data-store-close]')!,
            title: a.querySelector<HTMLElement>('[data-store-title]'),
        }
        const binding = new SheetListBinding({
            sheet,
            scroller: s,
            content: page.current,
            sheetAxis: ({ size, createModel }) =>
                new DetentSheetAxis({
                    size,
                    createModel,
                    press: () => engine.hold(),
                }),
        })
        binding.attach()
        return () => {
            binding.detach()
            surfaceRef.current = null
        }
    }, [engine])
    return (
        <StoreModal
            title={item.title}
            engine="frames"
            onClose={onClose}
            onUnmount={onUnmount}
            scrimRef={scrim}
        >
            {/* biome-ignore lint/a11y/noStaticElementInteractions: the page around the article closes it as the scrim does; the close button and Escape are the accessible paths */}
            {/* biome-ignore lint/a11y/useKeyWithClickEvents: as above */}
            <div
                ref={scroller}
                className={`ani-ios-store-scroller ${NATIVE_SCROLLER_CLASS}`}
                data-store-scroller=""
                onClick={(event) => {
                    if (
                        event.target === scroller.current ||
                        event.target === page.current
                    )
                        latest.current()
                }}
            >
                <div ref={page} className="ani-ios-store-page">
                    <div
                        ref={surface}
                        className="ani-ios-store-article"
                        data-store-detail={item.id}
                        data-dark-text={!!item.darkText}
                    >
                        <StoreContents item={item} detailed={true} />
                        <StoreClose onClose={onClose} visible={true} />
                    </div>
                </div>
            </div>
        </StoreModal>
    )
}

/**
 * The App Store Today feed. A card sinks under the finger; a tap opens it the
 * way the phone does: one surface, the article, laid out at its open size,
 * grows from the card, one `ani.value` on springs (`store/`), its photo
 * re-fitted every frame and its text uncovered, never stretched; nothing
 * crossfades. The open article scrolls natively and, pulled down at its top,
 * scales down and dismisses (or springs back). Close, Escape, the scrim or the
 * page around the article close it back into its card.
 */
export function IosAppStore(props: IosAppStoreProps) {
    const selection = useStoreSelection(props)
    const latest = useRef(selection)
    latest.current = selection
    const clock = clockOf(props.clock)
    const [shown, setShown] = useState<string | null>(selection.selected)
    const surface = useRef<ArticleSurface | null>(null)
    const engine = useAniEngine(
        () =>
            new StoreEngine({
                clock,
                onClosed: () => setShown(null),
                onDismiss: () => latest.current.change(null),
                onReopen: (id) => latest.current.change(id),
            }),
        [clock]
    )
    const selected = selection.selected
    useCommitEffect(() => {
        if (selected !== null && shown !== selected) setShown(selected)
    }, [selected, shown])
    useCommitEffect(() => {
        if (selected !== null && shown === selected) {
            const item = latest.current.items.find((i) => i.id === selected)
            const target = surface.current
            if (
                !item ||
                !target ||
                (engine.openId === selected && engine.state !== 'closing')
            )
                return
            const open = (on: ArticleSurface) =>
                engine.open(selected, on, photoOf(item))
            // The article's photo is a new <img>: until it can paint, the
            // card stays as it is (pressed) and the article hidden, so no
            // frame shows a blank card.
            const photo = target.photo as HTMLImageElement
            if (
                photo.complete ||
                typeof photo.decode !== 'function' ||
                engine.state === 'closing'
            ) {
                open(target)
                return
            }
            let live = true
            void photo
                .decode()
                .catch(() => undefined)
                .then(() => {
                    // The surface as it is mounted now, not the one this
                    // effect read: StrictMode replays the article's effects,
                    // which publishes the same elements as a new record.
                    const now = surface.current
                    if (live && now) open(now)
                })
            return () => {
                live = false
            }
        }
        if (selected === null && shown !== null) {
            // Closed before it ever opened (its photo was still loading).
            if (engine.state === 'closed') setShown(null)
            else engine.close()
        }
    }, [selected, shown, engine])
    const item = selection.items.find((i) => i.id === shown) ?? null
    return (
        <>
            <style>{CSS}</style>
            <div
                ref={selection.root}
                className={`ani-ios ani-ios-store ${props.className ?? ''}`}
                data-ios-store=""
                data-engine="frames"
            >
                <StoreHeader
                    heading={props.heading}
                    avatarSrc={props.avatarSrc}
                />
                <ul className="ani-ios-store-grid" inert={shown !== null}>
                    {selection.items.map((entry) => (
                        <li className="ani-ios-store-slot" key={entry.id}>
                            <GridCard
                                item={entry}
                                engine={engine}
                                onOpen={() => selection.change(entry.id)}
                            />
                        </li>
                    ))}
                </ul>
                {item && (
                    <Article
                        key={item.id}
                        item={item}
                        engine={engine}
                        surfaceRef={surface}
                        onClose={() => latest.current.change(null)}
                        onUnmount={() => latest.current.restoreFocus()}
                    />
                )}
            </div>
        </>
    )
}
export type { IosAppStoreProps, IosStoreItem } from './store_shared'
