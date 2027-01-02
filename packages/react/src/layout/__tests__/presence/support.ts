import type { PresenceContextValue } from '@freestylejs/ani-binding'
import type { Animatable } from '@freestylejs/ani-core'
import {
    createManualClock,
    type ManualClock,
    type ManualClockOptions,
} from '../../../../../core/src/testing/index'

export interface PresenceContextSpy {
    readonly value: PresenceContextValue
    readonly log: string[]
}

export function fakePresenceContext(
    partial: Partial<PresenceContextValue> = {}
): PresenceContextValue {
    return {
        key: 'probe',
        token: 0,
        present: true,
        willEnter: false,
        popLayout: false,
        register: () => 1,
        unregister: () => undefined,
        settle: () => undefined,
        reportExit: () => undefined,
        ...partial,
    }
}

export function createPresenceContextSpy(
    partial: Partial<PresenceContextValue> = {}
): PresenceContextSpy {
    const log: string[] = []
    let nextRegistration = 0
    const value = fakePresenceContext({
        register: () => {
            const id = ++nextRegistration
            log.push(`register:${id}`)
            return id
        },
        unregister: (id) => {
            log.push(`unregister:${id}`)
        },
        reportExit: (id, token) => {
            log.push(`reportExit:${id}:${token}`)
        },
        ...partial,
    })
    return { value, log }
}

export interface LoggedManualClock {
    readonly manual: ManualClock
    readonly log: string[]
    idOf(animatable: Animatable): number
}

export function createLoggedManualClock(
    options: ManualClockOptions = {}
): LoggedManualClock {
    const manual = createManualClock(options)
    const log: string[] = []
    const ids = new WeakMap<Animatable, number>()
    let nextId = 0
    const idOf = (animatable: Animatable): number => {
        let id = ids.get(animatable)
        if (id === undefined) {
            id = ++nextId
            ids.set(animatable, id)
        }
        return id
    }
    const subscribe = manual.clock.subscribe.bind(manual.clock)
    const unsubscribe = manual.clock.unsubscribe.bind(manual.clock)
    manual.clock.subscribe = (animatable) => {
        log.push(`subscribe:${idOf(animatable)}`)
        subscribe(animatable)
    }
    manual.clock.unsubscribe = (animatable) => {
        log.push(`unsubscribe:${idOf(animatable)}`)
        unsubscribe(animatable)
    }
    return { manual, log, idOf }
}

export function fakeStyle(
    partial: Partial<CSSStyleDeclaration> = {}
): CSSStyleDeclaration {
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
        direction: 'ltr',
        writingMode: 'horizontal-tb',
        ...partial,
    } as CSSStyleDeclaration
}

export function fakeRect(
    left: number,
    top: number,
    width: number,
    height: number
): DOMRect {
    return {
        left,
        top,
        x: left,
        y: top,
        right: left + width,
        bottom: top + height,
        width,
        height,
        toJSON: () => ({}),
    } as DOMRect
}
