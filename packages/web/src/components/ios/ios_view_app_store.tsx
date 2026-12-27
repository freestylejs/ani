'use client'

import { ani } from '@freestylejs/ani-core/next'
import {
    shareElement,
    type ViewTransitionResult,
    viewTransition,
} from '@freestylejs/ani-layout/next'
import { useCallback, useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { STORE } from './store/store_geometry'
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
import { storeViewProfile } from './view_profile'

const STORE_RADIUS = STORE.radius

/**
 * A card or the open article: one side of the shared pair. `sharedId` is
 * null for the grid card under the open article (it is hidden, and the
 * article holds the name: a name is on one element at a time).
 */
function SnapshotCard({
    item,
    detailed,
    sharedId,
    onOpen,
    onClose,
}: {
    item: IosStoreItem
    detailed: boolean
    sharedId: string | null
    onOpen: () => void
    onClose: () => void
}) {
    const unregister = useRef<(() => void) | null>(null)
    const ref = useCallback(
        (element: HTMLElement | null) => {
            unregister.current?.()
            unregister.current =
                element && sharedId ? shareElement(element, sharedId) : null
        },
        [sharedId]
    )
    const body = (
        <>
            <StoreContents item={item} detailed={detailed} />
            {detailed && <StoreClose onClose={onClose} visible={true} />}
        </>
    )
    return detailed ? (
        <div
            ref={ref}
            className="ani-ios-store-surface ani-ios-store-sheet"
            data-store-detail={item.id}
            data-view-card=""
            data-dark-text={!!item.darkText}
        >
            {body}
        </div>
    ) : (
        <button
            type="button"
            ref={ref}
            className="ani-ios-store-surface"
            data-store-card={item.id}
            data-view-card=""
            data-dark-text={!!item.darkText}
            style={sharedId ? undefined : { visibility: 'hidden' }}
            onClick={onOpen}
        >
            {body}
        </button>
    )
}

/**
 * Ani owns the native transition lifecycle and names; scoped CSS owns the
 * authored snapshot timing. The feed stays mounted under the open article
 * (inert, its scroll kept): only the card and the scrim are captured on
 * their own, the card group clipped to its rounded frame, the scrim on its
 * own timing; the root snapshot does not change.
 */
export function IosViewAppStore(props: IosAppStoreProps) {
    const selection = useStoreSelection(props)
    const latest = useRef(selection)
    latest.current = selection
    const [result, setResult] = useState<
        ViewTransitionResult | 'idle' | 'running' | 'failed'
    >('idle')
    const [opening, setOpening] = useState(true)
    const mounted = useRef(true)
    const request = useRef(0)
    useEffect(() => {
        mounted.current = true
        return () => {
            mounted.current = false
            request.current++
        }
    }, [])
    const transitionClass = `${selection.id}-snapshot`
    const profile = storeViewProfile(opening)
    const change = (next: string | null) => {
        const id = next ?? latest.current.selected
        if (!id) return
        const own = ++request.current
        // The timing declaration must exist before the browser captures styles.
        flushSync(() => {
            setOpening(next !== null)
            setResult('running')
        })
        const classesSupported =
            typeof CSS !== 'undefined' &&
            CSS.supports('view-transition-class', 'ani-snapshot')
        void viewTransition(
            () => {
                if (!mounted.current || own !== request.current) return
                flushSync(() => latest.current.change(next))
            },
            {
                share: [`${selection.id}-${id}`],
                ...(props.clock && { clock: props.clock }),
                // No `transition`: this is the public CSS-authored timing path. Passing
                // one would deliberately invoke Ani's 100–500ms retimer.
                ...(!classesSupported && {
                    transition: ani.curve({ duration: 0.4, ease: 'out' }),
                }),
            }
        ).then(
            (state) => {
                if (mounted.current && own === request.current) setResult(state)
            },
            () => {
                if (mounted.current && own === request.current)
                    setResult('failed')
            }
        )
    }
    const scrimName = `${selection.id}-scrim`
    // The scrim is under the card in every frame (a group only in the new
    // state would otherwise be appended above it). The pair: the side that
    // leaves draws over the side that arrives and
    // fades out early; the arriving side is opaque throughout, so no frame
    // draws the card translucent. Both are top-aligned at the frame's width
    // (the UA default) and clipped to the rounded frame.
    const css = `
[data-view-instance="${selection.id}"] [data-view-card]{view-transition-class:${transitionClass}}
[data-view-instance="${selection.id}"] [data-store-scrim]{view-transition-name:${scrimName}}
::view-transition-group(.${transitionClass}){z-index:2;animation-duration:${profile.durationMs}ms;animation-timing-function:${profile.easing};overflow:clip;border-radius:${STORE_RADIUS}px}
::view-transition-image-pair(.${transitionClass}){mix-blend-mode:normal;isolation:auto}
::view-transition-new(.${transitionClass}){animation:none;mix-blend-mode:normal}
::view-transition-old(.${transitionClass}){z-index:1;mix-blend-mode:normal;animation:ani-store-view-out ${Math.round(profile.durationMs * profile.handoff)}ms ease-out both}
::view-transition-group(${scrimName}){z-index:1;animation-duration:${profile.scrimMs}ms}
::view-transition-old(${scrimName}),::view-transition-new(${scrimName}){animation-duration:${profile.scrimMs}ms;animation-timing-function:ease-out;mix-blend-mode:normal}
@keyframes ani-store-view-out{from{opacity:1}to{opacity:0}}
`
    return (
        <>
            <style>{STORE_CSS + css}</style>
            <div
                ref={selection.root}
                className={`ani-ios ani-ios-store ${props.className ?? ''}`}
                data-ios-store=""
                data-view-instance={selection.id}
                data-engine="view-transition"
                data-transition-result={result}
            >
                <StoreHeader
                    heading={props.heading}
                    avatarSrc={props.avatarSrc}
                />
                <ul className="ani-ios-store-grid" inert={!!selection.item}>
                    {selection.items.map((item) => (
                        <li key={item.id} className="ani-ios-store-slot">
                            <SnapshotCard
                                item={item}
                                detailed={false}
                                sharedId={
                                    item.id === selection.item?.id
                                        ? null
                                        : `${selection.id}-${item.id}`
                                }
                                onOpen={() => change(item.id)}
                                onClose={() => change(null)}
                            />
                        </li>
                    ))}
                </ul>
                {selection.item && (
                    <StoreModal
                        title={selection.item.title}
                        onClose={() => change(null)}
                        onUnmount={() => latest.current.restoreFocus()}
                    >
                        <SnapshotCard
                            item={selection.item}
                            detailed={true}
                            sharedId={`${selection.id}-${selection.item.id}`}
                            onOpen={() => undefined}
                            onClose={() => change(null)}
                        />
                    </StoreModal>
                )}
            </div>
        </>
    )
}
