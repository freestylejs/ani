/** Test-only: a stand-in for the group of the engine, which says what the adapter asked of it. */
import type {
    LayoutDriveHandle,
    LayoutDriveState,
    LayoutReport,
} from '@freestylejs/ani-layout'
import type {
    EngineGroup,
    EngineGroupOptions,
    EngineOptions,
} from '@freestylejs/ani-layout/adapter'

export interface Fake {
    readonly options: EngineGroupOptions
    readonly members: Map<HTMLElement, EngineOptions>
    readonly calls: string[]
    readonly mounted: HTMLElement[]
    disposed: boolean
}

export const recorder = {
    fakes: [] as Fake[],
    onCapture: null as (() => void) | null,
    onFlush: null as (() => void) | null,
}

export function forget(): void {
    recorder.fakes.length = 0
    recorder.onCapture = null
    recorder.onFlush = null
}

/** The groups that have elements. */
export const live = (): Fake[] =>
    recorder.fakes.filter((fake) => !fake.disposed && fake.members.size > 0)

export const times = (fake: Fake, call: string): number =>
    fake.calls.filter((one) => one === call).length

const NO_CHANGE: LayoutReport = { status: 'no-change', snapped: [] }

function handle(): LayoutDriveHandle {
    let state: LayoutDriveState = 'held'
    const end = (next: LayoutDriveState) => () => {
        state = next
        return Promise.resolve('ended' as const)
    }
    return {
        get state() {
            return state
        },
        velocity: { x: 0, y: 0 },
        move: () => undefined,
        release: end('released'),
        cancel: end('cancelled'),
    }
}

/** The engine of `actual`, with groups that only write down what they are told. */
export function recording<T extends object>(actual: T): T {
    return {
        ...actual,
        createEngineGroup(options: EngineGroupOptions = {}): EngineGroup {
            const fake: Fake = {
                options,
                members: new Map(),
                calls: [],
                mounted: [],
                disposed: false,
            }
            recorder.fakes.push(fake)
            const { calls, members } = fake
            const group = {
                add(element: HTMLElement, own?: EngineOptions) {
                    calls.push('add')
                    members.set(element, own ?? {})
                    return () => {
                        calls.push('remove')
                        members.delete(element)
                    }
                },
                set(element: HTMLElement, own: EngineOptions) {
                    calls.push('set')
                    members.set(element, own)
                },
                capture() {
                    calls.push('capture')
                    recorder.onCapture?.()
                },
                captureAdded(element: HTMLElement) {
                    fake.mounted.push(element)
                },
                flush() {
                    calls.push('flush')
                    recorder.onFlush?.()
                    return Promise.resolve(NO_CHANGE)
                },
                update(mutate: () => void) {
                    group.capture()
                    mutate()
                    return group.flush()
                },
                finish() {
                    calls.push('finish')
                },
                take(element: HTMLElement) {
                    calls.push('take')
                    if (!members.has(element))
                        throw Object.assign(
                            new TypeError('[ANI_INVALID_OPTIONS]'),
                            { code: 'ANI_INVALID_OPTIONS' }
                        )
                    return handle()
                },
                dispose() {
                    calls.push('dispose')
                    fake.disposed = true
                },
                get disposed() {
                    return fake.disposed
                },
                stats: {} as EngineGroup['stats'],
            }
            return group
        },
    }
}
