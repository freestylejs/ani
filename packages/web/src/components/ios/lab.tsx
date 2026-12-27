'use client'

import { type Clock, createClock } from '@freestylejs/ani-core'
import { useAniEngine } from '@freestylejs/ani-react/next'
import { type ReactNode, useState } from 'react'
import {
    IosAppFolder,
    IosAppStore,
    IosDynamicIsland,
    IosExposureSlider,
    IosMailInbox,
    IosMailRowContent,
    IosMapsSheet,
    IosMessagesMenu,
    IosNotificationsStack,
    IosPhotos,
    IosPointer,
    IosSlider,
    IosSwipeActions,
    IosViewAppStore,
} from './index'
import { LabHud } from './lab_hud'
import { SwipeGroup, SwipeGroupContext } from './swipe/swipe_group'

export const IOS_EXAMPLES = [
    {
        id: 'ios-app-folder',
        name: 'App folder',
        subtitle: 'A place for everything.',
        mode: 'Spring zoom · one surface',
        light: true,
        version: '4b8f9ee63e14',
        hint: 'Open the folder on the Home Screen. Select an app, tap outside, or press Escape to close; close it while it opens to turn it around.',
    },
    {
        id: 'ios-pointer',
        name: 'Magnetic pointer',
        subtitle: 'Follow. Attract. Release.',
        mode: 'Pointer effects',
        light: true,
        version: '20514cf44b33',
        hint: 'Move your pointer over Back (highlight), the Light and Dark tiles (lift) and the name field (I-beam), then press. A touch hides the pointer; keyboard focus keeps its ring.',
    },
    {
        id: 'ios-slider',
        name: 'Brightness',
        subtitle: 'A little resistance feels right.',
        mode: 'Direct manipulation',
        light: false,
        version: '8b32481b61a6',
        hint: 'Drag up or down, then pull beyond the ends. Use arrow keys or Home / End with keyboard focus.',
    },
    {
        id: 'app-store',
        name: 'App Store',
        subtitle: 'One card. A whole story.',
        mode: 'Spring frame · one surface',
        light: true,
        version: 'd5869e7b6f89',
        hint: 'Press a card: it sinks; tap to open. Scroll the story, then pull it down from the top: let go early to keep it, further or faster to dismiss. Reopen while it flies home.',
    },
    {
        id: 'notifications-stack',
        name: 'Notifications',
        subtitle: 'Less noise. More space.',
        mode: 'Spring channels · per card',
        light: false,
        version: '2f1131661fe3',
        hint: 'Tap the stack to fan it out. Swipe a card left: slowly to rest on Options and Clear, far or fast to clear it. Swipe the collapsed stack to clear it whole. New notification drops one in; × clears all, then restore.',
    },
    {
        id: 'carousel-ios-exposure-slider',
        name: 'Exposure',
        subtitle: 'Find the light.',
        mode: 'Direct manipulation',
        light: false,
        version: 'a4885d84d9b7',
        hint: 'Drag the ruler left or right. Tap the value to reset. Arrow keys adjust one step; Home / End reach the limits.',
    },
    {
        id: 'swipe-actions',
        name: 'Swipe actions',
        subtitle: 'Actions, only when needed.',
        mode: 'Velocity & snap',
        light: false,
        version: '6d351cd76fff',
        hint: 'Swipe a row either way to reveal its actions; one row is open at a time, and a touch on another row closes it. A full swipe performs that side’s primary action. Arrow keys open a side, Escape closes.',
    },
    {
        id: 'animate-view-app-store',
        name: 'App Store · View',
        subtitle: 'The same story. A different engine.',
        mode: 'Native View Transition',
        light: true,
        version: 'eec1716818a3',
        hint: 'Open and close a card. This uses native snapshots, not layout projection. Unsupported browsers update immediately.',
    },
    {
        id: 'photos',
        name: 'Photos',
        subtitle: 'Zoom in. Flick it away.',
        mode: 'Shared layout · drive',
        light: false,
        version: null,
        hint: 'Open a photo. Pinch to zoom about your fingers, pan when zoomed, double-tap to zoom in or out (or press +, - and 0). At full size, drag it down to dismiss: it follows your finger with no jump, a pinch scales it, and it flies back with your release velocity. Release early or flick up to keep it.',
    },
    {
        id: 'messages',
        name: 'Messages',
        subtitle: 'Touch and hold for more.',
        mode: 'Shared layout · gesture',
        light: true,
        version: null,
        hint: 'Touch and hold a message (half a second): it shrinks a little, then lifts above a blurred backdrop with reactions and actions. Slide to an item and lift to choose it. Lifting anywhere else keeps the menu open; tap the backdrop or press Escape to dismiss. The context-menu key, Shift+F10, Enter, Space or a mouse right-click open it too.',
    },
    {
        id: 'maps',
        name: 'Maps',
        subtitle: 'Detents that follow your thumb.',
        mode: 'Layout drive · follower',
        light: true,
        version: null,
        hint: 'Drag or flick the sheet between its three detents; the release velocity carries into the spring. At the top the list scrolls under the same finger, and pulling the list down past its start hands the drag back to the sheet. Tap the search field to raise the sheet; tap a place for its card, then flick the card away. The grabber also takes arrow keys.',
    },
    {
        id: 'mail',
        name: 'Mail',
        subtitle: 'Swipe, trash, undo.',
        mode: 'Presence · reflow',
        light: true,
        version: null,
        hint: 'Swipe a row left for Trash (a full swipe trashes it), right for Unread. Trash several quickly, then Undo while one is still leaving. The search field filters with the same exit.',
    },
    {
        id: 'dynamic-island',
        name: 'Dynamic Island',
        subtitle: 'One shape, many lives.',
        mode: 'Spring channels · continuous shape',
        light: false,
        version: null,
        hint: 'Pick a Live Activity and switch before the morph settles. Press the island: it swells under your finger. Tap Now Playing to expand it, or hold it (it opens even if you lift early); Escape or a press outside collapses it. Timer + Music splits off a capsule; hold the capsule to open the music.',
    },
] as const
const STUDY_COUNT =
    [
        'Zero',
        'One',
        'Two',
        'Three',
        'Four',
        'Five',
        'Six',
        'Seven',
        'Eight',
        'Nine',
        'Ten',
        'Eleven',
        'Twelve',
        'Thirteen',
        'Fourteen',
    ][IOS_EXAMPLES.length] ?? String(IOS_EXAMPLES.length)
