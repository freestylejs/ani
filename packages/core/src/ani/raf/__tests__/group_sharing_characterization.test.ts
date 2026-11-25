import { describe, expect, it } from 'vitest'
import { ManualClock } from '~/ani/core/__tests__/manual_clock'
import { ani } from '~/nodes'
import { timing } from '~/timing'
import { rafGroup } from '../group'

const linear = timing.linear()

describe('rafGroup sharing characterization', () => {
    it('shares one frozen snapshot for equal offset, from and velocity seed', () => {
        const clock = new ManualClock()
        const group = rafGroup(
            ani({ to: { x: 100 }, duration: 1, timing: linear }),
            { clock, stagger: 0 }
        )

        void group.play({
            from: { x: 0 },
            count: 2,
            velocity: { x: 10 },
        })

        const first = group.valueAt(0)
        const second = group.valueAt(1)
        expect(first).toBe(second)
        expect(Object.isFrozen(first)).toBe(true)
        expect(first).toEqual({ x: 0 })

        clock.tick(0.5)

        expect(group.valueAt(0)).toBe(group.valueAt(1))
        expect(group.valueAt(0)).toEqual({ x: 50 })
    })

    it('uses inherited per-target velocity in the runtime-sharing key', () => {
        const clock = new ManualClock()
        const spring = ani({
            to: { x: 100 },
            duration: 2,
            timing: timing.spring({ duration: 0.628319, bounce: 0.5 }),
        })
        const group = rafGroup(spring, {
            clock,
            stagger: (index) => index * 0.2,
        })

        void group.play({ from: { x: 0 }, count: 2 })
        clock.run(10, 0.016)
        expect(group.valueAt(0)).toEqual({ x: 66.22920429370026 })
        expect(group.valueAt(1)).toEqual({ x: 0 })

        void group.play({ from: { x: 0 }, count: 2 })

        expect(group.valueAt(0)).not.toBe(group.valueAt(1))
        expect(group.valueAt(0)).toEqual({ x: 0 })
        expect(group.valueAt(1)).toEqual({ x: 0 })

        clock.tick(0.016)

        expect(group.valueAt(0)).toEqual({ x: 8.719952906303561 })
        expect(group.valueAt(1)).toEqual({ x: 0 })
        expect(group.valueAt(0)).not.toBe(group.valueAt(1))
    })

    it('keeps equal offset/from runtimes separate when inherited seeds differ', () => {
        const clock = new ManualClock()
        const spring = ani({
            to: { x: 100 },
            duration: 2,
            timing: timing.spring({ duration: 0.628319, bounce: 0.5 }),
        })
        const group = rafGroup(spring, { clock, stagger: 0 })

        void group.play({
            from: (index) => ({ x: index === 0 ? 0 : 50 }),
            count: 2,
        })
        clock.run(10, 0.016)

        void group.play({ from: { x: 0 }, count: 2 })
        expect(group.valueAt(0)).not.toBe(group.valueAt(1))

        clock.tick(0.016)
        expect(group.valueAt(0)).toEqual({ x: 8.719952906303561 })
        expect(group.valueAt(1)).toEqual({ x: 4.965884766234382 })
        expect(group.valueAt(0)).not.toBe(group.valueAt(1))
    })

    it.each([
        [1.5, 'ENDED', 100],
        [-1, 'ENDED', 100],
        [Number.NaN, 'ENDED', 100],
    ] as const)('normalizes group repeat %s before lifecycle bookkeeping', (repeat, status, x) => {
        const clock = new ManualClock()
        const group = rafGroup(
            ani({ to: { x: 100 }, duration: 1, timing: linear }),
            { clock }
        )

        void group.play({ from: { x: 0 }, count: 1, repeat })
        clock.tick(repeat === 1.5 ? 2 : 1)

        expect(group.status).toBe(status)
        expect(group.valueAt(0)).toEqual({ x })
    })

    it('calls a stagger function once per target with index and count', () => {
        const clock = new ManualClock()
        const calls: Array<[number, number]> = []
        const group = rafGroup(
            ani({ to: { x: 100 }, duration: 1, timing: linear }),
            {
                clock,
                stagger: (index, count) => {
                    calls.push([index, count])
                    return index * 0.25
                },
            }
        )

        void group.play({ from: { x: 0 }, count: 3 })
        clock.tick(0.25)

        expect(calls).toEqual([
            [0, 3],
            [1, 3],
            [2, 3],
        ])
        expect(group.valueAt(0)).toEqual({ x: 25 })
        expect(group.valueAt(1)).toEqual({ x: 0 })
        expect(group.valueAt(2)).toEqual({ x: 0 })
    })

    it('keeps bindAt index 100000 dense and 100001 out of the dense writer table', () => {
        const clock = new ManualClock()
        const group = rafGroup(
            ani({ to: { translateX: 100 }, duration: 1, timing: linear }),
            { clock }
        )
        const writers = (
            group as unknown as {
                _atWriters: Array<unknown>
            }
        )._atWriters

        const dense = { style: {} as CSSStyleDeclaration }
        const sparse = { style: {} as CSSStyleDeclaration }
        group.bindAt(100_000, dense)
        expect(writers[100_000]).toBeDefined()

        group.bindAt(100_001, sparse)
        expect(writers[100_001]).toBeUndefined()
    })

    it('defers bindAt beyond the active count until a run includes the index', () => {
        const clock = new ManualClock()
        const group = rafGroup(
            ani({ to: { translateX: 100 }, duration: 1, timing: linear }),
            { clock }
        )
        const at2 = { style: {} as CSSStyleDeclaration }
        const at5 = { style: {} as CSSStyleDeclaration }

        void group.play({ from: { translateX: 0 }, count: 2 })
        expect(() => group.bindAt(2, at2)).not.toThrow()
        expect(() => group.bindAt(5, at5)).not.toThrow()
        expect(at2.style).toEqual({})
        expect(at5.style).toEqual({})

        clock.tick(0.5)
        expect(at2.style).toEqual({})
        expect(at5.style).toEqual({})

        void group.play({ from: { translateX: 10 }, count: 3 })
        expect(at2.style.transform).toBe('translateX(10px)')
        expect(at5.style).toEqual({})
    })

    it('binds before play and writes a later broad binding immediately', () => {
        const clock = new ManualClock()
        const group = rafGroup(
            ani({ to: { translateX: 100 }, duration: 1, timing: linear }),
            { clock }
        )
        const first = { style: {} as Record<string, unknown> }
        const second = { style: {} as Record<string, unknown> }
        group.bind([first as unknown as HTMLElement])

        void group.play({ from: { translateX: 0 } })
        expect(first.style.transform).toBe('translateX(0px)')

        group.bind([second as unknown as HTMLElement])
        expect(second.style.transform).toBe('translateX(0px)')

        clock.tick(0.5)
        expect(first.style.transform).toBe('translateX(50px)')
        expect(second.style.transform).toBe('translateX(50px)')
    })

    it('writes bindAt before broad bind targets on play and commit', () => {
        const clock = new ManualClock()
        const writes: string[] = []
        const element = (name: string) =>
            ({
                style: new Proxy({} as Record<string, unknown>, {
                    set(target, property, value) {
                        writes.push(
                            `${name}:${String(property)}=${String(value)}`
                        )
                        target[String(property)] = value
                        return true
                    },
                    get(target, property) {
                        return target[String(property)]
                    },
                }),
            }) as unknown as HTMLElement

        const group = rafGroup(
            ani({
                to: { translateX: 100 },
                duration: 1,
                timing: linear,
            }),
            { clock }
        )
        group.bind([element('bind0'), element('bind1')])
        group.bindAt(0, element('at0'))

        void group.play({ from: { translateX: 0 }, count: 2 })
        expect(writes).toEqual([
            'at0:transform=translateX(0px)',
            'bind0:transform=translateX(0px)',
            'bind1:transform=translateX(0px)',
        ])

        writes.length = 0
        clock.tick(0.5)
        expect(writes).toEqual([
            'at0:transform=translateX(50px)',
            'bind0:transform=translateX(50px)',
            'bind1:transform=translateX(50px)',
        ])
    })
})
