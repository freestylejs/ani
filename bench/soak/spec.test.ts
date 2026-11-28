import assert from 'node:assert/strict'
import test from 'node:test'
import type { SpringOptions } from '@freestylejs/ani-core'
import type { CoreApi, CoreModules, Values } from './core_api.ts'
import { createRng } from './rng.ts'
import { buildNode, genNode, genSubject, type NodeSpec } from './spec.ts'
import { World } from './world.ts'

function springOptionsIn(node: NodeSpec): SpringOptions[] {
    switch (node.t) {
        case 'ani':
            return node.timing.t === 'spring' ? [node.timing.options] : []
        case 'delay':
            return []
        case 'loop':
            return springOptionsIn(node.child)
        default:
            return node.children.flatMap(springOptionsIn)
    }
}

const TIMELINE_SPRING_SEED = 1
const FOLLOW_SPRING_SEED = 17
const FOLLOW_SUBJECT_ID = 1
const EMPTY_CLOCK_SIZE = 0

function assertSpringOptions(spring: SpringOptions): void {
    assert.ok(Number.isFinite(spring.duration) && spring.duration > 0)
    assert.ok(
        spring.bounce !== undefined &&
            Number.isFinite(spring.bounce) &&
            spring.bounce > -1 &&
            spring.bounce < 1
    )
}

test('seeded timeline spring timings use public SpringOptions through buildTiming', () => {
    const node = genNode(createRng(TIMELINE_SPRING_SEED), ['opacity'])
    const expected = springOptionsIn(node)
    assert.ok(expected.length > 0)
    expected.forEach(assertSpringOptions)

    const captured: SpringOptions[] = []
    const api = {
        ani: (props: { to: Values; duration: number; timing: unknown }) =>
            props,
        delay: (duration: number) => duration,
        sequence: (children: unknown[]) => children,
        parallel: (children: unknown[]) => children,
        stagger: (children: unknown[]) => children,
        loop: (child: unknown) => child,
        timing: {
            linear: () => 'linear',
            bezier: (options: unknown) => options,
            spring: (options: SpringOptions) => {
                captured.push(options)
                return options
            },
        },
    } as unknown as CoreApi

    buildNode(api, node)
    assert.deepEqual(captured, expected)
})

test('seeded follow spring options flow through World.create', () => {
    const spec = genSubject(createRng(FOLLOW_SPRING_SEED))
    assert.equal(spec.type, 'follow')
    if (spec.type !== 'follow') return
    assert.ok(spec.spring)
    assertSpringOptions(spec.spring)

    const expected = spec.spring
    const captured: SpringOptions[] = []
    const api = {
        follow: (
            _initial: Values,
            options: { clock: unknown; spring?: SpringOptions }
        ) => {
            if (options.spring) captured.push(options.spring)
            return {}
        },
    } as unknown as CoreApi
    const manual = {
        clock: {
            size: EMPTY_CLOCK_SIZE,
            subscribe: () => undefined,
            unsubscribe: () => undefined,
        },
        pending: 0,
        frame: () => undefined,
        advance: () => undefined,
        setHidden: () => undefined,
        setReducedMotion: () => undefined,
    }
    const core = {
        a: api,
        createManualClock: () => manual,
    } as unknown as CoreModules
    const world = new World({ core })

    world.exec({ k: 'create', id: FOLLOW_SUBJECT_ID, watched: false, spec })
    assert.equal(world.violation, null)
    assert.equal(world.subjects.get(FOLLOW_SUBJECT_ID)?.type, 'follow')
    assert.deepEqual(captured, [expected])
})