export type IosExampleId = (typeof IOS_EXAMPLES)[number]['id']
const SWIPE_ROWS = [
    {
        id: 'maya',
        sender: 'Maya Chen',
        time: '9:41 AM',
        subject: 'Dinner on Friday?',
        preview:
            'I booked a table at Lilia for 7:30. Let me know if that still works for you and I will ask them to move it.',
        unread: true,
    },
    {
        id: 'leo',
        sender: 'Leo Park',
        time: '8:12 AM',
        subject: 'Slides for Monday',
        preview:
            'I added the last two charts. The intro still needs the timeline we talked about, can you take a look?',
    },
    {
        id: 'ana',
        sender: 'Ana Ruiz',
        time: 'Yesterday',
        subject: 'Trip photos',
        preview:
            'Finally sorted them. The album is shared with everyone; the sunset ones are my favourite.',
    },
] as const

/** The swipe row where it lives: an inbox of rows that share one open row. */
function SwipeListScene({
    clock,
    onAction,
}: {
    readonly clock: Clock
    readonly onAction: (id: string, sender: string) => void
}) {
    const [group] = useState(() => new SwipeGroup())
    return (
        <section className="ios-lab-swipe-list" aria-labelledby="swipe-inbox">
            <h2 id="swipe-inbox">Inbox</h2>
            <SwipeGroupContext.Provider value={group}>
                <ul>
                    {SWIPE_ROWS.map(({ id, ...row }) => (
                        <li key={id}>
                            <IosSwipeActions
                                clock={clock}
                                label={`${row.sender}, ${row.subject}`}
                                onAction={(action) =>
                                    onAction(action, row.sender)
                                }
                            >
                                <IosMailRowContent {...row} />
                            </IosSwipeActions>
                        </li>
                    ))}
                </ul>
            </SwipeGroupContext.Provider>
        </section>
    )
}

export function isIosExample(value: string): value is IosExampleId {
    return IOS_EXAMPLES.some((example) => example.id === value)
}
function previewUrl(example: (typeof IOS_EXAMPLES)[number]) {
    return example.id === 'animate-view-app-store'
        ? `https://images.motion.dev/examples/previews/react/${example.id}/v-${example.version}/preview.mp4`
        : `https://images.motion.dev/examples/stage/react/${example.id}/v-${example.version}/thumb.mp4`
}
function posterUrl(example: (typeof IOS_EXAMPLES)[number]) {
    return example.id === 'animate-view-app-store'
        ? `https://images.motion.dev/examples/previews/react/${example.id}/v-${example.version}/poster.webp`
        : `https://images.motion.dev/examples/stage/react/${example.id}/v-${example.version}/thumb.webp`
}

export function IosLab({
    initial = 'ios-app-folder',
    isolated = false,
    hud = null,
}: {
    initial?: string
    isolated?: boolean
    /** Set for `?hud=1`: the instrument overlay. `null` mounts nothing. */
    hud?: { canRecord: boolean; revision: string | null } | null
}) {
    const [selected, setSelected] = useState<IosExampleId>(() =>
        isIosExample(initial) ? initial : 'ios-app-folder'
    )
    const [revision, setRevision] = useState(0)
    const [compare, setCompare] = useState(false)
    const [reduced, setReduced] = useState(false)
    const [feedback, setFeedback] = useState('')
    const clock = useAniEngine(
        () => createClock({ reducedMotion: reduced ? true : 'system' }),
        [reduced]
    )
    const example = IOS_EXAMPLES.find((item) => item.id === selected)!
    const comparing = compare && example.version !== null
    const select = (id: IosExampleId) => {
        setSelected(id)
        setFeedback('')
        const url = new URL(window.location.href)
        url.searchParams.set('example', id)
        window.history.replaceState(null, '', url)
    }
    const components: Record<IosExampleId, () => ReactNode> = {
        'ios-app-folder': () => (
            <IosAppFolder
                clock={clock}
                onSelect={(item) => setFeedback(`${item.label} selected`)}
            />
        ),
        'ios-pointer': () => (
            <IosPointer
                clock={clock}
                onPress={() => setFeedback('Appearance pressed')}
            />
        ),
        'ios-slider': () => (
            <IosSlider
                clock={clock}
                onValueCommit={(value) =>
                    setFeedback(`Brightness ${Math.round(value * 100)}%`)
                }
            />
        ),
        'app-store': () => <IosAppStore clock={clock} />,
        'notifications-stack': () => <IosNotificationsStack clock={clock} />,
        'carousel-ios-exposure-slider': () => (
            <IosExposureSlider
                clock={clock}
                onValueCommit={(value) =>
                    setFeedback(`Exposure ${value > 0 ? '+' : ''}${value}`)
                }
            />
        ),
        'swipe-actions': () => (
            <SwipeListScene
                clock={clock}
                onAction={(id, sender) => setFeedback(`${id} · ${sender}`)}
            />
        ),
        'animate-view-app-store': () => <IosViewAppStore clock={clock} />,
        photos: () => <IosPhotos clock={clock} />,
        messages: () => (
            <IosMessagesMenu
                clock={clock}
                onChoose={(choice) =>
                    setFeedback(`${choice.id} · ${choice.messageId}`)
                }
            />
        ),
        mail: () => <IosMailInbox clock={clock} />,
        'dynamic-island': () => (
            <IosDynamicIsland
                clock={clock}
                onActivityChange={(activity) => setFeedback(activity)}
            />
        ),
        maps: () => (
            <IosMapsSheet
                clock={clock}
                onDetentChange={(detent) => setFeedback(`Sheet ${detent}`)}
            />
        ),
    }
    const stage = (
        <div
            className={`ios-lab-scene ${example.light ? 'is-light' : 'is-dark'} ${selected.includes('app-store') ? 'is-store' : ''}`}
            data-ios-scene={selected}
            key={`${selected}-${revision}-${reduced}`}
        >
            {components[selected]()}
        </div>
    )
    const overlay = hud && (
        <LabHud
            bed={selected}
            canRecord={hud.canRecord}
            revision={hud.revision}
        />
    )
    if (isolated)
        return (
            <main className="ios-lab-isolated" data-ios-lab="isolated">
                {stage}
                {overlay}
            </main>
        )
    return (
        <main className="ios-lab" data-ios-lab="full">
            {overlay}
            <header className="ios-lab-top">
                <a
                    href="/ios"
                    className="ios-lab-brand"
                    aria-label="Ani interaction lab"
                >
                    <span className="ios-lab-mark">a</span>
                    <span>
                        ani<span className="ios-lab-brand-divider">/</span>
                        interaction lab
                    </span>
                </a>
                <span className="ios-lab-build">
                    <i /> {STUDY_COUNT} studies · one engine
                </span>
            </header>
            <section className="ios-lab-intro">
                <div>
                    <p className="ios-lab-eyebrow">IOS INTERACTION STUDIES</p>
                    <h1>Feel every detail.</h1>
                    <p className="ios-lab-lead">
                        {STUDY_COUNT} familiar interactions. Built with Ani.
                        <br />A dedicated space to pull, interrupt, reverse, and
                        compare.
                    </p>
                </div>
                <div className="ios-lab-intro-note">
                    <span>REFERENCE-DRIVEN</span>
                    <p>
                        Inspired by the official Motion examples.
                        <br />
                        Same visual brief. Independent Ani implementation.
                    </p>
                    <a href="#ios-evidence">
                        Read the evidence boundary{' '}
                        <span aria-hidden="true">↗</span>
                    </a>
                </div>
            </section>
            <nav className="ios-lab-tabs" aria-label="Interaction examples">
                {IOS_EXAMPLES.map((item, index) => (
                    <button
                        type="button"
                        key={item.id}
                        aria-pressed={item.id === selected}
                        data-example-select={item.id}
                        onClick={() => select(item.id)}
                    >
                        <span>{String(index + 1).padStart(2, '0')}</span>
                        {item.name}
                    </button>
                ))}
            </nav>
            <section className="ios-lab-workbench" aria-label={example.name}>
                <header className="ios-lab-workbench-head">
                    <div>
                        <span className="ios-lab-number">
                            {String(IOS_EXAMPLES.indexOf(example) + 1).padStart(
                                2,
                                '0'
                            )}
                        </span>
                        <div>
                            <h2>{example.name}</h2>
                            <p>{example.subtitle}</p>
                        </div>
                    </div>
                    <div className="ios-lab-tools">
                        <button
                            type="button"
                            onClick={() => {
                                setRevision((value) => value + 1)
                                setFeedback('')
                            }}
                            aria-label="Reset example"
                        >
                            ↺ <span>Reset</span>
                        </button>
                        {example.version !== null && (
                            <button
                                type="button"
                                aria-pressed={compare}
                                onClick={() => setCompare(!compare)}
                            >
                                Compare
                            </button>
                        )}
                        <a
                            href={`/ios?example=${selected}&isolated=1`}
                            target="_blank"
                            rel="noreferrer"
                            aria-label="Open isolated example"
                        >
                            Open <span aria-hidden="true">↗</span>
                        </a>
                    </div>
                </header>
                <div
                    className={`ios-lab-canvases ${comparing ? 'is-comparing' : ''}`}
                >
                    <div className="ios-lab-canvas">
                        <div className="ios-lab-canvas-label">
                            <span>ANI</span>
                            <span>{example.mode}</span>
                        </div>
                        {stage}
                    </div>
                    {comparing && (
                        <div className="ios-lab-reference">
                            <div className="ios-lab-canvas-label">
                                <span>MOTION · OFFICIAL PREVIEW</span>
                                <a
                                    href={`https://motion.dev/examples/react-${selected}`}
                                    target="_blank"
                                    rel="noreferrer"
                                >
                                    Original ↗
                                </a>
                            </div>
                            <video
                                key={selected}
                                controls={true}
                                loop={true}
                                muted={true}
                                playsInline={true}
                                preload="metadata"
                                poster={posterUrl(example)}
                                src={previewUrl(example)}
                            />
                            <p>
                                This is the public reference recording, not an
                                interactive Ani implementation. Pause to compare
                                a state.
                            </p>
                        </div>
                    )}
                </div>
                <footer className="ios-lab-workbench-foot">
                    <p>{example.hint}</p>
                    <label>
                        <input
                            type="checkbox"
                            checked={reduced}
                            onChange={(event) =>
                                setReduced(event.target.checked)
                            }
                        />{' '}
                        Reduce motion
                    </label>
                </footer>
            </section>
            <div className="ios-lab-feedback" role="status" aria-live="polite">
                {feedback || 'Ready for input.'}
            </div>
            <section className="ios-lab-evidence" id="ios-evidence">
                <div>
                    <p className="ios-lab-eyebrow">WHAT THIS PAGE PROVES</p>
                    <h2>
                        Built to be tested.
                        <br />
                        Not just watched.
                    </h2>
                </div>
                <div>
                    <p>
                        These are reusable Ani components, not videos,
                        screenshots, or Motion running under a different name.
                        The comparison panel contains only Motion’s public
                        reference preview.
                    </p>
                    <p>
                        Seven complete reference implementations require Motion+
                        access. Their visible states and public tutorial
                        contracts inform this independent reconstruction; exact
                        private logic is not certified. The AnimateView App
                        Store source is public and has a separately measured
                        snapshot profile.
                    </p>
                    <p>
                        Keyboard, pointer cancellation, reduced motion,
                        interruptions, and cleanup are engineering requirements
                        here. Desktop browser tests are not a substitute for
                        real iOS display or input-latency measurements.
                    </p>
                </div>
            </section>
            <footer className="ios-lab-bottom">
                <span>Ani · Native-grade-capable interactions</span>
                <a
                    href={`https://motion.dev/examples/react-${selected}`}
                    target="_blank"
                    rel="noreferrer"
                >
                    Official reference ↗
                </a>
                <span>
                    Public references credited to Motion and their authors.
                </span>
            </footer>
        </main>
    )
}
